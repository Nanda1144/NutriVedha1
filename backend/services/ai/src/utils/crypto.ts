import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ENCRYPTION_PREFIX = 'enc:v1:';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const MASTER_KEY_HEX_LENGTH = 64;

const INSPECT = Symbol.for('nodejs.util.inspect.custom');

export function parseMasterKey(masterKeyHex: string): Buffer {
  const normalized = masterKeyHex.trim();
  if (!new RegExp(`^[0-9a-fA-F]{${MASTER_KEY_HEX_LENGTH}}$`).test(normalized)) {
    throw new Error(
      `Encryption master key must be exactly ${MASTER_KEY_HEX_LENGTH} hex characters (32 bytes).`,
    );
  }
  return Buffer.from(normalized, 'hex');
}

export function isEncrypted(value: string): boolean {
  return value.startsWith(ENCRYPTION_PREFIX);
}

export function encryptSecret(plaintext: string, masterKeyHex: string): string {
  if (!plaintext) {
    throw new Error('Cannot encrypt an empty secret.');
  }

  const key = parseMasterKey(masterKeyHex);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTION_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext.toString('hex')}`;
}

export function decryptSecret(encryptedValue: string, masterKeyHex: string): string {
  const value = encryptedValue.trim();
  if (!isEncrypted(value)) {
    throw new Error(
      'Value is not encrypted. Re-create it with: node scripts/encrypt-secret.mjs --set <ENV_VAR>.',
    );
  }

  const parts = value.slice(ENCRYPTION_PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('Encrypted value is malformed.');
  }

  const [ivHex, authTagHex, ciphertextHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(ciphertextHex, 'hex');

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES || ciphertext.length === 0) {
    throw new Error('Encrypted value is malformed.');
  }

  const key = parseMasterKey(masterKeyHex);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Unable to decrypt secret (wrong master key or tampered value).');
  }
}

export function fingerprintSecret(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12);
}

export function maskSecret(value: string): string {
  if (!value) {
    return '<unset>';
  }
  return `[secret:${fingerprintSecret(value)}]`;
}

export class Secret {
  readonly #value: string;
  readonly #fingerprint: string;

  constructor(value: string) {
    if (!value) {
      throw new Error('Secret value cannot be empty.');
    }
    this.#value = value;
    this.#fingerprint = fingerprintSecret(value);
  }

  reveal(): string {
    return this.#value;
  }

  fingerprint(): string {
    return this.#fingerprint;
  }

  toString(): string {
    return `[secret:${this.#fingerprint}]`;
  }

  toJSON(): string {
    return `[secret:${this.#fingerprint}]`;
  }

  [INSPECT](): string {
    return `[secret:${this.#fingerprint}]`;
  }
}
