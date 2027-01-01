// Integration tests: need the local database (npm run db:up) and the root .env.
import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { closeDb } from '@nutrivedha/shared';
import { createApp } from './app.js';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

async function call(method: string, path: string, body?: unknown, role = 'SUPER_ADMIN') {
  const token = jwt.sign({ sub: '33333333-3333-3333-3333-333333333301', role }, process.env.JWT_SECRET!);
  const res = await fetch(`${base}/api/v1/admin/settings${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}

before(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server.close();
  await closeDb();
});

test('ST1: partial update keeps other settings', async () => {
  const before_ = (await call('GET', '')).body;
  const saved = await call('PUT', '', { appName: 'NutriVedha Test' });
  assert.equal(saved.body.appName, 'NutriVedha Test');
  assert.equal(saved.body.currency, before_.currency);
  await call('PUT', '', { appName: before_.appName });
  assert.equal((await call('PUT', '', { supportEmail: 'bad' })).status, 400);
  assert.equal((await call('GET', '', undefined, 'USER')).status, 403);
});

test('ST3: themes load and bad colours are rejected', async () => {
  const theme = await call('GET', '/fluid-themes');
  assert.ok(theme.body.pages);
  assert.ok(theme.body.themes.filter((t: any) => t.isDefault).length === 1);
  assert.equal((await call('PUT', '/fluid-themes', { pages: { home: { colour: '#zzz' } } })).status, 400);
  assert.equal((await call('PUT', '/fluid-themes', theme.body.themes[0].config)).status, 200);
});

test('ST4: safe ranges and no false MFA', async () => {
  assert.equal((await call('GET', '/security')).body.mfaEnabled, false);
  assert.equal((await call('PUT', '/security', { mfaEnabled: true })).status, 400);
  assert.equal((await call('PUT', '/security', { minPasswordLength: 3 })).status, 400);
});

test('ST5: notification settings', async () => {
  const res = await call('PUT', '/notifications', { quietHours: { enabled: false, start: '22:00', end: '07:00' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.operational.email, false);
});

test('only a super administrator changes sign-in rules', async () => {
  const current = (await call('GET', '')).body;
  assert.equal((await call('PUT', '', { maxFailedLogins: current.maxFailedLogins }, 'ADMIN')).status, 200);
  assert.equal((await call('PUT', '', { maxFailedLogins: current.maxFailedLogins === 20 ? 19 : 20 }, 'ADMIN')).status, 403);
});
