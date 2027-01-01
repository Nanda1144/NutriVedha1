// FP8: workout plans with days and exercises, saved in one transaction.
import { z } from 'zod';
import { badRequest, conflict } from '@nutrivedha/shared';
import { Resource } from './resource.js';

const exercise = z.object({
  exerciseId: z.guid(), sets: z.number().int().min(0).max(50).default(3), reps: z.string().max(30).default('10'),
  restSeconds: z.number().int().min(0).max(900).default(60), durationMinutes: z.number().int().min(0).max(600).default(0),
  notes: z.string().max(500).default(''),
});
const day = z.object({ day: z.string().trim().min(1).max(30), focus: z.string().max(150).default(''), exercises: z.array(exercise).max(30) });
const MOVES: Record<string, string[]> = {
  Draft: ['Active', 'Archived'], Active: ['Completed', 'Archived'], Completed: ['Archived'], Archived: ['Draft'],
};

export const DAYS_SQL = `COALESCE((SELECT json_agg(json_build_object('id', d.id, 'day', d.day, 'focus', d.focus,
    'exercises', COALESCE((SELECT json_agg(json_build_object('id', e.id, 'exerciseId', e.exercise_id, 'exerciseName', ex.name,
      'sets', e.sets, 'reps', e.reps, 'restSeconds', e.rest_seconds, 'durationMinutes', e.duration_minutes, 'notes', e.notes)
      ORDER BY e.position) FROM workout_plan_exercises e JOIN exercises ex ON ex.id = e.exercise_id WHERE e.day_id = d.id), '[]'))
    ORDER BY d.position) FROM workout_plan_days d WHERE d.plan_id = x.id), '[]') AS days`;

export const plans: Resource = {
  table: 'workout_plans', write: 'both', remove: 'delete', order: 'x.created_at DESC',
  fields: {
    name: z.string().trim().min(1).max(150), memberId: z.guid().nullable(), trainerId: z.guid().nullable(),
    goal: z.enum(['Weight Loss', 'Muscle Gain', 'Strength', 'Endurance', 'Flexibility', 'General Fitness', 'Rehabilitation']),
    level: z.enum(['Beginner', 'Intermediate', 'Advanced']), status: z.enum(['Draft', 'Active', 'Completed', 'Archived']),
    durationWeeks: z.number().int().min(1).max(104), daysPerWeek: z.number().int().min(1).max(7),
    notes: z.string().max(2000), days: z.array(day).max(14),
  },
  required: ['name'],
  select: `(SELECT name FROM fitness_members WHERE id = x.member_id) AS member_name,
    (SELECT name FROM fitness_trainers WHERE id = x.trainer_id) AS trainer_name, ${DAYS_SQL}`,
  trainerRead: 'x.trainer_id = $t', trainerWrite: 'x.trainer_id = $t',
  filters: { status: (p) => `x.status = ${p}`, memberId: (p) => `x.member_id::text = ${p}` },
  before: async (tx, data, p, existing) => {
    if (existing && data.status && data.status !== existing.status && !MOVES[existing.status].includes(data.status)) {
      throw conflict(`Cannot change ${existing.status} to ${data.status}.`);
    }
    const ids = [...new Set((data.days ?? []).flatMap((d: any) => d.exercises.map((e: any) => e.exerciseId)))];
    if (ids.length) {
      const found = await tx.query(
        `SELECT COUNT(*)::int AS n FROM exercises WHERE id = ANY($1::uuid[]) AND (gym_id IS NULL OR gym_id = $2) AND deleted_at IS NULL`,
        [ids, p.gymId]);
      if (found.rows[0].n !== ids.length) throw badRequest('One or more exercises are not available to this gym.');
    }
  },
  after: async (tx, id, data) => {
    await tx.query(`UPDATE workout_plans SET updated_at = NOW() WHERE id = $1`, [id]);
    if (!data.days) return;
    await tx.query(`DELETE FROM workout_plan_days WHERE plan_id = $1`, [id]);
    for (const [i, d] of data.days.entries()) {
      const made = await tx.query(`INSERT INTO workout_plan_days (plan_id, position, day, focus) VALUES ($1,$2,$3,$4) RETURNING id`,
        [id, i, d.day, d.focus]);
      for (const [j, e] of d.exercises.entries()) {
        await tx.query(
          `INSERT INTO workout_plan_exercises (day_id, position, exercise_id, sets, reps, rest_seconds, duration_minutes, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [made.rows[0].id, j, e.exerciseId, e.sets, e.reps, e.restSeconds, e.durationMinutes, e.notes]);
      }
    }
  },
};
