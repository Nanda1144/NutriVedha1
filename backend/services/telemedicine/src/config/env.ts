import path from 'node:path';
import { z } from 'zod';
import {
  envInt,
  loadBaseEnv,
  parseCorsOrigins,
  parseServiceEnv,
  resolveServicePort,
} from '@nutrivedha/shared';

const telemedicineEnvSchema = z.object({
  DOCTOR_DOC_MAX_MB: envInt(10, 1, 100),
});

const baseEnv = loadBaseEnv('telemedicine');
const serviceEnv = parseServiceEnv(telemedicineEnvSchema, 'telemedicine');
const meetingBaseUrl = (process.env.TELEMEDICINE_MEETING_BASE_URL ?? '').trim();

export const config = {
  serviceName: 'telemedicine' as const,
  port: resolveServicePort('TELEMEDICINE_SERVICE_PORT', 3006, 'telemedicine'),
  nodeEnv: baseEnv.NODE_ENV,
  corsOrigins: parseCorsOrigins(baseEnv.CORS_ALLOWED_ORIGINS),
  trustGatewayHeaders: baseEnv.TRUST_GATEWAY_HEADERS,
  internalCallTimeoutMs: baseEnv.INTERNAL_CALL_TIMEOUT_MS ?? 2500,
  doctorDocMaxMb: serviceEnv.DOCTOR_DOC_MAX_MB,
  doctorDocMaxBytes: serviceEnv.DOCTOR_DOC_MAX_MB * 1024 * 1024,
  doctorDocUploadDir:
    process.env.DOCTOR_DOC_UPLOAD_DIR?.trim() ||
    (process.env.UPLOAD_DIR?.trim()
      ? path.join(process.env.UPLOAD_DIR.trim(), 'doctor-documents')
      : path.join(process.cwd(), 'storage', 'doctor-documents')),
  meetingBaseUrl: meetingBaseUrl ? meetingBaseUrl.replace(/\/?$/, '/') : '',
  medicalServiceUrl: (process.env.MEDICAL_SERVICE_URL ?? 'http://localhost:3005').replace(/\/+$/, ''),
  notificationServiceUrl: (process.env.NOTIFICATION_SERVICE_URL ?? 'http://localhost:3010').replace(/\/+$/, ''),
};
