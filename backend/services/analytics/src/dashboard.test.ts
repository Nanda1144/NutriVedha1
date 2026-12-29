// Integration tests: need the local database (npm run db:up) and the root .env.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { closeDb, db } from '@nutrivedha/shared';
import { createApp } from './app.js';
import { changePct, csvCell } from './dashboard.js';

const USER = '44444444-4444-4444-4444-444444444401';
const ids = { address: randomUUID(), order: randomUUID(), refunded: randomUUID() };
let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let start: any;

const token = (role: string) => jwt.sign({ sub: USER, role }, process.env.JWT_SECRET!);
const get = async (path: string, role = 'ADMIN') => {
  const res = await fetch(`${base}/api/v1/admin${path}`, { headers: { authorization: `Bearer ${token(role)}` } });
  const text = await res.text();
  const json = res.headers.get('content-type')?.includes('json');
  return { status: res.status, headers: res.headers, body: (json ? JSON.parse(text) : text) as any };
};

async function addOrder(id: string, paymentStatus: string, amount: number) {
  await db.query(
    `INSERT INTO orders (id, order_number, user_id, delivery_address_id, total_amount, final_amount, status)
     VALUES ($1, $2, $3, $4, $5, $5, 'PENDING')`,
    [id, `T-${id.slice(0, 12)}`, USER, ids.address, amount],
  );
  await db.query(
    `INSERT INTO payments (order_id, transaction_reference, payment_gateway, amount, status, paid_at)
     VALUES ($1, $2, 'test', $3, $4, NOW())`,
    [id, `T-${id}`, amount, paymentStatus],
  );
}

before(async () => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  start = (await get('/dashboard/metrics')).body;
  await db.query(
    `INSERT INTO user_addresses (id, user_id, address_line1, city, state, postal_code) VALUES ($1,$2,'t','t','t','1')`,
    [ids.address, USER],
  );
  await addOrder(ids.order, 'SUCCESS', 250);
  await addOrder(ids.refunded, 'REFUNDED', 999);
});

after(async () => {
  for (const id of [ids.order, ids.refunded]) {
    await db.query('DELETE FROM payments WHERE order_id = $1', [id]);
    await db.query('DELETE FROM orders WHERE id = $1', [id]);
  }
  await db.query('DELETE FROM user_addresses WHERE id = $1', [ids.address]);
  server.close();
  await closeDb();
});

test('only admins can read the dashboard', async () => {
  assert.equal((await get('/dashboard/metrics', 'USER')).status, 403);
});

test('AA8 counts orders and only successful payments', async () => {
  const { body } = await get('/dashboard/metrics');
  assert.equal(body.totalOrders, start.totalOrders + 2);
  assert.equal(body.totalRevenue, start.totalRevenue + 250);
});

test('AA9 and AA10 fill every bucket', async () => {
  const people = await get('/dashboard/registration-trends?days=30');
  assert.equal(people.body.length, 30);
  const money = await get('/dashboard/revenue-trends?period=7d');
  assert.equal(money.body.length, 7);
  assert.ok(money.body[6].revenue >= 250);
  assert.equal((await get('/dashboard/revenue-trends?period=6m')).body.length, 6);
  assert.equal((await get('/dashboard/revenue-trends?days=abc')).status, 400);
});

test('AA11 summary and CSV export', async () => {
  const summary = await get('/analytics/summary?range=90d');
  assert.equal(summary.status, 200);
  assert.ok(summary.body.totals.revenue >= 250);
  const file = await get('/analytics/export?format=CSV&range=7d');
  assert.equal(file.status, 200);
  assert.match(file.headers.get('content-disposition')!, /attachment/);
  assert.equal(file.body.trim().split('\r\n').length, 8);
  assert.equal((await get('/analytics/export?format=PDF')).status, 400);
});

test('safe maths and safe CSV', () => {
  assert.equal(changePct(5, 0), 0);
  assert.equal(csvCell('=1+1'), `"'=1+1"`);
});
