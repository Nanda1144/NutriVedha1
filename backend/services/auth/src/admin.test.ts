// Integration tests: need the local database (npm run db:up) and the root .env.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { closeDb, db } from '@nutrivedha/shared';
import { createApp } from './app.js';

const run = randomUUID().slice(0, 8);
const email = `boss-${run}@test.local`;
const invitee = `new-${run}@test.local`;
const password = `Test-${run}-Aa1`;
let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let bossId = '';

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(`${base}/api/v1/admin${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}
const login = (who: string, pass: string) => call('POST', '/auth/login', undefined, { email: who, password: pass });

before(async () => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const row: any = await db.one(
    `INSERT INTO admin_accounts (username, email, password_hash, display_name, role)
     VALUES ($1, $1, crypt($2, gen_salt('bf', 6)), 'Test Boss', 'SuperAdmin') RETURNING id`, [email, password]);
  bossId = row.id;
});
after(async () => {
  await db.query(`DELETE FROM admin_accounts WHERE email IN ($1, $2)`, [email, invitee]);
  server.close();
  await closeDb();
});

test('AA1 to AA3: login, profile, logout', async () => {
  assert.equal((await login(email, 'wrong')).status, 401);
  const ok = await login(email, password);
  assert.equal(ok.status, 200);
  assert.equal((await call('GET', '/auth/me', ok.body.token)).body.email, email);
  assert.equal((await call('POST', '/auth/logout', ok.body.token)).status, 200);
  assert.equal((await call('GET', '/auth/me', ok.body.token)).status, 401);
});

test('AA4: password change ends other sessions', async () => {
  const one = (await login(email, password)).body.token;
  const two = (await login(email, password)).body.token;
  assert.ok((await call('GET', '/auth/sessions', one)).body.length >= 2);
  const changed = await call('POST', '/auth/change-password', one, { currentPassword: password, newPassword: `${password}x` });
  assert.equal(changed.status, 200);
  assert.equal((await call('GET', '/auth/me', two)).status, 401);
  assert.equal((await call('GET', '/auth/me', one)).status, 200);
});

test('AA5 and AA6: invite, accept, protect and roles', async () => {
  const boss = (await login(email, `${password}x`)).body.token;
  const made = await call('POST', '/administrators/invite', boss, { name: 'New Admin', email: invitee, role: 'CONTENT_MANAGER' });
  assert.equal(made.status, 201);
  assert.equal(made.body.status, 'INVITED');
  assert.equal((await call('POST', '/auth/accept-invite', undefined, { token: made.body.inviteToken, password })).status, 200);
  const junior = (await login(invitee, password)).body.token;
  assert.equal((await call('GET', '/administrators', junior)).status, 403);
  assert.equal((await call('DELETE', `/administrators/${bossId}`, boss)).status, 403);
  await call('PATCH', `/administrators/${made.body.id}/status`, boss, { status: 'SUSPENDED' });
  assert.equal((await call('GET', '/auth/me', junior)).status, 401);
  const roles = (await call('GET', '/roles', boss)).body;
  const system = roles.find((r: any) => r.name === 'User');
  assert.equal((await call('PUT', `/roles/${system.id}`, boss, { name: 'Changed' })).status, 403);
  assert.equal((await call('PUT', `/roles/${system.id}/permissions`, boss, { permissions: ['made:up'] })).status, 400);
});

test('AA1: repeated failures lock the account', async () => {
  for (let i = 0; i < 5; i += 1) await login(email, 'wrong');
  assert.equal((await login(email, `${password}x`)).status, 403);
});
