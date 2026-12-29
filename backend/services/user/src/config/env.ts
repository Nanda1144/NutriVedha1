import { loadBaseEnv, parseCorsOrigins, resolveServicePort } from '@nutrivedha/shared';

loadBaseEnv('user');

export const config = {
  serviceName: 'user',
  port: resolveServicePort('USER_SERVICE_PORT', 3002, 'user'),
  corsOrigins: parseCorsOrigins(process.env.CORS_ALLOWED_ORIGINS),
};
