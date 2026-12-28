import { badRequest, conflict, db, forbidden, notFound } from '@nutrivedha/shared';
import {
  assertUuid,
  auditEvent,
  dateOnly,
  getAssignedPatient,
  getNutritionistRecipientId,
  isUuid,
  isFieldAuthorizedForRow,
  isoString,
  isValidDateString,
  parseStringArray,
  resolveNutritionistRow,
  sendNotification,
  toNumber,
} from '../helpers.js';

const AUTHORIZED_FIELDS = ['profile', 'dietary_profile', 'diet_plans', 'nutrition_logs', 'progress', 'consultations'];
const DEFAULT_AUTHORIZED_FIELDS = [...AUTHORIZED_FIELDS];
const ACCESS_LEVELS = ['Full access', 'Limited access', 'Consent pending'];
const PROGRESS_ORDER: Record<string, number> = { Excellent: 0, 'On Track': 1, 'Needs Attention': 2, 'At Risk': 3 };
const ACTIVITY_LEVELS = ['Sedentary', 'Lightly active', 'Moderately active', 'Very active'];
const DEFAULT_MEAL_TIMINGS = { breakfast: '08:00', lunch: '13:00', dinner: '19:30' };
const MEAL_TIME_PATTERN = /^([01]?\d|2[0-3]):([0-5]\d)$/;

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

function normalizeFilterValue(value: unknown): string {
  const raw = String(value ?? '').trim();
  return !raw || raw.toLowerCase() === 'all' ? '' : raw.toLowerCase();
}

function mapPatientRow(row: Record<string, any>) {
  const fullName = row.full_name ?? '';
  const authorizedFields = parseStringArray(row.authorized_fields);
  const accessLevel = ACCESS_LEVELS.includes(String(row.access_level)) ? String(row.access_level) : 'Full access';
  const canSeeContact = authorizedFields.map((field) => field.toLowerCase().replace(/[\s-]+/g, '_')).includes('profile') && accessLevel !== 'Consent pending';
  const planStatus = row.latest_plan_status || row.plan_status || 'No plan';
  const restrictions = Array.isArray(row.effective_restrictions)
    ? row.effective_restrictions
    : Array.isArray(row.restrictions)
      ? row.restrictions
      : parseStringArray(row.restrictions);
  return {
    id: row.patient_user_id,
    referenceId: row.reference_id,
    name: fullName,
    initials: initialsFor(fullName),
    age: calcAge(row.date_of_birth),
    gender: mapGender(row.gender),
    dietaryPreference: row.dietary_preference || 'Vegetarian',
    nutritionGoal: row.primary_goal || 'Healthy Eating',
    restrictions,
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
         CASE
           WHEN COALESCE(cardinality(np.restrictions), 0) > 0 THEN np.restrictions
           ELSE COALESCE(dpr.restrictions, np.restrictions, ARRAY[]::TEXT[])
         END AS effective_restrictions,
         (SELECT dp.status FROM nutritionist_diet_plans dp
           WHERE dp.patient_id = np.patient_user_id AND dp.nutritionist_id = np.nutritionist_id
           ORDER BY CASE dp.status WHEN 'Active' THEN 0 WHEN 'Draft' THEN 1 ELSE 2 END, dp.updated_at DESC LIMIT 1) AS latest_plan_status
  FROM nutritionist_patients np
  JOIN users u ON u.id = np.patient_user_id
  LEFT JOIN user_profiles up ON up.user_id = u.id
  LEFT JOIN user_preferences pref ON pref.user_id = u.id
  LEFT JOIN dietary_profiles dpr ON dpr.patient_user_id = np.patient_user_id
`;

export async function listPatients(
  userId: string,
  email: string | undefined,
  query: { preference?: string; goal?: string; progress?: string; access?: string; search?: string; sort?: string; page: number; limit: number; offset: number },
) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const rows = await db.many(`${PATIENT_SELECT} WHERE np.nutritionist_id = $1 ORDER BY np.assigned_date DESC, u.full_name ASC`, [nutritionist.id]);
  let mapped = rows.map(mapPatientRow);
  const preference = normalizeFilterValue(query.preference);
  const goal = normalizeFilterValue(query.goal);
  const progress = normalizeFilterValue(query.progress);
  const access = normalizeFilterValue(query.access);
  const search = String(query.search ?? '').trim().toLowerCase();
  if (search) {
    mapped = mapped.filter((patient) =>
      [patient.name, patient.referenceId, patient.nutritionGoal, patient.dietaryPreference].some((value) =>
        String(value ?? '').toLowerCase().includes(search),
      ),
    );
  }
  if (preference) mapped = mapped.filter((patient) => String(patient.dietaryPreference).toLowerCase() === preference);
  if (goal) mapped = mapped.filter((patient) => String(patient.nutritionGoal).toLowerCase() === goal);
  if (progress) mapped = mapped.filter((patient) => String(patient.progressStatus).toLowerCase() === progress);
  if (access) mapped = mapped.filter((patient) => String(patient.accessLevel).toLowerCase() === access);
  const sort = String(query.sort ?? '').trim().toLowerCase();
  if (sort === 'name' || sort === 'name_asc') mapped.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'progress' || sort === 'priority' || sort === 'progressstatus') {
    mapped.sort((a, b) => {
      const order = (PROGRESS_ORDER[a.progressStatus] ?? 99) - (PROGRESS_ORDER[b.progressStatus] ?? 99);
      return order || a.name.localeCompare(b.name);
    });
  } else if (sort === 'goal' || sort === 'nutritiongoal') mapped.sort((a, b) => a.nutritionGoal.localeCompare(b.nutritionGoal) || a.name.localeCompare(b.name));
  else if (sort === 'assigned' || sort === 'assigneddate' || sort === 'newest') {
    mapped.sort((a, b) => String(b.assignedDate).localeCompare(String(a.assignedDate)) || a.name.localeCompare(b.name));
  }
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

function mapDietaryProfile(row: Record<string, any>, patientId: string) {
  const heightCm = toNumber(row.height_cm, 0);
  const weightKg = toNumber(row.weight_kg, 0);
  const rawTimings = row.meal_timings && typeof row.meal_timings === 'object' ? row.meal_timings : {};
  const timings = {
    breakfast: storedMealTime(rawTimings.breakfast, DEFAULT_MEAL_TIMINGS.breakfast),
    lunch: storedMealTime(rawTimings.lunch, DEFAULT_MEAL_TIMINGS.lunch),
    dinner: storedMealTime(rawTimings.dinner, DEFAULT_MEAL_TIMINGS.dinner),
  };
  return {
    patientId,
    heightCm,
    weightKg,
    activityLevel: storedActivityLevel(row.activity_level),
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

function normalizeActivityLevel(value: unknown): string {
  const raw = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const match = ACTIVITY_LEVELS.find((level) => level.toLowerCase() === raw);
  if (!match) throw badRequest(`activityLevel must be one of ${ACTIVITY_LEVELS.join(', ')}.`);
  return match;
}

function normalizeMealTime(value: unknown, label: string): string {
  if (typeof value !== 'string') throw badRequest(`${label} must be a time in HH:MM format.`);
  const match = value.trim().match(MEAL_TIME_PATTERN);
  if (!match) throw badRequest(`${label} must be a time in HH:MM format.`);
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

function storedMealTime(value: unknown, fallback: string): string {
  try {
    return normalizeMealTime(value ?? fallback, 'meal time');
  } catch {
    return fallback;
  }
}

function storedActivityLevel(value: unknown): string {
  try {
    return normalizeActivityLevel(value ?? 'Moderately active');
  } catch {
    return 'Moderately active';
  }
}

function firstBodyValue(body: Record<string, any>, keys: string[]): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined) return body[key];
  }
  return undefined;
}

function sameRestrictions(a: unknown, b: unknown): boolean {
  const canonical = (value: unknown) => {
    const list = parseStringArray(value);
    return JSON.stringify([...new Set(list)].sort());
  };
  return canonical(a) === canonical(b);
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

  const heightRaw = firstBodyValue(body, ['heightCm', 'height_cm', 'height']);
  const weightRaw = firstBodyValue(body, ['weightKg', 'weight_kg', 'weight']);
  const waterRaw = firstBodyValue(body, ['waterIntakeLitres', 'water_intake_litres', 'waterIntake']);
  const activityRaw = firstBodyValue(body, ['activityLevel', 'activity_level']);
  const timingsRaw = firstBodyValue(body, ['mealTimings', 'meal_timings']);
  const restrictionsRaw = firstBodyValue(body, ['restrictions']);

  const heightCm = heightRaw !== undefined ? toNumber(heightRaw, NaN) : toNumber(existing?.height_cm, 0);
  const weightKg = weightRaw !== undefined ? toNumber(weightRaw, NaN) : toNumber(existing?.weight_kg, 0);
  const water = waterRaw !== undefined ? toNumber(waterRaw, NaN) : toNumber(existing?.water_intake_litres, 2.5);
  if (heightRaw !== undefined && (!Number.isFinite(heightCm) || heightCm < 50 || heightCm > 250)) {
    throw badRequest('heightCm must be between 50 and 250 cm.');
  }
  if (weightRaw !== undefined && (!Number.isFinite(weightKg) || weightKg < 2 || weightKg > 500)) {
    throw badRequest('weightKg must be between 2 and 500 kg.');
  }
  if (!Number.isFinite(water) || water < 0 || water > 20) {
    throw badRequest('waterIntakeLitres must be between 0 and 20 litres.');
  }
  const activityLevel = normalizeActivityLevel(activityRaw !== undefined ? activityRaw : existing?.activity_level ?? 'Moderately active');

  const baseTimings = {
    breakfast: storedMealTime(existing?.meal_timings?.breakfast, DEFAULT_MEAL_TIMINGS.breakfast),
    lunch: storedMealTime(existing?.meal_timings?.lunch, DEFAULT_MEAL_TIMINGS.lunch),
    dinner: storedMealTime(existing?.meal_timings?.dinner, DEFAULT_MEAL_TIMINGS.dinner),
  };
  let timings = baseTimings;
  if (timingsRaw !== undefined) {
    if (!timingsRaw || typeof timingsRaw !== 'object' || Array.isArray(timingsRaw)) {
      throw badRequest('mealTimings must be an object with breakfast, lunch and dinner times.');
    }
    const providedTimings = timingsRaw as Record<string, unknown>;
    timings = {
      breakfast: providedTimings.breakfast !== undefined ? normalizeMealTime(providedTimings.breakfast, 'breakfast') : baseTimings.breakfast,
      lunch: providedTimings.lunch !== undefined ? normalizeMealTime(providedTimings.lunch, 'lunch') : baseTimings.lunch,
      dinner: providedTimings.dinner !== undefined ? normalizeMealTime(providedTimings.dinner, 'dinner') : baseTimings.dinner,
    };
  }

  const listValue = (keys: string[], existingValue: unknown) => {
    const raw = firstBodyValue(body, keys);
    return raw !== undefined ? parseStringArray(raw) : (Array.isArray(existingValue) ? existingValue : []);
  };
  const notesRaw = firstBodyValue(body, ['notes']);

  const values = {
    height_cm: heightCm,
    weight_kg: weightKg,
    activity_level: activityLevel,
    allergies: listValue(['allergies'], existing?.allergies),
    intolerances: listValue(['intolerances'], existing?.intolerances),
    dislikes: listValue(['dislikes'], existing?.dislikes),
    restrictions: listValue(['restrictions'], existing?.restrictions),
    preferred_cuisines: listValue(['preferredCuisines', 'preferred_cuisines', 'cuisines'], existing?.preferred_cuisines),
    meal_timings: timings,
    water_intake_litres: water,
    goals: listValue(['goals'], existing?.goals),
    health_conditions: listValue(['healthConditions', 'health_conditions'], existing?.health_conditions),
    clinician_restrictions: listValue(['clinicianRestrictions', 'clinician_restrictions'], existing?.clinician_restrictions),
    notes: notesRaw !== undefined ? String(notesRaw) : (existing?.notes ?? ''),
  };

  const upserted = await db.transaction(async (client) => {
    const result = await client.query(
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
    if (restrictionsRaw !== undefined) {
      await client.query(`UPDATE nutritionist_patients SET restrictions = $3, updated_at = NOW() WHERE nutritionist_id = $1 AND patient_user_id = $2`, [
        nutritionist.id,
        assigned.patient_user_id,
        values.restrictions,
      ]);
    }
    return result.rows[0];
  });

  const previousRestrictions = Array.isArray(existing?.restrictions) ? existing!.restrictions : [];
  if (!sameRestrictions(previousRestrictions, values.restrictions)) {
    await auditEvent(userId, 'NUTRITIONIST', 'DIETARY_RESTRICTIONS_UPDATED', 'dietary_profile', assigned.patient_user_id, 'Nutritionist updated dietary restrictions.', {
      previousRestrictions,
      restrictions: values.restrictions,
    });
  }
  return mapDietaryProfile(upserted, assigned.patient_user_id);
}

const NUTRITION_MEAL_SLOTS = ['breakfast', 'lunch', 'dinner', 'snacks'] as const;
const NUTRITION_MACROS = ['calories', 'protein', 'carbs', 'fat', 'fibre'] as const;
const NUTRITION_MACRO_LIMITS: Record<(typeof NUTRITION_MACROS)[number], [number, number]> = {
  calories: [0, 10000],
  protein: [0, 1000],
  carbs: [0, 2000],
  fat: [0, 1000],
  fibre: [0, 500],
};
const NUTRITION_WATER_MAX = 20;
type NutritionMealSlot = (typeof NUTRITION_MEAL_SLOTS)[number];
type NutritionMacro = (typeof NUTRITION_MACROS)[number];
type NutritionMealIntake = Record<NutritionMacro, number>;
type NutritionMeals = Record<NutritionMealSlot, NutritionMealIntake>;

function emptyMealIntake(): NutritionMealIntake {
  return { calories: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 };
}

function emptyMeals(): NutritionMeals {
  return {
    breakfast: emptyMealIntake(),
    lunch: emptyMealIntake(),
    dinner: emptyMealIntake(),
    snacks: emptyMealIntake(),
  };
}

function normalizeMealIntake(
  value: unknown,
  label: string,
  base: NutritionMealIntake = emptyMealIntake(),
  lenient = false,
): NutritionMealIntake {
  const isObject = value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!lenient && value !== undefined && !isObject) throw badRequest(`${label} must be an object.`);
  const source = isObject ? (value as Record<string, unknown>) : {};
  if (!lenient) {
    const unknown = Object.keys(source).filter((key) => !NUTRITION_MACROS.includes(key as NutritionMacro));
    if (unknown.length) throw badRequest(`${label} contains unsupported fields: ${unknown.join(', ')}.`);
  }
  const result: NutritionMealIntake = { ...base };
  for (const field of NUTRITION_MACROS) {
    if (!Object.prototype.hasOwnProperty.call(source, field) || source[field] === undefined) continue;
    const raw = source[field];
    const [min, max] = NUTRITION_MACRO_LIMITS[field];
    if (!lenient && (raw === null || (typeof raw === 'string' && raw.trim() === ''))) {
      throw badRequest(`${label}.${field} must be between ${min} and ${max}.`);
    }
    const num = Number(raw);
    if (!Number.isFinite(num) || num < min || num > max) {
      if (lenient) {
        result[field] = toNumber(raw, base[field]);
        continue;
      }
      throw badRequest(`${label}.${field} must be between ${min} and ${max}.`);
    }
    result[field] = num;
  }
  return result;
}

function normalizeMeals(value: unknown, options: { base?: NutritionMeals; lenient?: boolean } = {}): NutritionMeals {
  const base = options.base ?? emptyMeals();
  const lenient = Boolean(options.lenient);
  const isObject = value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!lenient && value !== undefined && !isObject) throw badRequest('meals must be an object.');
  const source = isObject ? (value as Record<string, unknown>) : {};
  if (!lenient) {
    const unknown = Object.keys(source).filter((key) => !NUTRITION_MEAL_SLOTS.includes(key as NutritionMealSlot));
    if (unknown.length) throw badRequest(`meals contains unsupported meal slots: ${unknown.join(', ')}.`);
  }
  const result = emptyMeals();
  for (const slot of NUTRITION_MEAL_SLOTS) {
    const provided = Object.prototype.hasOwnProperty.call(source, slot) && source[slot] !== undefined;
    if (!provided) {
      result[slot] = { ...base[slot] };
      continue;
    }
    result[slot] = normalizeMealIntake(source[slot], `meals.${slot}`, base[slot], lenient);
  }
  return result;
}

function normalizeWaterLitres(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  if (value === null || (typeof value === 'string' && value.trim() === '')) {
    throw badRequest(`waterLitres must be between 0 and ${NUTRITION_WATER_MAX} litres.`);
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > NUTRITION_WATER_MAX) {
    throw badRequest(`waterLitres must be between 0 and ${NUTRITION_WATER_MAX} litres.`);
  }
  return num;
}

function normalizeNutritionLogDate(value: unknown, fallback: string): string {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !isValidDateString(value.trim())) {
    throw badRequest('date must be a valid YYYY-MM-DD date.');
  }
  return value.trim();
}

function normalizeAuthorizedField(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function canListNutritionLog(row: Record<string, any>): boolean {
  return isFieldAuthorizedForRow(row, 'nutrition_logs');
}

function mapNutritionLog(row: Record<string, any>) {
  return {
    id: row.id,
    patientId: row.patient_id,
    date: dateOnly(row.log_date),
    meals: normalizeMeals(row.meals, { lenient: true }),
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
  if (query.from !== undefined && !isValidDateString(query.from)) {
    throw badRequest('from must be a valid YYYY-MM-DD date.');
  }
  if (query.to !== undefined && !isValidDateString(query.to)) {
    throw badRequest('to must be a valid YYYY-MM-DD date.');
  }
  if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
    throw badRequest('from must be on or before to.');
  }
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
    `SELECT nl.*, np.access_level, np.authorized_fields FROM nutrition_logs nl
     JOIN nutritionist_patients np ON np.patient_user_id = nl.patient_id
     WHERE ${conditions.join(' AND ')} ORDER BY nl.log_date DESC, nl.created_at DESC, nl.id DESC`,
    params,
  );
  const visible = query.patientId ? rows : rows.filter(canListNutritionLog);
  return visible.map(mapNutritionLog);
}

export async function upsertNutritionLog(userId: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const patientId = assertUuid(body.patientId, 'patientId');
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'nutrition_logs');
  const meals = normalizeMeals(body.meals);
  const waterLitres = normalizeWaterLitres(body.waterLitres, 0);
  const logDate = normalizeNutritionLogDate(body.date, new Date().toISOString().slice(0, 10));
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
  await getAssignedPatient(nutritionist.id, existing.patient_id, 'nutrition_logs');
  if (body.patientId !== undefined) {
    const requestedPatientId = typeof body.patientId === 'string' ? body.patientId.trim() : '';
    if (!isUuid(requestedPatientId) || requestedPatientId.toLowerCase() !== String(existing.patient_id).toLowerCase()) {
      throw badRequest('patientId cannot be changed.');
    }
  }
  const existingMeals = normalizeMeals(existing.meals, { lenient: true });
  const meals = body.meals !== undefined ? normalizeMeals(body.meals, { base: existingMeals }) : existingMeals;
  const waterLitres = normalizeWaterLitres(body.waterLitres, toNumber(existing.water_litres, 0));
  const vitamins = body.vitamins !== undefined ? parseStringArray(body.vitamins) : existing.vitamins;
  const minerals = body.minerals !== undefined ? parseStringArray(body.minerals) : existing.minerals;
  const existingDate = dateOnly(existing.log_date);
  const logDate = normalizeNutritionLogDate(body.date, existingDate);
  if (logDate !== existingDate) {
    const duplicate = await db.one(
      `SELECT id FROM nutrition_logs WHERE patient_id = $1 AND log_date = $2 AND id <> $3`,
      [existing.patient_id, logDate, id],
    );
    if (duplicate) throw conflict('A nutrition log already exists for this patient and date.');
  }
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

const PROGRESS_STATUSES = ['Excellent', 'On Track', 'Needs Attention', 'At Risk'] as const;

function progressStatusFromMetrics(adherence: number, goalCompletion: number): (typeof PROGRESS_STATUSES)[number] {
  if (adherence >= 85 && goalCompletion >= 80) return 'Excellent';
  if (adherence >= 70 && goalCompletion >= 60) return 'On Track';
  if (adherence >= 50 || goalCompletion >= 40) return 'Needs Attention';
  return 'At Risk';
}

function normalizeProgressStatusFilter(value: unknown): string {
  const raw = normalizeFilterValue(value);
  if (!raw) return '';
  const match = PROGRESS_STATUSES.find((status) => status.toLowerCase() === raw);
  if (!match) throw badRequest(`status must be one of ${PROGRESS_STATUSES.join(', ')}.`);
  return match;
}

function progressNumberValue(
  body: Record<string, any>,
  keys: string[],
  label: string,
  min: number,
  max: number,
  fallback: number,
): number {
  const raw = firstBodyValue(body, keys);
  if (raw === undefined) return fallback;
  if (raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    throw badRequest(`${label} must be between ${min} and ${max}.`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw badRequest(`${label} must be between ${min} and ${max}.`);
  }
  return value;
}

function progressDateValue(body: Record<string, any>): string {
  const raw = firstBodyValue(body, ['date', 'recordDate', 'record_date']);
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return new Date().toISOString().slice(0, 10);
  }
  if (typeof raw !== 'string' || !isValidDateString(raw.trim())) {
    throw badRequest('date must be a valid YYYY-MM-DD date.');
  }
  return raw.trim();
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
  const status = normalizeProgressStatusFilter(query.status);
  if (status) {
    params.push(status);
    conditions.push(`LOWER(np.progress_status) = LOWER($${params.length})`);
  }
  const goal = normalizeFilterValue(query.goal);
  if (goal) {
    params.push(goal);
    conditions.push(`LOWER(np.primary_goal) = LOWER($${params.length})`);
  }
  let order = 'pr.record_date DESC, pr.created_at DESC';
  const sort = String(query.sort ?? '').trim().toLowerCase();
  if (!sort || ['date', 'date_desc', 'newest', 'recent', 'latest', 'created', 'created_at'].includes(sort)) {
    order = 'pr.record_date DESC, pr.created_at DESC';
  } else if (['date_asc', 'oldest'].includes(sort)) {
    order = 'pr.record_date ASC, pr.created_at ASC';
  } else if (['adherence', 'adherence_desc', 'highest_adherence'].includes(sort)) {
    order = 'pr.adherence DESC, pr.record_date DESC';
  } else if (['adherence_asc', 'lowest_adherence'].includes(sort)) {
    order = 'pr.adherence ASC, pr.record_date DESC';
  } else if (['weight', 'weight_asc', 'lowest_weight'].includes(sort)) {
    order = 'pr.weight_kg ASC, pr.record_date DESC';
  } else if (['weight_desc', 'highest_weight'].includes(sort)) {
    order = 'pr.weight_kg DESC, pr.record_date DESC';
  } else if (['name', 'name_asc', 'patient', 'patient_name', 'patientname'].includes(sort)) {
    order = 'u.full_name ASC, pr.record_date DESC';
  } else if (sort === 'name_desc') {
    order = 'u.full_name DESC, pr.record_date DESC';
  } else {
    throw badRequest('sort must be one of date, adherence, weight or name.');
  }
  const rows = await db.many(
    `SELECT pr.*, np.access_level, np.authorized_fields FROM progress_records pr
     JOIN nutritionist_patients np ON np.patient_user_id = pr.patient_id
     JOIN users u ON u.id = pr.patient_id
     WHERE ${conditions.join(' AND ')} ORDER BY ${order}`,
    params,
  );
  const visible = query.patientId ? rows : rows.filter((row) => isFieldAuthorizedForRow(row, 'progress'));
  return visible.map(mapProgressRecord);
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
    message: `${patientName || 'A patient'} has a recorded progress status of ${status} with ${adherence}% adherence.`,
    link: '/nutritionist/patients',
    priority: status === 'At Risk' ? 'HIGH' : 'NORMAL',
  });
  await sendNotification('USER', patientId, {
    type: 'PROGRESS_REMINDER',
    category: 'Progress',
    title: 'Nutrition progress update',
    message: `Your recent progress has been marked as ${status}. Keep following your plan and stay hydrated.`,
    link: '/user/nutrition',
  });
}

export async function createProgressRecord(userId: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const patientId = assertUuid(firstBodyValue(body, ['patientId', 'patient_id', 'patient']), 'patientId');
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'progress');
  const weightKg = progressNumberValue(body, ['weightKg', 'weight_kg', 'weight'], 'weightKg', 2, 500, 0);
  const calories = progressNumberValue(body, ['calories'], 'calories', 0, 10000, 0);
  const targetCalories = progressNumberValue(body, ['targetCalories', 'target_calories'], 'targetCalories', 0, 10000, 0);
  const adherence = progressNumberValue(body, ['adherence'], 'adherence', 0, 100, 0);
  const waterLitres = progressNumberValue(body, ['waterLitres', 'water_litres', 'water'], 'waterLitres', 0, 20, 0);
  const goalCompletion = progressNumberValue(body, ['goalCompletion', 'goal_completion'], 'goalCompletion', 0, 100, 0);
  const profile = await db.one(`SELECT height_cm FROM dietary_profiles WHERE patient_user_id = $1`, [assigned.patient_user_id]);
  const heightCm = toNumber(profile?.height_cm, 0);
  const bmi =
    heightCm > 0 && weightKg > 0
      ? computeBmi(heightCm, weightKg)
      : progressNumberValue(body, ['bmi', 'BMI'], 'bmi', 5, 100, 0);
  const recordDate = progressDateValue(body);
  const noteRaw = firstBodyValue(body, ['note', 'notes']);
  const note = noteRaw !== undefined && noteRaw !== null ? String(noteRaw).trim() || null : null;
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
  await getAssignedPatient(nutritionist.id, latest.patient_id, 'progress');
  const noteRaw = firstBodyValue(body, ['note', 'notes', 'text']);
  const note = typeof noteRaw === 'string' ? noteRaw.trim() : '';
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

const CONSULTATION_TYPES = ['Video', 'In-person', 'Phone', 'Chat'] as const;
type ConsultationType = (typeof CONSULTATION_TYPES)[number];

function normalizeConsultationType(value: unknown): ConsultationType {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw || raw === 'video') return 'Video';
  if (raw === 'in-person' || raw === 'in person' || raw === 'inperson' || raw === 'in_person') return 'In-person';
  if (raw === 'phone' || raw === 'audio' || raw === 'telephone') return 'Phone';
  if (raw === 'chat' || raw === 'message' || raw === 'text') return 'Chat';
  throw badRequest(`type must be one of ${CONSULTATION_TYPES.join(', ')}.`);
}

function normalizeConsultationTypeFilter(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw || raw.toLowerCase() === 'all') return '';
  return normalizeConsultationType(raw);
}

function normalizeConsultationDate(value: unknown): Date {
  if (value === undefined || value === null) return new Date();
  if (typeof value !== 'string') throw badRequest('date must be a valid date.');
  const raw = value.trim();
  if (!raw) return new Date();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    if (!isValidDateString(raw)) throw badRequest('date must be a valid date.');
    return new Date(`${raw}T00:00:00.000Z`);
  }
  const datePart = raw.match(/^(\d{4}-\d{2}-\d{2})[T ]/);
  if (datePart && !isValidDateString(datePart[1])) throw badRequest('date must be a valid date.');
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) throw badRequest('date must be a valid date.');
  return parsed;
}

function normalizeFollowUpDate(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw badRequest('followUpDate must be a valid YYYY-MM-DD date.');
  const raw = value.trim();
  if (!raw) return null;
  if (!isValidDateString(raw)) throw badRequest('followUpDate must be a valid YYYY-MM-DD date.');
  return raw;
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

const CONSULTATION_SELECT = `SELECT nc.*, u.full_name AS patient_name, np.access_level, np.authorized_fields
  FROM nutritionist_consultations nc
  JOIN users u ON u.id = nc.patient_id
  LEFT JOIN nutritionist_patients np ON np.nutritionist_id = nc.nutritionist_id AND np.patient_user_id = nc.patient_id`;

export async function listConsultations(userId: string, email: string | undefined, query: { filter?: string; type?: string; patientId?: string }) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const params: unknown[] = [nutritionist.id];
  const conditions: string[] = ['nc.nutritionist_id = $1'];
  const type = normalizeConsultationTypeFilter(query.type);
  if (type) {
    params.push(type);
    conditions.push(`nc.type = $${params.length}`);
  }
  if (query.patientId) {
    const assigned = await getAssignedPatient(nutritionist.id, query.patientId, 'consultations');
    params.push(assigned.patient_user_id);
    conditions.push(`nc.patient_id = $${params.length}`);
  }
  const filterRaw = String(query.filter ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (!filterRaw || filterRaw === 'all') {
    // No timeline filter.
  } else if (filterRaw === 'upcoming') {
    conditions.push('(nc.consultation_date::date >= CURRENT_DATE OR nc.follow_up_date >= CURRENT_DATE)');
  } else if (filterRaw === 'past') {
    conditions.push('(nc.consultation_date::date < CURRENT_DATE AND (nc.follow_up_date IS NULL OR nc.follow_up_date < CURRENT_DATE))');
  } else if (['follow-up', 'followup', 'follow-ups', 'followups'].includes(filterRaw)) {
    conditions.push('nc.follow_up_date IS NOT NULL');
  } else {
    throw badRequest('filter must be one of All, Upcoming, Past or Follow-ups.');
  }
  const rows = await db.many(`${CONSULTATION_SELECT} WHERE ${conditions.join(' AND ')} ORDER BY nc.consultation_date DESC`, params);
  const visible = query.patientId ? rows : rows.filter((row) => isFieldAuthorizedForRow(row, 'consultations'));
  return visible.map(mapConsultation);
}

export async function createConsultation(userId: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const patientId = assertUuid(firstBodyValue(body, ['patientId', 'patient_id', 'patient']), 'patientId');
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'consultations');
  const typeRaw = firstBodyValue(body, ['type', 'consultationType']);
  const type = normalizeConsultationType(typeRaw === undefined ? 'Video' : typeRaw);
  const goals = parseStringArray(firstBodyValue(body, ['goals', 'goal']));
  const summaryRaw = firstBodyValue(body, ['summary']);
  const summary = summaryRaw !== undefined && summaryRaw !== null ? String(summaryRaw).trim() : '';
  const recommendedPlanRaw = firstBodyValue(body, ['recommendedPlan', 'recommended_plan', 'plan']);
  const recommendedPlan = recommendedPlanRaw !== undefined && recommendedPlanRaw !== null ? String(recommendedPlanRaw).trim() : '';
  const notesRaw = firstBodyValue(body, ['notes', 'note']);
  const notes = notesRaw !== undefined && notesRaw !== null ? String(notesRaw) : '';
  const followUpDate = normalizeFollowUpDate(firstBodyValue(body, ['followUpDate', 'follow_up_date', 'followUp']));
  const timestamp = normalizeConsultationDate(firstBodyValue(body, ['date', 'consultationDate', 'consultation_date']));
  const row = await db.transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO nutritionist_consultations
         (nutritionist_id, patient_id, consultation_date, type, goals, summary, recommended_plan, follow_up_date, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [nutritionist.id, assigned.patient_user_id, timestamp, type, goals, summary, recommendedPlan, followUpDate, notes],
    );
    let nextConsultationAt: Date | null = null;
    if (followUpDate) {
      nextConsultationAt = new Date(`${followUpDate}T00:00:00.000Z`);
    } else if (timestamp.toISOString().slice(0, 10) >= new Date().toISOString().slice(0, 10)) {
      nextConsultationAt = timestamp;
    }
    if (nextConsultationAt) {
      await client.query(
        `UPDATE nutritionist_patients SET next_consultation_at = $3, updated_at = NOW() WHERE nutritionist_id = $1 AND patient_user_id = $2`,
        [nutritionist.id, assigned.patient_user_id, nextConsultationAt],
      );
    }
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
  const noteRaw = firstBodyValue(body, ['notes', 'note', 'text']);
  const note = typeof noteRaw === 'string' ? noteRaw.trim() : '';
  if (!note) throw badRequest('Note text is required.');
  const existing = await db.one(`SELECT * FROM nutritionist_consultations WHERE id = $1 AND nutritionist_id = $2`, [id, nutritionist.id]);
  if (!existing) throw notFound('Consultation not found.');
  await getAssignedPatient(nutritionist.id, existing.patient_id, 'consultations');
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

function normalizeAssignedFieldName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const field = value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return AUTHORIZED_FIELDS.includes(field) ? field : null;
}

function resolveAssignPatientId(body: Record<string, any>): string {
  const patientUserId = body?.patientUserId;
  const patientId = body?.patientId;
  if (patientUserId !== undefined && patientId !== undefined && String(patientUserId).trim() !== String(patientId).trim()) {
    throw badRequest('patientId must match patientUserId.');
  }
  const raw = patientUserId !== undefined ? patientUserId : patientId;
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    throw badRequest('patientUserId is required.');
  }
  if (typeof raw !== 'string') throw badRequest('Invalid patientUserId.');
  return assertUuid(raw.trim(), 'patientUserId');
}

function normalizeAssignAccessLevel(value: unknown): string {
  if (value === undefined) return 'Full access';
  if (typeof value !== 'string') throw badRequest('accessLevel must be a string.');
  const accessLevel = value.trim();
  if (!ACCESS_LEVELS.includes(accessLevel)) {
    throw badRequest(`accessLevel must be one of: ${ACCESS_LEVELS.join(', ')}.`);
  }
  return accessLevel;
}

function normalizeAssignAuthorizedFields(value: unknown): string[] {
  if (value === undefined) return [...DEFAULT_AUTHORIZED_FIELDS];
  const items: unknown[] = [];
  let fromString = false;
  if (Array.isArray(value)) {
    items.push(...value);
  } else if (typeof value === 'string') {
    fromString = true;
    items.push(...value.split(','));
  } else {
    throw badRequest('authorizedFields must be an array of allowed values.');
  }
  const fields: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') throw badRequest('authorizedFields must contain only strings.');
    const raw = item.trim();
    if (!raw) {
      if (fromString) continue;
      throw badRequest('authorizedFields cannot contain empty values.');
    }
    const field = normalizeAssignedFieldName(raw);
    if (!field) throw badRequest(`authorizedFields contains an unsupported field: ${raw}.`);
    if (!fields.includes(field)) fields.push(field);
  }
  return fields;
}

function normalizeOptionalAssignStringList(value: unknown, label: string): string[] | undefined {
  if (value === undefined) return undefined;
  const items: unknown[] | null = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : null;
  if (!items) throw badRequest(`${label} must be an array of strings.`);
  const result: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') throw badRequest(`${label} must contain only strings.`);
    const trimmed = item.trim();
    if (trimmed) result.push(trimmed);
  }
  return result;
}

function normalizeAssignPrimaryGoal(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw badRequest('primaryGoal must be a string.');
  const goal = value.trim();
  if (!goal) throw badRequest('primaryGoal cannot be empty.');
  if (goal.length > 100) throw badRequest('primaryGoal is too long.');
  return goal;
}

function normalizeAssignNextConsultation(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw badRequest('nextConsultation must be a valid ISO date.');
  const raw = value.trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw) || Number.isNaN(parsed.getTime())) {
    throw badRequest('nextConsultation must be a valid ISO date.');
  }
  return parsed;
}

function normalizeAssignNotes(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw badRequest('notes must be a string.');
  const notes = value.trim();
  if (notes.length > 5000) throw badRequest('notes is too long.');
  return notes ? notes : null;
}

function normalizeAssignActorId(value: unknown): string {
  if (value === undefined || value === null) return 'system';
  if (typeof value !== 'string' || !value.trim()) throw badRequest('actorId must be a non-empty string.');
  const actorId = value.trim();
  if (actorId.length > 64) throw badRequest('actorId is too long.');
  return actorId;
}

async function findAssignableNutritionist(client: any, body: Record<string, any>) {
  let nutritionist: Record<string, any> | null = null;
  if (typeof body?.nutritionistId === 'string' && body.nutritionistId.trim()) {
    const nutritionistId = assertUuid(body.nutritionistId.trim(), 'nutritionistId');
    const result = await client.query(
      `SELECT * FROM nutritionist_profiles WHERE id = $1 OR user_id = $1 LIMIT 1`,
      [nutritionistId],
    );
    nutritionist = result.rows[0] ?? null;
  } else if (body?.nutritionistEmail !== undefined) {
    if (typeof body.nutritionistEmail !== 'string' || !body.nutritionistEmail.trim()) {
      throw badRequest('nutritionistEmail must be a valid email address.');
    }
    const result = await client.query(
      `SELECT * FROM nutritionist_profiles WHERE lower(email) = lower($1) LIMIT 1`,
      [body.nutritionistEmail.trim()],
    );
    nutritionist = result.rows[0] ?? null;
  } else {
    throw badRequest('nutritionistId is required.');
  }
  if (!nutritionist) throw notFound('Nutritionist not found.');
  if (!nutritionist.user_id || !isUuid(String(nutritionist.user_id))) {
    throw forbidden('Nutritionist profile is not linked to an active nutritionist account.');
  }
  const accountResult = await client.query(
    `SELECT u.id, u.is_active, r.name AS role_name
       FROM users u LEFT JOIN roles r ON r.id = u.role_id
      WHERE u.id = $1`,
    [nutritionist.user_id],
  );
  const account = accountResult.rows[0];
  if (!account || !account.is_active) throw forbidden('Nutritionist account is not active.');
  if (String(account.role_name ?? '').trim().toLowerCase() !== 'nutritionist') {
    throw forbidden('Nutritionist account does not have the Nutritionist role.');
  }
  if (String(nutritionist.verification_status ?? '').toUpperCase() !== 'APPROVED') {
    throw forbidden('Nutritionist is not approved for patient assignments.');
  }
  return nutritionist;
}

async function findAssignablePatient(client: any, patientId: string) {
  const result = await client.query(
    `SELECT u.id, u.full_name, u.email, u.is_active, r.name AS role_name
       FROM users u LEFT JOIN roles r ON r.id = u.role_id
      WHERE u.id = $1`,
    [patientId],
  );
  const patient = result.rows[0];
  if (!patient) throw notFound('Patient user not found.');
  if (String(patient.role_name ?? '').trim().toLowerCase() !== 'user') {
    throw badRequest('patientUserId must reference a user account.');
  }
  if (!patient.is_active) throw forbidden('Patient account is not active.');
  return patient;
}

export async function assignPatientInternal(body: Record<string, any>) {
  const payload = body ?? {};
  const patientId = resolveAssignPatientId(payload);
  const accessLevel = normalizeAssignAccessLevel(payload.accessLevel);
  const authorizedFields = normalizeAssignAuthorizedFields(payload.authorizedFields);
  const restrictions = normalizeOptionalAssignStringList(payload.restrictions, 'restrictions');
  const primaryGoal = normalizeAssignPrimaryGoal(payload.primaryGoal);
  const nextConsultationAt = normalizeAssignNextConsultation(payload.nextConsultation);
  const notes = normalizeAssignNotes(payload.notes);
  const actorId = normalizeAssignActorId(payload.actorId);

  const assignment = await db.transaction(async (client) => {
    const nutritionist = await findAssignableNutritionist(client, payload);
    const patient = await findAssignablePatient(client, patientId);
    const existingResult = await client.query(
      `SELECT * FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2 FOR UPDATE`,
      [nutritionist.id, patientId],
    );
    const existing = existingResult.rows[0];
    let row: Record<string, any>;
    let created = false;

    if (existing) {
      const updated = await client.query(
        `UPDATE nutritionist_patients
            SET access_level = $2,
                authorized_fields = $3,
                primary_goal = $4,
                restrictions = $5,
                next_consultation_at = $6,
                notes = $7,
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [
          existing.id,
          accessLevel,
          authorizedFields,
          primaryGoal ?? existing.primary_goal,
          restrictions ?? existing.restrictions,
          nextConsultationAt !== undefined ? nextConsultationAt : existing.next_consultation_at,
          notes !== undefined ? notes : existing.notes,
        ],
      );
      row = updated.rows[0];
    } else {
      const inserted = await client.query(
        `INSERT INTO nutritionist_patients
           (nutritionist_id, patient_user_id, access_level, authorized_fields,
            plan_status, progress_status, primary_goal, restrictions,
            next_consultation_at, notes, assigned_date)
         VALUES ($1, $2, $3, $4, 'No plan', 'On Track', $5, $6, $7, $8, CURRENT_DATE)
         RETURNING *`,
        [
          nutritionist.id,
          patientId,
          accessLevel,
          authorizedFields,
          primaryGoal ?? 'Healthy Eating',
          restrictions ?? [],
          nextConsultationAt ?? null,
          notes ?? null,
        ],
      );
      row = inserted.rows[0];
      created = true;
    }
    if (!row) throw conflict('Unable to save patient assignment.');
    return { row, created, nutritionist, patient };
  });

  const { row, created, nutritionist, patient } = assignment;
  await sendNotification('NUTRITIONIST', getNutritionistRecipientId(nutritionist), {
    type: 'PATIENT_ASSIGNMENT',
    category: 'Assignment',
    title: 'New patient assigned',
    message: `${patient.full_name || 'A patient'} has been assigned to you.`,
    link: '/nutritionist/patients',
  });
  await auditEvent(
    actorId,
    'SYSTEM',
    'NUTRITIONIST_PATIENT_ASSIGNED',
    'nutritionist_patient',
    row.id,
    created ? 'Patient assigned to nutritionist.' : 'Patient assignment updated for nutritionist.',
    {
      created,
      patientUserId: patientId,
      nutritionistId: nutritionist.id,
      accessLevel: row.access_level,
      authorizedFields: row.authorized_fields,
    },
  );
  return {
    id: row.id,
    patientId,
    patientUserId: patientId,
    nutritionistId: nutritionist.id,
    nutritionistUserId: nutritionist.user_id ? String(nutritionist.user_id) : undefined,
    referenceId: row.reference_id,
    assignedDate: dateOnly(row.assigned_date),
    accessLevel: row.access_level,
    authorizedFields: row.authorized_fields,
    planStatus: row.plan_status,
    progressStatus: row.progress_status,
    created,
  };
}
