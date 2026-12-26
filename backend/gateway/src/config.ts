import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

let loaded = false;

/**
 * Loads the nearest .env files from the gateway working directory up to the
 * repository root. Process environment variables always take precedence.
 */
export function loadEnvFiles(startDir: string = process.cwd()): void {
  if (loaded) return;
  loaded = true;

  const visited = new Set<string>();
  let directory = path.resolve(startDir);
  while (!visited.has(directory)) {
    visited.add(directory);
    const candidate = path.join(directory, '.env');
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate, override: false });
    }
    if (fs.existsSync(path.join(directory, 'backend', 'shared', 'package.json'))) {
      break;
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
}

export function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function parseBoolean(value: string | undefined, fallback = false): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  const normalized = value.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

export const DEFAULT_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://localhost:5176',
  'http://localhost:5177',
  'http://localhost:5178',
  'http://localhost:5179',
];
