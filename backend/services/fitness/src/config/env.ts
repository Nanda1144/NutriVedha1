import { loadBaseEnv, resolveServicePort } from '@nutrivedha/shared';

loadBaseEnv('fitness');

export const config = {
  serviceName: 'fitness',
  port: resolveServicePort('FITNESS_SERVICE_PORT', 3009, 'fitness'),
};
