import { loadBaseEnv, parseCorsOrigins, resolveServicePort } from '@nutrivedha/shared';

loadBaseEnv('auth');

export const config = {
  serviceName: 'auth',
  port: resolveServicePort('AUTH_SERVICE_PORT', 3001, 'auth'),
  corsOrigins: parseCorsOrigins(process.env.CORS_ALLOWED_ORIGINS),
};
