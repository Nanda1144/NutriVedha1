import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { logger, requestLoggerMiddleware, sanitizeLogFields } from '../shared/dist/logger.js';

function captureConsole(fn) {
  const lines = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (line) => lines.push(String(line));
  console.error = (line) => lines.push(String(line));
  try {
    fn();
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
  return lines;
}

test('logger redacts sensitive keys, PHI fields, inline credentials and nested values', () => {
  const circular = { name: 'circular-node' };
  circular.self = circular;

  const sanitized = sanitizeLogFields({
    password: 'plain-password',
    requestBody: { diagnosis: 'private diagnosis text' },
    nested: {
      authorization: 'Bearer secret-token-value',
      connection: 'postgresql://app:super-secret@db.internal:5432/nutrivedha',
      apiKey: 'sk-live-secret-key',
      aiKey: 'freellmapi-secret-key',
      inlineCipher: 'enc:v1:abcdef0123456789:abcdef0123456789:abcdef0123456789',
      patientName: 'Private Patient',
      safeCount: 3,
      error: new Error('failed with Bearer nested-secret-token'),
    },
    circular,
    tokens: ['first-secret-token', 'second-secret-token'],
  });

  const serialized = JSON.stringify(sanitized);
  assert.equal(sanitized.password, '[REDACTED]');
  assert.equal(sanitized.requestBody, '[REDACTED]');
  assert.equal(sanitized.nested.authorization, '[REDACTED]');
  assert.equal(sanitized.nested.apiKey, '[REDACTED]');
  assert.equal(sanitized.nested.aiKey, '[REDACTED]');
  assert.equal(sanitized.nested.patientName, '[REDACTED]');
  assert.equal(sanitized.nested.safeCount, 3);
  assert.equal(sanitized.circular.self, '[Circular]');
  assert.equal(sanitized.tokens, '[REDACTED]');
  assert.ok(!serialized.includes('plain-password'));
  assert.ok(!serialized.includes('private diagnosis text'));
  assert.ok(!serialized.includes('secret-token-value'));
  assert.ok(!serialized.includes('super-secret'));
  assert.ok(!serialized.includes('sk-live-secret-key'));
  assert.ok(!serialized.includes('freellmapi-secret-key'));
  assert.ok(!serialized.includes('abcdef0123456789:abcdef0123456789'));
  assert.ok(!serialized.includes('Private Patient'));
  assert.ok(!serialized.includes('nested-secret-token'));
});

test('logger emits valid JSON without leaking request payloads or credentials', () => {
  const lines = captureConsole(() => {
    logger.error('Upstream failed with Bearer message-token and postgresql://user:dbpass@localhost/db', {
      password: 'field-password',
      encryptedData: 'ciphertext-material',
      requestBody: { medicalReport: 'report-content' },
      error: new Error('error containing Bearer error-token'),
    });
  });

  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.msg, 'Upstream failed with Bearer [REDACTED] and postgresql://[REDACTED]@localhost/db');
  assert.equal(record.password, '[REDACTED]');
  assert.equal(record.encryptedData, '[REDACTED]');
  assert.equal(record.requestBody, '[REDACTED]');
  assert.equal(record.error.message, 'error containing Bearer [REDACTED]');
  assert.ok(!lines[0].includes('field-password'));
  assert.ok(!lines[0].includes('ciphertext-material'));
  assert.ok(!lines[0].includes('report-content'));
  assert.ok(!lines[0].includes('error-token'));
});

test('request logger strips query strings from access logs', () => {
  const req = {
    method: 'GET',
    originalUrl: '/api/v1/medical/reports?access_token=query-secret&email=patient@example.com',
  };
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200,
    getHeader: () => 'request-123',
  });

  const lines = captureConsole(() => {
    requestLoggerMiddleware(req, res, () => {});
    res.emit('finish');
  });

  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.path, '/api/v1/medical/reports');
  assert.equal(record.requestId, 'request-123');
  assert.ok(!lines[0].includes('query-secret'));
  assert.ok(!lines[0].includes('patient@example.com'));
});
