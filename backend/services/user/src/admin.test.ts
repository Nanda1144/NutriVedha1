// Integration tests: need the local database (npm run db:up) and the root .env.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { closeDb, db } from '@nutrivedha/shared';
import { createApp } from './app.js';

const id = randomUUID();
let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

async function call(method: string, path: string, body?: unknown, role = 'ADMIN') {
  const token = jwt.sign({ sub: randomUUID(), role }, process.env.JWT_SECRET!);
  const res = await fetch(`${base}/api/v1/admin${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}

before(async () => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await db.query(
    `INSERT INTO users (id, email, password_hash, full_name, role_id)
     SELECT $1, $2, 'x', 'Test Person', id FROM roles WHERE name = 'User'`, [id, `${id}@test.local`]);
});
after(async () => {
  await db.query(`DELETE FROM users WHERE id = $1`, [id]);
  server.close();
  await closeDb();
});

test('AA7: list, suspend and review deletion', async () => {
  assert.equal((await call('GET', '/users', undefined, 'USER')).status, 403);
  const list = await call('GET', `/users?search=${id}`);
  assert.equal(list.body.total, 1);
  assert.equal(list.body.data[0].password_hash, undefined);
  assert.equal((await call('GET', '/users/44444444-4444-4444-4444-444444444401')).status, 200);
  const off = await call('PATCH', `/users/${id}/status`, { status: 'SUSPENDED', reason: 'testing' });
  assert.equal(off.body.status, 'SUSPENDED');
  await call('DELETE', `/users/${id}`);
  assert.equal((await call('GET', `/users/${id}`)).body.status, 'PENDING_DELETION');
  assert.equal((await call('POST', `/users/${id}/deletion-review`, { action: 'APPROVE', notes: 'testing' })).status, 200);
  assert.equal((await call('GET', `/users/${id}`)).status, 404);
  assert.ok(await db.one(`SELECT 1 FROM users WHERE id = $1`, [id]), 'record is kept');
});
