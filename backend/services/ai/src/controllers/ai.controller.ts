import { Request, Response } from 'express';
import { z } from 'zod';
import {
  activity,
  badRequest,
  getAuth,
  parseOrThrow,
  sendCreated,
  sendOk,
} from '@nutrivedha/shared';
import * as aiService from '../services/ai.service.js';
import type { LlmAdapter } from '../adapters/llm.adapter.js';
import {
  foodsQuerySchema,
  generateDietPlanRequestSchema,
  recommendRecipesRequestSchema,
  savedRecipeSchema,
  signLanguageSchema,
} from '../schemas/ai.schemas.js';

function firstDefined(...values: unknown[]): unknown {
  return values.find((value) => value !== undefined && value !== null && value !== '');
}

function parseOptionalBoolean(value: unknown, fieldName: string): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  }
  throw badRequest(`${fieldName} must be a boolean.`);
}

function screeningConsent(body: Record<string, unknown>): boolean {
  const saveRequested = parseOptionalBoolean(
    firstDefined(body.saveToVault, body.saveReport, body.saveToMedicalVault),
    'saveToVault',
  );
  const consentGiven = parseOptionalBoolean(
    firstDefined(body.consentToSave, body.consent, body.medicalVaultConsent),
    'consentToSave',
  );
  if (saveRequested !== undefined && consentGiven !== undefined && saveRequested !== consentGiven) {
    throw badRequest('saveToVault and consentToSave must agree.');
  }
  return Boolean(saveRequested ?? consentGiven ?? false);
}

const paginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().min(0).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

const assistantRequestSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  conversationId: z.string().trim().min(1).max(128).optional(),
});

function resolvePagination(query: unknown): { page: number; limit: number; offset: number } {
  const parsed = parseOrThrow(paginationQuerySchema, query);
  const limit = parsed.limit ?? parsed.pageSize ?? 20;
  const offset = parsed.offset ?? ((parsed.page ?? 1) - 1) * limit;
  if (parsed.offset !== undefined && parsed.page !== undefined && parsed.offset !== (parsed.page - 1) * limit) {
    throw badRequest('offset must match page and limit.');
  }
  const page = parsed.page ?? Math.floor(offset / limit) + 1;
  return { page, limit, offset };
}

export function createAiController(llm: LlmAdapter | null) {
  const scan = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const symptoms = String(req.body?.symptoms ?? '');
    const image = req.file
      ? {
          buffer: req.file.buffer,
          mimetype: req.file.mimetype,
          originalname: req.file.originalname,
          size: req.file.size,
        }
      : undefined;
    const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl : undefined;
    const result = await aiService.scanSymptoms(auth.userId, { symptoms, image, imageUrl }, llm);
    await activity(auth.userId, 'AI_SCAN_COMPLETED', { requestId: result.id, isFallback: result.isFallback });
    sendCreated(res, result);
  };

  const screenings = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const image = req.file
      ? {
          buffer: req.file.buffer,
          mimetype: req.file.mimetype,
          originalname: req.file.originalname,
          size: req.file.size,
        }
      : undefined;
    const rawReference = firstDefined(
      body.imageRef,
      body.uploadRef,
      body.secureUploadRef,
      body.uploadReference,
      body.imageReference,
      body.secureUploadReference,
      body.imageUrl,
    );
    const imageRef = typeof rawReference === 'string' ? rawReference : undefined;
    if (rawReference !== undefined && !imageRef) {
      throw badRequest('Secure upload reference must be a string.');
    }
    if (!image && !imageRef) {
      throw badRequest('Provide an image file or an approved secure upload reference.');
    }
    if (image && imageRef) {
      throw badRequest('Provide either an image file or a secure upload reference, not both.');
    }
    const rawSymptoms = typeof body.symptoms === 'string' ? body.symptoms.trim() : '';
    const symptoms = rawSymptoms.length < 3 ? 'Image-based Ayurvedic screening' : rawSymptoms;
    const saveToVault = screeningConsent(body);
    const result = await aiService.screenImage(
      auth.userId,
      { symptoms, image, imageRef, saveToVault },
      llm,
    );
    await activity(auth.userId, 'AI_SCREENING_COMPLETED', {
      requestId: result.id,
      isFallback: result.isFallback,
      savedToVault: result.savedToVault,
    });
    sendCreated(res, result);
  };

  const history = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const { page, limit, offset } = resolvePagination(req.query);
    const { items, total } = await aiService.listScanHistory(auth.userId, limit, offset);
    sendOk(res, items, 200, {
      total,
      page,
      pageSize: limit,
      limit,
      offset,
      totalPages: Math.ceil(total / limit),
    });
  };

  const assistant = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const body = parseOrThrow(assistantRequestSchema, req.body);
    const result = await aiService.assistant(auth.userId, body, llm);
    sendOk(res, result);
  };

  const saveSignLanguage = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const body = parseOrThrow(signLanguageSchema, req.body);
    const result = await aiService.saveSignLanguageResult(auth.userId, body);
    sendCreated(res, result);
  };

  const listSignLanguage = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const { page, limit, offset } = resolvePagination(req.query);
    const { items, total } = await aiService.listSignLanguageResults(auth.userId, limit, offset);
    sendOk(res, items, 200, {
      total,
      page,
      pageSize: limit,
      limit,
      offset,
      totalPages: Math.ceil(total / limit),
    });
  };

  const generateDiet = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const body = parseOrThrow(generateDietPlanRequestSchema, req.body);
    const result = await aiService.generateDietPlan(auth.userId, body, llm);
    await activity(auth.userId, 'DIET_PLAN_GENERATED', { planId: result.id, isFallback: result.isFallback });
    sendCreated(res, result);
  };

  const currentDiet = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const result = await aiService.getCurrentDietPlan(auth.userId);
    sendOk(res, result);
  };

  const recommendRecipes = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const source = req.method === 'POST' ? (req.body ?? {}) : (req.query ?? {});
    const body = parseOrThrow(recommendRecipesRequestSchema, source);
    const recipes = await aiService.recommendRecipes(auth.userId, {
      dosha: body.dosha ?? body.targetDosha,
      ingredients: body.ingredients,
      allergies: body.allergies,
      dietaryPreference: body.dietaryPreference,
      category: body.category,
      limit: body.limit,
    });
    sendOk(res, recipes, 200, { total: recipes.length });
  };

  const listSavedRecipes = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const { page, limit, offset } = resolvePagination(req.query);
    const { items, total } = await aiService.listSavedRecipes(auth.userId, limit, offset);
    sendOk(res, items, 200, {
      total,
      page,
      pageSize: limit,
      limit,
      offset,
      totalPages: Math.ceil(total / limit),
    });
  };

  const saveRecipe = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const body = parseOrThrow(savedRecipeSchema, req.body);
    const recipe = await aiService.saveRecipe(auth.userId, body);
    sendCreated(res, recipe);
  };

  const listFoods = async (req: Request, res: Response) => {
    const parsed = parseOrThrow(foodsQuerySchema, req.query ?? {});
    const limit = parsed.limit ?? parsed.pageSize ?? 50;
    const offset = parsed.offset ?? ((parsed.page ?? 1) - 1) * limit;
    if (parsed.offset !== undefined && parsed.page !== undefined && parsed.offset !== (parsed.page - 1) * limit) {
      throw badRequest('offset must match page and limit.');
    }
    const page = parsed.page ?? Math.floor(offset / limit) + 1;
    const { items, total } = await aiService.listFoods({
      query: parsed.query ?? parsed.search,
      category: parsed.category,
      maxCalories: parsed.maxCalories,
      minProtein: parsed.minProtein,
      sort: parsed.sort,
      limit,
      offset,
    });
    sendOk(res, items, 200, {
      total,
      page,
      pageSize: limit,
      limit,
      offset,
      totalPages: Math.ceil(total / limit),
    });
  };

  const getFood = async (req: Request, res: Response) => {
    const food = await aiService.getFoodById(req.params.id);
    sendOk(res, food);
  };

  return {
    scan,
    screenings,
    history,
    assistant,
    saveSignLanguage,
    listSignLanguage,
    generateDiet,
    currentDiet,
    recommendRecipes,
    listSavedRecipes,
    saveRecipe,
    listFoods,
    getFood,
  };
}
