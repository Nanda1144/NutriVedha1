import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import dotenv from 'dotenv';
import {
  db,
  errorMiddleware,
  notFoundMiddleware,
  requestIdMiddleware,
} from '@nutrivedha/shared';
import { createAiRouter, createInternalAiRouter } from './routes/ai.routes.js';
import { createFreeLLMClient } from './services/freellm.service.js';
import { createKeyPool } from './services/keyPool.js';
import { createLlmAdapter } from './adapters/llm.adapter.js';
import { config } from './config/env.js';

dotenv.config();

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  const keyPool = createKeyPool(config.keys, {
    maxConcurrencyPerKey: config.maxConcurrencyPerKey,
    cooldownMs: config.cooldownMs,
    rateLimitCooldownMs: config.rateLimitCooldownMs,
    authDisableMs: config.authDisableMs,
    queueTimeoutMs: config.queueTimeoutMs,
  });
  const freeLLM = createFreeLLMClient(keyPool, config);
  const llm = createLlmAdapter(freeLLM, keyPool.size > 0);
  const aiRouter = createAiRouter(freeLLM, keyPool, llm);

  app.use(helmet());
  const origins = (process.env.CORS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.use(cors({ origin: origins.length ? origins : true, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(requestIdMiddleware);

  const port = Number(process.env.AI_SERVICE_PORT ?? process.env.PORT ?? 3003);
  app.get('/health', async (_req: Request, res: Response) => {
    const dbHealthy = await db.healthCheck();
    res.status(dbHealthy ? 200 : 503).json({
      service: 'ai',
      status: dbHealthy ? 'UP' : 'DEGRADED',
      port,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      db: dbHealthy ? 'UP' : 'DOWN',
      ai: {
        provider: 'freellm',
        keysConfigured: keyPool.size,
        fallback: 'deterministic-ayurvedic-rules',
      },
    });
  });

  app.use('/api/v1/ai', aiRouter);
  // The API gateway strips the /api/v1/ai prefix before forwarding to this service.
  app.use('/', aiRouter);
  app.use('/internal', createInternalAiRouter(llm));

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}
