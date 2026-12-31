import { Express, Router } from 'express';
import { createServiceApp, providerRouter } from '@nutrivedha/shared';
import { adminCategoryRouter, adminProductRouter } from './admin.js';
import { catalogRouter } from './catalog.js';
import { config } from './config/env.js';
import { internalRouter } from './internal.js';

export function createApp(): Express {
  const routes = Router();
  routes.use('/internal/marketplace', internalRouter());
  // The gateway strips /api/v1, so every route is served with and without it.
  const sellers = providerRouter({
    kind: 'SELLER', table: 'sellers', documents: 'seller_documents', read: ['providers:read'], verify: ['providers:verify'],
  });
  const products = adminProductRouter();
  const categories = adminCategoryRouter();
  routes.use(['/admin/marketplace/products', '/api/v1/admin/marketplace/products'], products);
  routes.use(['/admin/categories', '/api/v1/admin/categories'], categories);
  routes.use(['/admin/sellers', '/api/v1/admin/sellers'], sellers);
  const catalog = catalogRouter();
  routes.use('/api/v1/marketplace', catalog);
  routes.use(catalog);
  return createServiceApp(config.serviceName, config.port, routes);
}
