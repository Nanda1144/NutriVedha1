import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import dotenv from 'dotenv';
import { db, errorMiddleware, notFoundMiddleware, requestIdMiddleware } from '@nutrivedha/shared';
import {
  createAdminTelemedicineRouter,
  createDoctorRouter,
  createInternalTelemedicineRouter,
  createPublicTelemedicineRouter,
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

  const port = Number(process.env.TELEMEDICINE_SERVICE_PORT ?? process.env.PORT ?? 3006);
  app.get('/health', async (_req: Request, res: Response) => {
    const dbHealthy = await db.healthCheck();
    res.status(dbHealthy ? 200 : 503).json({
      service: 'telemedicine',
      status: dbHealthy ? 'UP' : 'DEGRADED',
      port,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      db: dbHealthy ? 'UP' : 'DOWN',
    });
  });

  const publicRouter = createPublicTelemedicineRouter();
  const doctorRouter = createDoctorRouter();
  const adminRouter = createAdminTelemedicineRouter();
  const internalRouter = createInternalTelemedicineRouter();

  app.use('/api/v1/telemedicine', publicRouter);
  app.use('/api/v1/doctor', doctorRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/telemedicine', publicRouter);
  app.use('/doctor', doctorRouter);
  app.use('/admin', adminRouter);
  app.use('/internal', internalRouter);
  // Gateway may strip the full /api/v1/telemedicine prefix for public routes.
  app.use('/', publicRouter);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}
