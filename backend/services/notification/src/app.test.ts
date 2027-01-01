// Integration tests: need the local database (npm run db:up) and the root .env.
import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { closeDb } from '@nutrivedha/shared';
import { createApp, dispatchDueCampaigns } from './app.js';

const USER = '44444444-4444-4444-4444-444444444401';
let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

const as = (role: string) => ({ authorization: `Bearer ${jwt.sign({ sub: USER, role }, process.env.JWT_SECRET!)}` });

async function call(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as any };
}

const broadcast = (extra: object) =>
  call('POST', '/api/v1/admin/notifications/broadcast', as('ADMIN'),
    { title: 'Test', message: 'Hello', audience: 'Selected Users', recipientIds: [USER], ...extra });

before(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server.close();
  await closeDb();
});

test('NT1 health', async () => {
  assert.equal((await call('GET', '/health', {})).status, 200);
});

test('NT2 and NT3: create, filter, mark read', async () => {
  const body = { recipientType: 'USER', recipientId: USER, type: 'APPOINTMENT', title: 'T', message: 'M' };
  assert.equal((await call('POST', '/internal/notifications', {}, body)).status, 401);
  const made = await call('POST', '/internal/notifications',
    { 'x-internal-service-token': process.env.INTERNAL_SERVICE_TOKEN! }, body);
  assert.equal(made.status, 201);
  const list = await call('GET', '/api/v1/notifications?type=APPOINTMENT&isRead=false', as('USER'));
  assert.ok(list.body.data.some((n: any) => n.id === made.body.data.id));
  const read = await call('PATCH', `/api/v1/notifications/${made.body.data.id}/read`, as('USER'));
  assert.equal(read.body.data.title, 'T');
});

test('NT5 keeps security alerts on', async () => {
  const res = await call('PUT', '/api/v1/notifications/preferences', as('USER'), { preferences: { security: false } });
  assert.equal(res.status, 400);
});

test('NT6 to NT8: send, list, protect sent campaigns', async () => {
  const sent = await broadcast({});
  assert.equal(sent.status, 201);
  assert.equal(sent.body.deliveredCount, 1);
  assert.equal((await call('GET', '/api/v1/admin/notifications?status=SENT', as('ADMIN'))).status, 200);
  assert.equal((await call('DELETE', `/api/v1/admin/notifications/${sent.body.id}`, as('ADMIN'))).status, 409);
});

test('NT7 scheduled campaign is sent once when due', async () => {
  const made = await broadcast({ scheduleAt: new Date(Date.now() + 500).toISOString() });
  assert.equal(made.body.status, 'SCHEDULED');
  await new Promise((resolve) => setTimeout(resolve, 800));
  await dispatchDueCampaigns();
  await dispatchDueCampaigns();
  const after_ = await call('GET', `/api/v1/admin/notifications/${made.body.id}`, as('ADMIN'));
  assert.equal(after_.body.status, 'SENT');
  assert.equal(after_.body.deliveredCount, 1);
});

test('CN3 to CN6 save audience and dates', async () => {
  const faq = await call('POST', '/api/v1/admin/content/faqs', as('ADMIN'),
    { question: 'q', answer: 'a', audience: ['DOCTOR'] });
  assert.deepEqual(faq.body.audience, ['DOCTOR']);
  const ann = await call('POST', '/api/v1/admin/content/announcements', as('ADMIN'),
    { title: 't', message: 'm', isPublished: true, startsAt: '2030-01-01T00:00:00Z' });
  assert.ok(ann.body.startsAt);
  const pub = await call('GET', '/api/v1/content/announcements?audience=DOCTOR', {});
  assert.ok(!pub.body.data.some((a: any) => a.id === ann.body.id));
  const bad = await call('POST', '/api/v1/admin/content/banners', as('ADMIN'),
    { title: 'b', imageUrl: 'javascript:alert(1)' });
  assert.equal(bad.status, 400);
  await call('DELETE', `/api/v1/admin/content/faqs/${faq.body.id}`, as('ADMIN'));
  await call('DELETE', `/api/v1/admin/content/announcements/${ann.body.id}`, as('ADMIN'));
});
