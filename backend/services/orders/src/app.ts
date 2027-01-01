import { Express, Router } from 'express';
import { createServiceApp, providerRouter } from '@nutrivedha/shared';
import { config } from './config/env.js';
import { adminOrderRouter, userOrderRouter } from './orders.routes.js';

export function createApp(): Express {
  const routes = Router();
  // The gateway strips /api/v1, so every route is served with and without it.
  routes.use(['/admin/orders', '/api/v1/admin/orders'], adminOrderRouter());
  routes.use(['/admin/delivery-partners', '/api/v1/admin/delivery-partners'], providerRouter({
    kind: 'DELIVERY_PARTNER', table: 'delivery_partners', documents: 'delivery_partner_documents',
    read: ['delivery:read'], verify: ['delivery:verify'],
  }));
  const orders = userOrderRouter();
  routes.use('/api/v1/orders', orders);
  routes.use(orders);
  return createServiceApp(config.serviceName, config.port, routes);
}
