import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import dotenv from 'dotenv';
import { db, errorMiddleware, notFoundMiddleware, requestIdMiddleware } from '@nutrivedha/shared';
import {
  createAdminNutritionistRouter,
  createInternalNutritionistRouter,
  createNutritionistRouter,
} from './routes/index.js';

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
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(requestIdMiddleware);

  const port = Number(process.env.NUTRITIONIST_SERVICE_PORT ?? process.env.PORT ?? 3012);
  app.get('/health', async (_req: Request, res: Response) => {
    const dbHealthy = await db.healthCheck();
    res.status(dbHealthy ? 200 : 503).json({
      service: 'nutritionist',
      status: dbHealthy ? 'UP' : 'DEGRADED',
      port,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      db: dbHealthy ? 'UP' : 'DOWN',
    });
  });

  const nutritionistRouter = createNutritionistRouter();
  const adminRouter = createAdminNutritionistRouter();
  const internalRouter = createInternalNutritionistRouter();

  app.use('/api/v1/nutritionist', nutritionistRouter);
  app.use('/nutritionist', nutritionistRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/admin', adminRouter);
  app.use('/internal', internalRouter);
  // Gateway strips the /api/v1/nutritionist prefix before forwarding.
  app.use('/', nutritionistRouter);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}
