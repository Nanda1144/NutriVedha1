import { randomUUID } from 'node:crypto';
import { AppError, badRequest, callInternal, conflict, db, notFound, type DbClient } from '@nutrivedha/shared';
import { config } from '../config/env.js';
import {
  assertUuid,
  auditEvent,
  getAssignedPatient,
  isFieldAuthorizedForRow,
  isoString,
  parseStringArray,
  resolveNutritionistRow,
  sendNotification,
  toNumber,
} from '../helpers.js';

const MEAL_SLOTS = ['breakfast', 'midMorning', 'lunch', 'eveningSnack', 'dinner', 'additional'] as const;
const PLAN_STATUSES = ['Draft', 'Active', 'Completed', 'Archived'];
const AI_PLAN_STATUSES = ['AI Generated', 'Pending Review', 'Changes Required', 'Approved', 'Rejected', 'Shared with Patient'];
const DEFAULT_TARGETS = { calories: 2000, protein: 120, carbs: 250, fat: 60, fibre: 30, waterLitres: 2.5 };
const DEFAULT_TIMINGS = { breakfast: '08:00', midMorning: '11:00', lunch: '13:00', eveningSnack: '17:00', dinner: '19:30' };
const MEAL_CLOCK_PATTERN = /^([01]?\d|2[0-3]):[0-5]\d$/;
const AI_CONFIDENCE_MAX = 96;
const AI_REGENERATION_CONFIDENCE_INCREMENT = 4;
const TARGET_BOUNDS: Record<keyof typeof DEFAULT_TARGETS, [number, number]> = {
  calories: [0, 10000],
  protein: [0, 500],
  carbs: [0, 1000],
  fat: [0, 300],
  fibre: [0, 150],
  waterLitres: [0, 10],
};
const PLAN_STATUS_TRANSITIONS: Record<string, string[]> = {
  Draft: ['Active', 'Archived'],
  Active: ['Completed', 'Archived'],
  Completed: ['Active', 'Archived'],
  Archived: ['Draft', 'Active'],
};
const AI_PLAN_TRANSITIONS: Record<string, string[]> = {
  'AI Generated': ['Pending Review', 'Changes Required', 'Approved', 'Rejected'],
  'Pending Review': ['Changes Required', 'Approved', 'Rejected'],
  'Changes Required': ['Pending Review', 'Approved', 'Rejected'],
  Approved: ['Shared with Patient', 'Changes Required', 'Rejected'],
  Rejected: ['Changes Required', 'Pending Review'],
  'Shared with Patient': [],
};

type MealSlot = (typeof MEAL_SLOTS)[number];
type MealItemInput = {
  id?: string;
  foodName?: string;
  food_name?: string;
  name?: string;
  quantity?: string;
  servingSize?: string;
  serving_size?: string;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fibre?: number;
  vitamins?: string;
  minerals?: string;
  instructions?: string;
  notes?: string;
};

function normalizeMealItem(item: MealItemInput, strict = true): Record<string, any> | null {
  const numericFields = ['calories', 'protein', 'carbs', 'fat', 'fibre'] as const;
  const foodName = String(item.foodName ?? item.food_name ?? item.name ?? '').trim();
  if (!foodName) {
    if (strict) throw badRequest('Meal item foodName is required.');
    return null;
  }
  const result: Record<string, any> = {
    id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : randomUUID(),
    foodName,
    quantity: String(item.quantity ?? ''),
    servingSize: String(item.servingSize ?? item.serving_size ?? ''),
    vitamins: String(item.vitamins ?? ''),
    minerals: String(item.minerals ?? ''),
    instructions: String(item.instructions ?? ''),
    notes: String(item.notes ?? ''),
  };
  for (const field of numericFields) {
    const value = toNumber(item[field], 0);
    if (value < 0) {
      if (strict) throw badRequest(`${field} must be non-negative.`);
      result[field] = 0;
    } else {
      result[field] = value;
    }
  }
  return result;
}

function normalizeMealsMap(value: unknown, strict = true): Record<MealSlot, Record<string, any>[]> {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const result = {} as Record<MealSlot, Record<string, any>[]>;
  for (const slot of MEAL_SLOTS) {
    const items = Array.isArray(source[slot]) ? (source[slot] as MealItemInput[]) : [];
    result[slot] = items
      .map((item) => normalizeMealItem(item, strict))
      .filter((item): item is Record<string, any> => item !== null);
  }
  return result;
}

function normalizeTargets(value: unknown, fallback = DEFAULT_TARGETS, strict = true) {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const result = { ...fallback };
  for (const key of Object.keys(result) as (keyof typeof result)[]) {
    if (source[key] === undefined) continue;
    const num = toNumber(source[key], fallback[key]);
    const [min, max] = TARGET_BOUNDS[key];
    if (num < min || num > max) {
      if (strict) throw badRequest(`targets.${key} must be between ${min} and ${max}.`);
      result[key] = Math.min(max, Math.max(min, num));
      continue;
    }
    result[key] = num;
  }
  return result;
}

function normalizeTimings(value: unknown, fallback = DEFAULT_TIMINGS, strict = true) {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const result = { ...fallback };
  for (const key of Object.keys(result) as (keyof typeof result)[]) {
    if (source[key] === undefined) continue;
    const timing = String(source[key] ?? '').trim();
    if (!MEAL_CLOCK_PATTERN.test(timing)) {
      if (strict) throw badRequest(`mealTimings.${key} must be a valid 24-hour HH:MM time.`);
      continue;
    }
    const [hours, minutes] = timing.split(':');
    result[key] = `${hours.padStart(2, '0')}:${minutes}`;
  }
  return result;
}

function validatePlanStatus(value: unknown): string {
  const status = String(value ?? '').trim();
  if (!PLAN_STATUSES.includes(status)) throw badRequest('status must be one of Draft, Active, Completed, Archived.');
  return status;
}

function assertPlanStatusTransition(from: string, to: string): void {
  if (from === to) return;
  if (!(PLAN_STATUS_TRANSITIONS[from] ?? []).includes(to)) {
    throw conflict(`Cannot transition diet plan from ${from} to ${to}.`);
  }
}

function assertAiPlanStatusTransition(from: string, to: string): void {
  if (from === to) return;
  if (!(AI_PLAN_TRANSITIONS[from] ?? []).includes(to)) {
    throw conflict(`Cannot transition AI plan from ${from} to ${to}.`);
  }
}

function computeTotals(meals: Record<MealSlot, Record<string, any>[]>) {
  const totals = { calories: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 };
  for (const slot of MEAL_SLOTS) {
    for (const item of meals[slot] ?? []) {
      for (const key of Object.keys(totals) as (keyof typeof totals)[]) {
        totals[key] += toNumber(item[key], 0);
      }
    }
  }
  for (const key of Object.keys(totals) as (keyof typeof totals)[]) {
    totals[key] = Math.round(totals[key] * 100) / 100;
  }
  return totals;
}

function mapMealRow(row: Record<string, any>) {
  return {
    id: row.id,
    foodName: row.food_name,
    quantity: row.quantity ?? '',
    servingSize: row.serving_size ?? '',
    calories: toNumber(row.calories, 0),
    protein: toNumber(row.protein, 0),
    carbs: toNumber(row.carbs, 0),
    fat: toNumber(row.fat, 0),
    fibre: toNumber(row.fibre, 0),
    vitamins: row.vitamins ?? '',
    minerals: row.minerals ?? '',
    instructions: row.instructions ?? '',
    notes: row.notes ?? '',
  };
}

async function buildDietPlans(rows: Record<string, any>[]) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const mealRows = await db.many(
    `SELECT * FROM nutritionist_diet_plan_meals WHERE diet_plan_id = ANY($1::uuid[]) ORDER BY meal_slot, display_order, created_at`,
    [ids],
  );
  const grouped = new Map<string, Record<MealSlot, Record<string, any>[]>>();
  for (const id of ids) {
    grouped.set(String(id), {
      breakfast: [],
      midMorning: [],
      lunch: [],
      eveningSnack: [],
      dinner: [],
      additional: [],
    });
  }
  for (const row of mealRows) {
    const planMeals = grouped.get(String(row.diet_plan_id));
    if (!planMeals) continue;
    const slot = String(row.meal_slot) as MealSlot;
    if (!MEAL_SLOTS.includes(slot)) continue;
    planMeals[slot].push(mapMealRow(row));
  }
  return rows.map((row) => {
    const meals = grouped.get(String(row.id))!;
    return {
      id: row.id,
      patientId: row.patient_id,
      patientName: row.patient_name ?? '',
      goal: row.goal ?? 'Balanced Nutrition',
      status: row.status,
      preferences: Array.isArray(row.preferences) ? row.preferences : [],
      targets: normalizeTargets(row.daily_targets, DEFAULT_TARGETS, false),
      mealTimings: normalizeTimings(row.meal_timings, DEFAULT_TIMINGS, false),
      meals,
      totals: computeTotals(meals),
      notes: row.notes ?? '',
      createdAt: isoString(row.created_at),
      updatedAt: isoString(row.updated_at),
    };
  });
}

const PLAN_SELECT = `SELECT p.*, u.full_name AS patient_name, np.access_level, np.authorized_fields
  FROM nutritionist_diet_plans p
  JOIN users u ON u.id = p.patient_id
  LEFT JOIN nutritionist_patients np ON np.nutritionist_id = p.nutritionist_id AND np.patient_user_id = p.patient_id`;

async function insertPlanMeals(client: { query: (text: string, params?: unknown[]) => Promise<unknown> }, planId: string, meals: Record<MealSlot, Record<string, any>[]>) {
  for (const slot of MEAL_SLOTS) {
    const list = meals[slot] ?? [];
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      await client.query(
        `INSERT INTO nutritionist_diet_plan_meals
           (diet_plan_id, meal_slot, food_name, quantity, serving_size, calories, protein, carbs, fat, fibre,
            vitamins, minerals, instructions, notes, display_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          planId,
          slot,
          item.foodName,
          item.quantity,
          item.servingSize,
          item.calories,
          item.protein,
          item.carbs,
          item.fat,
          item.fibre,
          item.vitamins,
          item.minerals,
          item.instructions,
          item.notes,
          i,
        ],
      );
    }
  }
}

async function archiveOtherActivePlans(client: { query: (text: string, params?: unknown[]) => Promise<unknown> }, nutritionistId: string, patientId: string, excludePlanId: string) {
  await client.query(
    `UPDATE nutritionist_diet_plans SET status = 'Archived', updated_at = NOW()
      WHERE nutritionist_id = $1 AND patient_id = $2 AND status = 'Active' AND id <> $3`,
    [nutritionistId, patientId, excludePlanId],
  );
}

async function lockAssignedPatientRow(client: DbClient, nutritionistId: string, patientId: string) {
  const result = await client.query(
    `SELECT id FROM nutritionist_patients
      WHERE nutritionist_id = $1 AND patient_user_id = $2
      LIMIT 1 FOR UPDATE`,
    [nutritionistId, patientId],
  );
  if (!result.rows[0]) throw notFound('Patient not found or not assigned to you.');
}

async function lockDietPlanRow(client: DbClient, nutritionistId: string, id: string) {
  const result = await client.query(
    `SELECT * FROM nutritionist_diet_plans WHERE id = $1 AND nutritionist_id = $2 FOR UPDATE`,
    [id, nutritionistId],
  );
  const row = result.rows[0];
  if (!row) throw notFound('Diet plan not found.');
  return row;
}

export async function listDietPlans(
  userId: string,
  email: string | undefined,
  query: { patientId?: string; status?: string },
) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const params: unknown[] = [nutritionist.id];
  const conditions: string[] = ['p.nutritionist_id = $1'];
  if (query.patientId) {
    const assigned = await getAssignedPatient(nutritionist.id, query.patientId, 'diet_plans');
    params.push(assigned.patient_user_id);
    conditions.push(`p.patient_id = $${params.length}`);
  }
  if (query.status && query.status !== 'All') {
    params.push(validatePlanStatus(query.status));
    conditions.push(`p.status = $${params.length}`);
  }
  const rows = await db.many(`${PLAN_SELECT} WHERE ${conditions.join(' AND ')} ORDER BY p.updated_at DESC, p.created_at DESC`, params);
  const visible = query.patientId ? rows : rows.filter((row) => isFieldAuthorizedForRow(row, 'diet_plans'));
  return buildDietPlans(visible);
}

export async function getDietPlanRow(userId: string, id: string, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  assertUuid(id, 'diet plan id');
  const row = await db.one(`${PLAN_SELECT} WHERE p.id = $1 AND p.nutritionist_id = $2`, [id, nutritionist.id]);
  if (!row) throw notFound('Diet plan not found.');
  await getAssignedPatient(nutritionist.id, String(row.patient_id), 'diet_plans');
  return (await buildDietPlans([row]))[0];
}

export async function createDietPlan(userId: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const patientId = assertUuid(body.patientId, 'patientId');
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'diet_plans');
  const status = body.status !== undefined ? validatePlanStatus(body.status) : 'Draft';
  if (!['Draft', 'Active'].includes(status)) {
    throw badRequest('New diet plans must be created as Draft or Active.');
  }
  const preferences = parseStringArray(body.preferences);
  const targets = normalizeTargets(body.targets ?? body.dailyTargets);
  const timings = normalizeTimings(body.mealTimings);
  const meals = normalizeMealsMap(body.meals);
  const goal = String(body.goal ?? 'Balanced Nutrition');
  const notes = String(body.notes ?? '');
  const id = await db.transaction(async (client) => {
    await lockAssignedPatientRow(client, nutritionist.id, assigned.patient_user_id);
    const inserted = await client.query(
      `INSERT INTO nutritionist_diet_plans (nutritionist_id, patient_id, goal, status, preferences, daily_targets, meal_timings, notes)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) RETURNING id`,
      [nutritionist.id, assigned.patient_user_id, goal, status, preferences, JSON.stringify(targets), JSON.stringify(timings), notes],
    );
    const planId = inserted.rows[0].id as string;
    await insertPlanMeals(client, planId, meals);
    if (status === 'Active') {
      await archiveOtherActivePlans(client, nutritionist.id, assigned.patient_user_id, planId);
      await client.query(`UPDATE nutritionist_patients SET plan_status = 'Active', updated_at = NOW() WHERE nutritionist_id = $1 AND patient_user_id = $2`, [
        nutritionist.id,
        assigned.patient_user_id,
      ]);
    }
    return planId;
  });
  const row = await db.one(`${PLAN_SELECT} WHERE p.id = $1`, [id]);
  const mapped = (await buildDietPlans([row!]))[0];
  if (status === 'Active') {
    await sendNotification('USER', assigned.patient_user_id, {
      type: 'DIET_PLAN_READY',
      category: 'Plan Review',
      title: 'New diet plan assigned',
      message: `Your nutritionist ${nutritionist.full_name || ''} assigned a new diet plan for ${goal}.`,
      link: '/user/nutrition',
    });
  }
  await auditEvent(userId, 'NUTRITIONIST', 'DIET_PLAN_CREATED', 'nutritionist_diet_plan', id, 'Nutritionist created a diet plan.', { status });
  return mapped;
}

export async function updateDietPlan(userId: string, id: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  assertUuid(id, 'diet plan id');
  const snapshot = await db.one(`SELECT * FROM nutritionist_diet_plans WHERE id = $1 AND nutritionist_id = $2`, [id, nutritionist.id]);
  if (!snapshot) throw notFound('Diet plan not found.');
  await getAssignedPatient(nutritionist.id, String(snapshot.patient_id), 'diet_plans');
  const result = await db.transaction(async (client) => {
    await lockAssignedPatientRow(client, nutritionist.id, String(snapshot.patient_id));
    const existing = await lockDietPlanRow(client, nutritionist.id, id);
    const status = body.status !== undefined ? validatePlanStatus(body.status) : existing.status;
    assertPlanStatusTransition(existing.status, status);
    const preferences = body.preferences !== undefined ? parseStringArray(body.preferences) : existing.preferences;
    const targets = body.targets !== undefined || body.dailyTargets !== undefined ? normalizeTargets(body.targets ?? body.dailyTargets) : existing.daily_targets;
    const timings = body.mealTimings !== undefined ? normalizeTimings(body.mealTimings) : existing.meal_timings;
    const goal = body.goal !== undefined ? String(body.goal) : existing.goal;
    const notes = body.notes !== undefined ? String(body.notes) : existing.notes;
    const meals = body.meals !== undefined ? normalizeMealsMap(body.meals) : null;
    await client.query(
      `UPDATE nutritionist_diet_plans SET goal=$2, status=$3, preferences=$4, daily_targets=$5::jsonb, meal_timings=$6::jsonb, notes=$7, updated_at=NOW() WHERE id=$1`,
      [id, goal, status, preferences, JSON.stringify(targets), JSON.stringify(timings), notes],
    );
    if (meals) {
      await client.query(`DELETE FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1`, [id]);
      await insertPlanMeals(client, id, meals);
    }
    if (status === 'Active') await archiveOtherActivePlans(client, nutritionist.id, existing.patient_id, id);
    if (status !== existing.status) {
      await client.query(`UPDATE nutritionist_patients SET plan_status = $3, updated_at = NOW() WHERE nutritionist_id = $1 AND patient_user_id = $2`, [
        nutritionist.id,
        existing.patient_id,
        status,
      ]);
    }
    return {
      previousStatus: String(existing.status),
      status,
      goal: String(goal),
      patientId: String(existing.patient_id),
    };
  });
  const row = await db.one(`${PLAN_SELECT} WHERE p.id = $1`, [id]);
  const mapped = (await buildDietPlans([row!]))[0];
  if (result.status === 'Active' && result.previousStatus !== 'Active') {
    await sendNotification('USER', result.patientId, {
      type: 'DIET_PLAN_READY',
      category: 'Plan Review',
      title: 'Diet plan activated',
      message: `Your diet plan "${result.goal}" is now active.`,
      link: '/user/nutrition',
    });
  }
  await auditEvent(userId, 'NUTRITIONIST', 'DIET_PLAN_UPDATED', 'nutritionist_diet_plan', id, 'Nutritionist updated a diet plan.');
  return mapped;
}

export async function setDietPlanStatus(userId: string, id: string, status: string, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  assertUuid(id, 'diet plan id');
  const nextStatus = validatePlanStatus(status);
  const snapshot = await db.one(`SELECT * FROM nutritionist_diet_plans WHERE id = $1 AND nutritionist_id = $2`, [id, nutritionist.id]);
  if (!snapshot) throw notFound('Diet plan not found.');
  await getAssignedPatient(nutritionist.id, String(snapshot.patient_id), 'diet_plans');
  const result = await db.transaction(async (client) => {
    await lockAssignedPatientRow(client, nutritionist.id, String(snapshot.patient_id));
    const existing = await lockDietPlanRow(client, nutritionist.id, id);
    assertPlanStatusTransition(existing.status, nextStatus);
    await client.query(`UPDATE nutritionist_diet_plans SET status = $2, updated_at = NOW() WHERE id = $1`, [id, nextStatus]);
    if (nextStatus === 'Active') await archiveOtherActivePlans(client, nutritionist.id, existing.patient_id, id);
    await client.query(`UPDATE nutritionist_patients SET plan_status = $3, updated_at = NOW() WHERE nutritionist_id = $1 AND patient_user_id = $2`, [
      nutritionist.id,
      existing.patient_id,
      nextStatus,
    ]);
    return {
      previousStatus: String(existing.status),
      goal: String(existing.goal),
      patientId: String(existing.patient_id),
    };
  });
  const row = await db.one(`${PLAN_SELECT} WHERE p.id = $1`, [id]);
  const mapped = (await buildDietPlans([row!]))[0];
  if (nextStatus === 'Active' && result.previousStatus !== 'Active') {
    await sendNotification('USER', result.patientId, {
      type: 'DIET_PLAN_READY',
      category: 'Plan Review',
      title: 'Diet plan activated',
      message: `Your diet plan "${result.goal}" is now active.`,
      link: '/user/nutrition',
    });
  }
  await auditEvent(userId, 'NUTRITIONIST', 'DIET_PLAN_STATUS_CHANGED', 'nutritionist_diet_plan', id, `Nutritionist changed diet plan status to ${nextStatus}.`);
  return mapped;
}

export async function deleteDietPlan(userId: string, id: string, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  assertUuid(id, 'diet plan id');
  const snapshot = await db.one(`SELECT * FROM nutritionist_diet_plans WHERE id = $1 AND nutritionist_id = $2`, [id, nutritionist.id]);
  if (!snapshot) throw notFound('Diet plan not found.');
  await getAssignedPatient(nutritionist.id, String(snapshot.patient_id), 'diet_plans');
  await db.transaction(async (client) => {
    await lockAssignedPatientRow(client, nutritionist.id, String(snapshot.patient_id));
    const existing = await lockDietPlanRow(client, nutritionist.id, id);
    if (existing.status === 'Active') throw conflict('Active diet plans cannot be deleted. Archive the plan instead.');
    await client.query(`DELETE FROM nutritionist_diet_plans WHERE id = $1`, [id]);
    await client.query(
      `UPDATE nutritionist_patients SET plan_status = COALESCE((
         SELECT status FROM nutritionist_diet_plans WHERE nutritionist_id = $1 AND patient_id = $2
         ORDER BY CASE status WHEN 'Active' THEN 0 WHEN 'Draft' THEN 1 ELSE 2 END, updated_at DESC LIMIT 1
       ), 'No plan'), updated_at = NOW()
       WHERE nutritionist_id = $1 AND patient_user_id = $2`,
      [nutritionist.id, existing.patient_id],
    );
  });
  await auditEvent(userId, 'NUTRITIONIST', 'DIET_PLAN_DELETED', 'nutritionist_diet_plan', id, 'Nutritionist deleted a diet plan.');
}

export async function duplicateDietPlan(userId: string, id: string, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  assertUuid(id, 'diet plan id');
  const snapshot = await db.one(`SELECT * FROM nutritionist_diet_plans WHERE id = $1 AND nutritionist_id = $2`, [id, nutritionist.id]);
  if (!snapshot) throw notFound('Diet plan not found.');
  await getAssignedPatient(nutritionist.id, String(snapshot.patient_id), 'diet_plans');
  const newId = await db.transaction(async (client) => {
    await lockAssignedPatientRow(client, nutritionist.id, String(snapshot.patient_id));
    const existing = await lockDietPlanRow(client, nutritionist.id, id);
    const mealsResult = await client.query(
      `SELECT * FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1 ORDER BY meal_slot, display_order`,
      [id],
    );
    const meals = mealsResult.rows;
    const inserted = await client.query(
      `INSERT INTO nutritionist_diet_plans (nutritionist_id, patient_id, goal, status, preferences, daily_targets, meal_timings, notes)
       VALUES ($1,$2,$3,'Draft',$4,$5::jsonb,$6::jsonb,$7) RETURNING id`,
      [
        nutritionist.id,
        existing.patient_id,
        existing.goal,
        existing.preferences,
        JSON.stringify(existing.daily_targets),
        JSON.stringify(existing.meal_timings),
        existing.notes,
      ],
    );
    const copyId = inserted.rows[0].id as string;
    for (let i = 0; i < meals.length; i += 1) {
      const meal = meals[i];
      await client.query(
        `INSERT INTO nutritionist_diet_plan_meals
           (diet_plan_id, meal_slot, food_name, quantity, serving_size, calories, protein, carbs, fat, fibre,
            vitamins, minerals, instructions, notes, display_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          copyId,
          meal.meal_slot,
          meal.food_name,
          meal.quantity,
          meal.serving_size,
          meal.calories,
          meal.protein,
          meal.carbs,
          meal.fat,
          meal.fibre,
          meal.vitamins,
          meal.minerals,
          meal.instructions,
          meal.notes,
          meal.display_order,
        ],
      );
    }
    return copyId;
  });
  const row = await db.one(`${PLAN_SELECT} WHERE p.id = $1`, [newId]);
  await auditEvent(userId, 'NUTRITIONIST', 'DIET_PLAN_DUPLICATED', 'nutritionist_diet_plan', newId, 'Nutritionist duplicated a diet plan.');
  return (await buildDietPlans([row!]))[0];
}

// ----------------------------------------------------------------------------
// AI generated plan review workflow
// ----------------------------------------------------------------------------

function mapAiPlan(row: Record<string, any>) {
  const meals = normalizeMealsMap(row.meals, false);
  return {
    id: row.id,
    patientId: row.patient_id,
    patientName: row.patient_name ?? '',
    goal: row.goal ?? 'Balanced Nutrition',
    status: row.status,
    generatedAt: isoString(row.generated_at ?? row.created_at),
    model: row.model ?? '',
    confidence: toNumber(row.confidence, 0),
    explanation: row.explanation ?? '',
    recommendations: Array.isArray(row.recommendations) ? row.recommendations : [],
    targets: normalizeTargets(row.daily_targets, DEFAULT_TARGETS, false),
    meals,
    totals: computeTotals(meals),
    nutritionistComments: row.comments ?? '',
    reviewedAt: isoString(row.reviewed_at),
  };
}

const AI_PLAN_SELECT = `SELECT r.*, u.full_name AS patient_name, np.access_level, np.authorized_fields
  FROM ai_generated_plan_reviews r
  JOIN users u ON u.id = r.patient_id
  LEFT JOIN nutritionist_patients np ON np.nutritionist_id = r.nutritionist_id AND np.patient_user_id = r.patient_id`;

async function resolveAiPlanRow(nutritionistId: string, id: string) {
  assertUuid(id, 'AI plan id');
  const row = await db.one(
    `${AI_PLAN_SELECT} WHERE r.id = $1 AND r.nutritionist_id = $2`,
    [id, nutritionistId],
  );
  if (!row) throw notFound('AI generated plan not found.');
  return row;
}

async function lockAiPlanRow(client: DbClient, nutritionistId: string, id: string) {
  assertUuid(id, 'AI plan id');
  const result = await client.query(
    `${AI_PLAN_SELECT} WHERE r.id = $1 AND r.nutritionist_id = $2 FOR UPDATE OF r`,
    [id, nutritionistId],
  );
  const row = result.rows[0];
  if (!row) throw notFound('AI generated plan not found.');
  return row;
}

export async function listAiPlans(userId: string, email: string | undefined, query: { status?: string }) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const params: unknown[] = [nutritionist.id];
  const conditions: string[] = ['r.nutritionist_id = $1'];
  if (query.status && query.status !== 'All') {
    if (!AI_PLAN_STATUSES.includes(query.status)) throw badRequest('Invalid AI plan status filter.');
    params.push(query.status);
    conditions.push(`r.status = $${params.length}`);
  }
  const rows = await db.many(`${AI_PLAN_SELECT} WHERE ${conditions.join(' AND ')} ORDER BY r.generated_at DESC, r.created_at DESC`, params);
  return rows.filter((row) => isFieldAuthorizedForRow(row, 'diet_plans')).map(mapAiPlan);
}

export async function reviewAiPlan(
  userId: string,
  id: string,
  body: { status: string; comments?: string },
  email?: string,
) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const result = await db.transaction(async (client) => {
    const existing = await lockAiPlanRow(client, nutritionist.id, id);
    await getAssignedPatient(nutritionist.id, existing.patient_id, 'diet_plans');
    const status = String(body.status ?? '');
    if (!AI_PLAN_STATUSES.includes(status)) throw badRequest('Invalid AI plan status.');
    assertAiPlanStatusTransition(existing.status, status);
    const comments = body.comments !== undefined ? String(body.comments) : existing.comments ?? '';
    if (status === 'Rejected' && !comments.trim()) throw badRequest('Comments are required when rejecting an AI plan.');
    const sets = ['status = $2', 'comments = $3', 'nutritionist_id = $4', 'updated_at = NOW()'];
    const params: unknown[] = [id, status, comments, nutritionist.id];
    if (['Approved', 'Rejected', 'Shared with Patient'].includes(status)) {
      sets.push('reviewed_at = NOW()', 'reviewed_by = $5');
      params.push(userId);
    }
    if (status === 'Changes Required' || status === 'Pending Review' || status === 'AI Generated') {
      sets.push('reviewed_at = NULL', 'reviewed_by = NULL');
    }
    await client.query(`UPDATE ai_generated_plan_reviews SET ${sets.join(', ')} WHERE id = $1`, params);
    const updated = await client.query(`${AI_PLAN_SELECT} WHERE r.id = $1`, [id]);
    return { updated: updated.rows[0], patientId: existing.patient_id as string, status };
  });
  if (result.status === 'Shared with Patient') {
    await sendNotification('USER', result.patientId, {
      type: 'AI_PLAN_REVIEWED',
      category: 'Plan Review',
      title: 'Personalized plan shared',
      message: 'Your nutritionist shared a reviewed nutrition plan with you.',
      link: '/user/nutrition',
    });
  }
  await auditEvent(userId, 'NUTRITIONIST', 'AI_PLAN_REVIEWED', 'ai_generated_plan_review', id, `Nutritionist set AI plan status to ${result.status}.`);
  return mapAiPlan(result.updated);
}

export async function regenerateAiPlan(userId: string, id: string, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const existing = await resolveAiPlanRow(nutritionist.id, id);
  await getAssignedPatient(nutritionist.id, existing.patient_id, 'diet_plans');
  if (existing.status === 'Shared with Patient') {
    throw conflict('AI plans already shared with the patient cannot be regenerated.');
  }
  const prefs = await db.one(`SELECT dietary_preference, allergies FROM user_preferences WHERE user_id = $1`, [existing.patient_id]);
  const profile = await db.one(`SELECT allergies FROM dietary_profiles WHERE patient_user_id = $1`, [existing.patient_id]);
  const allergies = Array.from(
    new Set([
      ...(Array.isArray(profile?.allergies) ? profile!.allergies.map(String) : []),
      ...(Array.isArray(prefs?.allergies) ? prefs!.allergies.map(String) : []),
    ]),
  );
  const response = await callInternal<{
    success?: boolean;
    data?: {
      explanation?: string;
      recommendations?: string[];
      dailyTargets?: Record<string, number>;
      meals?: Record<string, unknown>;
      confidence?: number;
      model?: string;
    };
  }>(config.aiServiceUrl, '/internal/ai/nutritionist-plan/regenerate', {
    method: 'POST',
    body: {
      patientId: existing.patient_id,
      goal: existing.goal,
      dietaryPreference: prefs?.dietary_preference ?? undefined,
      allergies,
      dailyTargets: existing.daily_targets ?? undefined,
      currentPlan: {
        explanation: existing.explanation,
        recommendations: existing.recommendations,
        meals: existing.meals,
      },
    },
  });
  const aiPlan = response?.data;
  if (!response?.success || !aiPlan) {
    throw new AppError(502, 'AI_SERVICE_UNAVAILABLE', 'Unable to regenerate the AI plan.');
  }
  const explanation = String(aiPlan.explanation ?? existing.explanation ?? '');
  const recommendations = Array.isArray(aiPlan.recommendations)
    ? aiPlan.recommendations.map(String)
    : Array.isArray(existing.recommendations)
      ? existing.recommendations
      : [];
  const targets = normalizeTargets(aiPlan.dailyTargets ?? existing.daily_targets, DEFAULT_TARGETS, false);
  const regeneratedMeals = normalizeMealsMap(aiPlan.meals, false);
  const hasRegeneratedMeals = MEAL_SLOTS.some((slot) => regeneratedMeals[slot].length > 0);
  const meals = hasRegeneratedMeals ? regeneratedMeals : normalizeMealsMap(existing.meals, false);
  const baseConfidence = Math.max(toNumber(existing.confidence, 0), toNumber(aiPlan.confidence, 0));
  const confidence = Math.min(
    AI_CONFIDENCE_MAX,
    Math.round((baseConfidence + AI_REGENERATION_CONFIDENCE_INCREMENT) * 100) / 100,
  );
  const model = String(aiPlan.model ?? existing.model ?? 'deterministic-nutrition-engine');
  const updated = await db.transaction(async (client) => {
    const locked = await lockAiPlanRow(client, nutritionist.id, id);
    if (locked.status === 'Shared with Patient') {
      throw conflict('AI plans already shared with the patient cannot be regenerated.');
    }
    await client.query(
      `UPDATE ai_generated_plan_reviews
          SET explanation=$2, recommendations=$3::jsonb, daily_targets=$4::jsonb, meals=$5::jsonb,
              confidence=$6, model=$7, status='AI Generated', comments='', generated_at=NOW(), reviewed_at=NULL, reviewed_by=NULL,
              nutritionist_id=$8, updated_at=NOW()
        WHERE id=$1`,
      [
        id,
        explanation,
        JSON.stringify(recommendations),
        JSON.stringify(targets),
        JSON.stringify(meals),
        confidence,
        model,
        nutritionist.id,
      ],
    );
    const result = await client.query(`${AI_PLAN_SELECT} WHERE r.id = $1`, [id]);
    return result.rows[0];
  });
  await auditEvent(userId, 'NUTRITIONIST', 'AI_PLAN_REGENERATED', 'ai_generated_plan_review', id, 'Nutritionist regenerated an AI plan.');
  return mapAiPlan(updated);
}

export async function convertAiPlanToDietPlan(userId: string, id: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const converted = await db.transaction(async (client) => {
    const existing = await lockAiPlanRow(client, nutritionist.id, id);
    const assigned = await getAssignedPatient(nutritionist.id, existing.patient_id, 'diet_plans');
    await lockAssignedPatientRow(client, nutritionist.id, assigned.patient_user_id);
    if (existing.status !== 'Approved') {
      throw conflict('Only approved AI plans can be converted to a diet plan.');
    }
    const status = body?.status !== undefined ? validatePlanStatus(body.status) : 'Active';
    if (!['Draft', 'Active'].includes(status)) {
      throw badRequest('Converted diet plans must be created as Draft or Active.');
    }
    const targets = normalizeTargets(existing.daily_targets, DEFAULT_TARGETS, false);
    const meals = normalizeMealsMap(existing.meals, false);
    if (!MEAL_SLOTS.some((slot) => meals[slot].length > 0)) {
      throw badRequest('AI plan has no meals to convert.');
    }
    const timings = normalizeTimings(body?.mealTimings);
    const prefsResult = await client.query(`SELECT dietary_preference FROM user_preferences WHERE user_id = $1`, [existing.patient_id]);
    const prefsRow = prefsResult.rows[0];
    const preferences = prefsRow?.dietary_preference ? [String(prefsRow.dietary_preference)] : [];
    const notes = [
      existing.explanation,
      existing.comments ? `Nutritionist comments: ${existing.comments}` : '',
      `Converted from AI plan ${existing.code ?? id}.`,
    ]
      .map((part) => String(part ?? '').trim())
      .filter(Boolean)
      .join(' ');
    const inserted = await client.query(
      `INSERT INTO nutritionist_diet_plans (nutritionist_id, patient_id, goal, status, preferences, daily_targets, meal_timings, notes)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) RETURNING id`,
      [
        nutritionist.id,
        assigned.patient_user_id,
        existing.goal,
        status,
        preferences,
        JSON.stringify(targets),
        JSON.stringify(timings),
        notes,
      ],
    );
    const planId = inserted.rows[0].id as string;
    await insertPlanMeals(client, planId, meals);
    if (status === 'Active') await archiveOtherActivePlans(client, nutritionist.id, assigned.patient_user_id, planId);
    await client.query(
      `UPDATE ai_generated_plan_reviews
          SET status = 'Shared with Patient', nutritionist_id = $2, reviewed_at = COALESCE(reviewed_at, NOW()),
              reviewed_by = COALESCE(reviewed_by, $3), updated_at = NOW()
        WHERE id = $1`,
      [id, nutritionist.id, userId],
    );
    await client.query(`UPDATE nutritionist_patients SET plan_status = $3, updated_at = NOW() WHERE nutritionist_id = $1 AND patient_user_id = $2`, [
      nutritionist.id,
      assigned.patient_user_id,
      status,
    ]);
    return { newPlanId: planId, patientId: assigned.patient_user_id as string, goal: String(existing.goal ?? '') };
  });
  const row = await db.one(`${PLAN_SELECT} WHERE p.id = $1`, [converted.newPlanId]);
  const mapped = (await buildDietPlans([row!]))[0];
  await sendNotification('USER', converted.patientId, {
    type: 'AI_PLAN_SHARED',
    category: 'Plan Review',
    title: 'Personalized diet plan ready',
    message: `Your nutritionist shared a personalized plan for ${converted.goal}.`,
    link: '/user/nutrition',
  });
  await auditEvent(userId, 'NUTRITIONIST', 'AI_PLAN_CONVERTED', 'ai_generated_plan_review', id, 'Nutritionist converted AI plan into a diet plan.', { dietPlanId: converted.newPlanId });
  return mapped;
}
