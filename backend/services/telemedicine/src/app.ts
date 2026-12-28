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
  createAdminTelemedicineRouter,
  createDoctorRouter,
  createInternalTelemedicineRouter,
  createPublicTelemedicineRouter,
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
