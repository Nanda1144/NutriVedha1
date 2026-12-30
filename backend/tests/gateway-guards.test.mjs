import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';

const secret = 'gateway-test-secret';
const base = 'http://127.0.0.1:3598';
const userToken = jwt.sign({ sub: 'u1', role: 'USER' }, secret);
let gateway;
// Stands in for the auth service: only the session called "ended" has been logged out.
const auth = createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ data: { active: !req.url.endsWith('/ended') } }));
}).listen(3597);

const call = (path, headers = {}, method = 'GET') => fetch(base + path, { method, headers });
const bearer = { authorization: `Bearer ${userToken}` };

before(async () => {
  gateway = spawn('node', ['gateway/dist/index.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: '3598', JWT_SECRET: secret, GATEWAY_MAINTENANCE_CHECK: 'false',
      INTERNAL_SERVICE_TOKEN: 'gateway-test-token', AUTH_SERVICE_URL: 'http://127.0.0.1:3597',
      USER_SERVICE_URL: 'http://127.0.0.1:3597' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i += 1) {
    if (await call('/health').then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('gateway did not start');
});
after(() => {
  gateway.kill();
  auth.close();
});

test('admin routes reject user tokens in any letter case', async () => {
  for (const path of ['/api/v1/admin/users', '/api/v1/ADMIN/users', '/API/v1/Admin/users', '/api/v1/Doctor/x']) {
    assert.equal((await call(path, bearer)).status, 403, path);
  }
});

test('internal routes are not reachable through the gateway', async () => {
  for (const path of ['/internal/x', '/api/v1/auth/internal/auth/accounts', '/api/v1/auth/Internal/auth/accounts',
    '/api/v1/auth/%69nternal/auth/accounts', '/api/v1/notifications/internal/notifications']) {
    assert.equal((await call(path, bearer, 'POST')).status, 404, path);
  }
});

test('an unsafe request id is replaced', async () => {
  assert.equal((await call('/health', { 'x-request-id': 'abc-123' })).headers.get('x-request-id'), 'abc-123');
  assert.notEqual((await call('/health', { 'x-request-id': 'a"}{"level' })).headers.get('x-request-id'), 'a"}{"level');
});

test('a logged-out session is refused and a live one passes', async () => {
  const as = (sid) => ({ authorization: `Bearer ${jwt.sign({ sub: 'u2', role: 'USER', sid }, secret)}` });
  assert.equal((await call('/api/v1/users/profile', as('ended'))).status, 401);
  assert.equal((await call('/api/v1/users/profile', as('live'))).status, 200);
});

test('admin refresh needs no access token', async () => {
  assert.notEqual((await call('/api/v1/admin/auth/refresh', {}, 'POST')).status, 401);
});

test('password reset has the strict sign-in limit', async () => {
  let last;
  for (let i = 0; i < 11; i += 1) last = await call('/api/v1/auth/forgot-password', {}, 'POST');
  assert.equal(last.status, 429);
});
