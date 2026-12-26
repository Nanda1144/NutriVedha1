import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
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
import { config } from '../config/env.js';
import {
  asyncHandler,
  badRequest,
  logger,
  parseOrThrow,
  requireAuth,
  requireInternal,
  requireRole,
  resolveAuth,
  sendOk,
} from '@nutrivedha/shared';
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
  aiImageUpload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'file', maxCount: 1 },
  ])(req, res, (err: unknown) => {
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
    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const imageFile = files?.image?.[0];
    const aliasFile = files?.file?.[0];
    if (imageFile && aliasFile) {
      next(badRequest('Upload a single image file.'));
      return;
    }
    req.file = imageFile ?? aliasFile;
    next();
  });
}

export function createAiRouter(client: FreeLLMClient, pool: ApiKeyPool, llm: LlmAdapter | null): Router {
  const router = Router();
  const controller = createAiController(llm);

  router.use(
    rateLimit({
      windowMs: 60_000,
      limit: config.aiRateLimitMaxRequests,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req) => resolveAuth(req)?.userId ?? req.ip ?? 'unknown',
      message: {
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many AI requests. Please retry shortly.' },
        code: 'RATE_LIMITED',
        message: 'Too many AI requests. Please retry shortly.',
      },
    }),
  );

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

  router.post('/chat', requireAuth, async (req, res) => {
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

  router.get('/keys/status', requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), (_req, res) => {
    sendOk(res, {
      configured: pool.size,
      keys: pool.snapshot(),
    });
  });

  return router;
}

export function createInternalAiRouter(llm: LlmAdapter | null): Router {
  const router = Router();

  const regenerateRequestSchema = z
    .object({
      patientId: z.string().trim().guid().optional(),
      goal: z.string().trim().min(1).max(500).optional(),
      dietaryPreference: z.string().trim().max(100).optional(),
      allergies: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
      dailyTargets: z
        .object({
          calories: z.number().finite().min(0).max(20000).optional(),
          protein: z.number().finite().min(0).max(1000).optional(),
          carbs: z.number().finite().min(0).max(2000).optional(),
          fat: z.number().finite().min(0).max(1000).optional(),
          fibre: z.number().finite().min(0).max(500).optional(),
          waterLitres: z.number().finite().min(0).max(20).optional(),
        })
        .strict()
        .optional(),
      currentPlan: z.record(z.string(), z.unknown()).optional(),
    })
    .strict();

  const regenerate = asyncHandler(async (req, res) => {
    const body = parseOrThrow(regenerateRequestSchema, req.body ?? {});
    const plan = await aiService.generateNutritionistPlan(body, llm);
    sendOk(res, plan);
  });

  router.post('/ai/nutritionist-plan/regenerate', requireInternal, regenerate);
  router.post('/ai/diet-plan/regenerate', requireInternal, regenerate);

  return router;
}
