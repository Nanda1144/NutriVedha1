import crypto from 'node:crypto';

export interface EncryptedPayload {
  ciphertext: string; // base64
  iv: string; // hex (12 bytes)
  authTag: string; // hex (16 bytes)
  keyVersion: number;
  algorithm: 'AES-256-GCM';
}

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function parseKey(hex: string, version: number): Buffer {
  const key = Buffer.from(hex.trim(), 'hex');
  if (key.length !== 32) {
    throw new Error(`Medical encryption key v${version} must be exactly 32 bytes (64 hex chars).`);
  }
  return key;
}

function keyRing(): Map<number, Buffer> {
  const ring = new Map<number, Buffer>();
  const currentVersion = Number(process.env.MEDICAL_ENCRYPTION_KEY_VERSION ?? 1) || 1;
  const primary = process.env.MEDICAL_ENCRYPTION_KEY;
  if (primary && primary.trim()) {
    ring.set(currentVersion, parseKey(primary, currentVersion));
  }
  // Optional rotation keys: MEDICAL_ENCRYPTION_KEY_V2=... etc.
  for (let version = 1; version <= 10; version += 1) {
    const raw = process.env[`MEDICAL_ENCRYPTION_KEY_V${version}`];
    if (raw && raw.trim()) {
      ring.set(version, parseKey(raw, version));
    }
  }
  return ring;
}

export function currentKeyVersion(): number {
  return Number(process.env.MEDICAL_ENCRYPTION_KEY_VERSION ?? 1) || 1;
}

function getKey(version: number): Buffer {
  const key = keyRing().get(version);
  if (!key) {
    throw new Error(`Medical encryption key version ${version} is not configured.`);
  }
  return key;
}

export function encryptBuffer(plaintext: Buffer): EncryptedPayload {
  const version = currentKeyVersion();
  const key = getKey(version);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    keyVersion: version,
    algorithm: 'AES-256-GCM',
  };
}

export function decryptBuffer(payload: {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion?: number;
}): Buffer {
  const version = payload.keyVersion ?? 1;
  const key = getKey(version);
  const iv = Buffer.from(payload.iv, 'hex');
  const authTag = Buffer.from(payload.authTag, 'hex');
  if (iv.length !== IV_LENGTH) throw new Error('Invalid IV length.');
  if (authTag.length !== TAG_LENGTH) throw new Error('Invalid authentication tag length.');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted;
}

export function sanitizeFileName(name: string): string {
  const base = (name || 'report').replace(/\\/g, '/').split('/').pop() ?? 'report';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180) || 'report';
}
