import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import {
  AllKeysUnavailableError,
  FreeLLMError,
} from '../errors.js';
import type { FreeLLMClient } from '../services/freellm.service.js';
import type { ApiKeyPool } from '../services/keyPool.js';
import type { LlmAdapter } from '../adapters/llm.adapter.js';
import { createAiController } from '../controllers/ai.controller.js';
import { aiImageUpload } from '../middleware/upload.js';
import { asyncHandler, badRequest, requireAuth, requireInternal, logger, sendOk } from '@nutrivedha/shared';
import * as aiService from '../services/ai.service.js';

const chatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.string().min(1).max(20000),
      }),
    )
    .min(1)
    .max(50),
  model: z.string().min(1).max(100).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(8192).optional(),
});

function statusForFreeLLMError(error: FreeLLMError): number {
  switch (error.kind) {
    case 'client':
      return 400;
    case 'rate_limit':
      return 429;
    case 'timeout':
      return 504;
    case 'auth':
    case 'server':
    case 'network':
    default:
      return 502;
  }
}

function uploadImage(req: Request, res: Response, next: NextFunction): void {
  aiImageUpload.single('image')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(badRequest('Image exceeds maximum allowed size of 5MB.'));
        return;
      }
      next(badRequest(err.message));
      return;
    }
    if (err instanceof Error) {
      next(badRequest(err.message));
      return;
    }
    next();
  });
}

export function createAiRouter(client: FreeLLMClient, pool: ApiKeyPool, llm: LlmAdapter | null): Router {
  const router = Router();
  const controller = createAiController(llm);

  router.post('/scan', requireAuth, uploadImage, asyncHandler(controller.scan));
  router.post('/screenings', requireAuth, uploadImage, asyncHandler(controller.screenings));
  router.get('/history', requireAuth, asyncHandler(controller.history));
  router.post('/assistant', requireAuth, asyncHandler(controller.assistant));
  router.post('/sign-language/results', requireAuth, asyncHandler(controller.saveSignLanguage));
  router.get('/sign-language/results', requireAuth, asyncHandler(controller.listSignLanguage));
  router.post('/diet/generate', requireAuth, asyncHandler(controller.generateDiet));
  router.get('/diet/current', requireAuth, asyncHandler(controller.currentDiet));
  router.post('/recipes/recommend', requireAuth, asyncHandler(controller.recommendRecipes));
  router.get('/recipes/recommend', requireAuth, asyncHandler(controller.recommendRecipes));
  router.get('/recipes/saved', requireAuth, asyncHandler(controller.listSavedRecipes));
  router.post('/recipes/saved', requireAuth, asyncHandler(controller.saveRecipe));
  router.get('/foods', requireAuth, asyncHandler(controller.listFoods));
  router.get('/foods/:id', requireAuth, asyncHandler(controller.getFood));

  router.post('/chat', async (req, res) => {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_FAILED', message: 'Invalid request payload.' },
        code: 'VALIDATION_FAILED',
        message: 'Invalid request payload.',
      });
      return;
    }

    try {
      const result = await client.chat(parsed.data);
      sendOk(res, result);
    } catch (error) {
      if (error instanceof AllKeysUnavailableError) {
        if (error.retryAfterMs > 0) {
          res.setHeader('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterMs / 1000))));
        }
        res.status(503).json({
          success: false,
          error: { code: 'AI_UNAVAILABLE', message: error.message },
          code: 'AI_UNAVAILABLE',
          message: error.message,
        });
        return;
      }
      if (error instanceof FreeLLMError) {
        res.status(statusForFreeLLMError(error)).json({
          success: false,
          error: { code: error.kind.toUpperCase(), message: error.message },
          code: error.kind.toUpperCase(),
          message: error.message,
        });
        return;
      }
      logger.error('Unexpected AI chat error', { error: error instanceof Error ? error.message : 'unknown' });
      res.status(500).json({
        success: false,
        error: { code: 'INTERNAL_ERROR', message: 'Internal AI service error.' },
        code: 'INTERNAL_ERROR',
        message: 'Internal AI service error.',
      });
    }
  });

  router.get('/keys/status', (_req, res) => {
    sendOk(res, {
      configured: pool.size,
      keys: pool.snapshot(),
    });
  });

  return router;
}

export function createInternalAiRouter(llm: LlmAdapter | null): Router {
  const router = Router();

  const regenerate = asyncHandler(async (req, res) => {
    const body = z
      .object({
        patientId: z.string().optional(),
        goal: z.string().optional(),
        dietaryPreference: z.string().optional(),
        allergies: z.array(z.string()).optional(),
        dailyTargets: z.record(z.number()).optional(),
        currentPlan: z.record(z.unknown()).optional(),
      })
      .passthrough()
      .parse(req.body ?? {});
    const plan = await aiService.generateNutritionistPlan(body, llm);
    sendOk(res, plan);
  });

  router.post('/ai/nutritionist-plan/regenerate', requireInternal, regenerate);
  router.post('/ai/diet-plan/regenerate', requireInternal, regenerate);

  return router;
}
