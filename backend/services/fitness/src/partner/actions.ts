// Assignments, duplication, renewal (FP5, FP6, FP8, FP15) and the role-aware dashboard (FP18).
import { Router } from 'express';
import { z } from 'zod';
import {
  asyncHandler, conflict, db, forbidden, notFound, notify, parseInput, sendCreated, sendOk, uuidParam,
} from '@nutrivedha/shared';
import { operational, Partner, partnerOf } from './context.js';
import { plans } from './plans.js';
import { reader } from './resource.js';
import { members, memberships, sessions } from './resources.js';

const ownerOnly = (p: Partner) => {
  if (p.trainerId) throw forbidden('Only the gym owner can do this.');
};

async function assign(p: Partner, memberId: string, trainerId: string) {
  ownerOnly(p);
  const done = await db.one<any>(
    `UPDATE fitness_members m SET assigned_trainer_id = t.id FROM fitness_trainers t
      WHERE m.id = $1 AND t.id = $2 AND m.gym_id = $3 AND t.gym_id = $3 AND t.status <> 'Inactive'
      RETURNING t.user_id`, [memberId, trainerId, p.gymId]);
  if (!done) throw notFound('Member or active trainer not found.');
  if (done.user_id) {
    await notify({ recipientType: 'FITNESS_PARTNER', recipientId: done.user_id, type: 'Assignment',
      title: 'Member assigned', message: 'A member has been assigned to you.' });
  }
  return (await reader(members)(p, { id: memberId }))[0];
}

async function dashboard(p: Partner) {
  const scope = [p.gymId, p.trainerId];
  const trainerMembers = `gym_id = $1 AND ($2::uuid IS NULL OR assigned_trainer_id = $2)`;
  const [counts, weekly, attention, today, upcoming] = await Promise.all([
    db.one<any>(
      `SELECT (SELECT COUNT(*) FROM fitness_members WHERE ${trainerMembers})::int AS "totalMembers",
         (SELECT COUNT(*) FROM fitness_members WHERE ${trainerMembers} AND status = 'Active')::int AS "activeMembers",
         (SELECT COUNT(*) FROM fitness_trainers WHERE gym_id = $1 AND status = 'Active')::int AS "activeTrainers",
         (SELECT COUNT(*) FROM workout_plans WHERE gym_id = $1 AND status = 'Active' AND ($2::uuid IS NULL OR trainer_id = $2))::int AS "activePlans",
         (SELECT COUNT(*) FROM member_memberships WHERE gym_id = $1 AND payment_status <> 'Paid' AND status <> 'Cancelled')::int AS "pendingPayments",
         (SELECT COALESCE(SUM(GREATEST(pl.price - mm.amount_paid, 0)), 0) FROM member_memberships mm
            JOIN membership_plans pl ON pl.id = mm.plan_id
           WHERE mm.gym_id = $1 AND mm.payment_status <> 'Paid' AND mm.status <> 'Cancelled')::float AS "outstandingDues"`, scope),
    db.many<any>(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
              COUNT(a.id) FILTER (WHERE a.status = 'Present')::int AS present,
              COUNT(a.id) FILTER (WHERE a.status = 'Late')::int AS late
         FROM generate_series(CURRENT_DATE - 6, CURRENT_DATE, '1 day') AS d(day)
         LEFT JOIN attendance_records a ON a.date = d.day::date AND a.gym_id = $1
           AND ($2::uuid IS NULL OR a.member_id IN (SELECT id FROM fitness_members WHERE assigned_trainer_id = $2))
        GROUP BY d.day ORDER BY d.day`, scope),
    db.many<any>(
      `SELECT m.id, m.name, ROUND(100.0 * COUNT(*) FILTER (WHERE a.status IN ('Present','Late')) / COUNT(*))::int AS "attendancePercent"
         FROM fitness_members m JOIN attendance_records a ON a.member_id = m.id AND a.date > CURRENT_DATE - 30
        WHERE m.gym_id = $1 AND ($2::uuid IS NULL OR m.assigned_trainer_id = $2) AND a.status <> 'Excused'
        GROUP BY m.id HAVING 100.0 * COUNT(*) FILTER (WHERE a.status IN ('Present','Late')) / COUNT(*) < 70 ORDER BY m.name`, scope),
    reader(sessions)(p, { query: { from: new Date().toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) } }),
    reader(sessions)(p, { query: { from: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), status: 'Scheduled' } }),
  ]);
  const base = { role: p.role, weeklyAttendance: weekly, membersNeedingAttention: attention, todaySchedule: today,
    upcomingSessions: upcoming.slice(0, 10) };
  if (p.trainerId) {
    return { ...base, assignedMembers: counts!.totalMembers, todaySessions: today.length, activePlans: counts!.activePlans };
  }
  return { ...base, ...counts };
}

export function actionRouter(): Router {
  const router = Router();

  router.get('/dashboard', ...operational, asyncHandler(async (req, res) => {
    const p = partnerOf(req);
    if (req.query.role && req.query.role !== p.role) throw forbidden('This account has a different partner role.');
    sendOk(res, await dashboard(p));
  }));

  router.post('/trainers/:id/assign-member', ...operational, asyncHandler(async (req, res) => {
    const { memberId } = parseInput(z.object({ memberId: z.guid() }), req.body);
    sendOk(res, await assign(partnerOf(req), memberId, uuidParam(req.params.id)));
  }));
  router.patch('/members/:id/assign-trainer', ...operational, asyncHandler(async (req, res) => {
    const { trainerId } = parseInput(z.object({ trainerId: z.guid() }), req.body);
    sendOk(res, await assign(partnerOf(req), uuidParam(req.params.id), trainerId));
  }));

  router.post('/workout-plans/:id/duplicate', ...operational, asyncHandler(async (req, res) => {
    const p = partnerOf(req);
    const read = reader(plans);
    const [source] = await read(p, { id: uuidParam(req.params.id) });
    if (!source) throw notFound('Plan not found.');
    const copy = await db.transaction(async (tx) => {
      const made = await tx.query(
        `INSERT INTO workout_plans (gym_id, name, member_id, trainer_id, goal, level, duration_weeks, days_per_week, notes)
         SELECT gym_id, LEFT(name || ' (copy)', 150), member_id, COALESCE($2, trainer_id), goal, level, duration_weeks, days_per_week, notes
           FROM workout_plans WHERE id = $1 RETURNING id`, [source.id, p.trainerId]);
      const id = made.rows[0].id as string;
      await plans.after!(tx, id, { days: source.days }, p);
      return id;
    });
    sendCreated(res, (await read(p, { id: copy }))[0]);
  }));

  // New end date = the later of the current end and today, plus the plan duration.
  router.post('/memberships/:id/renew', ...operational, asyncHandler(async (req, res) => {
    const p = partnerOf(req);
    ownerOnly(p);
    const id = uuidParam(req.params.id);
    const done = await db.one(
      `UPDATE member_memberships m SET end_date = (GREATEST(m.end_date, CURRENT_DATE) + make_interval(months => pl.duration_months))::date,
              status = 'Active', payment_status = 'Pending', amount_paid = 0
         FROM membership_plans pl
        WHERE m.id = $1 AND m.gym_id = $2 AND pl.id = m.plan_id AND pl.status = 'Active' AND m.status <> 'Cancelled'
        RETURNING m.id`, [id, p.gymId]);
    if (!done) throw conflict('This membership cannot be renewed.');
    sendOk(res, (await reader(memberships)(p, { id }))[0]);
  }));

  return router;
}
