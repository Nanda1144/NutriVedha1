import { z } from 'zod';
import {
  envInt,
  loadBaseEnv,
  parseCorsOrigins,
  parseServiceEnv,
  resolveServicePort,
} from '@nutrivedha/shared';
import { isValidMasterKey } from '../utils/crypto.js';

const medicalEnvSchema = z.object({
  MEDICAL_ENCRYPTION_KEY: z
    .string()
    .trim()
    .refine(isValidMasterKey, 'must decode to exactly 32 random bytes'),
  MEDICAL_ENCRYPTION_KEY_VERSION: envInt(1, 1, 99),
  MEDICAL_STORAGE_PROVIDER: z.preprocess(
    (value) => {
      if (value === undefined || value === null) return 'database';
      if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        return normalized === '' ? 'database' : normalized;
      }
      return value;
    },
    z.enum(['database']),
  ),
  UPLOAD_MAX_FILE_SIZE_MB: envInt(5, 1, 5),
});

const baseEnv = loadBaseEnv('medical');
const serviceEnv = parseServiceEnv(medicalEnvSchema, 'medical');

for (const [name, value] of Object.entries(process.env)) {
  if (!/^MEDICAL_ENCRYPTION_KEY_V\d+$/.test(name)) continue;
  if (typeof value !== 'string' || !value.trim()) continue;
  if (!isValidMasterKey(value)) {
    throw new Error(
      `[medical] Invalid environment configuration: ${name}: must decode to exactly 32 random bytes`,
    );
  }
}

export const config = {
  serviceName: 'medical' as const,
  port: resolveServicePort('MEDICAL_SERVICE_PORT', 3005, 'medical'),
  nodeEnv: baseEnv.NODE_ENV,
  corsOrigins: parseCorsOrigins(baseEnv.CORS_ALLOWED_ORIGINS),
  trustGatewayHeaders: baseEnv.TRUST_GATEWAY_HEADERS,
  internalCallTimeoutMs: baseEnv.INTERNAL_CALL_TIMEOUT_MS ?? 2500,
  encryptionKeyVersion: serviceEnv.MEDICAL_ENCRYPTION_KEY_VERSION,
  storageProvider: serviceEnv.MEDICAL_STORAGE_PROVIDER,
  uploadMaxFileSizeMb: serviceEnv.UPLOAD_MAX_FILE_SIZE_MB,
  uploadMaxFileSizeBytes: serviceEnv.UPLOAD_MAX_FILE_SIZE_MB * 1024 * 1024,
};
