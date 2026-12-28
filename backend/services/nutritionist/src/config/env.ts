import path from 'node:path';
import { z } from 'zod';
import {
  envInt,
  loadBaseEnv,
  parseCorsOrigins,
  parseServiceEnv,
  resolveServicePort,
} from '@nutrivedha/shared';

const nutritionistEnvSchema = z.object({
  NUTRITIONIST_DOC_MAX_MB: envInt(10, 1, 100),
});

const baseEnv = loadBaseEnv('nutritionist');
const serviceEnv = parseServiceEnv(nutritionistEnvSchema, 'nutritionist');

export const config = {
  serviceName: 'nutritionist' as const,
  port: resolveServicePort('NUTRITIONIST_SERVICE_PORT', 3012, 'nutritionist'),
  nodeEnv: baseEnv.NODE_ENV,
  corsOrigins: parseCorsOrigins(baseEnv.CORS_ALLOWED_ORIGINS),
  trustGatewayHeaders: baseEnv.TRUST_GATEWAY_HEADERS,
  internalCallTimeoutMs: baseEnv.INTERNAL_CALL_TIMEOUT_MS ?? 2500,
  nutritionistDocMaxMb: serviceEnv.NUTRITIONIST_DOC_MAX_MB,
  nutritionistDocMaxBytes: serviceEnv.NUTRITIONIST_DOC_MAX_MB * 1024 * 1024,
  nutritionistDocUploadDir:
    process.env.NUTRITIONIST_DOC_UPLOAD_DIR?.trim() ||
    (process.env.UPLOAD_DIR?.trim()
      ? path.join(process.env.UPLOAD_DIR.trim(), 'nutritionist-documents')
      : path.join(process.cwd(), 'storage', 'nutritionist-documents')),
  aiServiceUrl: (process.env.AI_SERVICE_URL ?? 'http://localhost:3003').replace(/\/+$/, ''),
  notificationServiceUrl: (process.env.NOTIFICATION_SERVICE_URL ?? 'http://localhost:3010').replace(/\/+$/, ''),
};
