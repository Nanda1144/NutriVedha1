import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const migrationPath = path.join(repoRoot, 'database', 'migrations', '002_clinical_and_nutrition.sql');

dotenv.config({ path: path.join(repoRoot, '.env'), override: false });

if (process.argv.includes('--help')) {
  console.log('Usage: npm run --prefix backend db:migrate:member2');
  console.log('Applies database/migrations/002_clinical_and_nutrition.sql inside a transaction.');
  console.log('Uses DATABASE_URL (and optional PG* overrides) from the root .env.');
  process.exit(0);
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('[migrate] DATABASE_URL is required. Set it in the root .env or process environment.');
  process.exit(1);
}

const sql = await fs.readFile(migrationPath, 'utf8');
const client = new pg.Client({
  connectionString,
  host: process.env.PGHOST || undefined,
  port: process.env.PGPORT ? Number(process.env.PGPORT) : undefined,
  database: process.env.PGDATABASE || undefined,
  user: process.env.PGUSER || undefined,
  password: process.env.PGPASSWORD || undefined,
});

try {
  await client.connect();
  await client.query('BEGIN');
  await client.query(sql);
  await client.query('COMMIT');
  console.log(`[migrate] Applied ${path.relative(repoRoot, migrationPath)} successfully.`);
} catch (error) {
  try {
    await client.query('ROLLBACK');
  } catch {
    // Ignore rollback errors so the original failure is surfaced.
  }
  console.error('[migrate] Failed to apply migration 002:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
