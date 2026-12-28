import { z } from 'zod';
import {
  envInt,
  loadBaseEnv,
  parseCorsOrigins,
  parseServiceEnv,
  resolveServicePort,
} from '@nutrivedha/shared';
import { decryptSecret, isEncrypted, Secret } from '../utils/crypto.js';
import { registerSecret, registerSecretObject } from '../utils/logger.js';

export interface FreeLLMKeyConfig {
  id: string;
  secret: Secret;
}

export interface AiServiceConfig {
  serviceName: 'ai';
  port: number;
  nodeEnv: string;
  corsOrigins: string[];
  trustGatewayHeaders: boolean;
  provider: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  llmTimeoutMs: number;
  imageMaxMb: number;
  imageMaxBytes: number;
  aiRateLimitMaxRequests: number;
  dietMaxWeeklyBudgetInr: number;
  nutritionistServiceUrl: string;
  medicalServiceUrl: string;
  maxConcurrencyPerKey: number;
  cooldownMs: number;
  rateLimitCooldownMs: number;
  authDisableMs: number;
  queueTimeoutMs: number;
  keys: FreeLLMKeyConfig[];
  issues: string[];
}

const DEFAULT_BASE_URL = 'http://localhost:3001/v1';
const DEFAULT_MODEL = 'auto';
const MAX_KEY_SLOTS = 5;

const optionalString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).max(200).optional(),
);

function optionalInt(minimum: number, maximum: number) {
  return z.preprocess(
    (value) => {
      if (value === undefined || value === null) return undefined;
      if (typeof value === 'string' && value.trim() === '') return undefined;
      return Number(value);
    },
    z.number().int().min(minimum).max(maximum).optional(),
  );
}

const aiEnvSchema = z.object({
  AI_PROVIDER: optionalString.transform((value) => value ?? 'freellm'),
  AI_PROVIDER_MODEL: optionalString,
  AI_PROVIDER_TIMEOUT_MS: optionalInt(1000, 120000),
  AI_IMAGE_MAX_MB: envInt(5, 1, 50),
  AI_LLM_TIMEOUT_MS: envInt(8000, 1000, 120000),
  AI_RATE_LIMIT_MAX_REQUESTS: envInt(60, 1, 10000),
  AI_DIET_MAX_WEEKLY_BUDGET_INR: envInt(100000, 1, 100000000),
});

function readString(name: string, fallback: string): string {
  const value = process.env[name];
  if (typeof value !== 'string' || value.trim() === '') {
    return fallback;
  }
  return value.trim();
}

function readInt(name: string, fallback: number, minimum: number): number {
  const raw = process.env[name];
  if (typeof raw !== 'string' || raw.trim() === '') {
    return fallback;
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < minimum) {
    return fallback;
  }
  return Math.floor(parsed);
}

function normalizeBaseUrl(raw: string, issues: string[]): string {
  const trimmed = raw.replace(/\/+$/, '');

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      issues.push('FREELLM_BASE_URL must use http or https; falling back to the default endpoint.');
      return DEFAULT_BASE_URL;
    }
    return trimmed;
  } catch {
    issues.push('FREELLM_BASE_URL is not a valid URL; falling back to the default endpoint.');
    return DEFAULT_BASE_URL;
  }
}

function addKey(
  keys: FreeLLMKeyConfig[],
  id: string,
  rawValue: string,
  masterKey: string,
  issues: string[],
  sourceName: string,
): void {
  try {
    const plaintext = isEncrypted(rawValue) ? decryptSecret(rawValue, masterKey) : rawValue;
    if (!plaintext) {
      throw new Error('provider credential is empty.');
    }
    const secret = new Secret(plaintext);
    registerSecretObject(secret);
    keys.push({ id, secret });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown decryption error';
    issues.push(`${sourceName} could not be loaded (${message}).`);
  }
}

function loadCanonicalProviderKeys(masterKey: string, issues: string[]): FreeLLMKeyConfig[] {
  const keys: FreeLLMKeyConfig[] = [];
  const raw = (process.env.AI_PROVIDER_API_KEY ?? '').trim();
  if (!raw) return keys;

  const values = raw.split(',').map((value) => value.trim()).filter(Boolean);
  values.forEach((value, index) => {
    if (isEncrypted(value) && !masterKey) {
      issues.push(
        `AI_PROVIDER_API_KEY is encrypted but FREELLM_KEYS_MASTER_KEY is missing; the key was ignored.`,
      );
      return;
    }
    addKey(keys, `provider-key-${index + 1}`, value, masterKey, issues, 'AI_PROVIDER_API_KEY');
  });
  return keys;
}

function loadLegacyProviderKeys(masterKey: string, issues: string[]): FreeLLMKeyConfig[] {
  const keys: FreeLLMKeyConfig[] = [];

  for (let index = 1; index <= MAX_KEY_SLOTS; index += 1) {
    const name = `FREELLM_API_KEY_${index}`;
    const raw = process.env[name];
    if (typeof raw !== 'string' || raw.trim() === '') {
      continue;
    }

    if (!masterKey) {
      issues.push(`${name} is set but FREELLM_KEYS_MASTER_KEY is missing; the key was ignored.`);
      continue;
    }

    addKey(keys, `key-${index}`, raw.trim(), masterKey, issues, name);
  }

  return keys;
}

function loadConfig(): AiServiceConfig {
  const baseEnv = loadBaseEnv('ai');
  const serviceEnv = parseServiceEnv(aiEnvSchema, 'ai');

  const issues: string[] = [];
  const masterKey = (process.env.FREELLM_KEYS_MASTER_KEY ?? '').trim();
  if (masterKey) {
    registerSecret(masterKey);
  }

  const hasCanonicalKey = Boolean((process.env.AI_PROVIDER_API_KEY ?? '').trim());
  const keys = hasCanonicalKey
    ? loadCanonicalProviderKeys(masterKey, issues)
    : loadLegacyProviderKeys(masterKey, issues);
  const timeoutMs = serviceEnv.AI_PROVIDER_TIMEOUT_MS ?? readInt('FREELLM_TIMEOUT_MS', 60000, 1000);
  const llmTimeoutMs = serviceEnv.AI_PROVIDER_TIMEOUT_MS ?? serviceEnv.AI_LLM_TIMEOUT_MS;
  const imageMaxMb = Math.min(serviceEnv.AI_IMAGE_MAX_MB, 5);

  return {
    serviceName: 'ai',
    port: resolveServicePort('AI_SERVICE_PORT', 3003, 'ai'),
    nodeEnv: baseEnv.NODE_ENV,
    corsOrigins: parseCorsOrigins(baseEnv.CORS_ALLOWED_ORIGINS),
    trustGatewayHeaders: baseEnv.TRUST_GATEWAY_HEADERS,
    provider: serviceEnv.AI_PROVIDER,
    baseUrl: normalizeBaseUrl(readString('FREELLM_BASE_URL', DEFAULT_BASE_URL), issues),
    model: serviceEnv.AI_PROVIDER_MODEL ?? readString('FREELLM_MODEL', DEFAULT_MODEL),
    timeoutMs,
    llmTimeoutMs,
    imageMaxMb,
    imageMaxBytes: imageMaxMb * 1024 * 1024,
    aiRateLimitMaxRequests: serviceEnv.AI_RATE_LIMIT_MAX_REQUESTS,
    dietMaxWeeklyBudgetInr: serviceEnv.AI_DIET_MAX_WEEKLY_BUDGET_INR,
    nutritionistServiceUrl: (process.env.NUTRITIONIST_SERVICE_URL ?? 'http://localhost:3012').replace(/\/+$/, ''),
    medicalServiceUrl: (process.env.MEDICAL_SERVICE_URL ?? 'http://localhost:3005').replace(/\/+$/, ''),
    maxConcurrencyPerKey: readInt('FREELLM_MAX_CONCURRENCY_PER_KEY', 2, 1),
    cooldownMs: readInt('FREELLM_KEY_COOLDOWN_MS', 15000, 1000),
    rateLimitCooldownMs: readInt('FREELLM_KEY_RATE_LIMIT_COOLDOWN_MS', 60000, 1000),
    authDisableMs: readInt('FREELLM_KEY_AUTH_DISABLE_MS', 300000, 1000),
    queueTimeoutMs: timeoutMs,
    keys,
    issues,
  };
}

export const config: AiServiceConfig = loadConfig();
