// Common Express bootstrap for the Member 3 services.
import cors from 'cors';
import express, { Express, Router } from 'express';
import helmet from 'helmet';
import { db } from './db.js';
import { errorMiddleware, notFoundMiddleware } from './errors.js';
import { requestIdMiddleware } from './http.js';
import { logger, requestLoggerMiddleware } from './logger.js';
import { parseCorsOrigins } from './env.js';
import { registerGracefulShutdown } from './shutdown.js';

export function createServiceApp(name: string, port: number, routes: Router): Express {
  const app = express();
  const origins = parseCorsOrigins(process.env.CORS_ALLOWED_ORIGINS);
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: origins.length ? origins : true, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(requestIdMiddleware);
  app.use(requestLoggerMiddleware);
  app.get('/health', async (_req, res) => {
    const healthy = await db.healthCheck();
    res.status(healthy ? 200 : 503).json({
      service: name, status: healthy ? 'UP' : 'DEGRADED', port, db: healthy ? 'UP' : 'DOWN',
      timestamp: new Date().toISOString(), uptimeSeconds: Math.floor(process.uptime()),
    });
  });
  app.use(routes);
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}

export function startService(name: string, port: number, app: Express): void {
  process.env.SERVICE_NAME = process.env.SERVICE_NAME || name;
  const server = app.listen(port, () => logger.info('service listening', { port, service: name }));
  server.on('error', (error: Error) => {
    logger.error('HTTP server error', { service: name, error: error.message });
    process.exit(1);
  });
  registerGracefulShutdown(server, name);
}
