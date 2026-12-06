import { Router } from 'express';
import { z } from 'zod';
import { AllKeysUnavailableError, FreeLLMError } from '../errors.js';
import type { FreeLLMClient } from '../services/freellm.service.js';
import type { ApiKeyPool } from '../services/keyPool.js';
import { logger, redactText } from '../utils/logger.js';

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

export function createAiRouter(client: FreeLLMClient, pool: ApiKeyPool): Router {
  const router = Router();

  router.post('/chat', async (req, res) => {
    const parsed = chatSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: 'Invalid request payload.',
        code: 'VALIDATION_FAILED',
      });
      return;
    }

    try {
      const result = await client.chat(parsed.data);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      if (error instanceof AllKeysUnavailableError) {
        if (error.retryAfterMs > 0) {
          res.setHeader('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterMs / 1000))));
        }
        res.status(503).json({
          success: false,
          error: error.message,
          code: 'AI_UNAVAILABLE',
        });
        return;
      }

      if (error instanceof FreeLLMError) {
        res.status(statusForFreeLLMError(error)).json({
          success: false,
          error: redactText(error.message),
          code: error.kind.toUpperCase(),
        });
        return;
      }

      logger.error('Unexpected AI route error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal AI service error.',
        code: 'INTERNAL_ERROR',
      });
    }
  });

  router.get('/keys/status', (_req, res) => {
    res.status(200).json({
      success: true,
      data: {
        configured: pool.size,
        keys: pool.snapshot(),
      },
    });
  });

  return router;
}
