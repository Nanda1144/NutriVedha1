import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import dotenv from 'dotenv';
import {
  badRequest,
  db,
  errorMiddleware,
  notFoundMiddleware,
  requestIdMiddleware,
} from '@nutrivedha/shared';
import { createReportRouter } from './routes/report.routes.js';
import { createInternalRouter } from './routes/internal.routes.js';

dotenv.config();

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());
  const origins = (process.env.CORS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.use(cors({ origin: origins.length ? origins : true, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(requestIdMiddleware);

  const port = Number(process.env.MEDICAL_SERVICE_PORT ?? process.env.PORT ?? 3005);
  app.get('/health', async (_req: Request, res: Response) => {
    const dbHealthy = await db.healthCheck();
    res.status(dbHealthy ? 200 : 503).json({
      service: 'medical',
      status: dbHealthy ? 'UP' : 'DEGRADED',
      port,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      db: dbHealthy ? 'UP' : 'DOWN',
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
