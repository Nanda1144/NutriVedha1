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
import {
  createAdminNutritionistRouter,
  createInternalNutritionistRouter,
  createNutritionistRouter,
} from './routes/index.js';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins.length ? config.corsOrigins : false, credentials: true }));
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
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
