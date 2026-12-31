// FP5-FP15 definitions: validation, scope and rules for each gym record type.
import { z } from 'zod';
import { badRequest, conflict, notify } from '@nutrivedha/shared';
import { Data, Resource } from './resource.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const note = (max = 2000) => z.string().trim().max(max);
const list = z.array(text(100)).max(30);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const num = (min: number, max: number) => z.number().min(min).max(max);
const id = z.guid();
const date = z.iso.date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const LEVEL = z.enum(['Beginner', 'Intermediate', 'Advanced']);
const GOAL = z.enum(['Weight Loss', 'Muscle Gain', 'Strength', 'Endurance', 'Flexibility', 'General Fitness', 'Rehabilitation']);
const SESSION = z.enum(['Workout', 'Yoga', 'Assessment', 'Consultation', 'Group Class']);
const SESSION_STATUS = z.enum(['Scheduled', 'Completed', 'Cancelled', 'No Show']);
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const nameOf = (table: string, column: string) => `(SELECT name FROM ${table} WHERE id = x.${column})`;
const names = `${nameOf('fitness_members', 'member_id')} AS member_name, ${nameOf('fitness_trainers', 'trainer_id')} AS trainer_name`;
const mine = '(x.member_id IN (SELECT id FROM fitness_members WHERE assigned_trainer_id = $t))';

/** Tells a linked trainer account about a change; trainers without an account are skipped. */
async function tellTrainer(tx: { query: Function }, trainerId: string, type: string, title: string, message: string) {
  const found = await tx.query(`SELECT user_id FROM fitness_trainers WHERE id = $1`, [trainerId]);
  const userId = found.rows[0]?.user_id;
  if (userId) await notify({ recipientType: 'FITNESS_PARTNER', recipientId: userId, type, title, message });
}
const pool = () => import('@nutrivedha/shared').then((s) => s.db);

/** A trainer account is linked only through an owner's action on their own gym. */
const linkAccount = `UPDATE fitness_trainers t SET user_id = p.user_id FROM fitness_partner_profiles p
  WHERE t.id = $1 AND t.user_id IS NULL AND p.role = 'FITNESS_TRAINER' AND LOWER(p.email) = LOWER(t.email)
    AND NOT EXISTS (SELECT 1 FROM fitness_trainers other WHERE other.user_id = p.user_id)`;

export const trainers: Resource = {
  table: 'fitness_trainers', write: 'owner', order: 'x.name',
  fields: {
    name: text(150), email: z.string().trim().toLowerCase().pipe(z.email()), phone: note(20), specialization: note(150),
    experienceYears: int(0, 70), certifications: note(), availability: note(500),
    status: z.enum(['Active', 'On Leave', 'Inactive']), bio: note(),
  },
  required: ['name', 'email'], numbers: ['rating'], dates: ['joinedDate'],
  trainerRead: 'x.id = $t',
  filters: { specialization: (p) => `x.specialization = ${p}` },
  present: (r) => ({ ...r, initials: initials(r.name) }),
  after: async (tx, rowId) => { await tx.query(linkAccount, [rowId]); },
};

export const members: Resource = {
  table: 'fitness_members', write: 'both', trainerCreate: false, order: 'x.name',
  fields: {
    name: text(150), age: int(5, 120), gender: z.enum(['Male', 'Female', 'Other']), goal: GOAL, fitnessLevel: LEVEL,
    assignedTrainerId: id.nullable(), membershipPlanId: id.nullable(), status: z.enum(['Active', 'Inactive', 'Frozen']),
    medicalNotes: note(), restrictions: list, phone: note(20), email: z.union([z.literal(''), z.email()]),
  },
  required: ['name'], dates: ['joinedDate'],
  select: `${nameOf('fitness_trainers', 'assigned_trainer_id')} AS assigned_trainer_name,
    ${nameOf('membership_plans', 'membership_plan_id')} AS membership_plan_name`,
  trainerRead: 'x.assigned_trainer_id = $t',
  trainerFields: ['goal', 'fitnessLevel', 'medicalNotes', 'restrictions'],
  filters: {
    search: (p) => `(x.name ILIKE '%' || ${p} || '%' OR x.reference_id ILIKE '%' || ${p} || '%')`,
    status: (p) => `x.status = ${p}`,
  },
  present: (r) => ({
    assignedTrainerId: '', assignedTrainerName: '', membershipPlanId: '', membershipPlanName: '', ...r, initials: initials(r.name),
  }),
  before: async (tx, data, p, existing) => {
    if (existing) return;
    // The row lock on the gym makes the reference number unique under concurrency.
    const seq = await tx.query(`UPDATE gyms SET member_seq = member_seq + 1 WHERE id = $1 RETURNING member_seq`, [p.gymId]);
    data.referenceId = `NV-FM-${seq.rows[0].member_seq}`;
  },
  after: async (tx, _rowId, data, _p, existing) => {
    if (data.assignedTrainerId && data.assignedTrainerId !== existing?.assignedTrainerId) {
      await tellTrainer(tx, data.assignedTrainerId, 'Assignment', 'Member assigned', 'A member has been assigned to you.');
    }
  },
};

export const exercises: Resource = {
  table: 'exercises', write: 'both', remove: 'soft', order: 'x.name',
  fields: {
    name: text(150), category: z.enum(['Strength', 'Cardio', 'Flexibility', 'Balance', 'Core', 'Yoga', 'Mobility']),
    muscleGroups: list, equipment: note(150), difficulty: LEVEL, instructions: text(3000),
    durationMinutes: int(0, 600), caloriesPerMin: num(0, 100), image: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]),
  },
  required: ['name', 'category', 'instructions'], numbers: ['caloriesPerMin'],
  where: '(x.gym_id IS NULL OR x.gym_id = $1) AND x.deleted_at IS NULL',
  // Shared exercises have no gym, so no gym can change them.
  trainerWrite: 'x.gym_id IS NOT NULL',
  filters: {
    category: (p) => `x.category = ${p}`, difficulty: (p) => `x.difficulty = ${p}`,
    muscleGroup: (p) => `${p} = ANY(x.muscle_groups)`,
  },
  select: 'x.gym_id IS NOT NULL AS custom',
  before: async (tx, data, p, existing) => {
    if (existing && !existing.custom) throw conflict('Shared exercises are read-only.');
    if (existing) {
      const own = await tx.query(`SELECT 1 FROM exercises WHERE id = $1 AND gym_id = $2`, [existing.id, p.gymId]);
      if (!own.rows.length) throw conflict('Shared exercises are read-only.');
    } else {
      data.createdBy = p.userId;
    }
  },
};

export const yogaClasses: Resource = {
  table: 'yoga_classes', write: 'both', order: 'x.day, x.start_time',
  fields: {
    trainerId: id.nullable(), name: text(150), instructor: text(150),
    style: z.enum(['Hatha', 'Vinyasa', 'Ashtanga', 'Yin', 'Power', 'Restorative', 'Pranayama']),
    day: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']),
    startTime: time, durationMinutes: int(10, 240), level: LEVEL, capacity: int(1, 500), enrolled: int(0, 500),
    location: note(150), description: note(), status: z.enum(['Scheduled', 'Ongoing', 'Completed', 'Cancelled']),
  },
  required: ['name', 'instructor', 'style', 'day', 'startTime', 'durationMinutes', 'capacity'],
  trainerWrite: 'x.trainer_id = $t',
  before: async (tx, data, p, existing) => {
    const next = { ...existing, ...data };
    if ((next.enrolled ?? 0) > next.capacity) throw badRequest('Enrolled cannot exceed capacity.');
    if (next.status === 'Cancelled') return;
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`classes:${p.gymId}`]);
    const clash = await tx.query(
      `SELECT 1 FROM yoga_classes WHERE gym_id = $1 AND day = $2 AND status <> 'Cancelled' AND ($3::uuid IS NULL OR id <> $3)
        AND (instructor = $4 OR (location <> '' AND location = $5))
        AND start_time::time < $6::time + make_interval(mins => $7)
        AND $6::time < start_time::time + make_interval(mins => duration_minutes)`,
      [p.gymId, next.day, existing?.id ?? null, next.instructor, next.location ?? '', next.startTime, next.durationMinutes]);
    if (clash.rows.length) throw conflict('This clashes with another class for the instructor or room.');
  },
};

export const sessions: Resource = {
  table: 'fitness_sessions', write: 'both', remove: 'delete', order: 'x.date, x.start_time',
  fields: {
    title: text(150), type: SESSION, memberId: id.nullable(), trainerId: id, date, startTime: time,
    durationMinutes: int(10, 480), location: note(150), status: SESSION_STATUS, notes: note(),
  },
  required: ['title', 'type', 'trainerId', 'date', 'startTime', 'durationMinutes'],
  dates: ['date'], select: names,
  trainerRead: 'x.trainer_id = $t', trainerWrite: 'x.trainer_id = $t',
  filters: {
    from: (p) => `x.date >= ${p}::date`, to: (p) => `x.date <= ${p}::date`, type: (p) => `x.type = ${p}`,
    trainerId: (p) => `x.trainer_id::text = ${p}`, status: (p) => `x.status = ${p}`,
  },
  before: async (tx, data, p, existing) => {
    const next = { ...existing, ...data };
    if (next.status === 'Cancelled') return;
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`sessions:${p.gymId}`]);
    const clash = await tx.query(
      `SELECT 1 FROM fitness_sessions WHERE trainer_id = $1 AND date = $2 AND status <> 'Cancelled' AND ($3::uuid IS NULL OR id <> $3)
        AND start_time::time < $4::time + make_interval(mins => $5)
        AND $4::time < start_time::time + make_interval(mins => duration_minutes)`,
      [next.trainerId, next.date, existing?.id ?? null, next.startTime, next.durationMinutes]);
    if (clash.rows.length) throw conflict('The trainer already has a session at that time.');
  },
  notify: async (row) => tellTrainer(await pool() as never, row.trainerId, 'Session', 'Session updated', `${row.title} on ${row.date}.`),
};

export const attendance: Resource = {
  table: 'attendance_records', write: 'both', order: 'x.date DESC, x.check_in DESC',
  fields: {
    memberId: id, date, checkIn: time, checkOut: time, sessionType: SESSION,
    status: z.enum(['Present', 'Late', 'Absent', 'Excused']),
  },
  required: ['memberId'], dates: ['date'],
  select: `${nameOf('fitness_members', 'member_id')} AS member_name`,
  trainerRead: mine,
  filters: { date: (p) => `x.date = ${p}::date`, memberId: (p) => `x.member_id::text = ${p}`, status: (p) => `x.status = ${p}` },
};

export const progress: Resource = {
  table: 'fitness_progress_records', write: 'both', order: 'x.date DESC',
  fields: {
    memberId: id, date, weightKg: num(20, 400), heightCm: num(50, 250), bodyFatPercent: num(0, 75), bmi: num(8, 90),
    chestCm: num(0, 300), waistCm: num(0, 300), hipsCm: num(0, 300), armsCm: num(0, 150),
    attendancePercent: int(0, 100), strengthScore: int(0, 100), note: note(),
  },
  required: ['memberId', 'weightKg'], dates: ['date'],
  numbers: ['weightKg', 'heightCm', 'bodyFatPercent', 'bmi', 'chestCm', 'waistCm', 'hipsCm', 'armsCm'],
  select: `${nameOf('fitness_members', 'member_id')} AS member_name`,
  trainerRead: mine,
  filters: {
    memberId: (p) => `x.member_id::text = ${p}`,
    range: (p) => `(${p} = 'all' OR x.date >= CURRENT_DATE - (CASE ${p} WHEN '30' THEN 30 WHEN '90' THEN 90 ELSE 365 END))`,
  },
  before: async (_tx, data: Data) => {
    // A height, when given, takes precedence over any BMI sent by the client.
    if (data.heightCm && data.weightKg) data.bmi = Math.round((data.weightKg / (data.heightCm / 100) ** 2) * 10) / 10;
  },
};

export const history: Resource = {
  table: 'training_history', write: 'both', order: 'x.date DESC',
  fields: {
    memberId: id, trainerId: id, date, sessionType: SESSION, durationMinutes: int(1, 600), exercisesCompleted: int(0, 200),
    totalExercises: int(0, 200), caloriesBurned: int(0, 10_000), rating: int(1, 5), status: SESSION_STATUS, notes: note(),
  },
  required: ['memberId', 'trainerId', 'durationMinutes'], dates: ['date'], select: names,
  trainerRead: 'x.trainer_id = $t', trainerWrite: 'x.trainer_id = $t',
  filters: { memberId: (p) => `x.member_id::text = ${p}`, trainerId: (p) => `x.trainer_id::text = ${p}` },
  before: async (_tx, data, _p, existing) => {
    const next = { ...existing, ...data };
    if ((next.exercisesCompleted ?? 0) > (next.totalExercises ?? 0)) throw badRequest('Completed exercises exceed the total.');
  },
};

export const membershipPlans: Resource = {
  table: 'membership_plans', write: 'owner', order: 'x.price',
  fields: {
    name: text(150), description: note(), price: num(0, 1_000_000), durationMonths: int(1, 60), benefits: list,
    status: z.enum(['Active', 'Archived']), popular: z.boolean(),
  },
  required: ['name', 'price', 'durationMonths'], numbers: ['price'],
  trainerRead: '$t::uuid IS NULL',
};

export const memberships: Resource = {
  table: 'member_memberships', write: 'owner', remove: 'delete', order: 'x.end_date DESC',
  fields: {
    memberId: id, planId: id, startDate: date, endDate: date, amountPaid: num(0, 1_000_000),
    paymentStatus: z.enum(['Paid', 'Pending', 'Overdue']), status: z.enum(['Active', 'Expired', 'Frozen', 'Cancelled']),
  },
  required: ['memberId', 'planId'], dates: ['startDate', 'endDate'], numbers: ['amountPaid'],
  select: `${nameOf('fitness_members', 'member_id')} AS member_name, ${nameOf('membership_plans', 'plan_id')} AS plan_name`,
  trainerRead: '$t::uuid IS NULL',
  filters: {
    filter: (p) => `CASE ${p} WHEN 'active' THEN x.status = 'Active' AND x.end_date >= CURRENT_DATE
      WHEN 'outstanding' THEN x.payment_status <> 'Paid' WHEN 'expired' THEN x.end_date < CURRENT_DATE
      WHEN 'expiring-soon' THEN x.end_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 14 ELSE TRUE END`,
  },
  before: async (tx, data, _p, existing) => {
    if (!existing && !data.endDate) {
      const made = await tx.query(
        `SELECT to_char(COALESCE($2::date, CURRENT_DATE) + make_interval(months => duration_months), 'YYYY-MM-DD') AS d
           FROM membership_plans WHERE id = $1 AND status = 'Active'`, [data.planId, data.startDate ?? null]);
      if (!made.rows[0]) throw conflict('This plan is archived.');
      data.endDate = made.rows[0].d;
    }
    const next = { ...existing, ...data };
    if (next.startDate && next.endDate < next.startDate) throw badRequest('End date is before the start date.');
  },
  after: async (tx, rowId) => {
    await tx.query(`UPDATE fitness_members m SET membership_plan_id = x.plan_id FROM member_memberships x
      WHERE x.id = $1 AND m.id = x.member_id AND x.status = 'Active'`, [rowId]);
  },
};
