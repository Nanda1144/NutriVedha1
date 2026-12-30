// Admin refresh and code delivery. Needs the same database as identity.test.ts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { closeDb, db } from '@nutrivedha/shared';
import { createApp } from './app.js';
import { send } from './delivery.js';

const email = `${randomUUID()}@admin.test`;
let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}
const login = async () => (await call('POST', '/admin/auth/login', { email, password: 'Passw0rd-ok' })).body;
const refresh = (refreshToken: string) => call('POST', '/api/v1/admin/auth/refresh', { refreshToken });

before(async () => {
  await db.query(
    `INSERT INTO admin_accounts (username, email, password_hash, display_name, role, is_active)
     VALUES ($1, $1, crypt('Passw0rd-ok', gen_salt('bf', 12)), 'Refresh Test', 'ADMIN', TRUE)`, [email]);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  await db.query(`DELETE FROM admin_accounts WHERE email = $1`, [email]);
  server.close();
  await closeDb();
});

test('refresh rotates both tokens and a replay ends the session', async () => {
  const first = await login();
  const second = await refresh(first.refreshToken);
  assert.equal(second.status, 200);
  assert.equal((await call('GET', '/admin/auth/me', undefined, first.token)).status, 401);
  assert.equal((await call('GET', '/admin/auth/me', undefined, second.body.token)).status, 200);
  assert.equal((await refresh(first.refreshToken)).status, 401);
  assert.equal((await refresh(second.body.refreshToken)).status, 401);
  assert.equal((await call('GET', '/admin/auth/me', undefined, second.body.token)).status, 401);
});

test('logout, idle time and the absolute limit all stop refresh', async () => {
  const out = await login();
  await call('POST', '/admin/auth/logout', {}, out.token);
  assert.equal((await refresh(out.refreshToken)).status, 401);
  for (const column of ['last_active_at', 'created_at']) {
    const session = await login();
    await db.query(
      `UPDATE refresh_tokens SET ${column} = NOW() - INTERVAL '2 days'
        WHERE admin_id = (SELECT id FROM admin_accounts WHERE email = $1) AND NOT is_revoked`, [email]);
    assert.equal((await refresh(session.refreshToken)).status, 401, column);
  }
});

test('the administrator list returns full profiles', async () => {
  await db.query(`UPDATE admin_accounts SET role = 'SUPER_ADMIN' WHERE email = $1`, [email]);
  const { token, admin } = await login();
  const list = await call('GET', `/admin/administrators?search=${email}`, undefined, token);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body, [{ ...admin, lastLogin: list.body[0].lastLogin }]);
});

test('delivery posts to the webhook and fails safely', async () => {
  const received: any[] = [];
  const hook = createServer((req, res) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      received.push({ auth: req.headers.authorization, ...JSON.parse(data) });
      res.statusCode = received.length === 1 ? 200 : 500;
      res.end();
    });
  }).listen(0);
  const message = { channel: 'sms', to: '+919000000000', template: 'otp', code: '123456', expiresInMinutes: 10 } as const;
  assert.equal(await send(message, 'u1'), false); // not configured
  process.env.AUTH_DELIVERY_WEBHOOK_URL = `http://127.0.0.1:${(hook.address() as AddressInfo).port}/send`;
  process.env.AUTH_DELIVERY_WEBHOOK_TOKEN = 'hook-token';
  assert.equal(await send(message, 'u1'), true);
  assert.equal(await send(message, 'u1'), false);
  assert.deepEqual([received[0].auth, received[0].code], ['Bearer hook-token', '123456']);
  delete process.env.AUTH_DELIVERY_WEBHOOK_URL;
  hook.close();
});
