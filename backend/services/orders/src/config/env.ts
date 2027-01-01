import { loadBaseEnv, resolveServicePort } from '@nutrivedha/shared';

loadBaseEnv('orders');

export const config = {
  serviceName: 'orders',
  port: resolveServicePort('ORDERS_SERVICE_PORT', 3008, 'orders'),
};
