import { loadBaseEnv, resolveServicePort } from '@nutrivedha/shared';

loadBaseEnv('marketplace');

export const config = {
  serviceName: 'marketplace',
  port: resolveServicePort('MARKETPLACE_SERVICE_PORT', 3007, 'marketplace'),
};
