import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import {
  BACKUP_ALGORITHM,
  BACKUP_FORMAT,
  decodeBackupKey,
  encryptDumpFile,
  sha256File,
  verifyEncryptedBackup,
} from './lib/backup-crypto.mjs';
import {
  buildToolEnv,
  connectionFromEnv,
  findPgTool,
  runCommand,
} from './lib/postgres-tools.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');

dotenv.config({ path: path.join(repoRoot, '.env'), override: false });

function parseArgs(argv) {
  const options = { outputDir: '', label: '', pgBinDir: '', help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--output-dir' || arg === '--label' || arg === '--pg-bin') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value.`);
      index += 1;
      if (arg === '--output-dir') options.outputDir = value;
      else if (arg === '--label') options.label = value;
      else options.pgBinDir = value;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function printHelp() {
  console.log('Usage: npm run --prefix backend db:backup -- [--output-dir <dir>] [--label <name>] [--pg-bin <dir>]');
  console.log('Creates an encrypted PostgreSQL custom-format dump plus a SHA-256 manifest.');
  console.log('Required env: DATABASE_URL (or PGHOST/PGDATABASE/PGUSER/PGPASSWORD) and BACKUP_ENCRYPTION_KEY.');
  console.log('Optional env: BACKUP_OUTPUT_DIR, BACKUP_ENCRYPTION_KEY_ID, PG_BIN_DIR, BACKUP_TIMEOUT_MINUTES.');
}

function safeLabel(value) {
  if (!value) return '';
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(value)) {
    throw new Error('Backup label must be 1-40 characters using only letters, digits, dot, underscore, or hyphen.');
  }
  return value;
}

function sanitizeToolOutput(value) {
  return String(value || '')
    .replace(/\bpostgres(?:ql)?:\/\/[^:\s/@]+:[^@\s/]+@/gi, 'postgresql://[REDACTED]@')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk|freellmapi)-[A-Za-z0-9._-]{8,}/gi, '[REDACTED]')
    .trim()
    .slice(0, 2000);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const key = decodeBackupKey(process.env.BACKUP_ENCRYPTION_KEY);
  const keyId = (process.env.BACKUP_ENCRYPTION_KEY_ID || '').trim().slice(0, 128) || null;
  const connection = connectionFromEnv(process.env);
  const toolEnv = buildToolEnv(process.env, connection);
  const outputDir = path.resolve(
    options.outputDir || process.env.BACKUP_OUTPUT_DIR || path.join(repoRoot, 'backups'),
  );
  const label = safeLabel(options.label || process.env.BACKUP_LABEL || '');
  const pgBinDir = options.pgBinDir || process.env.PG_BIN_DIR || '';
  const timeoutMinutes = Number(process.env.BACKUP_TIMEOUT_MINUTES ?? 120);
  if (!Number.isFinite(timeoutMinutes) || timeoutMinutes <= 0 || timeoutMinutes > 1440) {
    throw new Error('BACKUP_TIMEOUT_MINUTES must be a positive number no greater than 1440.');
  }

  await fsp.mkdir(outputDir, { recursive: true, mode: 0o700 });

  const client = new pg.Client(connection.clientConfig);
  let serverMajor;
  let sourceDatabase;
  try {
    await client.connect();
    const result = await client.query(
      "SELECT current_database() AS database, current_setting('server_version_num') AS version_num",
    );
    sourceDatabase = result.rows[0].database;
    serverMajor = Math.floor(Number(result.rows[0].version_num) / 10000);
  } finally {
    await client.end().catch(() => undefined);
  }

  const pgDump = await findPgTool('pg_dump', {
    pgBinDir,
    env: process.env,
    serverMajor,
  });
  const versionResult = await runCommand(pgDump, ['--version'], { env: toolEnv });
  if (versionResult.code !== 0) {
    throw new Error(`Could not run pg_dump --version: ${sanitizeToolOutput(versionResult.stderr)}`);
  }
  const pgDumpVersion = versionResult.stdout.trim().split(/\r?\n/)[0] || 'unknown';

  const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const suffix = crypto.randomBytes(4).toString('hex');
  const baseName = `nutrivedha-${label ? `${label}-` : ''}${timestamp}-${suffix}`;
  const backupPath = path.join(outputDir, `${baseName}.dump.enc`);
  const manifestPath = `${backupPath}.manifest.json`;
  const temporaryDump = path.join(outputDir, `.${baseName}.${suffix}.dump.tmp`);
  const temporaryEncrypted = path.join(outputDir, `.${baseName}.${suffix}.enc.tmp`);

  try {
    const dumpResult = await runCommand(
      pgDump,
      [
        '--format=custom',
        '--compress=6',
        '--no-owner',
        '--no-privileges',
        '--lock-wait-timeout=30000',
        '--file',
        temporaryDump,
      ],
      { env: toolEnv, timeoutMs: Math.round(timeoutMinutes * 60 * 1000) },
    );
    if (dumpResult.code !== 0) {
      throw new Error(
        `pg_dump failed (exit ${dumpResult.code}): ${sanitizeToolOutput(dumpResult.stderr)}`,
      );
    }

    const plaintext = await sha256File(temporaryDump);
    if (plaintext.bytes <= 0) throw new Error('pg_dump produced an empty dump.');

    await encryptDumpFile({
      inputPath: temporaryDump,
      outputPath: temporaryEncrypted,
      key,
    });
    await verifyEncryptedBackup({
      backupPath: temporaryEncrypted,
      key,
      expectedSha256: plaintext.sha256,
      expectedBytes: plaintext.bytes,
    });
    const encrypted = await sha256File(temporaryEncrypted);

    await fsp.rename(temporaryEncrypted, backupPath);
    const manifest = {
      format: BACKUP_FORMAT,
      createdAt: new Date().toISOString(),
      backupFile: path.basename(backupPath),
      sourceDatabase,
      plaintextSha256: plaintext.sha256,
      plaintextBytes: plaintext.bytes,
      encryptedSha256: encrypted.sha256,
      encryptedBytes: encrypted.bytes,
      encryption: {
        algorithm: BACKUP_ALGORITHM,
        ivBytes: 12,
        authTagBytes: 16,
      },
      pgDumpVersion,
      keyId,
      restoreCommand:
        `npm run --prefix backend db:restore -- --file "${backupPath}" --confirm-database <database>`,
    };
    try {
      await fsp.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600,
      });
    } catch (error) {
      await fsp.rm(backupPath, { force: true }).catch(() => undefined);
      throw error;
    }

    console.log(
      JSON.stringify({
        status: 'ok',
        backupFile: backupPath,
        manifestFile: manifestPath,
        sourceDatabase,
        plaintextBytes: plaintext.bytes,
        encryptedBytes: encrypted.bytes,
        encryptedSha256: encrypted.sha256,
        pgDumpVersion,
        keyId,
      }),
    );
  } finally {
    await fsp.rm(temporaryDump, { force: true }).catch(() => undefined);
    await fsp.rm(temporaryEncrypted, { force: true }).catch(() => undefined);
  }
}

try {
  await main();
} catch (error) {
  console.error(`[backup] ${sanitizeToolOutput(error instanceof Error ? error.message : String(error))}`);
  process.exitCode = 1;
}
