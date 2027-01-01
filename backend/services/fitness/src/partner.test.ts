// Integration tests for FP1-FP18 and AF1-AF2: disposable database with all migrations.
import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { closeDb, db } from '@nutrivedha/shared';
import { createApp } from './app.js';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
const token = (sub: string, role = 'TRAINER') => jwt.sign({ sub, role }, process.env.JWT_SECRET!);
const mail = () => `${randomUUID()}@fp.test`;

// Stands in for Member 1's Auth service.
const auth = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', async () => {
    const b = JSON.parse(raw);
    const row = await db.one<any>(`INSERT INTO users (email, password_hash, full_name, role_id)
      SELECT $1, 'x', $2, id FROM roles WHERE name = 'Trainer' RETURNING id`, [b.email, b.fullName]);
    res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ data: { id: row.id } }));
  });
});

async function call(method: string, path: string, who?: string, body?: unknown) {
  const res = await fetch(`${base}/api/v1/fitness-partner${path}`.replace('/api/v1/fitness-partner/admin', '/admin'), {
    method, headers: { 'content-type': 'application/json', ...(who ? { authorization: `Bearer ${who}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}
async function register(role: 'GYM_OWNER' | 'FITNESS_TRAINER', email = mail()) {
  const res = await call('POST', '/register', undefined, {
    role, fullName: 'Partner', email, mobile: `+91${randomInt(6e9, 9e9)}`, password: 'Passw0rd-ok',
    gym: role === 'GYM_OWNER' ? { name: `Gym ${randomUUID().slice(0, 6)}`, city: 'Madanapalle' } : undefined,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const row = await db.one<any>(`SELECT user_id FROM fitness_partner_profiles WHERE id = $1`, [res.body.data.id]);
  return { email, id: res.body.data.id as string, token: token(row.user_id) };
}
const add = async (path: string, who: string, body: object) => {
  const res = await call('POST', path, who, body);
  assert.equal(res.status, 201, `${path} ${JSON.stringify(res.body)}`);
  return res.body.data;
};

before(async () => {
  await new Promise<void>((resolve) => auth.listen(0, resolve));
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${(auth.address() as AddressInfo).port}`;
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server.close();
  auth.close();
  await closeDb();
});

test('FP1-FP4, FP17, AF1-AF2: registration, verification and admin review', async () => {
  const owner = await register('GYM_OWNER');
  assert.equal((await call('POST', '/verification/send-for-review', owner.token)).status, 400);
  assert.equal((await call('POST', '/verification/documents', owner.token, { name: 'ID', type: 'ID', fileName: 'x.exe' })).status, 400);
  await call('POST', '/verification/documents', owner.token, { name: 'ID', type: 'ID', fileName: 'id.pdf' });
  assert.equal((await call('POST', '/verification/send-for-review', owner.token)).body.data.status, 'UNDER_REVIEW');
  const changed = await call('PUT', '/me', owner.token, { bio: 'Hi', role: 'FITNESS_TRAINER', verificationStatus: 'APPROVED' });
  assert.deepEqual([changed.body.data.role, changed.body.data.verificationStatus], ['GYM_OWNER', 'UNDER_REVIEW']);
  assert.equal((await call('GET', '/me?role=FITNESS_TRAINER', owner.token)).status, 403);
  await call('PUT', '/gym', owner.token, { city: 'Tirupati' });
  assert.equal((await call('PUT', '/gym', owner.token, { description: 'Yoga' })).body.data.city, 'Tirupati');
  const settings = await call('PUT', '/settings', owner.token, { privacy: { publicProfile: true } });
  assert.deepEqual(settings.body.data.privacy, { publicProfile: true, showProgress: false, allowDirectContact: false });

  const admin = token(randomUUID(), 'ADMIN');
  const list = await call('GET', '/admin/fitness-partners?status=PENDING&limit=100', admin);
  assert.ok(list.body.data.some((x: any) => x.id === owner.id && x.kind === 'FITNESS_PARTNER'));
  assert.equal((await call('GET', '/admin/fitness-partners', owner.token)).status, 403);
  assert.equal((await call('PATCH', `/admin/fitness-partners/${owner.id}/status`, admin, { status: 'APPROVED' })).body.status, 'APPROVED');
  await call('PATCH', `/admin/fitness-partners/${owner.id}/notes`, admin, { notes: 'private' });
  assert.equal(JSON.stringify((await call('GET', '/me', owner.token)).body).includes('private'), false);
});

test('FP5-FP16, FP18: gym operations and tenant isolation', async () => {
  const owner = await register('GYM_OWNER');
  const rival = await register('GYM_OWNER');
  const coach = await register('FITNESS_TRAINER');
  assert.equal((await call('GET', '/members', coach.token)).status, 403); // not linked yet

  const t = await add('/trainers', owner.token, { name: 'Asha Rao', email: coach.email });
  const other = await add('/trainers', owner.token, { name: 'Ravi Kumar', email: mail() });
  const plan = await add('/membership-plans', owner.token, { name: 'Monthly', price: 1000, durationMonths: 1 });
  const [m1, m2] = await Promise.all([
    add('/members', owner.token, { name: 'Meena', assignedTrainerId: t.id }),
    add('/members', owner.token, { name: 'Kiran', assignedTrainerId: other.id }),
  ]);
  assert.notEqual(m1.referenceId, m2.referenceId);
  assert.match(m1.referenceId, /^NV-FM-\d{4}$/);

  // Another gym sees nothing and cannot reference this gym's records.
  assert.equal((await call('GET', '/members', rival.token)).body.data.length, 0);
  assert.equal((await call('GET', `/members/${m1.id}`, rival.token)).status, 404);
  assert.equal((await call('PUT', `/trainers/${t.id}`, rival.token, { name: 'x' })).status, 404);
  assert.equal((await call('POST', '/attendance', rival.token, { memberId: m1.id })).status, 404);

  // A trainer sees only assigned members and cannot reassign them.
  assert.deepEqual((await call('GET', '/members', coach.token)).body.data.map((m: any) => m.id), [m1.id]);
  assert.equal((await call('GET', `/members/${m2.id}`, coach.token)).status, 404);
  assert.equal((await call('PUT', `/members/${m1.id}`, coach.token, { assignedTrainerId: other.id })).status, 403);
  assert.equal((await call('PUT', `/members/${m1.id}`, coach.token, { goal: 'Strength' })).body.data.goal, 'Strength');
  assert.equal((await call('POST', '/trainers', coach.token, { name: 'x', email: mail() })).status, 403);
  assert.equal((await call('GET', '/memberships', coach.token)).body.data.length, 0);
  assert.equal((await call('POST', '/progress', coach.token, { memberId: m2.id, weightKg: 70 })).status, 404);

  const shared = (await call('GET', '/exercises', coach.token)).body.data.find((e: any) => !e.custom);
  assert.equal((await call('PUT', `/exercises/${shared.id}`, owner.token, { name: 'x' })).status, 409);
  const custom = await add('/exercises', coach.token, { name: 'Lunge', category: 'Strength', instructions: 'Step forward.' });
  assert.equal((await call('POST', '/workout-plans', rival.token, { name: 'p', days: [{ day: 'Mon', exercises: [{ exerciseId: custom.id }] }] })).status, 400);

  const workout = await add('/workout-plans', coach.token, { name: 'Base', memberId: m1.id, days: [{ day: 'Mon', exercises: [{ exerciseId: custom.id }] }] });
  assert.equal(workout.days[0].exercises[0].exerciseName, 'Lunge');
  const copy = await add(`/workout-plans/${workout.id}/duplicate`, coach.token, {});
  assert.deepEqual([copy.status, copy.days.length], ['Draft', 1]);
  assert.equal((await call('PATCH', `/workout-plans/${workout.id}/status`, coach.token, { status: 'Completed' })).status, 409);

  const session = { title: 'PT', type: 'Workout', memberId: m1.id, date: new Date().toISOString().slice(0, 10), startTime: '09:00', durationMinutes: 60 };
  await add('/sessions', coach.token, { ...session, trainerId: other.id }); // forced to the caller
  assert.equal((await call('POST', '/sessions', owner.token, { ...session, trainerId: t.id, startTime: '09:30' })).status, 409);
  const yoga = { name: 'Hatha', instructor: 'Asha', style: 'Hatha', day: 'Monday', startTime: '07:00', durationMinutes: 60, capacity: 5 };
  await add('/yoga-classes', owner.token, yoga);
  assert.equal((await call('POST', '/yoga-classes', owner.token, { ...yoga, startTime: '07:30' })).status, 409);
  assert.equal((await call('POST', '/yoga-classes', owner.token, { ...yoga, day: 'Friday', enrolled: 6 })).status, 400);

  const present = await add('/attendance', coach.token, { memberId: m1.id });
  assert.deepEqual([present.checkIn, present.sessionType, present.status], ['07:00', 'Workout', 'Present']);
  assert.equal((await call('POST', '/attendance', coach.token, { memberId: m1.id })).status, 409);
  assert.equal((await add('/progress', coach.token, { memberId: m1.id, weightKg: 70, heightCm: 170, bmi: 50 })).bmi, 24.2);
  assert.equal((await call('POST', '/training-history', coach.token, { memberId: m1.id, durationMinutes: 30, exercisesCompleted: 3, totalExercises: 2 })).status, 400);

  const membership = await add('/memberships', owner.token, { memberId: m1.id, planId: plan.id });
  assert.equal((await call('POST', '/memberships', owner.token, { memberId: m1.id, planId: plan.id })).status, 409);
  const renewed = await call('POST', `/memberships/${membership.id}/renew`, owner.token);
  assert.ok(renewed.body.data.endDate > membership.endDate);
  assert.equal(renewed.body.data.paymentStatus, 'Pending');
  assert.equal((await call('POST', `/memberships/${membership.id}/renew`, rival.token)).status, 409);
  await call('PATCH', `/members/${m2.id}/assign-trainer`, owner.token, { trainerId: t.id });
  assert.equal((await call('GET', '/members', coach.token)).body.data.length, 2);

  const ownerBoard = (await call('GET', '/dashboard', owner.token)).body.data;
  assert.deepEqual([ownerBoard.totalMembers, ownerBoard.activeTrainers, ownerBoard.pendingPayments, ownerBoard.outstandingDues], [2, 2, 1, 1000]);
  const coachBoard = (await call('GET', '/dashboard', coach.token)).body.data;
  assert.deepEqual([coachBoard.assignedMembers, coachBoard.todaySessions, coachBoard.weeklyAttendance.length], [2, 1, 7]);
});
