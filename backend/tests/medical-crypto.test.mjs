import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import {
  MedicalCryptoError,
  decryptBuffer,
  encryptBuffer,
  isValidMasterKey,
  rotateEncryptedPayload,
  sanitizeFileName,
} from '../services/medical/dist/utils/crypto.js';

function withEnv(values, fn) {
  const previous = {};
  for (const key of Object.keys(values)) {
    previous[key] = process.env[key];
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('medical crypto encrypts and decrypts with per-file envelope metadata', () => {
  const key = crypto.randomBytes(32).toString('hex');
  const plaintext = Buffer.from('CONFIDENTIAL_MEDICAL_REPORT_PLAINTEXT_9f2a');

  withEnv({ MEDICAL_ENCRYPTION_KEY: key, MEDICAL_ENCRYPTION_KEY_VERSION: '1' }, () => {
    const encrypted = encryptBuffer(plaintext);
    assert.equal(encrypted.algorithm, 'AES-256-GCM');
    assert.equal(encrypted.keyVersion, 1);
    assert.equal(Buffer.from(encrypted.iv, 'hex').length, 12);
    assert.equal(Buffer.from(encrypted.authTag, 'hex').length, 16);
    assert.equal(Buffer.from(encrypted.wrappedKeyIv, 'hex').length, 12);
    assert.equal(Buffer.from(encrypted.wrappedKeyAuthTag, 'hex').length, 16);
    assert.equal(Buffer.from(encrypted.wrappedKey, 'base64').length, 32);
    assert.ok(encrypted.wrappedKey);
    assert.notEqual(encrypted.ciphertext, plaintext.toString('base64'));
    assert.ok(!encrypted.ciphertext.includes('CONFIDENTIAL'));

    const decrypted = decryptBuffer(encrypted);
    assert.deepEqual(decrypted, plaintext);
  });
});

test('medical crypto generates unique IVs and data keys for every encryption', () => {
  const key = crypto.randomBytes(32).toString('hex');
  const plaintext = Buffer.from('%PDF-1.4 identical content');

  withEnv({ MEDICAL_ENCRYPTION_KEY: key, MEDICAL_ENCRYPTION_KEY_VERSION: '1' }, () => {
    const first = encryptBuffer(plaintext);
    const second = encryptBuffer(plaintext);
    assert.notEqual(first.iv, second.iv);
    assert.notEqual(first.wrappedKeyIv, second.wrappedKeyIv);
    assert.notEqual(first.wrappedKey, second.wrappedKey);
    assert.notEqual(first.ciphertext, second.ciphertext);
    assert.deepEqual(decryptBuffer(first), plaintext);
    assert.deepEqual(decryptBuffer(second), plaintext);
  });
});

test('medical crypto rejects tampered ciphertext, tags, wrapped keys and metadata', () => {
  const key = crypto.randomBytes(32).toString('hex');
  withEnv({ MEDICAL_ENCRYPTION_KEY: key, MEDICAL_ENCRYPTION_KEY_VERSION: '1' }, () => {
    const encrypted = encryptBuffer(Buffer.from('sensitive medical imaging bytes'));

    const flipBase64Byte = (value, index = 0) => {
      const bytes = Buffer.from(value, 'base64');
      bytes[index] ^= 0x01;
      return bytes.toString('base64');
    };
    const flipHexByte = (value, index = 0) => {
      const bytes = Buffer.from(value, 'hex');
      bytes[index] ^= 0x01;
      return bytes.toString('hex');
    };

    assert.throws(
      () => decryptBuffer({ ...encrypted, ciphertext: flipBase64Byte(encrypted.ciphertext) }),
      (error) => error instanceof MedicalCryptoError && error.code === 'DECRYPTION_FAILED',
    );
    assert.throws(
      () => decryptBuffer({ ...encrypted, authTag: flipHexByte(encrypted.authTag) }),
      (error) => error instanceof MedicalCryptoError && error.code === 'DECRYPTION_FAILED',
    );
    assert.throws(
      () => decryptBuffer({ ...encrypted, iv: flipHexByte(encrypted.iv) }),
      (error) => error instanceof MedicalCryptoError && error.code === 'DECRYPTION_FAILED',
    );
    assert.throws(
      () => decryptBuffer({ ...encrypted, wrappedKey: flipBase64Byte(encrypted.wrappedKey) }),
      (error) => error instanceof MedicalCryptoError && error.code === 'DECRYPTION_FAILED',
    );
    assert.throws(
      () => decryptBuffer({ ...encrypted, wrappedKeyAuthTag: flipHexByte(encrypted.wrappedKeyAuthTag) }),
      (error) => error instanceof MedicalCryptoError && error.code === 'DECRYPTION_FAILED',
    );
    assert.throws(
      () => decryptBuffer({ ...encrypted, wrappedKeyIv: flipHexByte(encrypted.wrappedKeyIv) }),
      (error) => error instanceof MedicalCryptoError && error.code === 'DECRYPTION_FAILED',
    );
  });
});

test('medical crypto rejects wrong master keys', () => {
  const keyA = crypto.randomBytes(32).toString('hex');
  const keyB = crypto.randomBytes(32).toString('hex');
  const encrypted = withEnv(
    { MEDICAL_ENCRYPTION_KEY: keyA, MEDICAL_ENCRYPTION_KEY_VERSION: '1' },
    () => encryptBuffer(Buffer.from('wrong-key-rejection')),
  );
  withEnv({ MEDICAL_ENCRYPTION_KEY: keyB, MEDICAL_ENCRYPTION_KEY_VERSION: '1' }, () => {
    assert.throws(
      () => decryptBuffer(encrypted),
      (error) => error instanceof MedicalCryptoError && error.code === 'DECRYPTION_FAILED',
    );
  });
});

test('medical crypto rejects invalid IVs, tags, ciphertext, metadata and keys', () => {
  const key = crypto.randomBytes(32).toString('hex');
  withEnv({ MEDICAL_ENCRYPTION_KEY: key, MEDICAL_ENCRYPTION_KEY_VERSION: '1' }, () => {
    const encrypted = encryptBuffer(Buffer.from('malformed-payload-check'));
    const invalidCases = [
      { ...encrypted, iv: '' },
      { ...encrypted, iv: 'abcd' },
      { ...encrypted, iv: 'z'.repeat(24) },
      { ...encrypted, authTag: '' },
      { ...encrypted, authTag: 'ab'.repeat(8) },
      { ...encrypted, authTag: 'zz'.repeat(16) },
      { ...encrypted, ciphertext: 'not base64!' },
      { ...encrypted, ciphertext: 'abc' },
      { ...encrypted, wrappedKey: '' },
      { ...encrypted, wrappedKey: 'not base64!' },
      { ...encrypted, wrappedKeyIv: '' },
      { ...encrypted, wrappedKeyAuthTag: '' },
      { ...encrypted, wrappedKey: undefined, wrappedKeyIv: undefined, wrappedKeyAuthTag: encrypted.wrappedKeyAuthTag },
      { ...encrypted, wrappedKey: undefined, wrappedKeyIv: encrypted.wrappedKeyIv, wrappedKeyAuthTag: undefined },
      { ...encrypted, algorithm: 'AES-128-GCM' },
      { ...encrypted, keyVersion: 0 },
      { ...encrypted, keyVersion: 100 },
      { ...encrypted, keyVersion: 2 },
    ];
    for (const payload of invalidCases) {
      assert.throws(() => decryptBuffer(payload), MedicalCryptoError);
    }

    assert.equal(isValidMasterKey(key), true);
    assert.equal(isValidMasterKey(crypto.randomBytes(32).toString('base64')), true);
    assert.equal(isValidMasterKey('not-a-key'), false);
    assert.equal(isValidMasterKey('a'.repeat(62)), false);
    assert.equal(isValidMasterKey(crypto.randomBytes(31).toString('hex')), false);
  });

  withEnv({ MEDICAL_ENCRYPTION_KEY: 'not-a-valid-key', MEDICAL_ENCRYPTION_KEY_VERSION: '1' }, () => {
    assert.throws(
      () => encryptBuffer(Buffer.from('x')),
      (error) => error instanceof MedicalCryptoError && error.code === 'INVALID_KEY',
    );
  });
});

test('medical crypto selects keys by version for rotation and still decrypts older versions', () => {
  const keyV1 = crypto.randomBytes(32).toString('hex');
  const keyV2 = crypto.randomBytes(32).toString('base64');
  let encryptedV1;
  let encryptedV2;

  withEnv(
    {
      MEDICAL_ENCRYPTION_KEY: keyV1,
      MEDICAL_ENCRYPTION_KEY_VERSION: '1',
      MEDICAL_ENCRYPTION_KEY_V1: undefined,
      MEDICAL_ENCRYPTION_KEY_V2: undefined,
    },
    () => {
      encryptedV1 = encryptBuffer(Buffer.from('version one report'));
      assert.equal(encryptedV1.keyVersion, 1);
    },
  );

  withEnv(
    {
      MEDICAL_ENCRYPTION_KEY: keyV2,
      MEDICAL_ENCRYPTION_KEY_VERSION: '2',
      MEDICAL_ENCRYPTION_KEY_V1: keyV1,
      MEDICAL_ENCRYPTION_KEY_V2: undefined,
    },
    () => {
      const encrypted = encryptBuffer(Buffer.from('version two report'));
      assert.equal(encrypted.keyVersion, 2);
      assert.equal(encrypted.algorithm, 'AES-256-GCM');
      assert.ok(isValidMasterKey(keyV2));
      assert.deepEqual(decryptBuffer(encrypted), Buffer.from('version two report'));
      encryptedV2 = encrypted;
    },
  );

  withEnv(
    {
      MEDICAL_ENCRYPTION_KEY: keyV2,
      MEDICAL_ENCRYPTION_KEY_VERSION: '2',
      MEDICAL_ENCRYPTION_KEY_V1: keyV1,
    },
    () => {
      assert.deepEqual(decryptBuffer(encryptedV1), Buffer.from('version one report'));
      assert.deepEqual(decryptBuffer(encryptedV2), Buffer.from('version two report'));
      assert.throws(
        () => decryptBuffer({ ...encryptedV2, keyVersion: 1 }),
        MedicalCryptoError,
      );
    },
  );
});

test('medical crypto rotates envelope payloads to a new key version while validating old ciphertext', () => {
  const keyV1 = crypto.randomBytes(32).toString('hex');
  const keyV2 = crypto.randomBytes(32).toString('base64');
  const plaintext = Buffer.from('rotation-sensitive-report-bytes-5a9c');

  const encryptedV1 = withEnv(
    { MEDICAL_ENCRYPTION_KEY: keyV1, MEDICAL_ENCRYPTION_KEY_VERSION: '1' },
    () => encryptBuffer(plaintext),
  );

  withEnv(
    {
      MEDICAL_ENCRYPTION_KEY: keyV2,
      MEDICAL_ENCRYPTION_KEY_VERSION: '2',
      MEDICAL_ENCRYPTION_KEY_V1: keyV1,
      MEDICAL_ENCRYPTION_KEY_V2: undefined,
    },
    () => {
      const rotated = rotateEncryptedPayload(encryptedV1, 2);
      assert.equal(rotated.keyVersion, 2);
      assert.equal(rotated.algorithm, 'AES-256-GCM');
      assert.notEqual(rotated.iv, encryptedV1.iv);
      assert.notEqual(rotated.ciphertext, encryptedV1.ciphertext);
      assert.notEqual(rotated.wrappedKey, encryptedV1.wrappedKey);
      assert.deepEqual(decryptBuffer(rotated), plaintext);

      const tampered = { ...encryptedV1, authTag: `${encryptedV1.authTag.slice(0, -2)}00` };
      assert.throws(
        () => rotateEncryptedPayload(tampered, 2),
        (error) => error instanceof MedicalCryptoError && error.code === 'DECRYPTION_FAILED',
      );
      assert.throws(
        () => rotateEncryptedPayload(encryptedV1, 0),
        (error) => error instanceof MedicalCryptoError && error.code === 'INVALID_KEY',
      );
    },
  );

  withEnv(
    {
      MEDICAL_ENCRYPTION_KEY: keyV2,
      MEDICAL_ENCRYPTION_KEY_VERSION: '2',
      MEDICAL_ENCRYPTION_KEY_V1: undefined,
      MEDICAL_ENCRYPTION_KEY_V2: undefined,
    },
    () => {
      assert.throws(
        () => rotateEncryptedPayload(encryptedV1, 2),
        (error) => error instanceof MedicalCryptoError && error.code === 'INVALID_KEY',
      );
    },
  );
});

test('medical crypto never logs plaintext or encryption keys and sanitizes filenames', () => {
  const key = crypto.randomBytes(32).toString('hex');
  const secretText = 'UNIQUE_MEDICAL_PLAINTEXT_MARKER_6c4e';
  const captured = [];
  const originalLog = console.log;
  const originalError = console.error;
  const originalWarn = console.warn;
  console.log = (...args) => captured.push(args.join(' '));
  console.error = (...args) => captured.push(args.join(' '));
  console.warn = (...args) => captured.push(args.join(' '));
  try {
    withEnv({ MEDICAL_ENCRYPTION_KEY: key, MEDICAL_ENCRYPTION_KEY_VERSION: '1' }, () => {
      const encrypted = encryptBuffer(Buffer.from(secretText));
      const decrypted = decryptBuffer(encrypted);
      assert.equal(decrypted.toString('utf8'), secretText);
      assert.throws(() => decryptBuffer({ ...encrypted, authTag: '00'.repeat(16) }), MedicalCryptoError);
    });
  } finally {
    console.log = originalLog;
    console.error = originalError;
    console.warn = originalWarn;
  }
  const output = captured.join('\n');
  assert.ok(!output.includes(secretText));
  assert.ok(!output.includes(key));
  assert.equal(sanitizeFileName('../../evil<script>.pdf'), 'evil_script_.pdf');
  assert.equal(sanitizeFileName('C:\\temp\\report..png'), 'report.png');
});
