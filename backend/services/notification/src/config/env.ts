import {
  loadBaseEnv,
  parseCorsOrigins,
  resolveServicePort,
} from '@nutrivedha/shared';

loadBaseEnv('notification');

export const config = {
  serviceName: 'notification',
  port: resolveServicePort('NOTIFICATION_SERVICE_PORT', 3010, 'notification'),
  corsOrigins: parseCorsOrigins(process.env.CORS_ALLOWED_ORIGINS),
};
