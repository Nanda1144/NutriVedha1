import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import {
  badRequest,
  db,
  errorMiddleware,
  notFoundMiddleware,
  requestIdMiddleware,
  requestLoggerMiddleware,
} from '@nutrivedha/shared';
import { config } from './config/env.js';
import { createReportRouter } from './routes/report.routes.js';
import { createInternalRouter } from './routes/internal.routes.js';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins.length ? config.corsOrigins : false, credentials: true }));
  // Internal AI screening saves carry a base64-encoded image up to 5 MB.
  app.use('/internal/medical/reports/ai-screening', express.json({ limit: '8mb' }));
  app.use('/internal/reports/ai-screening', express.json({ limit: '8mb' }));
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
      storage: config.storageProvider,
      encryptionKeyVersion: config.encryptionKeyVersion,
    });
  });

  const reportRouter = createReportRouter();
  app.use('/api/v1/medical', reportRouter);
  // Gateway strips the matched /api/v1/medical prefix before forwarding.
  app.use('/', reportRouter);

  app.use('/internal/medical', createInternalRouter());
  // Allow internal calls without the /internal prefix only when mounting directly in tests.
  app.use('/internal', createInternalRouter());

  app.use(notFoundMiddleware);
  app.use((err: unknown, req: Request, res: Response, next: (error: unknown) => void) => {
    if (err instanceof Error && (err.message.includes('Unsupported file type') || err.message.includes('File exceeds'))) {
      next(badRequest(err.message));
      return;
    }
    next(err);
  });
  app.use(errorMiddleware);

  return app;
}
