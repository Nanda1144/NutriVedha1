import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  BACKUP_HEADER_BYTES,
  BACKUP_MAGIC,
  BACKUP_TAG_BYTES,
  createBackupDecryptStream,
  decodeBackupKey,
  decryptBackupToFile,
  encryptDumpFile,
  sha256File,
  verifyEncryptedBackup,
} from '../scripts/lib/backup-crypto.mjs';
import {
  buildToolEnv,
  parsePostgresUrl,
  sameDatabase,
} from '../scripts/lib/postgres-tools.mjs';

async function withTempDir(t) {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'nutrivedha-backup-test-'));
  t.after(() => fsp.rm(directory, { recursive: true, force: true }));
  return directory;
}

test('backup key decoder accepts 32-byte hex and base64 and rejects weak formats', () => {
  const key = crypto.randomBytes(32);
  assert.deepEqual(decodeBackupKey(key.toString('hex')), key);
  assert.deepEqual(decodeBackupKey(key.toString('base64')), key);
  assert.deepEqual(decodeBackupKey(`  ${key.toString('hex')}  `), key);
  assert.throws(() => decodeBackupKey(''), /required/);
  assert.throws(() => decodeBackupKey('a'.repeat(62)), /32 bytes/);
  assert.throws(() => decodeBackupKey(Buffer.alloc(31).toString('base64')), /32 bytes/);
  assert.throws(() => decodeBackupKey('not-a-valid-base64-key'), /32 bytes/);
});

test('backup crypto encrypts and authenticates streams without exposing plaintext', async (t) => {
  const directory = await withTempDir(t);
  const key = crypto.randomBytes(32);
  const plaintext = crypto.randomBytes(8192);
  const plaintextPath = path.join(directory, 'source.dump');
  const encryptedPath = path.join(directory, 'source.dump.enc');
  const decryptedPath = path.join(directory, 'restored.dump');
  await fsp.writeFile(plaintextPath, plaintext);

  const plainInfo = await sha256File(plaintextPath);
  const encryption = await encryptDumpFile({
    inputPath: plaintextPath,
    outputPath: encryptedPath,
    key,
  });
  assert.equal(encryption.algorithm, 'aes-256-gcm');
  assert.equal(plainInfo.bytes, plaintext.length);

  const encrypted = await fsp.readFile(encryptedPath);
  assert.deepEqual(encrypted.subarray(0, BACKUP_MAGIC.length), BACKUP_MAGIC);
  assert.equal(encrypted.length, plaintext.length + BACKUP_HEADER_BYTES + BACKUP_TAG_BYTES);
  assert.ok(!encrypted.includes(plaintext.subarray(0, 64)));

  const verified = await verifyEncryptedBackup({
    backupPath: encryptedPath,
    key,
    expectedSha256: plainInfo.sha256,
    expectedBytes: plainInfo.bytes,
  });
  assert.equal(verified.sha256, plainInfo.sha256);
  assert.equal(verified.bytes, plaintext.length);

  const restored = await decryptBackupToFile({
    backupPath: encryptedPath,
    outputPath: decryptedPath,
    key,
  });
  assert.equal(restored.sha256, plainInfo.sha256);
  assert.deepEqual(await fsp.readFile(decryptedPath), plaintext);
});

test('backup crypto rejects wrong keys, tampering, truncation and manifest mismatches', async (t) => {
  const directory = await withTempDir(t);
  const key = crypto.randomBytes(32);
  const plaintext = crypto.randomBytes(4096);
  const plaintextPath = path.join(directory, 'source.dump');
  const encryptedPath = path.join(directory, 'source.dump.enc');
  await fsp.writeFile(plaintextPath, plaintext);
  const plainInfo = await sha256File(plaintextPath);
  await encryptDumpFile({ inputPath: plaintextPath, outputPath: encryptedPath, key });
  const encrypted = await fsp.readFile(encryptedPath);

  const wrongKeyPath = path.join(directory, 'wrong-key.dump.enc');
  await fsp.writeFile(wrongKeyPath, encrypted);
  await assert.rejects(
    decryptBackupToFile({
      backupPath: wrongKeyPath,
      outputPath: path.join(directory, 'wrong-key.out'),
      key: crypto.randomBytes(32),
    }),
  );

  const tamperedCiphertext = Buffer.from(encrypted);
  tamperedCiphertext[BACKUP_HEADER_BYTES + 10] ^= 0x01;
  const tamperedCiphertextPath = path.join(directory, 'tampered-ciphertext.dump.enc');
  await fsp.writeFile(tamperedCiphertextPath, tamperedCiphertext);
  await assert.rejects(
    decryptBackupToFile({
      backupPath: tamperedCiphertextPath,
      outputPath: path.join(directory, 'tampered-ciphertext.out'),
      key,
    }),
  );

  const tamperedTag = Buffer.from(encrypted);
  tamperedTag[tamperedTag.length - 1] ^= 0x01;
  const tamperedTagPath = path.join(directory, 'tampered-tag.dump.enc');
  await fsp.writeFile(tamperedTagPath, tamperedTag);
  await assert.rejects(
    decryptBackupToFile({
      backupPath: tamperedTagPath,
      outputPath: path.join(directory, 'tampered-tag.out'),
      key,
    }),
  );

  const badHeader = Buffer.from(encrypted);
  badHeader[0] ^= 0x01;
  const badHeaderPath = path.join(directory, 'bad-header.dump.enc');
  await fsp.writeFile(badHeaderPath, badHeader);
  await assert.rejects(
    () => createBackupDecryptStream({ backupPath: badHeaderPath, key }),
    /invalid header/,
  );

  const truncatedPath = path.join(directory, 'truncated.dump.enc');
  await fsp.writeFile(truncatedPath, encrypted.subarray(0, BACKUP_HEADER_BYTES + BACKUP_TAG_BYTES));
  await assert.rejects(
    () => createBackupDecryptStream({ backupPath: truncatedPath, key }),
    /truncated/,
  );

  await assert.rejects(
    verifyEncryptedBackup({
      backupPath: encryptedPath,
      key,
      expectedSha256: '0'.repeat(64),
      expectedBytes: plainInfo.bytes,
    }),
    /checksum mismatch/,
  );
  await assert.rejects(
    verifyEncryptedBackup({
      backupPath: encryptedPath,
      key,
      expectedSha256: plainInfo.sha256,
      expectedBytes: plainInfo.bytes + 1,
    }),
    /size mismatch/,
  );
});

test('PostgreSQL tool environments isolate restore targets from source credentials', () => {
  const sourceEnv = {
    DATABASE_URL: 'postgresql://source_user:source-pass@source-db:5432/source_db?sslmode=require',
    PGHOST: 'source-db',
    PGPORT: '5432',
    PGDATABASE: 'source_db',
    PGUSER: 'source_user',
    PGPASSWORD: 'source-secret',
    PGPASSFILE: '/secure/source.pgpass',
    PGSSLMODE: 'require',
    PATH: 'C:\\tools',
  };
  const source = parsePostgresUrl(sourceEnv.DATABASE_URL, sourceEnv);
  const target = parsePostgresUrl(
    'postgresql://restore_user:restore-pass@restore-db:5433/restore_db',
    { PGSSLMODE: sourceEnv.PGSSLMODE },
  );
  assert.equal(sameDatabase(source, target), false);
  assert.equal(
    sameDatabase(
      target,
      parsePostgresUrl('postgresql://other:other@restore-db:5433/restore_db'),
    ),
    true,
  );

  const targetEnv = buildToolEnv(sourceEnv, target);
  assert.equal(targetEnv.PGHOST, 'restore-db');
  assert.equal(targetEnv.PGPORT, '5433');
  assert.equal(targetEnv.PGDATABASE, 'restore_db');
  assert.equal(targetEnv.PGUSER, 'restore_user');
  assert.equal(targetEnv.PGPASSWORD, 'restore-pass');
  assert.equal(targetEnv.PGSSLMODE, 'require');
  assert.equal(targetEnv.PGPASSFILE, undefined);
  assert.equal(targetEnv.DATABASE_URL, undefined);
  assert.equal(targetEnv.TARGET_DATABASE_URL, undefined);
  assert.equal(targetEnv.PATH, 'C:\\tools');
});
