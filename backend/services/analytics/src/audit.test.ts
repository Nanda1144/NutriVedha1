import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanMetadata } from './app.js';

test('AU1: sensitive values are hidden and large metadata is trimmed', () => {
  const out = cleanMetadata({ password: 'p', nested: { accessToken: 't', ok: 1 } }) as any;
  assert.equal(out.password, '[redacted]');
  assert.equal(out.nested.accessToken, '[redacted]');
  assert.equal(out.nested.ok, 1);
  assert.deepEqual(cleanMetadata({ big: 'x'.repeat(5000) }), { truncated: true });
});
