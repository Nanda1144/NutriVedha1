import {
  loadBaseEnv,
  parseCorsOrigins,
  resolveServicePort,
} from '@nutrivedha/shared';

loadBaseEnv('analytics');

export const config = {
  serviceName: 'analytics',
  port: resolveServicePort('ANALYTICS_SERVICE_PORT', 3011, 'analytics'),
  corsOrigins: parseCorsOrigins(process.env.CORS_ALLOWED_ORIGINS),
};
