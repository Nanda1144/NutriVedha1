import crypto from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fsp from 'node:fs/promises';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const BACKUP_FORMAT = 'nutrivedha-encrypted-pg-dump-v1';
export const BACKUP_ALGORITHM = 'aes-256-gcm';
export const BACKUP_MAGIC = Buffer.from('NVDMP001', 'ascii');
export const BACKUP_IV_BYTES = 12;
export const BACKUP_TAG_BYTES = 16;
export const BACKUP_HEADER_BYTES = BACKUP_MAGIC.length + BACKUP_IV_BYTES;

export function decodeBackupKey(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(
      'BACKUP_ENCRYPTION_KEY is required. Generate 32 random bytes as 64 hex characters or standard base64.',
    );
  }
  const trimmed = value.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return Buffer.from(trimmed, 'hex');

  const decoded = Buffer.from(trimmed, 'base64');
  const normalizedInput = trimmed.replace(/=+$/, '');
  const normalizedDecoded = decoded.toString('base64').replace(/=+$/, '');
  if (decoded.length === 32 && normalizedInput === normalizedDecoded) return decoded;

  throw new Error(
    'BACKUP_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex characters or standard base64).',
  );
}

export async function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { sha256: hash.digest('hex'), bytes };
}

export async function encryptDumpFile({ inputPath, outputPath, key }) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error('Backup encryption key must be a 32-byte Buffer.');
  }
  const iv = crypto.randomBytes(BACKUP_IV_BYTES);
  const header = Buffer.concat([BACKUP_MAGIC, iv]);
  await fsp.writeFile(outputPath, header, { flag: 'wx', mode: 0o600 });

  try {
    const cipher = crypto.createCipheriv(BACKUP_ALGORITHM, key, iv, {
      authTagLength: BACKUP_TAG_BYTES,
    });
    cipher.setAAD(BACKUP_MAGIC);
    const output = createWriteStream(outputPath, { flags: 'a', mode: 0o600 });
    await pipeline(createReadStream(inputPath), cipher, output);
    await fsp.appendFile(outputPath, cipher.getAuthTag(), { mode: 0o600 });
    const stat = await fsp.stat(outputPath);
    return {
      algorithm: BACKUP_ALGORITHM,
      ivBytes: BACKUP_IV_BYTES,
      authTagBytes: BACKUP_TAG_BYTES,
      encryptedBytes: stat.size,
    };
  } catch (error) {
    await fsp.rm(outputPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function createBackupDecryptStream({ backupPath, key }) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error('Backup encryption key must be a 32-byte Buffer.');
  }
  const stat = await fsp.stat(backupPath);
  if (!stat.isFile()) throw new Error('Backup path is not a regular file.');
  if (stat.size <= BACKUP_HEADER_BYTES + BACKUP_TAG_BYTES) {
    throw new Error('Encrypted backup file is truncated or empty.');
  }

  const handle = await fsp.open(backupPath, 'r');
  let header;
  let authTag;
  try {
    header = Buffer.alloc(BACKUP_HEADER_BYTES);
    authTag = Buffer.alloc(BACKUP_TAG_BYTES);
    await handle.read(header, 0, BACKUP_HEADER_BYTES, 0);
    await handle.read(authTag, 0, BACKUP_TAG_BYTES, stat.size - BACKUP_TAG_BYTES);
  } finally {
    await handle.close();
  }

  const magic = header.subarray(0, BACKUP_MAGIC.length);
  if (!magic.equals(BACKUP_MAGIC)) {
    throw new Error('File is not a NutriVedha encrypted backup (invalid header).');
  }
  const iv = header.subarray(BACKUP_MAGIC.length);
  const ciphertextBytes = stat.size - BACKUP_HEADER_BYTES - BACKUP_TAG_BYTES;
  if (ciphertextBytes <= 0) throw new Error('Encrypted backup contains no ciphertext.');

  const decipher = crypto.createDecipheriv(BACKUP_ALGORITHM, key, iv, {
    authTagLength: BACKUP_TAG_BYTES,
  });
  decipher.setAAD(BACKUP_MAGIC);
  decipher.setAuthTag(authTag);

  async function* plaintextChunks() {
    const source = createReadStream(backupPath, {
      start: BACKUP_HEADER_BYTES,
      end: stat.size - BACKUP_TAG_BYTES - 1,
    });
    for await (const chunk of source) {
      const plaintext = decipher.update(chunk);
      if (plaintext.length > 0) yield plaintext;
    }
    const final = decipher.final();
    if (final.length > 0) yield final;
  }

  return {
    stream: Readable.from(plaintextChunks(), { objectMode: false }),
    ciphertextBytes,
    encryptedBytes: stat.size,
  };
}

export async function decryptBackupToFile({ backupPath, outputPath, key }) {
  const { stream } = await createBackupDecryptStream({ backupPath, key });
  try {
    const output = createWriteStream(outputPath, { flags: 'wx', mode: 0o600 });
    await pipeline(stream, output);
    return await sha256File(outputPath);
  } catch (error) {
    await fsp.rm(outputPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function verifyEncryptedBackup({
  backupPath,
  key,
  expectedSha256,
  expectedBytes,
}) {
  if (typeof expectedSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(expectedSha256)) {
    throw new Error('Backup manifest has an invalid plaintext SHA-256 checksum.');
  }
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes <= 0) {
    throw new Error('Backup manifest has an invalid plaintext byte count.');
  }

  const { stream, ciphertextBytes } = await createBackupDecryptStream({ backupPath, key });
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  const verifier = new Writable({
    write(chunk, _encoding, callback) {
      hash.update(chunk);
      bytes += chunk.length;
      callback();
    },
  });
  await pipeline(stream, verifier);

  const sha256 = hash.digest('hex');
  if (bytes !== expectedBytes) {
    throw new Error(
      `Decrypted backup size mismatch: expected ${expectedBytes} bytes, got ${bytes}.`,
    );
  }
  if (ciphertextBytes <= 0) throw new Error('Encrypted backup contains no ciphertext.');
  if (sha256 !== expectedSha256) {
    throw new Error('Decrypted backup checksum mismatch; refusing to use corrupted or altered data.');
  }
  return { sha256, bytes, ciphertextBytes };
}
