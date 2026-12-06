import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { decryptSecret, Secret } from '../utils/crypto.js';
import { registerSecret, registerSecretObject } from '../utils/logger.js';

export interface FreeLLMKeyConfig {
  id: string;
  secret: Secret;
}

export interface AiServiceConfig {
  baseUrl: string;
  model: string;
  timeoutMs: number;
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

function loadEnvFiles(): string[] {
  const loaded: string[] = [];
  const visited = new Set<string>();
  let directory = process.cwd();

  while (!visited.has(directory)) {
    visited.add(directory);
    const candidate = path.join(directory, '.env');

    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate });
      loaded.push(candidate);
    }

    const parent = path.dirname(directory);
    if (parent === directory) {
      break;
    }
    directory = parent;
  }

  return loaded;
}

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

function loadKeys(masterKey: string, issues: string[]): FreeLLMKeyConfig[] {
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

    try {
      const plaintext = decryptSecret(raw.trim(), masterKey);
      const secret = new Secret(plaintext);
      registerSecretObject(secret);
      keys.push({ id: `key-${index}`, secret });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown decryption error';
      issues.push(`${name} could not be decrypted (${message}). Re-encrypt it with scripts/encrypt-secret.mjs.`);
    }
  }

  return keys;
}

function loadConfig(): AiServiceConfig {
  loadEnvFiles();

  const issues: string[] = [];
  const masterKey = (process.env.FREELLM_KEYS_MASTER_KEY ?? '').trim();
  if (masterKey) {
    registerSecret(masterKey);
  }

  const keys = loadKeys(masterKey, issues);
  const timeoutMs = readInt('FREELLM_TIMEOUT_MS', 60000, 1000);

  return {
    baseUrl: normalizeBaseUrl(readString('FREELLM_BASE_URL', DEFAULT_BASE_URL), issues),
    model: readString('FREELLM_MODEL', DEFAULT_MODEL),
    timeoutMs,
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
