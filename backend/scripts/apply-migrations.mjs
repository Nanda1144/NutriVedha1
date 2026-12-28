import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const migrationsDir = path.join(repoRoot, 'database', 'migrations');

dotenv.config({ path: path.join(repoRoot, '.env'), override: false });

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: npm run --prefix backend db:migrate [-- --force] [migration-file ...]');
  console.log('Applies all pending database/migrations/*.sql files in filename order inside transactions.');
  console.log('Uses DATABASE_URL (and optional PG* overrides) from the root .env.');
  console.log('Migrations are tracked in nutrivedha_schema_migrations by filename + sha256 checksum.');
  process.exit(0);
}

const force = args.includes('--force');
const requested = args.filter((arg) => !arg.startsWith('--'));
const connectionString = process.env.DATABASE_URL;
if (!connectionString && !process.env.PGHOST) {
  console.error('[migrate] DATABASE_URL is required. Set it in the root .env or process environment.');
  process.exit(1);
}

const clientConfig = {
  connectionString,
  host: process.env.PGHOST || undefined,
  port: process.env.PGPORT ? Number(process.env.PGPORT) : undefined,
  database: process.env.PGDATABASE || undefined,
  user: process.env.PGUSER || undefined,
  password: process.env.PGPASSWORD || undefined,
};

const allFiles = (await fs.readdir(migrationsDir))
  .filter((name) => name.endsWith('.sql'))
  .sort((a, b) => a.localeCompare(b));

const selected = requested.length
  ? requested.map((name) => {
      const resolved = path.basename(name);
      if (!allFiles.includes(resolved)) {
        console.error(`[migrate] Unknown migration: ${name}`);
        process.exit(1);
      }
      return resolved;
    })
  : allFiles;

if (!selected.length) {
  console.log('[migrate] No migrations found.');
  process.exit(0);
}

const client = new pg.Client(clientConfig);
let locked = false;

try {
  await client.connect();
  await client.query('SELECT pg_advisory_lock(hashtext($1))', ['nutrivedha_schema_migrations']);
  locked = true;
  await client.query(`
    CREATE TABLE IF NOT EXISTS nutrivedha_schema_migrations (
      filename TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  for (const filename of selected) {
    const filePath = path.join(migrationsDir, filename);
    const sql = await fs.readFile(filePath, 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');
    const existing = await client.query(
      'SELECT checksum FROM nutrivedha_schema_migrations WHERE filename = $1',
      [filename],
    );
    const previous = existing.rows[0]?.checksum;
    if (!force && previous === checksum) {
      console.log(`[migrate] Skipping ${filename} (already applied).`);
      continue;
    }

    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        `INSERT INTO nutrivedha_schema_migrations (filename, checksum, applied_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP)
         ON CONFLICT (filename) DO UPDATE
           SET checksum = EXCLUDED.checksum, applied_at = CURRENT_TIMESTAMP`,
        [filename, checksum],
      );
      await client.query('COMMIT');
      console.log(`[migrate] ${previous ? 'Re-applied' : 'Applied'} ${filename}.`);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      console.error(`[migrate] Failed to apply ${filename}:`, error instanceof Error ? error.message : error);
      process.exitCode = 1;
      break;
    }
  }
} catch (error) {
  console.error('[migrate] Migration run failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  if (locked) {
    await client.query('SELECT pg_advisory_unlock(hashtext($1))', ['nutrivedha_schema_migrations']).catch(() => undefined);
  }
  await client.end().catch(() => undefined);
}
