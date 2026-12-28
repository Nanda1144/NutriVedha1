import crypto from 'node:crypto';

export const ENCRYPTION_ALGORITHM = 'AES-256-GCM' as const;
const NODE_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const DATA_KEY_LENGTH = 32;
const MAX_KEY_VERSION = 99;

export type MedicalCryptoErrorCode =
  | 'INVALID_KEY'
  | 'INVALID_ENCRYPTED_PAYLOAD'
  | 'DECRYPTION_FAILED';

export class MedicalCryptoError extends Error {
  code: MedicalCryptoErrorCode;

  constructor(code: MedicalCryptoErrorCode, message: string) {
    super(message);
    this.name = 'MedicalCryptoError';
    this.code = code;
  }
}

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
  wrappedKey: string;
  wrappedKeyIv: string;
  wrappedKeyAuthTag: string;
  keyVersion: number;
  algorithm: typeof ENCRYPTION_ALGORITHM;
}

export interface DecryptPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion?: number;
  algorithm?: string;
  wrappedKey?: string;
  wrappedKeyIv?: string;
  wrappedKeyAuthTag?: string;
  wrappedDataKey?: string;
  wrappedDataKeyIv?: string;
  wrappedDataKeyAuthTag?: string;
}

function decodeMasterKey(encoded: string, version: number): Buffer {
  if (typeof encoded !== 'string' || !encoded.trim()) {
    throw new MedicalCryptoError(
      'INVALID_KEY',
      `Medical encryption key v${version} is not configured.`,
    );
  }
  const trimmed = encoded.trim();
  let key: Buffer;
  if (trimmed.length === DATA_KEY_LENGTH * 2 && /^[0-9a-fA-F]+$/.test(trimmed)) {
    key = Buffer.from(trimmed, 'hex');
  } else {
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(trimmed)) {
      throw new MedicalCryptoError(
        'INVALID_KEY',
        `Medical encryption key v${version} must be hexadecimal or base64 encoded.`,
      );
    }
    const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    if (normalized.length % 4 === 1) {
      throw new MedicalCryptoError(
        'INVALID_KEY',
        `Medical encryption key v${version} must decode to exactly 32 bytes.`,
      );
    }
    key = Buffer.from(normalized, 'base64');
    const canonical = key.toString('base64').replace(/=+$/, '');
    if (canonical !== normalized.replace(/=+$/, '')) {
      throw new MedicalCryptoError(
        'INVALID_KEY',
        `Medical encryption key v${version} is not valid base64.`,
      );
    }
  }
  if (key.length !== DATA_KEY_LENGTH) {
    throw new MedicalCryptoError(
      'INVALID_KEY',
      `Medical encryption key v${version} must decode to exactly 32 bytes.`,
    );
  }
  return key;
}

export function isValidMasterKey(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    decodeMasterKey(value, 1);
    return true;
  } catch {
    return false;
  }
}

export function currentKeyVersion(): number {
  const raw = process.env.MEDICAL_ENCRYPTION_KEY_VERSION;
  if (raw === undefined || !raw.trim()) return 1;
  const version = Number(raw);
  if (!Number.isInteger(version) || version < 1 || version > MAX_KEY_VERSION) {
    throw new MedicalCryptoError(
      'INVALID_KEY',
      `MEDICAL_ENCRYPTION_KEY_VERSION must be an integer between 1 and ${MAX_KEY_VERSION}.`,
    );
  }
  return version;
}

function configuredKey(version: number): Buffer {
  if (!Number.isInteger(version) || version < 1 || version > MAX_KEY_VERSION) {
    throw new MedicalCryptoError(
      'INVALID_KEY',
      `Medical encryption key version ${String(version)} is not configured.`,
    );
  }
  const primary = process.env.MEDICAL_ENCRYPTION_KEY;
  if (primary && primary.trim()) {
    const primaryVersion = currentKeyVersion();
    if (primaryVersion === version) {
      return decodeMasterKey(primary, version);
    }
  }
  const versioned = process.env[`MEDICAL_ENCRYPTION_KEY_V${version}`];
  if (versioned && versioned.trim()) {
    return decodeMasterKey(versioned, version);
  }
  throw new MedicalCryptoError(
    'INVALID_KEY',
    `Medical encryption key version ${version} is not configured.`,
  );
}

function decodeHexExact(value: unknown, label: string, expectedBytes: number): Buffer {
  if (typeof value !== 'string') {
    throw new MedicalCryptoError(
      'INVALID_ENCRYPTED_PAYLOAD',
      `${label} must be a hexadecimal string.`,
    );
  }
  const trimmed = value.trim();
  if (!new RegExp(`^[0-9a-fA-F]{${expectedBytes * 2}}$`).test(trimmed)) {
    throw new MedicalCryptoError(
      'INVALID_ENCRYPTED_PAYLOAD',
      `${label} has an invalid length or encoding.`,
    );
  }
  return Buffer.from(trimmed, 'hex');
}

function decodeBase64(value: unknown, label: string, allowEmpty = false): Buffer {
  if (typeof value !== 'string') {
    throw new MedicalCryptoError(
      'INVALID_ENCRYPTED_PAYLOAD',
      `${label} must be a base64 string.`,
    );
  }
  const trimmed = value.trim();
  if (!trimmed) {
    if (allowEmpty) return Buffer.alloc(0);
    throw new MedicalCryptoError('INVALID_ENCRYPTED_PAYLOAD', `${label} is empty.`);
  }
  if (trimmed.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
    throw new MedicalCryptoError(
      'INVALID_ENCRYPTED_PAYLOAD',
      `${label} is not valid base64.`,
    );
  }
  const decoded = Buffer.from(trimmed, 'base64');
  if (decoded.toString('base64') !== trimmed) {
    throw new MedicalCryptoError(
      'INVALID_ENCRYPTED_PAYLOAD',
      `${label} is not valid base64.`,
    );
  }
  return decoded;
}

function aesGcmEncrypt(key: Buffer, iv: Buffer, plaintext: Buffer): { ciphertext: Buffer; authTag: Buffer } {
  const cipher = crypto.createCipheriv(NODE_ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { ciphertext, authTag: cipher.getAuthTag() };
}

function aesGcmDecrypt(key: Buffer, iv: Buffer, authTag: Buffer, ciphertext: Buffer): Buffer {
  const decipher = crypto.createDecipheriv(NODE_ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function encryptBufferForVersion(plaintext: Buffer | Uint8Array, version: number): EncryptedPayload {
  if (!(plaintext instanceof Uint8Array)) {
    throw new TypeError('Plaintext must be a Buffer or Uint8Array.');
  }
  const input = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(plaintext);
  const masterKey = configuredKey(version);

  const dataKey = crypto.randomBytes(DATA_KEY_LENGTH);
  const fileIv = crypto.randomBytes(IV_LENGTH);
  const wrapIv = crypto.randomBytes(IV_LENGTH);

  try {
    const encryptedFile = aesGcmEncrypt(dataKey, fileIv, input);
    const wrapped = aesGcmEncrypt(masterKey, wrapIv, dataKey);
    return {
      ciphertext: encryptedFile.ciphertext.toString('base64'),
      iv: fileIv.toString('hex'),
      authTag: encryptedFile.authTag.toString('hex'),
      wrappedKey: wrapped.ciphertext.toString('base64'),
      wrappedKeyIv: wrapIv.toString('hex'),
      wrappedKeyAuthTag: wrapped.authTag.toString('hex'),
      keyVersion: version,
      algorithm: ENCRYPTION_ALGORITHM,
    };
  } finally {
    dataKey.fill(0);
  }
}

export function encryptBuffer(plaintext: Buffer | Uint8Array): EncryptedPayload {
  return encryptBufferForVersion(plaintext, currentKeyVersion());
}

/**
 * Re-encrypts an existing payload under a specific key version. This validates
 * the old ciphertext/key first, then creates a fresh data key, IVs, and wrapped
 * key metadata for the target version. Use only in controlled rotation scripts.
 */
export function rotateEncryptedPayload(payload: DecryptPayload, targetVersion: number): EncryptedPayload {
  if (!Number.isInteger(targetVersion) || targetVersion < 1 || targetVersion > MAX_KEY_VERSION) {
    throw new MedicalCryptoError(
      'INVALID_KEY',
      `Target medical encryption key version must be an integer between 1 and ${MAX_KEY_VERSION}.`,
    );
  }
  const plaintext = decryptBuffer(payload);
  try {
    return encryptBufferForVersion(plaintext, targetVersion);
  } finally {
    plaintext.fill(0);
  }
}

export function decryptBuffer(payload: DecryptPayload): Buffer {
  if (!payload || typeof payload !== 'object') {
    throw new MedicalCryptoError(
      'INVALID_ENCRYPTED_PAYLOAD',
      'Encrypted payload is malformed.',
    );
  }
  if (
    payload.algorithm !== undefined &&
    (typeof payload.algorithm !== 'string' ||
      payload.algorithm.toUpperCase() !== ENCRYPTION_ALGORITHM)
  ) {
    throw new MedicalCryptoError(
      'INVALID_ENCRYPTED_PAYLOAD',
      'Unsupported encryption algorithm metadata.',
    );
  }

  const version = payload.keyVersion === undefined ? 1 : payload.keyVersion;
  if (!Number.isInteger(version) || version < 1 || version > MAX_KEY_VERSION) {
    throw new MedicalCryptoError(
      'INVALID_ENCRYPTED_PAYLOAD',
      'Invalid encryption key version metadata.',
    );
  }
  const masterKey = configuredKey(version);

  const fileIv = decodeHexExact(payload.iv, 'IV', IV_LENGTH);
  const authTag = decodeHexExact(payload.authTag, 'Authentication tag', TAG_LENGTH);
  const ciphertext = decodeBase64(payload.ciphertext, 'Ciphertext', true);

  const wrappedKeyRaw = payload.wrappedKey ?? payload.wrappedDataKey;
  const wrappedKeyIvRaw = payload.wrappedKeyIv ?? payload.wrappedDataKeyIv;
  const wrappedKeyAuthTagRaw = payload.wrappedKeyAuthTag ?? payload.wrappedDataKeyAuthTag;

  const hasAnyWrapMetadata =
    (wrappedKeyRaw !== undefined && wrappedKeyRaw !== '') ||
    (wrappedKeyIvRaw !== undefined && wrappedKeyIvRaw !== '') ||
    (wrappedKeyAuthTagRaw !== undefined && wrappedKeyAuthTagRaw !== '');

  let decryptionKey = masterKey;
  let ephemeralDataKey: Buffer | null = null;

  try {
    if (hasAnyWrapMetadata) {
      if (
        typeof wrappedKeyRaw !== 'string' ||
        !wrappedKeyRaw.trim() ||
        wrappedKeyIvRaw === undefined ||
        wrappedKeyAuthTagRaw === undefined
      ) {
        throw new MedicalCryptoError(
          'INVALID_ENCRYPTED_PAYLOAD',
          'Wrapped data key metadata is incomplete.',
        );
      }
      const wrappedKey = decodeBase64(wrappedKeyRaw, 'Wrapped data key');
      const wrapIv = decodeHexExact(wrappedKeyIvRaw, 'Wrapped key IV', IV_LENGTH);
      const wrapTag = decodeHexExact(
        wrappedKeyAuthTagRaw,
        'Wrapped key authentication tag',
        TAG_LENGTH,
      );
      try {
        ephemeralDataKey = aesGcmDecrypt(masterKey, wrapIv, wrapTag, wrappedKey);
      } catch {
        throw new MedicalCryptoError(
          'DECRYPTION_FAILED',
          'Unable to unwrap the medical data key. The key or integrity metadata is invalid.',
        );
      }
      if (ephemeralDataKey.length !== DATA_KEY_LENGTH) {
        throw new MedicalCryptoError(
          'INVALID_ENCRYPTED_PAYLOAD',
          'Wrapped data key has an invalid length.',
        );
      }
      decryptionKey = ephemeralDataKey;
    }

    try {
      return aesGcmDecrypt(decryptionKey, fileIv, authTag, ciphertext);
    } catch {
      throw new MedicalCryptoError(
        'DECRYPTION_FAILED',
        'Encrypted content failed authentication or could not be decrypted.',
      );
    }
  } finally {
    if (ephemeralDataKey) ephemeralDataKey.fill(0);
  }
}

export function sanitizeFileName(name: string): string {
  const withoutControls = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '');
  const base = withoutControls.replace(/\\/g, '/').split('/').pop() ?? 'report';
  const sanitized = base
    .normalize('NFC')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .slice(0, 180);
  return sanitized && sanitized !== '.' ? sanitized : 'report';
}
