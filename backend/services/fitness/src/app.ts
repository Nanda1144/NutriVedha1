import { Express, Router } from 'express';
import { createServiceApp } from '@nutrivedha/shared';
import { config } from './config/env.js';
import { userFitnessRouter } from './user.js';

export function createApp(): Express {
  const routes = Router();
  // The gateway strips /api/v1/fitness, so routes are served with and without it.
  const user = userFitnessRouter();
  routes.use('/api/v1/fitness', user);
  routes.use(user);
  return createServiceApp(config.serviceName, config.port, routes);
}
