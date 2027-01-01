// F1-F5: workout and asana libraries, profile streaks and workout logs.
import { Router } from 'express';
import { z } from 'zod';
import {
  asyncHandler, db, getAuth, metaFor, notFound, pageQuery, parseInput, requireAuth, sendCreated, sendOk,
} from '@nutrivedha/shared';

const timezone = () => process.env.APP_TIMEZONE || 'Asia/Kolkata';

const toLog = (r: any) => ({
  id: r.id, date: r.date, workoutTitle: r.routine_name, durationMinutes: r.duration_minutes,
  caloriesBurned: r.calories_burned ?? 0, perceivedExertion: r.perceived_exertion ?? 3, notes: r.notes ?? undefined,
});

/** days: distinct active dates (YYYY-MM-DD). A current streak may end today or yesterday. */
export function streaks(days: string[], today: string): { current: number; longest: number } {
  const numbers = [...new Set(days)].map((d) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000)).sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  numbers.forEach((n, i) => {
    run = i > 0 && n - numbers[i - 1] === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  });
  const now = Math.round(Date.parse(`${today}T00:00:00Z`) / 86_400_000);
  const last = numbers[numbers.length - 1];
  return { current: last !== undefined && now - last <= 1 ? run : 0, longest };
}

const LOG = `id, routine_name, duration_minutes, calories_burned, perceived_exertion, notes,
  to_char(completed_at AT TIME ZONE $2, 'YYYY-MM-DD') AS date`;

async function profile(userId: string) {
  const zone = timezone();
  const [days, weekly, meta] = await Promise.all([
    db.many<any>(`SELECT DISTINCT to_char(completed_at AT TIME ZONE $2, 'YYYY-MM-DD') AS d FROM fitness_logs WHERE user_id = $1`,
      [userId, zone]),
    db.many<any>(`SELECT ${LOG} FROM fitness_logs WHERE user_id = $1 AND completed_at > NOW() - INTERVAL '7 days'
      ORDER BY completed_at DESC`, [userId, zone]),
    db.one<any>(
      `SELECT to_char(NOW() AT TIME ZONE $2, 'YYYY-MM-DD') AS today,
              (SELECT COUNT(*) FROM fitness_logs WHERE user_id = $1)::int AS total,
              (SELECT health_goals[1] FROM user_preferences WHERE user_id = $1) AS goal,
              (SELECT routine_type FROM fitness_logs WHERE user_id = $1 GROUP BY routine_type ORDER BY COUNT(*) DESC LIMIT 1) AS activity`,
      [userId, zone]),
  ]);
  const { current, longest } = streaks(days.map((r) => r.d), meta!.today);
  return {
    goal: meta!.goal ?? 'Stress Relief', preferredActivity: meta!.activity ?? 'Circadian Flow',
    currentStreakDays: current, longestStreakDays: longest, totalWorkoutsCompleted: meta!.total, weeklyLogs: weekly.map(toLog),
  };
}

const logSchema = z.object({
  workoutId: z.guid().optional(),
  workoutTitle: z.string().trim().min(1).max(100).optional(),
  durationMinutes: z.number().int().min(1).max(600),
  caloriesBurned: z.number().int().min(0).max(5000),
  perceivedExertion: z.number().int().min(1).max(5),
  notes: z.string().trim().max(1000).optional(),
}).refine((b) => b.workoutId || b.workoutTitle, { message: 'workoutId or workoutTitle is required' });

export function userFitnessRouter(): Router {
  const router = Router();

  router.get('/workouts', asyncHandler(async (req, res) => {
    const q = parseInput(z.object({ category: z.string().max(60).optional(), goal: z.string().max(40).optional() }), req.query);
    sendOk(res, await db.many(
      `SELECT id, title, category, description, duration_minutes AS "durationMinutes", calories AS "caloriesBurnEstimate",
              intensity, asanas AS "asanasIncluded", target_goal AS "targetGoal"
         FROM workouts WHERE is_active AND ($1::text IS NULL OR category = $1) AND ($2::text IS NULL OR target_goal = $2)
        ORDER BY title`, [q.category ?? null, q.goal ?? null]));
  }));

  router.get('/asanas', asyncHandler(async (req, res) => {
    const q = parseInput(z.object({
      dosha: z.enum(['Vata', 'Pitta', 'Kapha']).optional(), difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced']).optional(),
    }), req.query);
    sendOk(res, await db.many(
      `SELECT id, sanskrit_name AS "sanskritName", english_name AS "englishName", difficulty, target_dosha AS "targetDosha",
              primary_benefit AS "primaryBenefit", duration_minutes AS "durationMinutes", steps, contraindications,
              image_url AS "imageUrl"
         FROM yoga_asanas WHERE ($1::text IS NULL OR $1 = ANY(target_dosha)) AND ($2::text IS NULL OR difficulty = $2)
        ORDER BY english_name`, [q.dosha ?? null, q.difficulty ?? null]));
  }));

  router.get('/profile', requireAuth, asyncHandler(async (req, res) => sendOk(res, await profile(getAuth(req).userId))));

  router.post('/logs', requireAuth, asyncHandler(async (req, res) => {
    const body = parseInput(logSchema, req.body);
    const userId = getAuth(req).userId;
    let title = body.workoutTitle;
    let type = 'Custom';
    if (body.workoutId) {
      const workout = await db.one<any>(`SELECT title, category FROM workouts WHERE id = $1 AND is_active`, [body.workoutId]);
      if (!workout) throw notFound('Workout not found.');
      title ??= workout.title;
      type = workout.category;
    }
    const row = await db.one<any>(
      `INSERT INTO fitness_logs (user_id, routine_name, routine_type, duration_minutes, calories_burned,
                                 workout_id, perceived_exertion, notes)
       VALUES ($1,$3,$4,$5,$6,$7,$8,$9) RETURNING ${LOG}`,
      [userId, timezone(), title!.slice(0, 100), type, body.durationMinutes, body.caloriesBurned, body.workoutId ?? null,
        body.perceivedExertion, body.notes ?? null]);
    sendCreated(res, toLog(row), { summary: await profile(userId) });
  }));

  router.get('/logs/my', requireAuth, asyncHandler(async (req, res) => {
    const q = parseInput(z.object(pageQuery), req.query);
    const userId = getAuth(req).userId;
    const [rows, count] = await Promise.all([
      db.many<any>(`SELECT ${LOG} FROM fitness_logs WHERE user_id = $1 ORDER BY completed_at DESC, id LIMIT $3 OFFSET $4`,
        [userId, timezone(), q.limit, (q.page - 1) * q.limit]),
      db.one<any>(`SELECT COUNT(*)::int AS total FROM fitness_logs WHERE user_id = $1`, [userId]),
    ]);
    res.json({ success: true, data: rows.map(toLog), meta: metaFor(res, {
      total: count!.total, page: q.page, limit: q.limit, totalPages: Math.max(1, Math.ceil(count!.total / q.limit)),
    }) });
  }));

  return router;
}
