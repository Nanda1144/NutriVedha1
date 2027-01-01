// Integration tests: need a disposable database with schema, seed and all migrations.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { closeDb, db } from '@nutrivedha/shared';
import { createApp } from './app.js';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
const token = (sub: string, role = 'USER', permissions: string[] = []) => jwt.sign({ sub, role, permissions }, process.env.JWT_SECRET!);
const admin = () => token(randomUUID(), 'ADMIN');

async function call(method: string, path: string, auth?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

async function makeUser() {
  const row = await db.one<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role_id)
     SELECT $1, 'x', 'M3 Test', id FROM roles WHERE name = 'User' RETURNING id`, [`${randomUUID()}@m3.test`]);
  return { id: row!.id, token: token(row!.id) };
}

before(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server.close();
  await closeDb();
});

test('F1-F5: libraries, logging, streaks and ownership', async () => {
  assert.ok((await call('GET', '/workouts')).body.data.length >= 5);
  assert.equal((await call('GET', '/api/v1/fitness/asanas?dosha=Kapha')).body.data.every((a: any) => a.targetDosha.includes('Kapha')), true);
  assert.equal((await call('GET', '/asanas?difficulty=Easy')).status, 400);
  const me = await makeUser();
  assert.equal((await call('GET', '/profile', me.token)).body.data.currentStreakDays, 0);
  const log = { workoutTitle: 'Walk', durationMinutes: 30, caloriesBurned: 100, perceivedExertion: 3 };
  assert.equal((await call('POST', '/logs', me.token, log)).status, 201);
  const second = await call('POST', '/logs', me.token, log);
  assert.equal(second.body.meta.summary.currentStreakDays, 1);
  assert.equal((await call('POST', '/logs', me.token, { ...log, perceivedExertion: 6 })).status, 400);
  assert.equal((await call('POST', '/logs', me.token, { ...log, workoutId: randomUUID() })).status, 404);
  assert.equal((await call('POST', '/logs', undefined, log)).status, 401);
  assert.equal((await call('GET', '/logs/my?limit=1', me.token)).body.meta.totalPages, 2);
  assert.equal((await call('GET', '/logs/my', (await makeUser()).token)).body.data.length, 0);
});

test('streaks count calendar days', async () => {
  const { streaks } = await import('./user.js');
  assert.deepEqual(streaks(['2026-01-01', '2026-01-02', '2026-01-02', '2026-01-04'], '2026-01-05'), { current: 1, longest: 2 });
  assert.deepEqual(streaks(['2025-12-31', '2026-01-01'], '2026-01-01'), { current: 2, longest: 2 });
  assert.deepEqual(streaks(['2026-01-01'], '2026-01-03'), { current: 0, longest: 1 });
});
