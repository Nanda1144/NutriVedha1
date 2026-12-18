import { badRequest, db, notFound } from '@nutrivedha/shared';
import {
  assertUuid,
  auditEvent,
  dateOnly,
  getAssignedPatient,
  getNutritionistRecipientId,
  isUuid,
  isoString,
  parseStringArray,
  resolveNutritionistRow,
  sendNotification,
  toNumber,
} from '../helpers.js';

const DEFAULT_AUTHORIZED_FIELDS = ['profile', 'dietary_profile', 'diet_plans', 'nutrition_logs', 'progress', 'consultations'];
const ACCESS_LEVELS = ['Full access', 'Limited access', 'Consent pending'];

function calcAge(dob: unknown): number {
  if (!dob) return 0;
  const birth = new Date(String(dob));
  if (Number.isNaN(birth.getTime())) return 0;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const monthDiff = now.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) age -= 1;
  return Math.max(0, age);
}

function mapGender(value: unknown): 'Male' | 'Female' | 'Other' {
  const raw = String(value ?? '').toLowerCase();
  if (raw.startsWith('f')) return 'Female';
  if (raw.startsWith('m')) return 'Male';
  return 'Other';
}

function initialsFor(name: string): string {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'NA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function normalizeProgressStatus(value: unknown): 'Excellent' | 'On Track' | 'Needs Attention' | 'At Risk' {
  const raw = String(value ?? '').trim();
  if (['Excellent', 'On Track', 'Needs Attention', 'At Risk'].includes(raw)) return raw as any;
  return 'On Track';
}

function mapPatientRow(row: Record<string, any>) {
  const fullName = row.full_name ?? '';
  const authorizedFields = Array.isArray(row.authorized_fields) ? row.authorized_fields : [];
  const accessLevel = ACCESS_LEVELS.includes(String(row.access_level)) ? String(row.access_level) : 'Full access';
  const canSeeContact = authorizedFields.includes('profile') && accessLevel !== 'Consent pending';
  const planStatus = row.latest_plan_status || row.plan_status || 'No plan';
  return {
    id: row.patient_user_id,
    referenceId: row.reference_id,
    name: fullName,
    initials: initialsFor(fullName),
    age: calcAge(row.date_of_birth),
    gender: mapGender(row.gender),
    dietaryPreference: row.dietary_preference || 'Vegetarian',
    nutritionGoal: row.primary_goal || 'Healthy Eating',
    restrictions: Array.isArray(row.restrictions) ? row.restrictions : [],
    assignedDate: dateOnly(row.assigned_date),
    planStatus,
    progressStatus: normalizeProgressStatus(row.progress_status),
    accessLevel,
    authorizedFields,
    phone: canSeeContact ? (row.phone ?? '') : '',
    email: canSeeContact ? (row.email ?? '') : '',
    nextConsultation: row.next_consultation_at ? isoString(row.next_consultation_at) : undefined,
  };
}

const PATIENT_SELECT = `
  SELECT np.*, u.full_name, u.email, u.phone,
         up.gender, up.date_of_birth, up.avatar_url,
         pref.dietary_preference,
         (SELECT dp.status FROM nutritionist_diet_plans dp
           WHERE dp.patient_id = np.patient_user_id AND dp.nutritionist_id = np.nutritionist_id
           ORDER BY CASE dp.status WHEN 'Active' THEN 0 WHEN 'Draft' THEN 1 ELSE 2 END, dp.updated_at DESC LIMIT 1) AS latest_plan_status
  FROM nutritionist_patients np
  JOIN users u ON u.id = np.patient_user_id
  LEFT JOIN user_profiles up ON up.user_id = u.id
  LEFT JOIN user_preferences pref ON pref.user_id = u.id
`;

export async function listPatients(
  userId: string,
  email: string | undefined,
  query: { preference?: string; goal?: string; progress?: string; access?: string; sort?: string; page: number; limit: number; offset: number },
) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const rows = await db.many(`${PATIENT_SELECT} WHERE np.nutritionist_id = $1 ORDER BY np.assigned_date DESC, u.full_name ASC`, [nutritionist.id]);
  let mapped = rows.map(mapPatientRow);
  if (query.preference && query.preference !== 'All') mapped = mapped.filter((p) => p.dietaryPreference === query.preference);
  if (query.goal && query.goal !== 'All') mapped = mapped.filter((p) => p.nutritionGoal === query.goal);
  if (query.progress && query.progress !== 'All') mapped = mapped.filter((p) => p.progressStatus === query.progress);
  if (query.access && query.access !== 'All') mapped = mapped.filter((p) => p.accessLevel === query.access);
  const sort = String(query.sort ?? '').toLowerCase();
  if (sort === 'name') mapped.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'progress') mapped.sort((a, b) => a.progressStatus.localeCompare(b.progressStatus));
  else if (sort === 'goal') mapped.sort((a, b) => a.nutritionGoal.localeCompare(b.nutritionGoal));
  else if (sort === 'assigned') mapped.sort((a, b) => String(b.assignedDate).localeCompare(String(a.assignedDate)));
  const total = mapped.length;
  const items = mapped.slice(query.offset, query.offset + query.limit);
  return { items, total };
}

export async function getPatient(userId: string, patientId: string, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'profile');
  const row = await db.one(`${PATIENT_SELECT} WHERE np.nutritionist_id = $1 AND np.patient_user_id = $2`, [nutritionist.id, assigned.patient_user_id]);
  if (!row) throw notFound('Patient not found.');
  return mapPatientRow(row);
}

function computeBmi(heightCm: number, weightKg: number): number {
  if (!heightCm || heightCm <= 0 || !weightKg || weightKg <= 0) return 0;
  const meters = heightCm / 100;
  return Math.round((weightKg / (meters * meters)) * 10) / 10;
}

const DEFAULT_MEAL_TIMINGS = { breakfast: '08:00', lunch: '13:00', dinner: '19:30' };

function mapDietaryProfile(row: Record<string, any>, patientId: string) {
  const heightCm = toNumber(row.height_cm, 0);
  const weightKg = toNumber(row.weight_kg, 0);
  const timings = { ...DEFAULT_MEAL_TIMINGS, ...(row.meal_timings && typeof row.meal_timings === 'object' ? row.meal_timings : {}) };
  return {
    patientId,
    heightCm,
    weightKg,
    activityLevel: row.activity_level ?? 'Moderately active',
    allergies: Array.isArray(row.allergies) ? row.allergies : [],
    intolerances: Array.isArray(row.intolerances) ? row.intolerances : [],
    dislikes: Array.isArray(row.dislikes) ? row.dislikes : [],
    restrictions: Array.isArray(row.restrictions) ? row.restrictions : [],
    preferredCuisines: Array.isArray(row.preferred_cuisines) ? row.preferred_cuisines : [],
    mealTimings: timings,
    waterIntakeLitres: toNumber(row.water_intake_litres, 2.5),
    goals: Array.isArray(row.goals) ? row.goals : [],
    healthConditions: Array.isArray(row.health_conditions) ? row.health_conditions : [],
    clinicianRestrictions: Array.isArray(row.clinician_restrictions) ? row.clinician_restrictions : [],
    notes: row.notes ?? '',
    bmi: computeBmi(heightCm, weightKg),
  };
}

export async function getDietaryProfile(userId: string, patientId: string, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'dietary_profile');
  const row = await db.one(`SELECT * FROM dietary_profiles WHERE patient_user_id = $1`, [assigned.patient_user_id]);
  if (!row) {
    return mapDietaryProfile({}, assigned.patient_user_id);
  }
  return mapDietaryProfile(row, assigned.patient_user_id);
}

export async function updateDietaryProfile(userId: string, patientId: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'dietary_profile');
  const existing = await db.one(`SELECT * FROM dietary_profiles WHERE patient_user_id = $1`, [assigned.patient_user_id]);
  const heightCm = body.heightCm !== undefined ? toNumber(body.heightCm, 0) : toNumber(existing?.height_cm, 0);
  const weightKg = body.weightKg !== undefined ? toNumber(body.weightKg, 0) : toNumber(existing?.weight_kg, 0);
  const water = body.waterIntakeLitres !== undefined ? toNumber(body.waterIntakeLitres, 0) : toNumber(existing?.water_intake_litres, 2.5);
  if (heightCm < 0 || weightKg < 0 || water < 0) throw badRequest('Height, weight and water intake must be non-negative.');
  const activityLevel = String(body.activityLevel ?? existing?.activity_level ?? 'Moderately active');
  if (!['Sedentary', 'Lightly active', 'Moderately active', 'Very active'].includes(activityLevel)) {
    throw badRequest('Invalid activityLevel.');
  }
  const timings = body.mealTimings !== undefined
    ? { ...DEFAULT_MEAL_TIMINGS, ...(typeof body.mealTimings === 'object' && body.mealTimings ? body.mealTimings : {}) }
    : (existing?.meal_timings ?? DEFAULT_MEAL_TIMINGS);
  const values = {
    height_cm: heightCm,
    weight_kg: weightKg,
    activity_level: activityLevel,
    allergies: body.allergies !== undefined ? parseStringArray(body.allergies) : (existing?.allergies ?? []),
    intolerances: body.intolerances !== undefined ? parseStringArray(body.intolerances) : (existing?.intolerances ?? []),
    dislikes: body.dislikes !== undefined ? parseStringArray(body.dislikes) : (existing?.dislikes ?? []),
    restrictions: body.restrictions !== undefined ? parseStringArray(body.restrictions) : (existing?.restrictions ?? []),
    preferred_cuisines: body.preferredCuisines !== undefined ? parseStringArray(body.preferredCuisines) : (existing?.preferred_cuisines ?? []),
    meal_timings: timings,
    water_intake_litres: water,
    goals: body.goals !== undefined ? parseStringArray(body.goals) : (existing?.goals ?? []),
    health_conditions: body.healthConditions !== undefined ? parseStringArray(body.healthConditions) : (existing?.health_conditions ?? []),
    clinician_restrictions: body.clinicianRestrictions !== undefined ? parseStringArray(body.clinicianRestrictions) : (existing?.clinician_restrictions ?? []),
    notes: body.notes !== undefined ? String(body.notes) : (existing?.notes ?? ''),
  };
  const upserted = await db.one(
    `INSERT INTO dietary_profiles
       (patient_user_id, nutritionist_id, height_cm, weight_kg, activity_level, allergies, intolerances, dislikes,
        restrictions, preferred_cuisines, meal_timings, water_intake_litres, goals, health_conditions, clinician_restrictions, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16)
     ON CONFLICT (patient_user_id) DO UPDATE SET
       nutritionist_id = EXCLUDED.nutritionist_id, height_cm = EXCLUDED.height_cm, weight_kg = EXCLUDED.weight_kg,
       activity_level = EXCLUDED.activity_level, allergies = EXCLUDED.allergies, intolerances = EXCLUDED.intolerances,
       dislikes = EXCLUDED.dislikes, restrictions = EXCLUDED.restrictions, preferred_cuisines = EXCLUDED.preferred_cuisines,
       meal_timings = EXCLUDED.meal_timings, water_intake_litres = EXCLUDED.water_intake_litres, goals = EXCLUDED.goals,
       health_conditions = EXCLUDED.health_conditions, clinician_restrictions = EXCLUDED.clinician_restrictions,
       notes = EXCLUDED.notes, updated_at = NOW()
     RETURNING *`,
    [
      assigned.patient_user_id,
      nutritionist.id,
      values.height_cm,
      values.weight_kg,
      values.activity_level,
      values.allergies,
      values.intolerances,
      values.dislikes,
      values.restrictions,
      values.preferred_cuisines,
      JSON.stringify(values.meal_timings),
      values.water_intake_litres,
      values.goals,
      values.health_conditions,
      values.clinician_restrictions,
      values.notes,
    ],
  );
  if (body.restrictions !== undefined) {
    await db.query(`UPDATE nutritionist_patients SET restrictions = $3, updated_at = NOW() WHERE nutritionist_id = $1 AND patient_user_id = $2`, [
      nutritionist.id,
      assigned.patient_user_id,
      values.restrictions,
    ]);
  }
  const previousRestrictions = Array.isArray(existing?.restrictions) ? existing!.restrictions : [];
  if (JSON.stringify(previousRestrictions) !== JSON.stringify(values.restrictions)) {
    await auditEvent(userId, 'NUTRITIONIST', 'DIETARY_RESTRICTIONS_UPDATED', 'dietary_profile', assigned.patient_user_id, 'Nutritionist updated dietary restrictions.');
  }
  return mapDietaryProfile(upserted!, assigned.patient_user_id);
}

function normalizeMealIntake(value: unknown, label: string) {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const result = { calories: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 };
  for (const key of Object.keys(result) as (keyof typeof result)[]) {
    const num = toNumber(source[key], 0);
    if (num < 0) throw badRequest(`${label}.${key} must be non-negative.`);
    result[key] = num;
  }
  return result;
}

function normalizeMeals(meals: unknown) {
  const source = meals && typeof meals === 'object' ? (meals as Record<string, unknown>) : {};
  return {
    breakfast: normalizeMealIntake(source.breakfast, 'breakfast'),
    lunch: normalizeMealIntake(source.lunch, 'lunch'),
    dinner: normalizeMealIntake(source.dinner, 'dinner'),
    snacks: normalizeMealIntake(source.snacks, 'snacks'),
  };
}

function mapNutritionLog(row: Record<string, any>) {
  return {
    id: row.id,
    patientId: row.patient_id,
    date: dateOnly(row.log_date),
    meals: normalizeMeals(row.meals),
    waterLitres: toNumber(row.water_litres, 0),
    vitamins: Array.isArray(row.vitamins) ? row.vitamins : [],
    minerals: Array.isArray(row.minerals) ? row.minerals : [],
  };
}

export async function listNutritionLogs(
  userId: string,
  email: string | undefined,
  query: { patientId?: string; from?: string; to?: string },
) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const params: unknown[] = [nutritionist.id];
  const conditions: string[] = ['np.nutritionist_id = $1'];
  if (query.patientId) {
    const assigned = await getAssignedPatient(nutritionist.id, query.patientId, 'nutrition_logs');
    params.push(assigned.patient_user_id);
    conditions.push(`nl.patient_id = $${params.length}`);
  }
  if (query.from) {
    params.push(query.from);
    conditions.push(`nl.log_date >= $${params.length}`);
  }
  if (query.to) {
    params.push(query.to);
    conditions.push(`nl.log_date <= $${params.length}`);
  }
  const rows = await db.many(
    `SELECT nl.* FROM nutrition_logs nl
     JOIN nutritionist_patients np ON np.patient_user_id = nl.patient_id
     WHERE ${conditions.join(' AND ')} ORDER BY nl.log_date DESC, nl.created_at DESC`,
    params,
  );
  return rows.map(mapNutritionLog);
}

export async function upsertNutritionLog(userId: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const patientId = assertUuid(body.patientId, 'patientId');
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'nutrition_logs');
  const meals = normalizeMeals(body.meals);
  const waterLitres = toNumber(body.waterLitres, 0);
  if (waterLitres < 0) throw badRequest('waterLitres must be non-negative.');
  const logDate = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : new Date().toISOString().slice(0, 10);
  const vitamins = parseStringArray(body.vitamins);
  const minerals = parseStringArray(body.minerals);
  const row = await db.one(
    `INSERT INTO nutrition_logs (patient_id, log_date, meals, water_litres, vitamins, minerals, created_by)
     VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7)
     ON CONFLICT (patient_id, log_date) DO UPDATE SET
       meals = EXCLUDED.meals, water_litres = EXCLUDED.water_litres, vitamins = EXCLUDED.vitamins,
       minerals = EXCLUDED.minerals, updated_at = NOW()
     RETURNING *`,
    [assigned.patient_user_id, logDate, JSON.stringify(meals), waterLitres, vitamins, minerals, userId],
  );
  await auditEvent(userId, 'NUTRITIONIST', 'NUTRITION_LOG_SAVED', 'nutrition_log', row!.id, 'Nutritionist saved a nutrition log.');
  return mapNutritionLog(row!);
}

export async function updateNutritionLog(userId: string, id: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  assertUuid(id, 'nutrition log id');
  const existing = await db.one(
    `SELECT nl.* FROM nutrition_logs nl JOIN nutritionist_patients np ON np.patient_user_id = nl.patient_id
     WHERE nl.id = $1 AND np.nutritionist_id = $2`,
    [id, nutritionist.id],
  );
  if (!existing) throw notFound('Nutrition log not found.');
  const meals = body.meals !== undefined ? normalizeMeals(body.meals) : existing.meals;
  const waterLitres = body.waterLitres !== undefined ? toNumber(body.waterLitres, 0) : toNumber(existing.water_litres, 0);
  if (waterLitres < 0) throw badRequest('waterLitres must be non-negative.');
  const vitamins = body.vitamins !== undefined ? parseStringArray(body.vitamins) : existing.vitamins;
  const minerals = body.minerals !== undefined ? parseStringArray(body.minerals) : existing.minerals;
  const logDate = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : existing.log_date;
  const row = await db.one(
    `UPDATE nutrition_logs SET log_date=$2, meals=$3::jsonb, water_litres=$4, vitamins=$5, minerals=$6, updated_at=NOW() WHERE id=$1 RETURNING *`,
    [id, logDate, JSON.stringify(meals), waterLitres, vitamins, minerals],
  );
  await auditEvent(userId, 'NUTRITIONIST', 'NUTRITION_LOG_UPDATED', 'nutrition_log', id, 'Nutritionist updated a nutrition log.');
  return mapNutritionLog(row!);
}

function mapProgressRecord(row: Record<string, any>) {
  return {
    id: row.id,
    patientId: row.patient_id,
    date: dateOnly(row.record_date),
    weightKg: toNumber(row.weight_kg, 0),
    bmi: toNumber(row.bmi, 0),
    calories: toNumber(row.calories, 0),
    targetCalories: toNumber(row.target_calories, 0),
    adherence: toNumber(row.adherence, 0),
    waterLitres: toNumber(row.water_litres, 0),
    goalCompletion: toNumber(row.goal_completion, 0),
    note: row.note ?? undefined,
  };
}

function progressStatusFromMetrics(adherence: number, goalCompletion: number): 'Excellent' | 'On Track' | 'Needs Attention' | 'At Risk' {
  if (adherence >= 85 && goalCompletion >= 80) return 'Excellent';
  if (adherence >= 70 && goalCompletion >= 60) return 'On Track';
  if (adherence >= 50 || goalCompletion >= 40) return 'Needs Attention';
  return 'At Risk';
}

export async function listProgress(userId: string, email: string | undefined, query: { status?: string; goal?: string; sort?: string; patientId?: string }) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const params: unknown[] = [nutritionist.id];
  const conditions: string[] = ['np.nutritionist_id = $1'];
  if (query.patientId) {
    const assigned = await getAssignedPatient(nutritionist.id, query.patientId, 'progress');
    params.push(assigned.patient_user_id);
    conditions.push(`pr.patient_id = $${params.length}`);
  }
  if (query.status && query.status !== 'All') {
    params.push(query.status);
    conditions.push(`np.progress_status = $${params.length}`);
  }
  if (query.goal && query.goal !== 'All') {
    params.push(query.goal);
    conditions.push(`np.primary_goal = $${params.length}`);
  }
  let order = 'pr.record_date DESC, pr.created_at DESC';
  const sort = String(query.sort ?? '').toLowerCase();
  if (sort === 'adherence' || sort === 'adherence_desc') order = 'pr.adherence DESC, pr.record_date DESC';
  else if (sort === 'weight' || sort === 'weight_asc') order = 'pr.record_date ASC';
  const rows = await db.many(
    `SELECT pr.* FROM progress_records pr JOIN nutritionist_patients np ON np.patient_user_id = pr.patient_id
     WHERE ${conditions.join(' AND ')} ORDER BY ${order}`,
    params,
  );
  return rows.map(mapProgressRecord);
}

export async function listPatientProgress(userId: string, patientId: string, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'progress');
  const rows = await db.many(`SELECT * FROM progress_records WHERE patient_id = $1 ORDER BY record_date DESC, created_at DESC`, [assigned.patient_user_id]);
  return rows.map(mapProgressRecord);
}

async function notifyProgressRisk(nutritionist: Record<string, any>, patientId: string, patientName: string, status: string, adherence: number) {
  const recipientId = getNutritionistRecipientId(nutritionist);
  await sendNotification('NUTRITIONIST', recipientId, {
    type: 'PROGRESS_ALERT',
    category: 'Progress',
    title: `Patient progress: ${status}`,
    message: `${patientName || 'A patient'} is currently ${status} with ${adherence}% adherence.`,
    link: '/nutritionist/patients',
    priority: status === 'At Risk' ? 'HIGH' : 'NORMAL',
  });
  await sendNotification('USER', patientId, {
    type: 'PROGRESS_REMINDER',
    category: 'Progress',
    title: 'Nutrition progress update',
    message: `Your recent progress is marked as ${status}. Keep following your plan and stay hydrated.`,
    link: '/user/nutrition',
  });
}

export async function createProgressRecord(userId: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const patientId = assertUuid(body.patientId, 'patientId');
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'progress');
  const weightKg = toNumber(body.weightKg, 0);
  const calories = toNumber(body.calories, 0);
  const targetCalories = toNumber(body.targetCalories, 0);
  const adherence = toNumber(body.adherence, 0);
  const waterLitres = toNumber(body.waterLitres, 0);
  const goalCompletion = toNumber(body.goalCompletion, 0);
  if ([weightKg, calories, targetCalories, adherence, waterLitres, goalCompletion].some((n) => n < 0)) {
    throw badRequest('Progress values must be non-negative.');
  }
  if (adherence > 100 || goalCompletion > 100) throw badRequest('adherence and goalCompletion must be between 0 and 100.');
  const profile = await db.one(`SELECT height_cm FROM dietary_profiles WHERE patient_user_id = $1`, [assigned.patient_user_id]);
  const bmi = body.bmi !== undefined ? toNumber(body.bmi, 0) : computeBmi(toNumber(profile?.height_cm, 0), weightKg);
  const recordDate = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : new Date().toISOString().slice(0, 10);
  const note = body.note !== undefined ? String(body.note) : null;
  const row = await db.one(
    `INSERT INTO progress_records
       (patient_id, record_date, weight_kg, bmi, calories, target_calories, adherence, water_litres, goal_completion, note, recorded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [assigned.patient_user_id, recordDate, weightKg, bmi, calories, targetCalories, adherence, waterLitres, goalCompletion, note, userId],
  );
  const progressStatus = progressStatusFromMetrics(adherence, goalCompletion);
  await db.query(`UPDATE nutritionist_patients SET progress_status = $3, updated_at = NOW() WHERE nutritionist_id = $1 AND patient_user_id = $2`, [
    nutritionist.id,
    assigned.patient_user_id,
    progressStatus,
  ]);
  const patient = await db.one(`SELECT full_name FROM users WHERE id = $1`, [assigned.patient_user_id]);
  if (progressStatus === 'At Risk' || progressStatus === 'Needs Attention') {
    await notifyProgressRisk(nutritionist, assigned.patient_user_id, patient?.full_name ?? '', progressStatus, adherence);
  }
  await auditEvent(userId, 'NUTRITIONIST', 'PROGRESS_RECORDED', 'progress_record', row!.id, 'Nutritionist recorded patient progress.', { progressStatus });
  return mapProgressRecord(row!);
}

export async function addProgressNote(userId: string, id: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  if (!isUuid(id)) throw notFound('Progress record not found.');
  const latest = await db.one(
    `SELECT pr.* FROM progress_records pr JOIN nutritionist_patients np ON np.patient_user_id = pr.patient_id
      WHERE np.nutritionist_id = $1 AND (pr.id = $2 OR pr.patient_id = $2)
      ORDER BY pr.record_date DESC, pr.created_at DESC LIMIT 1`,
    [nutritionist.id, id],
  );
  if (!latest) throw notFound('Progress record not found.');
  const note = String(body.note ?? body.text ?? '').trim();
  if (!note) throw badRequest('Note text is required.');
  const cloned = await db.one(
    `INSERT INTO progress_records
       (patient_id, record_date, weight_kg, bmi, calories, target_calories, adherence, water_litres, goal_completion, note, recorded_by)
     VALUES ($1, CURRENT_DATE, $2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [
      latest.patient_id,
      latest.weight_kg,
      latest.bmi,
      latest.calories,
      latest.target_calories,
      latest.adherence,
      latest.water_litres,
      latest.goal_completion,
      note,
      userId,
    ],
  );
  await auditEvent(userId, 'NUTRITIONIST', 'PROGRESS_NOTE_ADDED', 'progress_record', cloned!.id, 'Nutritionist added a progress note.');
  return mapProgressRecord(cloned!);
}

function normalizeConsultationType(value: unknown): 'Video' | 'In-person' | 'Phone' | 'Chat' {
  const raw = String(value ?? '').trim().toLowerCase();
  if (raw === 'in-person' || raw === 'in person' || raw === 'inperson') return 'In-person';
  if (raw === 'phone' || raw === 'audio') return 'Phone';
  if (raw === 'chat') return 'Chat';
  return 'Video';
}

function mapConsultation(row: Record<string, any>) {
  return {
    id: row.id,
    patientId: row.patient_id,
    patientName: row.patient_name ?? '',
    date: isoString(row.consultation_date),
    type: normalizeConsultationType(row.type),
    goals: Array.isArray(row.goals) ? row.goals : [],
    summary: row.summary ?? '',
    recommendedPlan: row.recommended_plan ?? '',
    followUpDate: row.follow_up_date ? dateOnly(row.follow_up_date) : undefined,
    notes: row.notes ?? '',
  };
}

const CONSULTATION_SELECT = `SELECT nc.*, u.full_name AS patient_name FROM nutritionist_consultations nc JOIN users u ON u.id = nc.patient_id`;

export async function listConsultations(userId: string, email: string | undefined, query: { filter?: string; type?: string; patientId?: string }) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const params: unknown[] = [nutritionist.id];
  const conditions: string[] = ['nc.nutritionist_id = $1'];
  if (query.type && query.type !== 'All') {
    params.push(normalizeConsultationType(query.type));
    conditions.push(`nc.type = $${params.length}`);
  }
  if (query.patientId) {
    const assigned = await getAssignedPatient(nutritionist.id, query.patientId, 'consultations');
    params.push(assigned.patient_user_id);
    conditions.push(`nc.patient_id = $${params.length}`);
  }
  const filter = String(query.filter ?? '').toLowerCase();
  if (filter === 'upcoming') conditions.push('nc.consultation_date >= NOW()');
  else if (filter === 'past') conditions.push('nc.consultation_date < NOW()');
  else if (filter === 'follow-up' || filter === 'followup') conditions.push('nc.follow_up_date IS NOT NULL');
  const rows = await db.many(`${CONSULTATION_SELECT} WHERE ${conditions.join(' AND ')} ORDER BY nc.consultation_date DESC`, params);
  return rows.map(mapConsultation);
}

export async function createConsultation(userId: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const patientId = assertUuid(body.patientId, 'patientId');
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'consultations');
  const type = normalizeConsultationType(body.type);
  const goals = parseStringArray(body.goals);
  const summary = String(body.summary ?? '').trim();
  const recommendedPlan = String(body.recommendedPlan ?? '').trim();
  const notes = String(body.notes ?? '');
  const followUpDate = typeof body.followUpDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.followUpDate) ? body.followUpDate : null;
  let timestamp = new Date();
  if (body.date) {
    const parsed = new Date(String(body.date));
    if (Number.isNaN(parsed.getTime())) throw badRequest('Invalid consultation date.');
    timestamp = parsed;
  }
  const row = await db.transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO nutritionist_consultations
         (nutritionist_id, patient_id, consultation_date, type, goals, summary, recommended_plan, follow_up_date, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [nutritionist.id, assigned.patient_user_id, timestamp, type, goals, summary, recommendedPlan, followUpDate, notes],
    );
    const nextConsultation = followUpDate ? new Date(`${followUpDate}T00:00:00.000Z`) : timestamp;
    await client.query(
      `UPDATE nutritionist_patients SET next_consultation_at = $3, updated_at = NOW() WHERE nutritionist_id = $1 AND patient_user_id = $2`,
      [nutritionist.id, assigned.patient_user_id, nextConsultation],
    );
    return inserted.rows[0];
  });
  const patient = await db.one(`SELECT full_name FROM users WHERE id = $1`, [assigned.patient_user_id]);
  const mapped = mapConsultation({ ...row, patient_name: patient?.full_name ?? '' });
  await sendNotification('USER', assigned.patient_user_id, {
    type: 'CONSULTATION_SCHEDULED',
    category: 'Consultation',
    title: 'Consultation scheduled',
    message: `Your nutrition consultation is scheduled for ${mapped.date ?? ''}.`,
    link: '/user/nutrition',
  });
  await auditEvent(userId, 'NUTRITIONIST', 'CONSULTATION_CREATED', 'nutritionist_consultation', row.id, 'Nutritionist created a consultation.');
  return mapped;
}

export async function appendConsultationNotes(userId: string, id: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  assertUuid(id, 'consultation id');
  const note = String(body.notes ?? body.note ?? '').trim();
  if (!note) throw badRequest('Note text is required.');
  const existing = await db.one(`SELECT * FROM nutritionist_consultations WHERE id = $1 AND nutritionist_id = $2`, [id, nutritionist.id]);
  if (!existing) throw notFound('Consultation not found.');
  const notes = existing.notes ? `${existing.notes}\n${note}` : note;
  const updated = await db.one(
    `UPDATE nutritionist_consultations SET notes = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, notes],
  );
  const patient = await db.one(`SELECT full_name FROM users WHERE id = $1`, [existing.patient_id]);
  const mapped = mapConsultation({ ...updated, patient_name: patient?.full_name ?? '' });
  await auditEvent(userId, 'NUTRITIONIST', 'CONSULTATION_NOTES_ADDED', 'nutritionist_consultation', id, 'Nutritionist appended consultation notes.');
  return mapped;
}

export async function assignPatientInternal(body: Record<string, any>) {
  const patientId = assertUuid(body.patientId, 'patientId');
  const patient = await db.one(`SELECT id, full_name, email FROM users WHERE id = $1`, [patientId]);
  if (!patient) throw notFound('Patient user not found.');
  let nutritionist: Record<string, any> | null = null;
  if (body.nutritionistId) {
    if (!isUuid(body.nutritionistId)) throw badRequest('Invalid nutritionistId.');
    nutritionist = await db.one(`SELECT * FROM nutritionist_profiles WHERE id = $1 OR user_id = $1 LIMIT 1`, [body.nutritionistId]);
  } else if (body.nutritionistEmail) {
    nutritionist = await db.one(`SELECT * FROM nutritionist_profiles WHERE lower(email) = lower($1) LIMIT 1`, [String(body.nutritionistEmail)]);
  }
  if (!nutritionist) throw notFound('Nutritionist not found.');
  const accessLevel = body.accessLevel && ACCESS_LEVELS.includes(String(body.accessLevel)) ? String(body.accessLevel) : 'Full access';
  const authorizedFields = body.authorizedFields !== undefined ? parseStringArray(body.authorizedFields) : DEFAULT_AUTHORIZED_FIELDS;
  const restrictions = parseStringArray(body.restrictions);
  const goal = body.primaryGoal ? String(body.primaryGoal) : 'Healthy Eating';
  let nextConsultation: Date | null = null;
  if (body.nextConsultation) {
    const parsed = new Date(String(body.nextConsultation));
    if (!Number.isNaN(parsed.getTime())) nextConsultation = parsed;
  }
  const row = await db.one(
    `INSERT INTO nutritionist_patients
       (nutritionist_id, patient_user_id, access_level, authorized_fields, primary_goal, restrictions, next_consultation_at, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (nutritionist_id, patient_user_id) DO UPDATE SET
       access_level = EXCLUDED.access_level, authorized_fields = EXCLUDED.authorized_fields,
       primary_goal = EXCLUDED.primary_goal, restrictions = EXCLUDED.restrictions,
       next_consultation_at = EXCLUDED.next_consultation_at, updated_at = NOW()
     RETURNING *`,
    [nutritionist.id, patientId, accessLevel, authorizedFields, goal, restrictions, nextConsultation, body.notes ? String(body.notes) : null],
  );
  await sendNotification('NUTRITIONIST', nutritionist.user_id ? String(nutritionist.user_id) : String(nutritionist.id), {
    type: 'PATIENT_ASSIGNMENT',
    category: 'Assignment',
    title: 'New patient assigned',
    message: `${patient.full_name || 'A patient'} has been assigned to you.`,
    link: '/nutritionist/patients',
  });
  await auditEvent(String(body.actorId ?? 'system'), 'SYSTEM', 'NUTRITIONIST_PATIENT_ASSIGNED', 'nutritionist_patient', row!.id, 'Patient assigned to nutritionist.');
  return {
    id: row!.id,
    patientId,
    nutritionistId: nutritionist.id,
    referenceId: row!.reference_id,
    assignedDate: dateOnly(row!.assigned_date),
    accessLevel: row!.access_level,
    authorizedFields: row!.authorized_fields,
  };
}
