import { Router } from 'express';
import multer from 'multer';
import {
  asyncHandler,
  getAuth,
  parsePagination,
  parsePaginationMeta,
  requireAuth,
  requireInternal,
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

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Number(process.env.NUTRITIONIST_DOC_MAX_MB ?? 10) * 1024 * 1024, files: 1 },
});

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
      sendOk(res, await profileService.updateProfile(auth.userId, req.body ?? {}, auth.email));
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
      sendOk(res, await profileService.submitVerification(auth.userId, req.body ?? {}, auth.email));
    }),
  );

  router.post(
    '/verification/documents',
    docUpload.single('file'),
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = req.body ?? {};
      const doc = {
        name: body.name ?? body.label ?? req.file?.originalname ?? 'Document',
        label: body.label ?? body.name ?? req.file?.originalname ?? 'Document',
        type: req.file?.mimetype ?? body.type ?? 'Document',
        fileName: req.file?.originalname ?? body.fileName ?? body.file_name ?? body.name ?? 'document',
        fileUrl: body.fileUrl ?? body.file_url ?? null,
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
      sendOk(res, await profileService.updateSettings(auth.userId, req.body ?? {}, auth.email));
    }),
  );

  // Patients
  router.get(
    '/patients',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>, { page: 1, limit: 50, maxLimit: 200 });
      const result = await patientService.listPatients(auth.userId, auth.email, {
        preference: typeof req.query.preference === 'string' ? req.query.preference : undefined,
        goal: typeof req.query.goal === 'string' ? req.query.goal : undefined,
        progress: typeof req.query.progress === 'string' ? req.query.progress : undefined,
        access: typeof req.query.access === 'string' ? req.query.access : undefined,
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
      sendOk(res, await patientService.updateDietaryProfile(auth.userId, req.params.id, req.body ?? {}, auth.email));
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
      sendCreated(res, await planService.createDietPlan(auth.userId, req.body ?? {}, auth.email));
    }),
  );

  router.put(
    '/diet-plans/:id',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendOk(res, await planService.updateDietPlan(auth.userId, req.params.id, req.body ?? {}, auth.email));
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
      sendOk(res, await planService.setDietPlanStatus(auth.userId, req.params.id, String(req.body?.status ?? ''), auth.email));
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
      const body = {
        status: String(req.body?.status ?? ''),
        comments: req.body?.comments !== undefined ? String(req.body.comments) : req.body?.comments,
      };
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
      sendCreated(res, await planService.convertAiPlanToDietPlan(auth.userId, req.params.id, req.body ?? {}, auth.email));
    }),
  );

  // Foods
  const foodQuery = (query: Record<string, unknown>) => ({
    query: typeof query.query === 'string' ? query.query : typeof query.search === 'string' ? query.search : undefined,
    category: typeof query.category === 'string' ? query.category : undefined,
    maxCalories: query.maxCalories !== undefined ? Number(query.maxCalories) : undefined,
    minProtein: query.minProtein !== undefined ? Number(query.minProtein) : undefined,
    sort: typeof query.sort === 'string' ? query.sort : undefined,
    limit: query.limit !== undefined ? Number(query.limit) : undefined,
  });

  router.get(
    '/foods',
    asyncHandler(async (req, res) => {
      const items = await catalogService.listFoods(foodQuery(req.query as Record<string, unknown>));
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.get(
    '/foods/:id',
    asyncHandler(async (req, res) => sendOk(res, await catalogService.getFoodById(req.params.id))),
  );

  router.post(
    '/foods',
    asyncHandler(async (req, res) => sendCreated(res, await catalogService.createFood(getAuth(req).userId, req.body ?? {}))),
  );

  router.put(
    '/foods/:id',
    asyncHandler(async (req, res) => sendOk(res, await catalogService.updateFood(getAuth(req).userId, req.params.id, req.body ?? {}))),
  );

  // Recipes
  const recipeQuery = (query: Record<string, unknown>) => ({
    category: typeof query.category === 'string' ? query.category : undefined,
    tag: typeof query.tag === 'string' ? query.tag : undefined,
    dietaryPreference: typeof query.dietaryPreference === 'string' ? query.dietaryPreference : undefined,
    query: typeof query.query === 'string' ? query.query : typeof query.search === 'string' ? query.search : undefined,
    limit: query.limit !== undefined ? Number(query.limit) : undefined,
  });

  router.get(
    '/recipes',
    asyncHandler(async (req, res) => {
      const items = await catalogService.listRecipes(recipeQuery(req.query as Record<string, unknown>));
      sendOk(res, items, 200, { total: items.length });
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
      sendOk(res, await catalogService.recommendRecipe(auth.userId, req.params.id, req.body ?? {}, auth.email));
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
      sendCreated(res, await patientService.upsertNutritionLog(auth.userId, req.body ?? {}, auth.email));
    }),
  );

  router.put(
    '/nutrition-logs/:id',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendOk(res, await patientService.updateNutritionLog(auth.userId, req.params.id, req.body ?? {}, auth.email));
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
      sendCreated(res, await patientService.createProgressRecord(auth.userId, req.body ?? {}, auth.email));
    }),
  );

  router.post(
    '/progress/:id/note',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendCreated(res, await patientService.addProgressNote(auth.userId, req.params.id, req.body ?? {}, auth.email));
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
      sendCreated(res, await patientService.createConsultation(auth.userId, req.body ?? {}, auth.email));
    }),
  );

  router.post(
    '/consultations/:id/notes',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      sendOk(res, await patientService.appendConsultationNotes(auth.userId, req.params.id, req.body ?? {}, auth.email));
    }),
  );

  // Notifications
  router.get(
    '/notifications',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const items = await profileService.listNotifications(auth.userId, auth.email);
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.patch(
    '/notifications/read-all',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      await profileService.markAllNotificationsRead(auth.userId, auth.email);
      sendNoContent(res);
    }),
  );

  router.patch(
    '/notifications/:id/read',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      await profileService.markNotificationRead(auth.userId, req.params.id, auth.email);
      sendNoContent(res);
    }),
  );

  return router;
}

export function createAdminNutritionistRouter(): Router {
  const router = Router();
  router.use(requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'));

  router.get(
    '/nutritionists',
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>);
      const result = await adminService.adminListNutritionists({
        search: typeof req.query.search === 'string' ? req.query.search : typeof req.query.query === 'string' ? req.query.query : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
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
    asyncHandler(async (req, res) => sendRaw(res, await adminService.adminGetNutritionist(req.params.id))),
  );

  router.patch(
    '/nutritionists/:id/status',
    asyncHandler(async (req, res) => {
      const body = {
        status: String(req.body?.status ?? ''),
        reason: req.body?.reason !== undefined ? String(req.body.reason) : undefined,
      };
      sendRaw(res, await adminService.adminUpdateNutritionistStatus(getAuth(req).userId, req.params.id, body));
    }),
  );

  router.patch(
    '/nutritionists/:id/documents/:documentId/verify',
    asyncHandler(async (req, res) =>
      sendRaw(res, await adminService.adminVerifyNutritionistDocument(getAuth(req).userId, req.params.id, req.params.documentId)),
    ),
  );

  router.patch(
    '/nutritionists/:id/notes',
    asyncHandler(async (req, res) => {
      const notes = String(req.body?.notes ?? req.body?.note ?? '');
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
    asyncHandler(async (req, res) => sendOk(res, await patientService.assignPatientInternal(req.body ?? {}))),
  );

  router.get(
    '/nutritionist/foods',
    requireInternal,
    asyncHandler(async (req, res) => {
      const query = req.query as Record<string, unknown>;
      const items = await catalogService.listFoods({
        query: typeof query.query === 'string' ? query.query : typeof query.search === 'string' ? query.search : undefined,
        category: typeof query.category === 'string' ? query.category : undefined,
        maxCalories: query.maxCalories !== undefined ? Number(query.maxCalories) : undefined,
        minProtein: query.minProtein !== undefined ? Number(query.minProtein) : undefined,
        sort: typeof query.sort === 'string' ? query.sort : undefined,
        limit: query.limit !== undefined ? Number(query.limit) : undefined,
      });
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.get(
    '/nutritionist/foods/:id',
    requireInternal,
    asyncHandler(async (req, res) => sendOk(res, await catalogService.getFoodById(req.params.id))),
  );

  router.get(
    '/nutritionist/recipes',
    requireInternal,
    asyncHandler(async (req, res) => {
      const query = req.query as Record<string, unknown>;
      const items = await catalogService.listRecipes({
        category: typeof query.category === 'string' ? query.category : undefined,
        tag: typeof query.tag === 'string' ? query.tag : undefined,
        dietaryPreference: typeof query.dietaryPreference === 'string' ? query.dietaryPreference : undefined,
        query: typeof query.query === 'string' ? query.query : undefined,
        limit: query.limit !== undefined ? Number(query.limit) : undefined,
      });
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  return router;
}
