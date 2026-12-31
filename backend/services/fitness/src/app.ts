import { Express, Router } from 'express';
import { createServiceApp, providerRouter } from '@nutrivedha/shared';
import { config } from './config/env.js';
import { partnerRouter } from './partner/index.js';
import { userFitnessRouter } from './user.js';

export function createApp(): Express {
  const routes = Router();
  // The gateway strips /api/v1/fitness, so routes are served with and without it.
  const user = userFitnessRouter();
  routes.use('/api/v1/fitness', user);
  routes.use(user);
  routes.use(['/admin/fitness-partners', '/api/v1/admin/fitness-partners'], providerRouter({
    kind: 'FITNESS_PARTNER', table: 'fitness_partner_profiles', documents: 'fitness_partner_documents',
    read: ['trainers:read'], verify: ['trainers:verify'],
  }));
  const partners = partnerRouter();
  routes.use(['/api/v1/fitness-partner', '/fitness-partner'], partners);
  routes.use(partners);
  return createServiceApp(config.serviceName, config.port, routes);
}
