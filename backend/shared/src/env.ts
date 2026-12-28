import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

let loadedFiles: string[] | undefined;
let cachedBaseEnv: BaseEnv | undefined;

export const optionalEnvString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().optional(),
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

export function envInt(defaultValue: number, minimum: number, maximum: number) {
  return z.preprocess(
    (value) => {
      if (value === undefined || value === null) return defaultValue;
      if (typeof value === 'string' && value.trim() === '') return defaultValue;
      return Number(value);
    },
    z.number().int().min(minimum).max(maximum),
  );
}

export function envBoolean(defaultValue: boolean) {
  return z.preprocess(
    (value) => {
      if (value === undefined || value === null) return defaultValue;
      if (typeof value === 'string' && value.trim() === '') return defaultValue;
      if (typeof value === 'boolean') return value;
      const normalized = String(value).trim().toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
      if (['false', '0', 'no', 'off'].includes(normalized)) return false;
      return value;
    },
    z.boolean(),
  );
}

export const baseEnvSchema = z
  .object({
    NODE_ENV: optionalEnvString.transform((value) => value ?? 'development'),
    DATABASE_URL: optionalEnvString,
    PGHOST: optionalEnvString,
    PGPORT: optionalInt(1, 65535),
    PGDATABASE: optionalEnvString,
    PGUSER: optionalEnvString,
    PGPASSWORD: optionalEnvString,
    PG_POOL_SIZE: optionalInt(1, 1000),
    JWT_SECRET: z.string().trim().min(8, 'must be at least 8 characters long'),
    INTERNAL_SERVICE_TOKEN: z.string().trim().min(8, 'must be at least 8 characters long'),
    CORS_ALLOWED_ORIGINS: optionalEnvString,
    TRUST_GATEWAY_HEADERS: envBoolean(false),
    INTERNAL_CALL_TIMEOUT_MS: optionalInt(100, 60000),
    SERVICE_NAME: optionalEnvString,
  })
  .superRefine((env, context) => {
    if (!env.DATABASE_URL && !(env.PGHOST && env.PGDATABASE && env.PGUSER)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL is required (or provide PGHOST, PGDATABASE, and PGUSER).',
      });
    }
    if (env.DATABASE_URL && !/^postgres(?:ql)?:\/\//i.test(env.DATABASE_URL)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'must start with postgres:// or postgresql://',
      });
    }
  });

export type BaseEnv = z.infer<typeof baseEnvSchema>;

/**
 * Loads root .env files before any module reads process.env. Values already set
 * in the process environment always take precedence over .env values.
 */
export function loadEnvFiles(startDir: string = process.cwd()): string[] {
  if (loadedFiles) {
    return loadedFiles;
  }

  const loaded: string[] = [];
  const visited = new Set<string>();
  let directory = path.resolve(startDir);

  while (!visited.has(directory)) {
    visited.add(directory);
    const candidate = path.join(directory, '.env');
    const isRepoRoot = fs.existsSync(path.join(directory, 'backend', 'shared', 'package.json'));

    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate, override: false });
      loaded.push(candidate);
    }

    if (isRepoRoot) {
      break;
    }

    const parent = path.dirname(directory);
    if (parent === directory) {
      break;
    }
    directory = parent;
  }

  loadedFiles = loaded;
  return loaded;
}

function formatIssues(issues: z.ZodIssue[]): string {
  return issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ');
}

export function parseServiceEnv<T extends z.ZodTypeAny>(schema: T, serviceName: string): z.infer<T> {
  const result = schema.safeParse(process.env);
  if (!result.success) {
    throw new Error(`[${serviceName}] Invalid environment configuration: ${formatIssues(result.error.issues)}`);
  }
  return result.data;
}

export function loadBaseEnv(serviceName = 'service'): BaseEnv {
  loadEnvFiles();
  if (cachedBaseEnv) {
    return cachedBaseEnv;
  }

  const result = baseEnvSchema.safeParse(process.env);
  if (!result.success) {
    throw new Error(`[${serviceName}] Invalid environment configuration: ${formatIssues(result.error.issues)}`);
  }

  cachedBaseEnv = result.data;
  return cachedBaseEnv;
}

export function resolveServicePort(name: string, fallback: number, serviceName = 'service'): number {
  const raw = (process.env[name] ?? process.env.PORT ?? '').trim();
  if (!raw) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`[${serviceName}] Invalid environment configuration: ${name}: must be an integer between 1 and 65535`);
  }
  return value;
}

export function parseCorsOrigins(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
