// Integration tests: need the local database (npm run db:up) and the root .env.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { closeDb, db } from '@nutrivedha/shared';
import { createApp } from './app.js';

const USER = '44444444-4444-4444-4444-444444444401';
const adminId = randomUUID();
const jti = randomUUID();
let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

const sign = (claims: object) => ({ authorization: `Bearer ${jwt.sign(claims, process.env.JWT_SECRET!)}` });
const noRights = () => sign({ sub: adminId, role: 'ADMIN', typ: 'admin_session', jti });

async function call(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(base + path, {
    method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, headers: res.headers, body: (await res.json()) as any };
}

before(async () => {
  await db.query(
    `INSERT INTO admin_accounts (id, username, email, password_hash, display_name, role)
     VALUES ($1, $2, $2, 'x', 'Support', 'SUPPORT_SPECIALIST')`, [adminId, `${adminId}@test.local`]);
  await db.query(`INSERT INTO refresh_tokens (admin_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
    [adminId, createHash('sha256').update(jti).digest('hex')]);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  await db.query(`DELETE FROM admin_accounts WHERE id = $1`, [adminId]);
  server.close();
  await closeDb();
});

test('a role without permission cannot manage content or broadcast', async () => {
  assert.equal((await call('GET', '/api/v1/admin/content/faqs', noRights())).status, 403);
  const send = { title: 'x', message: 'y', audience: 'Selected Users', recipientIds: [USER] };
  assert.equal((await call('POST', '/api/v1/admin/notifications/broadcast', noRights(), send)).status, 403);
});

test('preferences have defaults and a category switch is honoured', async () => {
  const user = sign({ sub: USER, role: 'USER' });
  const start = await call('GET', '/api/v1/notifications/preferences', user);
  assert.equal(typeof start.body.data.preferences.DIET_PLAN, 'boolean');
  await call('PUT', '/api/v1/notifications/preferences', user, { preferences: { DIET_PLAN: false } });
  const made = await call('POST', '/internal/notifications', { 'x-internal-service-token': process.env.INTERNAL_SERVICE_TOKEN! },
    { recipientType: 'USER', recipientId: USER, type: 'DIET_PLAN', title: 't', message: 'm' });
  assert.equal(made.body.data.skipped, true);
  await call('PUT', '/api/v1/notifications/preferences', user, { preferences: { DIET_PLAN: true } });
});

test('broadcast detail shows channel states and a recipient sample', async () => {
  const admin = sign({ sub: USER, role: 'ADMIN' });
  const sent = await call('POST', '/api/v1/admin/notifications/broadcast', admin,
    { title: 'x', message: 'y', audience: 'Selected Users', recipientIds: [USER], channels: ['Email'] });
  const detail = await call('GET', `/api/v1/admin/notifications/${sent.body.id}`, admin);
  assert.equal(detail.body.channelStatus.Email, 'MOCKED');
  assert.equal(detail.body.recipientSample.length, 1);
});

test('content lists can be searched and paged', async () => {
  const admin = sign({ sub: USER, role: 'ADMIN' });
  const res = await call('GET', '/api/v1/admin/content/faqs?search=zzz-none&page=1&limit=5', admin);
  assert.deepEqual(res.body, []);
  assert.equal(res.headers.get('x-total-count'), '0');
});

test('NT4: a provider sees and changes only their own notifications', async () => {
  const doctor: any = await db.one(`SELECT COALESCE(user_id, id)::text AS id FROM doctor_profiles LIMIT 1`);
  const made = await call('POST', '/internal/notifications', { 'x-internal-service-token': process.env.INTERNAL_SERVICE_TOKEN! },
    { recipientType: 'DOCTOR', recipientId: doctor.id, type: 'APPOINTMENT', title: 'd', message: 'm' });
  const id = made.body.data.id;
  const own = await call('GET', '/api/v1/doctor/notifications', sign({ sub: doctor.id, role: 'DOCTOR' }));
  assert.ok(JSON.stringify(own.body).includes(id));
  const stranger = sign({ sub: randomUUID(), role: 'DOCTOR' });
  assert.ok(!JSON.stringify((await call('GET', '/api/v1/doctor/notifications', stranger)).body).includes(id));
  assert.equal((await call('PATCH', `/api/v1/doctor/notifications/${id}/read`, stranger)).status, 404);
});
