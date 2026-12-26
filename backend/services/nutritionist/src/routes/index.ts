import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import {
  asyncHandler,
  badRequest,
  forbidden,
  getAuth,
  parseOrThrow,
  parsePagination,
  parsePaginationMeta,
  requireAuth,
  requireInternal,
  requirePermission,
  requireRole,
  sendCreated,
  sendNoContent,
  sendOk,
  sendRaw,
} from '@nutrivedha/shared';
import * as profileService from '../services/profile.service.js';
import * as patientService from '../services/patient.service.js';
import * as planService from '../services/plan.service.js';
import * as catalogService from '../services/catalog.service.js';
import * as adminService from '../services/admin.service.js';
import * as notificationService from '../services/notification.service.js';
import { config } from '../config/env.js';
import { resolveNutritionistRow } from '../helpers.js';

const ALLOWED_DOCUMENT_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.nutritionistDocMaxBytes, files: 1, fields: 20, fieldSize: 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_DOCUMENT_MIME.has(String(file.mimetype ?? '').toLowerCase())) {
      cb(badRequest('Unsupported file type. Allowed: PDF, JPEG, PNG.'));
      return;
    }
    cb(null, true);
  },
});

function handleDocumentUpload(req: Request, res: Response, next: NextFunction): void {
  docUpload.single('file')(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        next(badRequest(`Document exceeds allowed size of ${config.nutritionistDocMaxMb}MB.`));
        return;
      }
      next(badRequest(error.message));
      return;
    }
    next(error);
  });
}

const stringList = z.union([
  z.array(z.string().trim().min(1).max(200)).max(100),
  z.string().trim().max(4000),
]);
const numeric = z.coerce.number().finite();
const boundedNumber = (min: number, max: number) =>
  z.preprocess(
    (value) => {
      if (typeof value === 'number') return value;
      if (typeof value === 'string' && value.trim() !== '') return Number(value);
      return value;
    },
    z.number().finite().min(min).max(max),
  );
const experienceYearsSchema = z.preprocess(
  (value) => {
    if (typeof value === 'string' && value.trim() !== '') return Number(value);
    return value;
  },
  z.number().int().min(0).max(80),
);
const safeUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine(
    (value) =>
      value === '' ||
      /^(https?:\/\/|\/)/i.test(value) ||
      /^[A-Za-z][A-Za-z0-9 .&'-]{0,3}$/.test(value),
    'Must be a valid URL.',
  );
const availabilitySchema = z.union([z.string().trim().max(2000), z.record(z.string(), z.unknown())]);
const mobileSchema = z
  .string()
  .trim()
  .max(30)
  .refine((value) => value === '' || /^\+?[0-9][0-9\s().-]{5,24}$/.test(value), 'Invalid mobile number.');

const notificationPreferencesSchema = z.object({
  newAssignments: z.boolean().optional(),
  consultations: z.boolean().optional(),
  planReviews: z.boolean().optional(),
  progressUpdates: z.boolean().optional(),
  announcements: z.boolean().optional(),
});
const settingsNotificationPreferencesSchema = notificationPreferencesSchema.strict();

const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(200).optional(),
  email: z.string().trim().email().max(255).optional(),
  mobile: mobileSchema.optional(),
  avatar: safeUrlSchema.nullable().optional(),
  avatarUrl: safeUrlSchema.nullable().optional(),
  photoUrl: safeUrlSchema.nullable().optional(),
  specialization: z.string().trim().min(2).max(200).optional(),
  qualifications: z.string().trim().min(2).max(255).optional(),
  certifications: stringList.optional(),
  registrationNumber: z.string().trim().min(3).max(100).optional(),
  experienceYears: experienceYearsSchema.optional(),
  clinic: z.string().trim().max(255).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  languages: stringList.optional(),
  bio: z.string().trim().max(4000).optional(),
  availability: availabilitySchema.optional(),
  notificationPreferences: notificationPreferencesSchema.optional(),
});

const verificationDocumentSchema = z.object({
  name: z.string().trim().max(255).optional(),
  label: z.string().trim().max(255).optional(),
  type: z.string().trim().max(100).optional(),
  fileType: z.string().trim().max(100).optional(),
  mimeType: z.string().trim().max(100).optional(),
  fileName: z.string().trim().max(255).optional(),
  file_name: z.string().trim().max(255).optional(),
  fileUrl: safeUrlSchema.nullable().optional(),
  file_url: safeUrlSchema.nullable().optional(),
  fileSize: numeric.min(0).optional(),
});

const verificationSchema = profileSchema.extend({
  documents: z
    .array(
      z.union([
        z.string().trim().min(1).max(500),
        verificationDocumentSchema,
      ]),
    )
    .max(50)
    .optional(),
  note: z.string().trim().max(1000).optional(),
});

const documentUploadSchema = z.object({
  name: z.string().trim().max(255).optional(),
  label: z.string().trim().max(255).optional(),
  type: z.string().trim().max(100).optional(),
  documentType: z.string().trim().max(100).optional(),
  fileName: z.string().trim().max(255).optional(),
  file_name: z.string().trim().max(255).optional(),
  fileUrl: safeUrlSchema.nullable().optional(),
  file_url: safeUrlSchema.nullable().optional(),
});

const settingsSchema = z.object({
  availability: z.string().trim().max(2000).optional(),
  notificationPreferences: settingsNotificationPreferencesSchema.optional(),
});

const mealClockSchema = z
  .string()
  .trim()
  .regex(/^([01]?\d|2[0-3]):[0-5]\d$/, 'Meal timing must be a valid 24-hour HH:MM time.');

const PARTIAL_TIMINGS = z.object({
  breakfast: mealClockSchema.optional(),
  midMorning: mealClockSchema.optional(),
  lunch: mealClockSchema.optional(),
  eveningSnack: mealClockSchema.optional(),
  dinner: mealClockSchema.optional(),
  snacks: mealClockSchema.optional(),
});

const dietaryProfileSchema = z.object({
  heightCm: numeric.min(50).max(250).optional(),
  height: numeric.min(50).max(250).optional(),
  height_cm: numeric.min(50).max(250).optional(),
  weightKg: numeric.min(2).max(500).optional(),
  weight: numeric.min(2).max(500).optional(),
  weight_kg: numeric.min(2).max(500).optional(),
  waterIntakeLitres: numeric.min(0).max(20).optional(),
  waterIntake: numeric.min(0).max(20).optional(),
  activityLevel: z.string().trim().max(40).optional(),
  activity_level: z.string().trim().max(40).optional(),
  allergies: stringList.optional(),
  intolerances: stringList.optional(),
  dislikes: stringList.optional(),
  restrictions: stringList.optional(),
  preferredCuisines: stringList.optional(),
  preferred_cuisines: stringList.optional(),
  cuisines: stringList.optional(),
  mealTimings: z
    .object({
      breakfast: mealClockSchema.optional(),
      lunch: mealClockSchema.optional(),
      dinner: mealClockSchema.optional(),
    })
    .optional(),
  meal_timings: z
    .object({
      breakfast: mealClockSchema.optional(),
      lunch: mealClockSchema.optional(),
      dinner: mealClockSchema.optional(),
    })
    .optional(),
  goals: stringList.optional(),
  healthConditions: stringList.optional(),
  health_conditions: stringList.optional(),
  clinicianRestrictions: stringList.optional(),
  clinician_restrictions: stringList.optional(),
  notes: z.string().max(5000).optional(),
});

const mealItemSchema = z.object({
  id: z.string().max(80).optional(),
  foodName: z.string().max(200).optional(),
  food_name: z.string().max(200).optional(),
  name: z.string().max(200).optional(),
  quantity: z.string().max(60).optional(),
  servingSize: z.string().max(60).optional(),
  serving_size: z.string().max(60).optional(),
  calories: numeric.min(0).max(10000).optional(),
  protein: numeric.min(0).max(1000).optional(),
  carbs: numeric.min(0).max(2000).optional(),
  fat: numeric.min(0).max(1000).optional(),
  fibre: numeric.min(0).max(500).optional(),
  vitamins: z.string().max(500).optional(),
  minerals: z.string().max(500).optional(),
  instructions: z.string().max(1000).optional(),
  notes: z.string().max(1000).optional(),
});

const mealsMapSchema = z.object({
  breakfast: z.array(mealItemSchema).max(50).optional(),
  midMorning: z.array(mealItemSchema).max(50).optional(),
  lunch: z.array(mealItemSchema).max(50).optional(),
  eveningSnack: z.array(mealItemSchema).max(50).optional(),
  dinner: z.array(mealItemSchema).max(50).optional(),
  additional: z.array(mealItemSchema).max(50).optional(),
});

const targetsSchema = z.object({
  calories: numeric.min(0).max(10000).optional(),
  protein: numeric.min(0).max(500).optional(),
  carbs: numeric.min(0).max(1000).optional(),
  fat: numeric.min(0).max(300).optional(),
  fibre: numeric.min(0).max(150).optional(),
  waterLitres: numeric.min(0).max(10).optional(),
});

const dietPlanSchema = z.object({
  patientId: z.string().min(1).max(64),
  goal: z.string().max(100).optional(),
  status: z.string().max(20).optional(),
  preferences: stringList.optional(),
  targets: targetsSchema.optional(),
  dailyTargets: targetsSchema.optional(),
  mealTimings: PARTIAL_TIMINGS.optional(),
  meals: mealsMapSchema.optional(),
  notes: z.string().max(5000).optional(),
});
const dietPlanUpdateSchema = dietPlanSchema.partial();
const dietPlanStatusSchema = z.object({ status: z.string().min(1).max(20) });
const aiReviewSchema = z.object({ status: z.string().min(1).max(40), comments: z.string().max(5000).optional() });
const aiConvertSchema = z.object({ status: z.string().max(20).optional(), mealTimings: PARTIAL_TIMINGS.optional() });

const foodBaseSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  sanskritName: z.string().trim().max(200).optional(),
  sanskrit_name: z.string().trim().max(200).optional(),
  image: z.string().max(2000).optional(),
  imageUrl: z.string().max(2000).optional(),
  image_url: z.string().max(2000).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  servingSize: z.string().trim().min(1).max(80).optional(),
  serving_size: z.string().trim().min(1).max(80).optional(),
  calories: boundedNumber(0, 10000).optional(),
  protein: boundedNumber(0, 1000).optional(),
  carbs: boundedNumber(0, 2000).optional(),
  fat: boundedNumber(0, 1000).optional(),
  fibre: boundedNumber(0, 500).optional(),
  vitamins: z.string().max(2000).optional(),
  minerals: z.string().max(2000).optional(),
  ayurvedicProperties: z.record(z.string(), z.unknown()).optional(),
  ayurvedic_properties: z.record(z.string(), z.unknown()).optional(),
  nutritionalFacts: z.record(z.string(), z.unknown()).optional(),
  nutritional_facts: z.record(z.string(), z.unknown()).optional(),
  therapeuticUses: stringList.optional(),
  therapeutic_uses: stringList.optional(),
  relatedRecipes: stringList.optional(),
  related_recipes: stringList.optional(),
});
const foodCreateSchema = foodBaseSchema.extend({
  name: z.string().trim().min(1).max(200),
});
const foodUpdateSchema = foodBaseSchema.partial();
const recipePatientIdSchema = z.string().trim().min(1).max(64);
const recipeRecommendSchema = z
  .object({
    patientId: recipePatientIdSchema.optional(),
    patient_id: recipePatientIdSchema.optional(),
    dietPlanId: z.unknown().optional(),
    planId: z.unknown().optional(),
    plan_id: z.unknown().optional(),
    diet_plan_id: z.unknown().optional(),
    addToPlan: z.unknown().optional(),
    addToDietPlan: z.unknown().optional(),
    add_to_plan: z.unknown().optional(),
    mealSlot: z.unknown().optional(),
    meal_slot: z.unknown().optional(),
    slot: z.unknown().optional(),
    plan: z.unknown().optional(),
    dietPlan: z.unknown().optional(),
    diet_plan: z.unknown().optional(),
  })
  .passthrough()
  .refine((value) => value.patientId !== undefined || value.patient_id !== undefined, {
    message: 'patientId is required.',
    path: ['patientId'],
  });

const mealIntakeSchema = z
  .object({
    calories: boundedNumber(0, 10000).optional(),
    protein: boundedNumber(0, 1000).optional(),
    carbs: boundedNumber(0, 2000).optional(),
    fat: boundedNumber(0, 1000).optional(),
    fibre: boundedNumber(0, 500).optional(),
  })
  .strict();
const mealsIntakeSchema = z
  .object({
    breakfast: mealIntakeSchema.optional(),
    lunch: mealIntakeSchema.optional(),
    dinner: mealIntakeSchema.optional(),
    snacks: mealIntakeSchema.optional(),
  })
  .strict();
const nutritionLogCreateSchema = z.object({
  patientId: z.string().trim().min(1).max(64),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be a valid YYYY-MM-DD date.')
    .optional(),
  meals: mealsIntakeSchema.optional(),
  waterLitres: boundedNumber(0, 20).optional(),
  vitamins: stringList.optional(),
  minerals: stringList.optional(),
});
const nutritionLogUpdateSchema = nutritionLogCreateSchema.partial();

const progressCreateSchema = z
  .object({
    patientId: z.string().trim().min(1).max(64).optional(),
    patient_id: z.string().trim().min(1).max(64).optional(),
    patient: z.string().trim().min(1).max(64).optional(),
    date: z.string().trim().max(20).optional(),
    recordDate: z.string().trim().max(20).optional(),
    record_date: z.string().trim().max(20).optional(),
    weightKg: boundedNumber(2, 500).optional(),
    weight_kg: boundedNumber(2, 500).optional(),
    weight: boundedNumber(2, 500).optional(),
    bmi: boundedNumber(5, 100).optional(),
    BMI: boundedNumber(5, 100).optional(),
    calories: boundedNumber(0, 10000).optional(),
    targetCalories: boundedNumber(0, 10000).optional(),
    target_calories: boundedNumber(0, 10000).optional(),
    adherence: boundedNumber(0, 100).optional(),
    waterLitres: boundedNumber(0, 20).optional(),
    water_litres: boundedNumber(0, 20).optional(),
    water: boundedNumber(0, 20).optional(),
    goalCompletion: boundedNumber(0, 100).optional(),
    goal_completion: boundedNumber(0, 100).optional(),
    note: z.string().max(5000).optional(),
    notes: z.string().max(5000).optional(),
  })
  .refine((value) => Boolean(value.patientId ?? value.patient_id ?? value.patient), {
    message: 'patientId is required.',
    path: ['patientId'],
  });
const progressNoteSchema = z.object({
  note: z.string().max(5000).optional(),
  notes: z.string().max(5000).optional(),
  text: z.string().max(5000).optional(),
});

const consultationCreateSchema = z
  .object({
    patientId: z.string().trim().min(1).max(64).optional(),
    patient_id: z.string().trim().min(1).max(64).optional(),
    patient: z.string().trim().min(1).max(64).optional(),
    type: z.string().trim().max(30).optional(),
    consultationType: z.string().trim().max(30).optional(),
    goals: stringList.optional(),
    summary: z.string().max(10000).optional(),
    recommendedPlan: z.string().max(10000).optional(),
    recommended_plan: z.string().max(10000).optional(),
    plan: z.string().max(10000).optional(),
    notes: z.string().max(10000).optional(),
    note: z.string().max(10000).optional(),
    followUpDate: z.string().trim().max(20).optional(),
    follow_up_date: z.string().trim().max(20).optional(),
    followUp: z.string().trim().max(20).optional(),
    date: z.string().trim().max(40).optional(),
    consultationDate: z.string().trim().max(40).optional(),
    consultation_date: z.string().trim().max(40).optional(),
  })
  .refine((value) => Boolean(value.patientId ?? value.patient_id ?? value.patient), {
    message: 'patientId is required.',
    path: ['patientId'],
  });
const consultationNotesSchema = z.object({
  notes: z.string().max(10000).optional(),
  note: z.string().max(10000).optional(),
  text: z.string().max(10000).optional(),
});

const adminStatusSchema = z.object({
  status: z.string().trim().min(1).max(40).transform((value) => value.toUpperCase()),
  reason: z.string().trim().max(2000).optional(),
});
const adminDocumentVerifySchema = z.object({
  verified: z.boolean().optional(),
  remarks: z.string().trim().max(2000).optional(),
  remark: z.string().trim().max(2000).optional(),
  note: z.string().trim().max(2000).optional(),
});
const adminNotesSchema = z
  .object({
    notes: z.string().max(10000).optional(),
    note: z.string().max(10000).optional(),
  })
  .refine((value) => typeof value.notes === 'string' || typeof value.note === 'string', {
    message: 'notes is required.',
  });

const assignPatientSchema = z
  .object({
    patientUserId: z.string().trim().min(1).max(64).optional(),
    patientId: z.string().trim().min(1).max(64).optional(),
    nutritionistId: z.string().trim().min(1).max(64).optional(),
    nutritionistEmail: z.string().trim().email().max(255).optional(),
    accessLevel: z.string().trim().min(1).max(30).optional(),
    authorizedFields: stringList.optional(),
    restrictions: stringList.optional(),
    primaryGoal: z.string().trim().min(1).max(100).optional(),
    nextConsultation: z.string().trim().max(40).optional(),
    notes: z.string().max(5000).optional(),
    actorId: z.string().trim().min(1).max(64).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.patientUserId && !value.patientId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['patientUserId'], message: 'patientUserId is required.' });
    }
    if (value.patientUserId && value.patientId && value.patientUserId !== value.patientId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['patientId'], message: 'patientId must match patientUserId.' });
    }
    if (!value.nutritionistId && !value.nutritionistEmail) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nutritionistId'], message: 'nutritionistId is required.' });
    }
  });

function parseListPagination(query: Record<string, unknown>, defaults = { page: 1, limit: 200, maxLimit: 500 }) {
  const parsePositiveInt = (raw: unknown, label: string): number | undefined => {
    if (raw === undefined) return undefined;
    if (Array.isArray(raw)) throw badRequest(`${label} must be a positive integer.`);
    const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (typeof raw === 'string' && raw.trim() === '') throw badRequest(`${label} must be a positive integer.`);
    if (!Number.isSafeInteger(value) || value < 1) throw badRequest(`${label} must be a positive integer.`);
    return value;
  };
  const page = parsePositiveInt(query.page, 'page') ?? defaults.page;
  const requestedLimit = parsePositiveInt(query.limit ?? query.pageSize, 'limit') ?? defaults.limit;
  const limit = Math.min(defaults.maxLimit, requestedLimit);
  return { page, limit, offset: (page - 1) * limit };
}

function parseNonNegativeQueryNumber(raw: unknown, label: string): number | undefined {
  if (raw === undefined) return undefined;
  if (Array.isArray(raw)) throw badRequest(`${label} must be a non-negative number.`);
  if (typeof raw === 'string' && raw.trim() === '') throw badRequest(`${label} must be a non-negative number.`);
  const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(value) || value < 0) throw badRequest(`${label} must be a non-negative number.`);
  return value;
}

function parseQueryText(
  query: Record<string, unknown>,
  keys: string[],
  label: string,
  maxLength = 200,
): string | undefined {
  let raw: unknown;
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(query, key) && query[key] !== undefined) {
      raw = query[key];
      break;
    }
  }
  if (raw === undefined) return undefined;
  if (Array.isArray(raw) || typeof raw !== 'string') throw badRequest(`${label} must be a string.`);
  const trimmed = raw.trim();
  if (trimmed.length > maxLength) throw badRequest(`${label} must be at most ${maxLength} characters.`);
  return trimmed || undefined;
}

function parseFoodQuery(query: Record<string, unknown>) {
  return {
    query: parseQueryText(query, ['query', 'search', 'q'], 'search'),
    category: parseQueryText(query, ['category'], 'category', 100),
    maxCalories: parseNonNegativeQueryNumber(query.maxCalories ?? query.max_calories, 'maxCalories'),
    minProtein: parseNonNegativeQueryNumber(query.minProtein ?? query.min_protein, 'minProtein'),
    sort: parseQueryText(query, ['sort'], 'sort', 40),
    ...parseListPagination(query),
  };
}

function parseRecipeQuery(query: Record<string, unknown>) {
  return {
    category: parseQueryText(query, ['category'], 'category', 100),
    tag: parseQueryText(query, ['tag'], 'tag', 100),
    dietaryPreference: parseQueryText(
      query,
      ['dietaryPreference', 'dietary_preference', 'preference'],
      'dietaryPreference',
      100,
    ),
    query: parseQueryText(query, ['query', 'search', 'q'], 'search'),
    sort: parseQueryText(query, ['sort'], 'sort', 40),
    ...parseListPagination(query),
  };
}

export function createNutritionistRouter(): Router {
  const router = Router();
  router.use(requireAuth, requireRole('NUTRITIONIST'));

  // Profile & verification
  router.get(
    '/me',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendOk(res, await profileService.getProfile(auth.userId, auth.email));
    }),
  );

  router.put(
    '/me',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(profileSchema, req.body ?? {});
      sendOk(res, await profileService.updateProfile(auth.userId, body, auth.email));
    }),
  );

  router.get(
    '/verification',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendOk(res, await profileService.getVerification(auth.userId, auth.email));
    }),
  );

  router.post(
    '/verification',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(verificationSchema, req.body ?? {});
      sendOk(res, await profileService.submitVerification(auth.userId, body, auth.email));
    }),
  );

  router.post(
    '/verification/documents',
    handleDocumentUpload,
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(documentUploadSchema, req.body ?? {});
      const doc = {
        name: body.name ?? body.label,
        label: body.label ?? body.name,
        type: req.file?.mimetype ?? body.type ?? body.documentType ?? 'Document',
        fileName: body.fileName ?? body.file_name,
        fileUrl: body.fileUrl ?? body.file_url ?? null,
        file: req.file,
      };
      sendCreated(res, await profileService.addDocument(auth.userId, doc, auth.email));
    }),
  );

  router.get(
    '/settings',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendOk(res, await profileService.getSettings(auth.userId, auth.email));
    }),
  );

  router.put(
    '/settings',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(settingsSchema, req.body ?? {});
      sendOk(res, await profileService.updateSettings(auth.userId, body, auth.email));
    }),
  );

  // Patients and all clinical/business resources require an approved profile.
  // Scope the guard to the business prefixes so unknown routes fall through to the 404 handler.
  router.use(
    [
      '/patients',
      '/diet-plans',
      '/ai-plans',
      '/foods',
      '/recipes',
      '/nutrition-logs',
      '/progress',
      '/consultations',
      '/notifications',
    ],
    asyncHandler(async (req, _res, next) => {
      const auth = getAuth(req);
      const profile = await resolveNutritionistRow(auth.userId, auth.email);
      if (String(profile.verification_status ?? '').toUpperCase() !== 'APPROVED') {
        throw forbidden('Nutritionist profile must be approved before accessing patient and business resources.');
      }
      next();
    }),
  );

  // Patients
  router.get(
    '/patients',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>, { page: 1, limit: 50, maxLimit: 200 });
      const result = await patientService.listPatients(auth.userId, auth.email, {
        preference: typeof req.query.preference === 'string' ? req.query.preference : typeof req.query.dietaryPreference === 'string' ? req.query.dietaryPreference : undefined,
        goal: typeof req.query.goal === 'string' ? req.query.goal : typeof req.query.nutritionGoal === 'string' ? req.query.nutritionGoal : undefined,
        progress: typeof req.query.progress === 'string' ? req.query.progress : typeof req.query.progressStatus === 'string' ? req.query.progressStatus : undefined,
        access: typeof req.query.access === 'string' ? req.query.access : typeof req.query.accessLevel === 'string' ? req.query.accessLevel : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : typeof req.query.query === 'string' ? req.query.query : undefined,
        sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
        page,
        limit,
        offset,
      });
      sendOk(res, result.items, 200, parsePaginationMeta(result.total, page, limit));
    }),
  );

  router.get(
    '/patients/:id',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendOk(res, await patientService.getPatient(auth.userId, req.params.id, auth.email));
    }),
  );

  router.get(
    '/patients/:id/dietary-profile',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendOk(res, await patientService.getDietaryProfile(auth.userId, req.params.id, auth.email));
    }),
  );

  router.put(
    '/patients/:id/dietary-profile',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(dietaryProfileSchema, req.body ?? {});
      sendOk(res, await patientService.updateDietaryProfile(auth.userId, req.params.id, body, auth.email));
    }),
  );

  router.get(
    '/patients/:id/progress',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const items = await patientService.listPatientProgress(auth.userId, req.params.id, auth.email);
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  // Diet plans
  router.get(
    '/diet-plans',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const items = await planService.listDietPlans(auth.userId, auth.email, {
        patientId: typeof req.query.patientId === 'string' ? req.query.patientId : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      });
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.post(
    '/diet-plans',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(dietPlanSchema, req.body);
      sendCreated(res, await planService.createDietPlan(auth.userId, body, auth.email));
    }),
  );

  router.put(
    '/diet-plans/:id',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(dietPlanUpdateSchema, req.body ?? {});
      sendOk(res, await planService.updateDietPlan(auth.userId, req.params.id, body, auth.email));
    }),
  );

  router.delete(
    '/diet-plans/:id',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      await planService.deleteDietPlan(auth.userId, req.params.id, auth.email);
      sendNoContent(res);
    }),
  );

  router.patch(
    '/diet-plans/:id/status',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(dietPlanStatusSchema, req.body);
      sendOk(res, await planService.setDietPlanStatus(auth.userId, req.params.id, body.status, auth.email));
    }),
  );

  router.post(
    '/diet-plans/:id/duplicate',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendCreated(res, await planService.duplicateDietPlan(auth.userId, req.params.id, auth.email));
    }),
  );

  // AI plan review
  router.get(
    '/ai-plans',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const items = await planService.listAiPlans(auth.userId, auth.email, {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      });
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.patch(
    '/ai-plans/:id/review',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(aiReviewSchema, req.body);
      sendOk(res, await planService.reviewAiPlan(auth.userId, req.params.id, body, auth.email));
    }),
  );

  router.post(
    '/ai-plans/:id/regenerate',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendOk(res, await planService.regenerateAiPlan(auth.userId, req.params.id, auth.email));
    }),
  );

  router.post(
    '/ai-plans/:id/convert-to-diet-plan',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(aiConvertSchema, req.body ?? {});
      sendCreated(res, await planService.convertAiPlanToDietPlan(auth.userId, req.params.id, body, auth.email));
    }),
  );

  // Foods
  router.get(
    '/foods',
    asyncHandler(async (req, res) => {
      const query = parseFoodQuery(req.query as Record<string, unknown>);
      const result = await catalogService.listFoods(query);
      sendOk(res, result.items, 200, {
        ...parsePaginationMeta(result.total, query.page, query.limit),
        totalPages: Math.ceil(result.total / query.limit),
      });
    }),
  );

  router.get(
    '/foods/:id',
    asyncHandler(async (req, res) => sendOk(res, await catalogService.getFoodById(req.params.id))),
  );

  router.post(
    '/foods',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(foodCreateSchema, req.body);
      sendCreated(res, await catalogService.createFood(getAuth(req).userId, body));
    }),
  );

  router.put(
    '/foods/:id',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(foodUpdateSchema, req.body ?? {});
      sendOk(res, await catalogService.updateFood(getAuth(req).userId, req.params.id, body));
    }),
  );

  // Recipes
  router.get(
    '/recipes',
    asyncHandler(async (req, res) => {
      const query = parseRecipeQuery(req.query as Record<string, unknown>);
      const result = await catalogService.listRecipes(query);
      sendOk(res, result.items, 200, {
        ...parsePaginationMeta(result.total, query.page, query.limit),
        totalPages: Math.ceil(result.total / query.limit),
      });
    }),
  );

  router.get(
    '/recipes/:id',
    asyncHandler(async (req, res) => sendOk(res, await catalogService.getRecipeById(req.params.id))),
  );

  router.post(
    '/recipes/:id/recommend',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(recipeRecommendSchema, req.body);
      sendOk(res, await catalogService.recommendRecipe(auth.userId, req.params.id, body, auth.email));
    }),
  );

  // Nutrition logs
  router.get(
    '/nutrition-logs',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const items = await patientService.listNutritionLogs(auth.userId, auth.email, {
        patientId: typeof req.query.patientId === 'string' ? req.query.patientId : undefined,
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
      });
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.post(
    '/nutrition-logs',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(nutritionLogCreateSchema, req.body);
      sendCreated(res, await patientService.upsertNutritionLog(auth.userId, body, auth.email));
    }),
  );

  router.put(
    '/nutrition-logs/:id',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(nutritionLogUpdateSchema, req.body ?? {});
      sendOk(res, await patientService.updateNutritionLog(auth.userId, req.params.id, body, auth.email));
    }),
  );

  // Progress
  router.get(
    '/progress',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const items = await patientService.listProgress(auth.userId, auth.email, {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        goal: typeof req.query.goal === 'string' ? req.query.goal : undefined,
        sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
        patientId: typeof req.query.patientId === 'string' ? req.query.patientId : undefined,
      });
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.post(
    '/progress',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(progressCreateSchema, req.body);
      sendCreated(res, await patientService.createProgressRecord(auth.userId, body, auth.email));
    }),
  );

  router.post(
    '/progress/:id/note',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(progressNoteSchema, req.body ?? {});
      sendCreated(res, await patientService.addProgressNote(auth.userId, req.params.id, body, auth.email));
    }),
  );

  // Consultations
  router.get(
    '/consultations',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const items = await patientService.listConsultations(auth.userId, auth.email, {
        filter: typeof req.query.filter === 'string' ? req.query.filter : undefined,
        type: typeof req.query.type === 'string' ? req.query.type : undefined,
        patientId: typeof req.query.patientId === 'string' ? req.query.patientId : undefined,
      });
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.post(
    '/consultations',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(consultationCreateSchema, req.body);
      sendCreated(res, await patientService.createConsultation(auth.userId, body, auth.email));
    }),
  );

  router.post(
    '/consultations/:id/notes',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(consultationNotesSchema, req.body ?? {});
      sendOk(res, await patientService.appendConsultationNotes(auth.userId, req.params.id, body, auth.email));
    }),
  );

  // Notifications
  router.get(
    '/notifications',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const filters = {
        unread: typeof req.query.unread === 'string' ? req.query.unread : undefined,
        filter: typeof req.query.filter === 'string' ? req.query.filter : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        type: typeof req.query.type === 'string' ? req.query.type : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
      };
      const items = await notificationService.listNotifications(
        auth.userId,
        auth.email,
        String(req.headers.authorization ?? ''),
        filters,
      );
      sendOk(res, items, 200, {
        total: items.length,
        unreadCount: items.filter((item) => !item.read).length,
      });
    }),
  );

  router.patch(
    '/notifications/read-all',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      await notificationService.markAllNotificationsRead(
        auth.userId,
        auth.email,
        String(req.headers.authorization ?? ''),
      );
      sendNoContent(res);
    }),
  );

  router.patch(
    '/notifications/:id/read',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      await notificationService.markNotificationRead(
        auth.userId,
        req.params.id,
        auth.email,
        String(req.headers.authorization ?? ''),
      );
      sendNoContent(res);
    }),
  );

  return router;
}

export function createAdminNutritionistRouter(): Router {
  const router = Router();
  router.use(requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'));

  const nutritionistGovernanceReadPermission = requirePermission(
    'nutritionists:read',
    'providers:read',
    'nutritionists:verify',
    'providers:verify',
    'nutritionists:write',
    'providers:write',
  );
  const nutritionistGovernanceWritePermission = requirePermission(
    'nutritionists:verify',
    'providers:verify',
    'nutritionists:write',
    'providers:write',
  );

  router.get(
    '/nutritionists',
    nutritionistGovernanceReadPermission,
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>);
      const rawQuery = req.query as Record<string, unknown>;
      const result = await adminService.adminListNutritionists({
        search: parseQueryText(rawQuery, ['search', 'query'], 'search'),
        status: parseQueryText(rawQuery, ['status'], 'status', 40),
        page,
        limit,
        offset,
      });
      sendRaw(res, {
        data: result.items,
        total: result.total,
        page,
        pageSize: limit,
        totalPages: Math.ceil(result.total / limit),
      });
    }),
  );

  router.get(
    '/nutritionists/:id',
    nutritionistGovernanceReadPermission,
    asyncHandler(async (req, res) => sendRaw(res, await adminService.adminGetNutritionist(req.params.id))),
  );

  router.patch(
    '/nutritionists/:id/status',
    nutritionistGovernanceWritePermission,
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(adminStatusSchema, req.body);
      sendRaw(res, await adminService.adminUpdateNutritionistStatus(getAuth(req).userId, req.params.id, body));
    }),
  );

  router.patch(
    '/nutritionists/:id/documents/:documentId/verify',
    nutritionistGovernanceWritePermission,
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(adminDocumentVerifySchema, req.body ?? {});
      const remarks = body.remarks ?? body.remark ?? body.note;
      sendRaw(
        res,
        await adminService.adminVerifyNutritionistDocument(getAuth(req).userId, req.params.id, req.params.documentId, {
          verified: body.verified,
          remarks,
        }),
      );
    }),
  );

  router.patch(
    '/nutritionists/:id/notes',
    nutritionistGovernanceWritePermission,
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(adminNotesSchema, req.body ?? {});
      const notes = body.notes ?? body.note ?? '';
      sendRaw(res, await adminService.adminUpdateNutritionistNotes(getAuth(req).userId, req.params.id, notes));
    }),
  );

  return router;
}

export function createInternalNutritionistRouter(): Router {
  const router = Router();

  router.post(
    '/nutritionist/patients/assign',
    requireInternal,
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(assignPatientSchema, req.body);
      sendOk(res, await patientService.assignPatientInternal(body));
    }),
  );

  router.get(
    '/nutritionist/foods',
    requireInternal,
    asyncHandler(async (req, res) => {
      const query = parseFoodQuery(req.query as Record<string, unknown>);
      const result = await catalogService.listFoods(query, { internalOnly: true });
      sendOk(res, result.items, 200, {
        ...parsePaginationMeta(result.total, query.page, query.limit),
        totalPages: Math.ceil(result.total / query.limit),
      });
    }),
  );

  router.get(
    '/nutritionist/foods/:id',
    requireInternal,
    asyncHandler(async (req, res) =>
      sendOk(res, await catalogService.getFoodById(req.params.id, { internalOnly: true })),
    ),
  );

  router.get(
    '/nutritionist/recipes',
    requireInternal,
    asyncHandler(async (req, res) => {
      const query = parseRecipeQuery(req.query as Record<string, unknown>);
      const result = await catalogService.listRecipes(query, { ingredientStrings: false, internalOnly: true });
      sendOk(res, result.items, 200, {
        ...parsePaginationMeta(result.total, query.page, query.limit),
        totalPages: Math.ceil(result.total / query.limit),
      });
    }),
  );

  router.get(
    '/nutritionist/recipes/:id',
    requireInternal,
    asyncHandler(async (req, res) =>
      sendOk(res, await catalogService.getRecipeById(req.params.id, { ingredientStrings: false, internalOnly: true })),
    ),
  );

  return router;
}
