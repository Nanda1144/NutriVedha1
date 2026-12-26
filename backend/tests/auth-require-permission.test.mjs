import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requirePermission } from '../shared/dist/auth.js';

function runPermission(auth, required = 'admin:users:manage') {
  let outcome = null;
  const req = { auth };
  const res = {};
  const next = (error) => {
    outcome = error ?? 'allowed';
  };
  requirePermission(required)(req, res, next);
  return outcome;
}

test('requirePermission does not fail open for empty-permission non-admin tokens', () => {
  for (const role of ['USER', 'DOCTOR', 'NUTRITIONIST']) {
    const result = runPermission({ userId: 'u1', role, permissions: [] });
    assert.notEqual(result, 'allowed', `${role} without permissions must be denied`);
    assert.equal(result.status, 403, JSON.stringify(result));
  }
  assert.equal(runPermission({ userId: 'u1', role: 'DOCTOR', permissions: [''] }).status, 403);
});

test('requirePermission preserves admin role access and explicit permission matching', () => {
  assert.equal(runPermission({ userId: 'a1', role: 'ADMIN', permissions: [] }), 'allowed');
  assert.equal(runPermission({ userId: 'a2', role: 'SUPER_ADMIN', permissions: [] }), 'allowed');
  assert.equal(
    runPermission({ userId: 'u1', role: 'USER', permissions: ['admin:users:manage'] }),
    'allowed',
  );
  assert.equal(
    runPermission({ userId: 'u1', role: 'USER', permissions: ['admin:*'] }),
    'allowed',
  );
  assert.equal(
    runPermission({ userId: 'u1', role: 'USER', permissions: ['admin:users:read'] }, 'admin:users:manage').status,
    403,
  );
});
