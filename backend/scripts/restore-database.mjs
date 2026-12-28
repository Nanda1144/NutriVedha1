import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import {
  BACKUP_ALGORITHM,
  BACKUP_FORMAT,
  createBackupDecryptStream,
  decodeBackupKey,
  sha256File,
  verifyEncryptedBackup,
} from './lib/backup-crypto.mjs';
import {
  buildToolEnv,
  connectionFromEnv,
  findPgTool,
  parsePostgresUrl,
  sameDatabase,
} from './lib/postgres-tools.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');

dotenv.config({ path: path.join(repoRoot, '.env'), override: false });

function parseArgs(argv) {
  const options = {
    file: '',
    confirmDatabase: '',
    pgBinDir: '',
    clean: false,
    allowSameDatabase: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--clean') options.clean = true;
    else if (arg === '--allow-same-database') options.allowSameDatabase = true;
    else if (arg === '--file' || arg === '--confirm-database' || arg === '--pg-bin') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value.`);
      index += 1;
      if (arg === '--file') options.file = value;
      else if (arg === '--confirm-database') options.confirmDatabase = value;
      else options.pgBinDir = value;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function printHelp() {
  console.log(
    'Usage: npm run --prefix backend db:restore -- --file <backup.dump.enc> --confirm-database <database> [--clean] [--pg-bin <dir>]',
  );
  console.log('Restores an encrypted backup into the database named by TARGET_DATABASE_URL.');
  console.log('Required env: TARGET_DATABASE_URL and BACKUP_ENCRYPTION_KEY.');
  console.log('The target must be empty unless --clean is provided. --clean resets all non-system schemas first.');
  console.log('The backup is decrypted only into a pipe and never written to a plaintext file.');
  console.log('Restoring over DATABASE_URL is refused unless --allow-same-database is explicitly supplied.');
  console.log('Use --clean only after taking a fresh independent backup of the target database.');
}

function sanitizeToolOutput(value) {
  return String(value || '')
    .replace(/\bpostgres(?:ql)?:\/\/[^:\s/@]+:[^@\s/]+@/gi, 'postgresql://[REDACTED]@')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk|freellmapi)-[A-Za-z0-9._-]{8,}/gi, '[REDACTED]')
    .trim()
    .slice(0, 4000);
}

function quoteIdent(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function sslFallbackEnv(env) {  const fallback = {};
  for (const key of [
    'PGSSLMODE',
    'PGSSLNEGOTIATION',
    'PGSSLCOMPRESSION',
    'PGSSLCERT',
    'PGSSLKEY',
    'PGSSLROOTCERT',
    'PGSSLCRL',
    'PGSSLSNI',
    'PGCONNECT_TIMEOUT',
    'PGAPPNAME',
    'PGCLIENTENCODING',
  ]) {
    if (env[key] !== undefined && env[key] !== '') fallback[key] = env[key];
  }
  return fallback;
}

async function runRestoreWithStream({ command, args, env, backupPath, key, timeoutMs }) {
  const { stream: decryptStream } = await createBackupDecryptStream({ backupPath, key });
  const child = spawn(command, args, {
    env,
    stdio: ['pipe', 'ignore', 'pipe'],
    windowsHide: true,
  });
  let stderr = '';
  let timedOut = false;
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          child.kill();
        }, timeoutMs)
      : null;
  child.stderr.on('data', (chunk) => {
    if (stderr.length < 64 * 1024) stderr += chunk.toString();
  });

  const exitPromise = new Promise((resolve, reject) => {
    child.once('error', (error) => {
      reject(new Error(`Could not start pg_restore: ${sanitizeToolOutput(error.message)}`));
    });
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  const pipePromise = pipeline(decryptStream, child.stdin).then(
    () => null,
    (error) => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      return error;
    },
  );

  try {
    const [exitResult, pipeError] = await Promise.all([exitPromise, pipePromise]);
    if (timedOut) {
      throw new Error(`Restore timed out after ${Math.round(timeoutMs / 60000)} minutes.`);
    }
    if (exitResult.code === 0 && !pipeError) return { stderr };
    const detail = sanitizeToolOutput(
      stderr ||
        pipeError?.message ||
        `pg_restore exited with code ${exitResult.code} signal ${exitResult.signal}`,
    );
    throw new Error(`pg_restore failed: ${detail}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  if (!options.file) throw new Error('--file is required.');
  if (!options.confirmDatabase) throw new Error('--confirm-database is required.');
  if (!process.env.TARGET_DATABASE_URL) {
    throw new Error('TARGET_DATABASE_URL is required; DATABASE_URL is never used as a restore target.');
  }

  const key = decodeBackupKey(process.env.BACKUP_ENCRYPTION_KEY);
  const target = parsePostgresUrl(process.env.TARGET_DATABASE_URL, sslFallbackEnv(process.env));
  if (target.database !== options.confirmDatabase) {
    throw new Error(
      `Confirmation mismatch: TARGET_DATABASE_URL points to "${target.database}", not "${options.confirmDatabase}".`,
    );
  }

  if (!options.allowSameDatabase) {
    let source = null;
    if (process.env.DATABASE_URL || process.env.PGDATABASE) {
      try {
        source = connectionFromEnv(process.env);
      } catch (error) {
        throw new Error(
          `Cannot verify that TARGET_DATABASE_URL differs from DATABASE_URL: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    if (source && sameDatabase(source, target)) {
      throw new Error(
        'Restore target matches DATABASE_URL. Refusing to restore over the source database without --allow-same-database.',
      );
    }
  }

  const backupPath = path.resolve(options.file);
  const manifestPath = `${backupPath}.manifest.json`;
  let manifest;
  try {
    manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));
  } catch (error) {
    throw new Error(
      `Cannot read backup manifest ${manifestPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (manifest.format !== BACKUP_FORMAT) {
    throw new Error(`Unsupported backup manifest format: ${String(manifest.format)}`);
  }
  if (manifest.encryption?.algorithm !== BACKUP_ALGORITHM) {
    throw new Error(`Unsupported backup encryption algorithm: ${String(manifest.encryption?.algorithm)}`);
  }

  const encrypted = await sha256File(backupPath);
  if (
    manifest.encryptedBytes !== encrypted.bytes ||
    manifest.encryptedSha256 !== encrypted.sha256
  ) {
    throw new Error('Encrypted backup bytes do not match the manifest; refusing to restore.');
  }

  const verified = await verifyEncryptedBackup({
    backupPath,
    key,
    expectedSha256: manifest.plaintextSha256,
    expectedBytes: manifest.plaintextBytes,
  });

  const targetEnv = buildToolEnv(process.env, target);
  const client = new pg.Client(target.clientConfig);
  try {
    await client.connect();
    const server = await client.query(
      "SELECT current_database() AS database, current_setting('server_version_num') AS version_num",
    );
    if (server.rows[0].database !== options.confirmDatabase) {
      throw new Error(
        `Connected target database "${server.rows[0].database}" does not match confirmation "${options.confirmDatabase}".`,
      );
    }
    const serverMajor = Math.floor(Number(server.rows[0].version_num) / 10000);

    if (!options.clean) {
      const existing = await client.query(
        `SELECT COUNT(*)::int AS count
         FROM information_schema.tables
         WHERE table_schema NOT IN ('pg_catalog', 'information_schema')`,
      );
      if (existing.rows[0].count > 0) {
        throw new Error(
          `Target database "${options.confirmDatabase}" is not empty (${existing.rows[0].count} tables). ` +
            'Use an empty database or pass --clean after making an independent backup.',
        );
      }
    } else {
      const schemas = await client.query(
        `SELECT nspname FROM pg_namespace
         WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema'`,
      );
      for (const row of schemas.rows) {
        await client.query(`DROP SCHEMA IF EXISTS ${quoteIdent(row.nspname)} CASCADE`);
      }
      await client.query('CREATE SCHEMA public');
      await client.query('GRANT USAGE ON SCHEMA public TO PUBLIC');
    }

    const pgRestore = await findPgTool('pg_restore', {
      pgBinDir: options.pgBinDir || process.env.PG_BIN_DIR || '',
      env: process.env,
      serverMajor,
    });
    const restoreArgs = [
      '--no-owner',
      '--no-privileges',
      '--exit-on-error',
      '--single-transaction',
      '--dbname',
      options.confirmDatabase,
    ];

    await runRestoreWithStream({
      command: pgRestore,
      args: restoreArgs,
      env: targetEnv,
      backupPath,
      key,
      timeoutMs: 0,
    });

    const restored = await client.query(
      `SELECT COUNT(*)::int AS count
       FROM information_schema.tables
       WHERE table_schema NOT IN ('pg_catalog', 'information_schema')`,
    );
    if (restored.rows[0].count <= 0) {
      throw new Error('Restore completed but no application tables were found in the target database.');
    }

    console.log(
      JSON.stringify({
        status: 'ok',
        backupFile: backupPath,
        manifestFile: manifestPath,
        targetDatabase: options.confirmDatabase,
        clean: options.clean,
        verifiedPlaintextBytes: verified.bytes,
        restoredTables: restored.rows[0].count,
        encryptionVerified: true,
      }),
    );
  } finally {
    await client.end().catch(() => undefined);
  }
}

try {
  await main();
} catch (error) {
  console.error(`[restore] ${sanitizeToolOutput(error instanceof Error ? error.message : String(error))}`);
  process.exitCode = 1;
}
