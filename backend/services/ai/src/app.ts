import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import {
  db,
  errorMiddleware,
  notFoundMiddleware,
  requestIdMiddleware,
  requestLoggerMiddleware,
} from '@nutrivedha/shared';
import { config } from './config/env.js';
import { createAiRouter, createInternalAiRouter } from './routes/ai.routes.js';
import { createFreeLLMClient } from './services/freellm.service.js';
import { createKeyPool } from './services/keyPool.js';
import { createLlmAdapter } from './adapters/llm.adapter.js';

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
  app.use(cors({ origin: config.corsOrigins.length ? config.corsOrigins : false, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(requestIdMiddleware);
  app.use(requestLoggerMiddleware);

  app.get('/health', async (_req: Request, res: Response) => {
    const dbHealthy = await db.healthCheck();
    res.setHeader('Cache-Control', 'no-store');
    res.status(dbHealthy ? 200 : 503).json({
      service: config.serviceName,
      status: dbHealthy ? 'UP' : 'DEGRADED',
      port: config.port,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      db: dbHealthy ? 'UP' : 'DOWN',
      ai: {
        provider: config.provider,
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
