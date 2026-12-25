import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { errorMiddleware, notFoundMiddleware, requestIdMiddleware } from '@nutrivedha/shared';
import { requestLogger } from './middleware/index.js';
import { checkDatabase, DatabaseCheck } from './repositories/health.repository.js';
import { healthRoutes } from './routes/health.routes.js';
import { internalRoutes } from './routes/internal.routes.js';

export function createApp(databaseCheck: DatabaseCheck = checkDatabase): Express {
  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(requestIdMiddleware);
  app.use(requestLogger);
  app.use(express.json({ limit: '1mb' }));
  app.use(healthRoutes(databaseCheck));
  app.use('/internal', internalRoutes);
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}
