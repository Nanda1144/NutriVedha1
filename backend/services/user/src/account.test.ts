// Integration tests: need the database with schema, seed and all migrations, and the root .env.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { closeDb, db } from '@nutrivedha/shared';
import { createApp } from './app.js';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
const people: { id: string; token: string }[] = [];
const address = { addressLine1: '1 Test Road', city: 'Madanapalle', state: 'AP', postalCode: '517325' };

async function call(method: string, path: string, who = 0, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${people[who].token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}

before(async () => {
  for (let i = 0; i < 2; i += 1) {
    const row = await db.one<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role_id)
       SELECT $1, 'x', 'Account Test', id FROM roles WHERE name = 'User' RETURNING id`, [`${randomUUID()}@acct.test`]);
    people.push({ id: row!.id, token: jwt.sign({ sub: row!.id, role: 'USER' }, process.env.JWT_SECRET!) });
  }
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  await db.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [people.map((p) => p.id)]);
  server.close();
  await closeDb();
});

test('U2, U4, U5: partial updates keep other values', async () => {
  const put = await call('PUT', '/profile', 0, { heightCm: 170, dateOfBirth: '2000-02-29' });
  assert.equal(put.status, 200);
  const next = await call('PUT', '/api/v1/users/profile', 0, { weightKg: 60.5 });
  assert.deepEqual([next.body.data.heightCm, next.body.data.weightKg, next.body.data.dateOfBirth], [170, 60.5, '2000-02-29']);
  assert.equal((await call('PUT', '/profile', 0, { heightCm: -1 })).status, 400);
  await call('PUT', '/preferences', 0, { allergies: ['nuts'] });
  const prefs = await call('PUT', '/preferences', 0, { healthGoals: ['sleep'] });
  assert.deepEqual([prefs.body.data.allergies, prefs.body.data.healthGoals], [['nuts'], ['sleep']]);
  assert.equal((await call('PUT', '/settings', 0, { theme: 'dark' })).body.data.language, 'en');
  assert.equal((await call('PUT', '/settings', 0, { isAdmin: true })).status, 400);
});

test('U3: one default address, ownership', async () => {
  const one = (await call('POST', '/addresses', 0, address)).body.data;
  const two = (await call('POST', '/addresses', 0, { ...address, isDefault: true })).body.data;
  assert.equal(one.isDefault, true);
  const listed = (await call('GET', '/addresses')).body.data;
  assert.deepEqual(listed.filter((a: any) => a.isDefault).map((a: any) => a.id), [two.id]);
  assert.equal((await call('PUT', `/addresses/${two.id}`, 1, { city: 'X' })).status, 404);
  assert.equal((await call('DELETE', `/addresses/${two.id}`, 1)).status, 404);
  assert.equal((await call('DELETE', `/addresses/${two.id}`)).status, 200);
  assert.equal((await call('GET', '/addresses')).body.data[0].isDefault, true);
});

test('U1, U6, U8, U9: dashboard, saved, export, search', async () => {
  const item = { itemType: 'RECIPE', itemId: 'r1', title: 'Kitchari' };
  await call('POST', '/saved', 0, item);
  await call('POST', '/saved', 0, item);
  assert.equal((await call('GET', '/saved')).body.data.length, 1);
  assert.equal((await call('GET', '/saved', 1)).body.data.length, 0);
  assert.equal((await call('GET', '/dashboard')).body.data.counts.savedItems, 1);
  assert.equal((await call('POST', '/export-data')).body.data.savedItems.length, 1);
  assert.equal((await call('GET', '/search?q=a%25')).status, 200);
  assert.equal((await call('GET', '/search?q=a')).status, 400);
  assert.equal((await call('DELETE', '/saved/recipe/r1')).status, 200);
});

test('U7: deletion request ends access', async () => {
  assert.equal((await call('DELETE', '/account', 1, { reason: 'leaving' })).status, 200);
  assert.equal((await call('GET', '/profile', 1)).status, 401);
});
