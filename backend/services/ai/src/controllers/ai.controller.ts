import { Request, Response } from 'express';
import { z } from 'zod';
import {
  activity,
  badRequest,
  getAuth,
  parseOrThrow,
  parsePagination,
  sendCreated,
  sendOk,
} from '@nutrivedha/shared';
import * as aiService from '../services/ai.service.js';
import type { LlmAdapter } from '../adapters/llm.adapter.js';
import { savedRecipeSchema, signLanguageSchema } from '../schemas/ai.schemas.js';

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
    const image = req.file
      ? {
          buffer: req.file.buffer,
          mimetype: req.file.mimetype,
          originalname: req.file.originalname,
          size: req.file.size,
        }
      : undefined;
    const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl : undefined;
    if (!image && !imageUrl) throw badRequest('Provide an image file or imageUrl.');
    const symptoms = String(req.body?.symptoms ?? 'Image-based Ayurvedic screening').trim();
    const result = await aiService.scanSymptoms(
      auth.userId,
      { symptoms: symptoms.length < 3 ? 'Image-based Ayurvedic screening' : symptoms, image, imageUrl },
      llm,
    );
    sendCreated(res, result);
  };

  const history = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const { limit, offset, page } = parsePagination(req.query as Record<string, unknown>);
    const { items, total } = await aiService.listScanHistory(auth.userId, limit, offset);
    sendOk(res, items, 200, { total, page, limit, offset });
  };

  const assistant = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const body = parseOrThrow(
      z.object({
        message: z.string().min(1).max(2000),
        conversationId: z.string().optional(),
      }).strict(),
      req.body,
    );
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
    const results = await aiService.listSignLanguageResults(auth.userId);
    sendOk(res, results, 200, { total: results.length });
  };

  const generateDiet = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const body = parseOrThrow(
      z.object({
        targetDosha: z.string().min(1),
        budgetWeeklyINR: z.coerce.number().positive(),
        dietaryPreference: z.string().max(100).optional(),
        allergies: z.array(z.string()).optional(),
      }),
      req.body,
    );
    const result = await aiService.generateDietPlan(auth.userId, body, llm);
    await activity(auth.userId, 'DIET_PLAN_GENERATED', { planId: result.id });
    sendCreated(res, result);
  };

  const currentDiet = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const result = await aiService.getCurrentDietPlan(auth.userId);
    sendOk(res, result);
  };

  const recommendRecipes = async (req: Request, res: Response) => {
    const source = req.method === 'POST' ? req.body : req.query;
    const ingredients = Array.isArray(source?.ingredients)
      ? source.ingredients.map(String)
      : typeof source?.ingredients === 'string'
        ? source.ingredients.split(',').map((part: string) => part.trim()).filter(Boolean)
        : undefined;
    const recipes = await aiService.recommendRecipes({
      dosha: typeof source?.dosha === 'string' ? source.dosha : typeof source?.targetDosha === 'string' ? source.targetDosha : undefined,
      ingredients,
      dietaryPreference: typeof source?.dietaryPreference === 'string' ? source.dietaryPreference : undefined,
      limit: source?.limit ? Number(source.limit) : undefined,
    });
    sendOk(res, recipes, 200, { total: recipes.length });
  };

  const listSavedRecipes = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const recipes = await aiService.listSavedRecipes(auth.userId);
    sendOk(res, recipes, 200, { total: recipes.length });
  };

  const saveRecipe = async (req: Request, res: Response) => {
    const auth = getAuth(req);
    const body = parseOrThrow(savedRecipeSchema, req.body);
    const recipe = await aiService.saveRecipe(auth.userId, body);
    sendCreated(res, recipe);
  };

  const listFoods = async (req: Request, res: Response) => {
    const foods = await aiService.listFoods({
      query: typeof req.query.query === 'string' ? req.query.query : typeof req.query.search === 'string' ? req.query.search : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    sendOk(res, foods, 200, { total: foods.length });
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
