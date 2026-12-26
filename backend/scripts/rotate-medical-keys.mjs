import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { connectionFromEnv } from './lib/postgres-tools.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');

dotenv.config({ path: path.join(repoRoot, '.env'), override: false });

function parseArgs(argv) {
  const options = { apply: false, batchSize: 100, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--apply') options.apply = true;
    else if (arg === '--batch-size') {
      const value = argv[index + 1];
      if (!value || !/^\d+$/.test(value)) throw new Error('--batch-size requires a positive integer.');
      index += 1;
      options.batchSize = Number(value);
      if (options.batchSize < 1 || options.batchSize > 1000) {
        throw new Error('--batch-size must be between 1 and 1000.');
      }
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function printHelp() {
  console.log(
    'Usage: npm run --prefix backend medical:rotate-keys -- [--apply] [--batch-size <n>]',
  );
  console.log('Re-encrypts medical_reports envelope rows older than MEDICAL_ENCRYPTION_KEY_VERSION.');
  console.log('Default mode is a read-only dry run that validates decryption and target encryption.');
  console.log('Set the new versioned key plus all still-needed old keys before running; keep DB backups.');
  console.log('--apply uses short transactions and an advisory lock, updates batches, and verifies samples.');
}

function sanitizeError(error) {
  return String(error instanceof Error ? error.message : error)
    .replace(/\bpostgres(?:ql)?:\/\/[^:\s/@]+:[^@\s/]+@/gi, 'postgresql://[REDACTED]@')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk|freellmapi)-[A-Za-z0-9._-]{8,}/gi, '[REDACTED]')
    .trim()
    .slice(0, 4000);
}

function payloadFromRow(row) {
  return {
    ciphertext: row.encrypted_data,
    iv: row.iv,
    authTag: row.auth_tag,
    keyVersion: row.key_version,
    algorithm: row.encryption_algorithm,
    wrappedKey: row.wrapped_data_key,
    wrappedKeyIv: row.wrapped_key_iv,
    wrappedKeyAuthTag: row.wrapped_key_auth_tag,
  };
}

async function versionCounts(client) {
  const result = await client.query(
    `SELECT key_version, COUNT(*)::int AS count
     FROM medical_reports
     GROUP BY key_version
     ORDER BY key_version`,
  );
  const counts = {};
  for (const row of result.rows) counts[String(row.key_version)] = row.count;
  return counts;
}

function countRowsBelow(counts, targetVersion) {
  return Object.entries(counts).reduce(
    (total, [version, count]) => total + (Number(version) < targetVersion ? count : 0),
    0,
  );
}

async function dryRunRotate(client, rotateEncryptedPayload, targetVersion, batchSize) {
  let processed = 0;
  let lastId = null;
  while (true) {
    const params = lastId ? [targetVersion, lastId, batchSize] : [targetVersion, batchSize];
    const result = await client.query(
      `SELECT id, encrypted_data, iv, auth_tag, wrapped_data_key, wrapped_key_iv,
              wrapped_key_auth_tag, key_version, encryption_algorithm
       FROM medical_reports
       WHERE key_version < $1 ${lastId ? 'AND id > $2' : ''}
       ORDER BY id
       LIMIT $${lastId ? 3 : 2}`,
      params,
    );
    for (const row of result.rows) {
      try {
        const rotated = rotateEncryptedPayload(payloadFromRow(row), targetVersion);
        if (rotated.keyVersion !== targetVersion || rotated.algorithm !== 'AES-256-GCM') {
          throw new Error('rotation produced unexpected metadata');
        }
        processed += 1;
      } catch (error) {
        throw new Error(
          `Dry-run rotation failed for medical report ${row.id}: ${sanitizeError(error)}`,
        );
      }
    }
    if (result.rows.length < batchSize) break;
    lastId = result.rows[result.rows.length - 1].id;
  }
  return processed;
}

async function applyRotation(client, rotateEncryptedPayload, targetVersion, batchSize) {
  let processed = 0;
  let batches = 0;
  while (true) {
    await client.query('BEGIN');
    try {
      const result = await client.query(
        `SELECT id, encrypted_data, iv, auth_tag, wrapped_data_key, wrapped_key_iv,
                wrapped_key_auth_tag, key_version, encryption_algorithm
         FROM medical_reports
         WHERE key_version < $1
         ORDER BY id
         LIMIT $2
         FOR UPDATE`,
        [targetVersion, batchSize],
      );
      if (result.rows.length === 0) {
        await client.query('COMMIT');
        break;
      }

      for (const row of result.rows) {
        let rotated;
        try {
          rotated = rotateEncryptedPayload(payloadFromRow(row), targetVersion);
        } catch (error) {
          throw new Error(
            `Rotation failed for medical report ${row.id}: ${sanitizeError(error)}`,
          );
        }
        await client.query(
          `UPDATE medical_reports
           SET encrypted_data = $2,
               iv = $3,
               auth_tag = $4,
               wrapped_data_key = $5,
               wrapped_key_iv = $6,
               wrapped_key_auth_tag = $7,
               key_version = $8,
               encryption_algorithm = $9,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [
            row.id,
            rotated.ciphertext,
            rotated.iv,
            rotated.authTag,
            rotated.wrappedKey,
            rotated.wrappedKeyIv,
            rotated.wrappedKeyAuthTag,
            rotated.keyVersion,
            rotated.algorithm,
          ],
        );
        processed += 1;
      }
      await client.query('COMMIT');
      batches += 1;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  }
  return { processed, batches };
}

async function verifyTargetSamples(client, decryptBuffer, targetVersion, processed) {
  if (processed === 0) return 0;
  const result = await client.query(
    `SELECT id, encrypted_data, iv, auth_tag, wrapped_data_key, wrapped_key_iv,
            wrapped_key_auth_tag, key_version, encryption_algorithm
     FROM medical_reports
     WHERE key_version = $1
     ORDER BY updated_at DESC, id DESC
     LIMIT 3`,
    [targetVersion],
  );
  let verified = 0;
  for (const row of result.rows) {
    let plaintext;
    try {
      plaintext = decryptBuffer(payloadFromRow(row));
      if (plaintext.length === 0) throw new Error('decrypted sample is empty');
      verified += 1;
    } catch (error) {
      throw new Error(
        `Post-rotation verification failed for medical report ${row.id}: ${sanitizeError(error)}`,
      );
    } finally {
      plaintext?.fill(0);
    }
  }
  if (verified === 0) throw new Error('No rotated rows could be verified after commit.');
  return verified;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const rawVersion = process.env.MEDICAL_ENCRYPTION_KEY_VERSION;
  if (!rawVersion || !/^\d+$/.test(rawVersion.trim())) {
    throw new Error('MEDICAL_ENCRYPTION_KEY_VERSION must be explicitly set to an integer 1-99.');
  }
  const targetVersion = Number(rawVersion.trim());
  if (!Number.isInteger(targetVersion) || targetVersion < 1 || targetVersion > 99) {
    throw new Error('MEDICAL_ENCRYPTION_KEY_VERSION must be an integer between 1 and 99.');
  }

  let rotateEncryptedPayload;
  let encryptBuffer;
  let decryptBuffer;
  try {
    const cryptoModule = await import('../services/medical/dist/utils/crypto.js');
    rotateEncryptedPayload = cryptoModule.rotateEncryptedPayload;
    encryptBuffer = cryptoModule.encryptBuffer;
    decryptBuffer = cryptoModule.decryptBuffer;
  } catch {
    throw new Error(
      'Compiled medical crypto module is unavailable. Run npm run --prefix backend build first.',
    );
  }
  if (
    typeof rotateEncryptedPayload !== 'function' ||
    typeof encryptBuffer !== 'function' ||
    typeof decryptBuffer !== 'function'
  ) {
    throw new Error('Compiled medical crypto module is missing rotation support. Rebuild backend.');
  }

  const probePlaintext = Buffer.from('medical-key-rotation-probe');
  const probe = encryptBuffer(probePlaintext);
  const probeOutput = decryptBuffer(probe);
  const probeOk =
    probe.keyVersion === targetVersion &&
    probe.algorithm === 'AES-256-GCM' &&
    probeOutput.equals(probePlaintext);
  probePlaintext.fill(0);
  probeOutput.fill(0);
  if (!probeOk) {
    throw new Error(
      `Target key version ${targetVersion} is not active. Set MEDICAL_ENCRYPTION_KEY_VERSION and its key before rotating.`,
    );
  }

  const connection = connectionFromEnv(process.env);
  const client = new pg.Client(connection.clientConfig);
  let locked = false;
  try {
    await client.connect();
    if (options.apply) {
      await client.query('SELECT pg_advisory_lock(hashtext($1))', [
        'nutrivedha_medical_key_rotation',
      ]);
      locked = true;
    }

    const before = await versionCounts(client);
    const newerVersions = Object.keys(before).filter(
      (version) => Number(version) > targetVersion,
    );
    if (newerVersions.length > 0) {
      throw new Error(
        `Refusing to downgrade: rows exist with key versions ${newerVersions.join(', ')} above target ${targetVersion}.`,
      );
    }
    const pending = countRowsBelow(before, targetVersion);
    if (!options.apply) {
      const wouldProcess = await dryRunRotate(
        client,
        rotateEncryptedPayload,
        targetVersion,
        options.batchSize,
      );
      console.log(
        JSON.stringify({
          status: 'dry-run',
          targetKeyVersion: targetVersion,
          rowsWouldRotate: wouldProcess,
          pendingRows: pending,
          keyVersionsBefore: before,
          note: 'No rows were modified. Re-run with --apply to rotate.',
        }),
      );
      return;
    }

    const rotation = await applyRotation(
      client,
      rotateEncryptedPayload,
      targetVersion,
      options.batchSize,
    );
    const after = await versionCounts(client);
    const remaining = countRowsBelow(after, targetVersion);
    if (remaining > 0) {
      throw new Error(
        `Rotation finished with ${remaining} rows still below target key version ${targetVersion}.`,
      );
    }
    if (rotation.processed !== pending) {
      throw new Error(
        `Rotation count mismatch: planned ${pending} rows but updated ${rotation.processed}.`,
      );
    }
    const verifiedSamples = await verifyTargetSamples(
      client,
      decryptBuffer,
      targetVersion,
      rotation.processed,
    );

    console.log(
      JSON.stringify({
        status: 'ok',
        targetKeyVersion: targetVersion,
        rowsRotated: rotation.processed,
        batches: rotation.batches,
        verifiedSamples,
        keyVersionsBefore: before,
        keyVersionsAfter: after,
        note: 'Keep old keys until backup retention expires and a fresh backup confirms recovery.',
      }),
    );
  } finally {
    if (locked) {
      await client
        .query('SELECT pg_advisory_unlock(hashtext($1))', ['nutrivedha_medical_key_rotation'])
        .catch(() => undefined);
    }
    await client.end().catch(() => undefined);
  }
}

try {
  await main();
} catch (error) {
  console.error(`[rotate-keys] ${sanitizeError(error)}`);
  process.exitCode = 1;
}
