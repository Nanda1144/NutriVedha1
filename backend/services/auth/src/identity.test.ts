// Integration tests: need the database with schema, seed and all migrations, and the root .env.
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { closeDb, db } from '@nutrivedha/shared';
import { createApp } from './app.js';

process.env.AUTH_EXPOSE_DEV_CODES = 'true';
process.env.INTERNAL_SERVICE_TOKEN ||= 'identity-test-token';
const run = randomUUID().slice(0, 8);
const account = () => ({
  fullName: 'Test Person', email: `u-${randomUUID().slice(0, 8)}@test.local`, phone: `+91${randomInt(6e9, 9e9)}`,
  password: 'Passw0rd-ok', confirmPassword: 'Passw0rd-ok', agreeToTerms: true,
});
let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

async function call(method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}
const register = async () => {
  const who = account();
  const res = await call('POST', '/api/v1/auth/register', who);
  return { who, ...res.body.data };
};

before(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  await db.query(`DELETE FROM users WHERE email LIKE '%@test.local' AND full_name IN ('Test Person', 'Provider ${run}')`);
  server.close();
  await closeDb();
});

test('A1: register, fixed role, duplicates and validation', async () => {
  const who = account();
  const made = await call('POST', '/register', { ...who, role: 'Admin' });
  assert.equal(made.status, 201);
  assert.equal(made.body.data.user.role, 'User');
  const rows = await db.one<any>(`SELECT password_hash FROM users WHERE id = $1`, [made.body.data.user.id]);
  assert.match(rows!.password_hash, /^\$2a\$12\$/);
  assert.equal((await call('POST', '/register', who)).status, 409);
  assert.equal((await call('POST', '/register', { ...account(), phone: who.phone })).status, 409);
  for (const bad of [{ email: 'x' }, { password: 'weak', confirmPassword: 'weak' }, { confirmPassword: 'Other-pass1' }, { agreeToTerms: false }]) {
    assert.equal((await call('POST', '/register', { ...account(), ...bad })).status, 400);
  }
});

test('malformed JSON is a bad request, not a server error', async () => {
  const res = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as any).code, 'VALIDATION_FAILED');
});

test('A2 and A6: login by email or phone, me, lockout', async () => {
  const { who } = await register();
  for (const identifier of [who.email.toUpperCase(), who.phone]) {
    const ok = await call('POST', '/api/v1/auth/login', { identifier, password: who.password, rememberMe: true });
    assert.equal(ok.status, 200);
    assert.equal((await call('GET', '/me', undefined, ok.body.data.token)).body.data.email, who.email);
  }
  assert.equal((await call('GET', '/me')).status, 401);
  assert.equal((await call('POST', '/login', { identifier: 'nobody@test.local', password: 'x' })).status, 401);
  for (let i = 0; i < 5; i += 1) await call('POST', '/login', { identifier: who.email, password: 'wrong' });
  assert.equal((await call('POST', '/login', { identifier: who.email, password: who.password })).status, 401);
});

test('A7 and A8: rotation, reuse detection, logout', async () => {
  const first = await register();
  const second = await call('POST', '/refresh', { refreshToken: first.refreshToken });
  assert.equal(second.status, 200);
  assert.equal((await call('POST', '/refresh', { refreshToken: first.refreshToken })).status, 401);
  // Reuse ended the whole family.
  assert.equal((await call('POST', '/refresh', { refreshToken: second.body.data.refreshToken })).status, 401);

  const other = await register();
  const racing = await Promise.all([1, 2].map(() => call('POST', '/refresh', { refreshToken: other.refreshToken })));
  assert.deepEqual(racing.map((r) => r.status).sort(), [200, 401]);

  const last = await register();
  assert.equal((await call('GET', '/me', undefined, last.token)).status, 200);
  const sid = JSON.parse(Buffer.from(last.token.split('.')[1], 'base64url').toString()).sid;
  const internal = { 'x-internal-service-token': process.env.INTERNAL_SERVICE_TOKEN! };
  const state = () => call('GET', `/internal/auth/sessions/${sid}`, undefined, undefined, internal);
  assert.equal((await state()).body.data.active, true);
  assert.equal((await call('GET', `/internal/auth/sessions/${sid}`)).status, 401);
  assert.equal((await call('POST', '/logout', undefined, last.token)).status, 200);
  assert.equal((await call('POST', '/logout', undefined, last.token)).status, 200);
  assert.equal((await call('GET', '/me', undefined, last.token)).status, 401);
  assert.equal((await state()).body.data.active, false);
  assert.equal((await call('POST', '/refresh', { refreshToken: last.refreshToken })).status, 401);
});

test('A3: OTP works once and limits guesses', async () => {
  const { who } = await register();
  const code = (await call('POST', '/otp/request', { identifier: who.email })).body.data.devOtp;
  assert.match(code, /^\d{6}$/);
  assert.equal((await call('POST', '/otp/verify', { identifier: who.email, otp: code })).status, 200);
  assert.equal((await call('POST', '/otp/verify', { identifier: who.email, otp: code })).status, 401);
  const next = (await call('POST', '/otp/request', { identifier: who.email })).body.data.devOtp;
  const wrong = next === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) await call('POST', '/otp/verify', { identifier: who.email, otp: wrong });
  assert.equal((await call('POST', '/otp/verify', { identifier: who.email, otp: next })).status, 401);
  assert.equal((await call('POST', '/otp/request', { identifier: 'ghost@test.local' })).status, 200);
});

test('A9: reset is single use and ends sessions', async () => {
  const me = await register();
  const token = (await call('POST', '/forgot-password', { email: me.who.email })).body.data.devResetToken;
  assert.equal((await call('POST', '/reset-password', { token, password: 'N3w-password' })).status, 200);
  assert.equal((await call('POST', '/reset-password', { token, password: 'N3w-password' })).status, 400);
  assert.equal((await call('POST', '/refresh', { refreshToken: me.refreshToken })).status, 401);
  assert.equal((await call('POST', '/login', { identifier: me.who.email, password: 'N3w-password' })).status, 200);
});

test('A4 and A14: provider accounts and portal login', async () => {
  const body = { fullName: `Provider ${run}`, email: `d-${run}@test.local`, password: 'Passw0rd-ok', role: 'Doctor' };
  assert.equal((await call('POST', '/internal/auth/accounts', body)).status, 401);
  const headers = { 'x-internal-service-token': process.env.INTERNAL_SERVICE_TOKEN! };
  const made = await call('POST', '/internal/auth/accounts', body, undefined, headers);
  assert.equal(made.status, 201);
  const login = { identifier: body.email, password: body.password };
  assert.ok(await db.one(`SELECT 1 FROM user_profiles WHERE user_id = $1`, [made.body.data.id]));
  const again = { ...body, email: body.email.toUpperCase(), role: 'DOCTOR' };
  assert.equal((await call('POST', '/internal/auth/accounts', again, undefined, headers)).status, 409);
  assert.equal((await call('POST', '/internal/auth/accounts', { ...body, role: 'ADMIN' }, undefined, headers)).status, 400);
  assert.equal((await call('POST', '/doctor/login', login)).body.data.verificationStatus, 'NOT_SUBMITTED');
  assert.equal((await call('POST', '/nutritionist/login', login)).status, 403);
  assert.equal((await call('POST', '/login', login)).status, 403);
  await db.query(
    `INSERT INTO doctor_profiles (user_id, name, full_name, specialization, consultation_fee, registration_number, verification_status)
     VALUES ($1, 'Test', 'Test', 'General', 0, $2, 'SUSPENDED')`, [made.body.data.id, `REG-${run}`]);
  assert.equal((await call('POST', '/doctor/login', login)).status, 403);
});
