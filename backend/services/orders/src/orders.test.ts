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

async function product(stock: number, price = 100) {
  const slug = randomUUID();
  const category = await db.one<any>(`INSERT INTO product_categories (name, slug) VALUES ($1, $1) RETURNING id`, [slug]);
  return (await db.one<any>(
    `INSERT INTO products (category_id, title, description, price, stock_quantity, sku) VALUES ($1,'Herb','x',$2,$3,$4) RETURNING id`,
    [category.id, price, stock, slug])).id as string;
}
async function customer() {
  const user = await makeUser();
  const address = await db.one<any>(
    `INSERT INTO user_addresses (user_id, address_line1, city, state, postal_code) VALUES ($1,'1 Road','City','AP','517325') RETURNING id`,
    [user.id]);
  return { ...user, addressId: address.id as string };
}
const stockOf = async (id: string) => (await db.one<any>(`SELECT stock_quantity AS n FROM products WHERE id = $1`, [id])).n as number;
const order = (who: { token: string; addressId: string }, productId: string, extra: object = {}) =>
  call('POST', '/checkout', who.token, { items: [{ productId, quantity: 1 }], deliveryAddressId: who.addressId, paymentMethod: 'UPI', ...extra });

test('OR1-OR4, OA5: server prices, idempotency, ownership and last-item race', async () => {
  const id = await product(5, 500);
  const me = await customer();
  const key = randomUUID();
  const first = await order(me, id, { idempotencyKey: key, priceINR: 1 });
  assert.equal(first.status, 201);
  assert.deepEqual([first.body.data.totalAmountINR, first.body.data.deliveryFeeINR, first.body.data.discountINR,
    first.body.data.finalAmountINR, first.body.data.paymentStatus], [500, 40, 50, 490, 'Paid']);
  assert.match(first.body.data.orderNumber, /^NV-\d{4}-\d{5,}$/);
  assert.equal((await order(me, id, { idempotencyKey: key })).body.data.id, first.body.data.id);
  assert.equal(await stockOf(id), 4);
  const other = await customer();
  assert.equal((await call('GET', `/${first.body.data.id}`, other.token)).status, 404);
  assert.equal((await order(other, id, { deliveryAddressId: me.addressId })).status, 404);
  assert.equal((await call('GET', '/my-orders', me.token)).body.data.length, 1);
  assert.equal((await call('GET', `/${first.body.data.id}/tracking`, me.token)).body.data.length, 5);

  const last = await product(1);
  const race = await Promise.all([order(me, last), order(other, last)]);
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await stockOf(last), 0);
});

test('OR5, OA1-OA3: cancel once, transitions and refunds', async () => {
  const id = await product(10);
  const me = await customer();
  const a = (await order(me, id)).body.data.id;
  const cancels = await Promise.all([1, 2].map(() => call('POST', `/${a}/cancel`, me.token)));
  assert.deepEqual(cancels.map((c) => c.status).sort(), [200, 409]);
  assert.equal(await stockOf(id), 10);
  assert.equal(cancels.find((c) => c.status === 200)!.body.data.paymentStatus, 'Refunded');

  const b = (await order(me, id)).body.data.id;
  assert.equal((await call('PATCH', `/admin/orders/${b}/status`, me.token, { status: 'CONFIRMED' })).status, 403);
  assert.equal((await call('PATCH', `/admin/orders/${b}/status`, admin(), { status: 'DELIVERED' })).status, 409);
  for (const status of ['CONFIRMED', 'PROCESSING', 'SHIPPED']) {
    assert.equal((await call('PATCH', `/admin/orders/${b}/status`, admin(), { status })).status, 200, status);
  }
  assert.equal((await call('POST', `/${b}/cancel`, me.token)).status, 409);
  assert.equal((await call('POST', `/admin/orders/${b}/refund`, token(randomUUID(), 'ADMIN', ['orders:write']), {})).status, 403);
  assert.equal((await call('POST', `/admin/orders/${b}/refund`, admin(), {})).body.paymentStatus, 'REFUNDED');
  assert.equal((await call('POST', `/admin/orders/${b}/refund`, admin(), {})).status, 409);
  assert.equal(await stockOf(id), 9);
  const list = await call('GET', '/admin/orders?status=SHIPPED&limit=5', admin());
  assert.ok(list.body.total >= 1 && list.body.data[0].timeline.length === 5);
});

test('OR1: a failed payment leaves nothing behind', async () => {
  const { usePaymentAdapter, mockAdapter } = await import('./payments.js');
  const id = await product(3);
  const me = await customer();
  usePaymentAdapter({ ...mockAdapter, charge: async () => ({ status: 'FAILED', reference: 'x' }) });
  try {
    assert.equal((await order(me, id)).status, 402);
  } finally {
    usePaymentAdapter();
  }
  assert.equal(await stockOf(id), 3);
  assert.equal((await call('GET', '/my-orders', me.token)).body.data.length, 0);
});

test('OA4: delivery partner governance', async () => {
  const row = await db.one<any>(`INSERT INTO delivery_partners (full_name, email) VALUES ('Rider', $1) RETURNING id`, [`${randomUUID()}@m3.test`]);
  assert.equal((await call('PATCH', `/admin/delivery-partners/${row.id}/status`, admin(), { status: 'APPROVED' })).body.kind, 'DELIVERY_PARTNER');
  assert.equal((await call('GET', '/admin/delivery-partners?status=APPROVED', admin())).status, 200);
});
