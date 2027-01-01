import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { db, errorMiddleware, notFoundMiddleware, requestIdMiddleware, requestLoggerMiddleware } from '@nutrivedha/shared';
import { config } from './config/env.js';
import { createAdminRouter } from './admin.js';
import { createAdminRefreshRouter } from './adminRefresh.js';
import { createIdentityRouter, createInternalRouter } from './identity.js';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins.length ? config.corsOrigins : true, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(requestIdMiddleware);
  app.use(requestLoggerMiddleware);

  app.get('/health', async (_req, res) => {
    const healthy = await db.healthCheck();
    res.status(healthy ? 200 : 503).json({
      service: config.serviceName,
      status: healthy ? 'UP' : 'DEGRADED',
      port: config.port,
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      db: healthy ? 'UP' : 'DOWN',
    });
  });

  // Before the admin router, which requires a still-valid access token.
  app.use(['/admin', '/api/v1/admin'], createAdminRefreshRouter());
  const admin = createAdminRouter();
  app.use('/admin', admin);
  app.use('/api/v1/admin', admin);

  app.use('/internal/auth', createInternalRouter());
  // The gateway strips /api/v1/auth, so the same routes are also served from the root.
  const identity = createIdentityRouter();
  app.use('/api/v1/auth', identity);
  app.use(identity);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}
