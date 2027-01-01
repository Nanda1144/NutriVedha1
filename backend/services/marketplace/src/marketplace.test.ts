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

test('MK1-MK5: catalog, wishlist and cart', async () => {
  const categories = (await call('GET', '/categories')).body.data;
  assert.ok(categories.some((c: any) => c.productCount > 0));
  const list = await call('GET', '/api/v1/marketplace/products?sort=price-low&limit=3');
  assert.equal(list.status, 200);
  const prices = list.body.data.map((p: any) => p.priceINR);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  // Other tests leave sold-out products behind, so pick one with stock.
  const product = (await call('GET', '/products')).body.data.find((p: any) => p.stockQuantity >= 2);
  assert.equal((await call('GET', `/products/${product.id}`)).body.data.isAvailable, true);
  assert.equal((await call('GET', `/products/${randomUUID()}`)).status, 404);
  assert.equal((await call('GET', '/products?sort=bogus')).status, 400);
  assert.equal((await call('GET', '/wishlist')).status, 401);
  const me = await makeUser();
  const other = await makeUser();
  await call('POST', `/wishlist/${product.id}`, me.token);
  assert.equal((await call('POST', `/wishlist/${product.id}`, me.token)).body.data.length, 1);
  assert.equal((await call('DELETE', `/wishlist/${product.id}`, other.token)).status, 404);
  const cart = await call('PUT', '/cart', me.token, { items: [{ product: { id: product.id }, quantity: 2 }] });
  assert.equal(cart.body.data[0].quantity, 2);
  assert.equal((await call('GET', '/cart', other.token)).body.data.length, 0);
  assert.equal((await call('PUT', '/cart', me.token, { items: [{ productId: product.id, quantity: 1000 }] })).status, 409);
});

test('MK6-MK9: admin products, categories and sellers', async () => {
  const me = await makeUser();
  assert.equal((await call('GET', '/admin/marketplace/products', me.token)).status, 403);
  assert.equal((await call('GET', '/admin/marketplace/products', token(randomUUID(), 'ADMIN', ['users:read']))).status, 403);
  const slug = `t-${randomUUID().slice(0, 8)}`;
  const category = await call('POST', '/admin/categories', admin(), { name: slug, slug });
  assert.equal(category.status, 201);
  const sku = `SKU-${slug}`;
  const input = { name: 'Test', description: 'Test product', categoryId: category.body.id, category: 'TEAS_INFUSIONS', price: 100, stock: 5, sku };
  const made = await call('POST', '/admin/marketplace/products', admin(), input);
  assert.equal(made.status, 201);
  assert.equal(made.body.status, 'LOW_STOCK');
  assert.equal((await call('POST', '/admin/marketplace/products', admin(), input)).status, 409);
  assert.equal((await call('PUT', `/admin/marketplace/products/${made.body.id}`, admin(), { discountPrice: 101 })).status, 400);
  assert.equal((await call('DELETE', `/admin/categories/${category.body.id}`, admin())).status, 409);
  assert.equal((await call('PUT', `/admin/categories/${category.body.id}`, admin(), { parentCategory: slug })).status, 400);
  await call('PATCH', `/admin/categories/${category.body.id}/status`, admin(), { status: 'HIDDEN' });
  assert.equal((await call('GET', `/products/${made.body.id}`)).status, 404);
  assert.equal((await call('DELETE', `/admin/marketplace/products/${made.body.id}`, admin())).status, 200);
  assert.equal((await call('GET', `/admin/marketplace/products/${made.body.id}`, admin())).status, 404);

  const seller = await db.one<any>(`INSERT INTO sellers (full_name, email) VALUES ('Seller', $1) RETURNING id`, [`${slug}@m3.test`]);
  const doc = await db.one<any>(
    `INSERT INTO seller_documents (provider_id, label, file_name) VALUES ($1, 'ID', 'id.pdf') RETURNING id`, [seller.id]);
  const path = `/admin/sellers/${seller.id}`;
  assert.equal((await call('PATCH', `${path}/status`, admin(), { status: 'REJECTED' })).status, 400);
  assert.equal((await call('PATCH', `${path}/status`, admin(), { status: 'APPROVED' })).body.statusHistory.length, 1);
  assert.equal((await call('PATCH', `${path}/status`, admin(), { status: 'REJECTED', reason: 'late' })).status, 409);
  assert.equal((await call('PATCH', `${path}/documents/${doc.id}/verify`, admin(), {})).body.documents[0].verified, true);
  assert.equal((await call('PATCH', `/admin/sellers/${randomUUID()}/documents/${doc.id}/verify`, admin(), {})).status, 404);
});

test('MK10: internal stock needs the service token and never oversells', async () => {
  const p = (await call('GET', '/products')).body.data.find((x: any) => x.stockQuantity >= 2);
  assert.equal((await call('GET', `/internal/marketplace/products/${p.id}/stock`)).status, 401);
  const reserve = async (body: unknown) => (await fetch(`${base}/internal/marketplace/products/reserve`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-service-token': process.env.INTERNAL_SERVICE_TOKEN! },
    body: JSON.stringify(body),
  }));
  const key = randomUUID();
  const before = (await db.one<any>(`SELECT stock_quantity AS n FROM products WHERE id = $1`, [p.id])).n;
  for (let i = 0; i < 2; i += 1) assert.equal((await reserve({ idempotencyKey: key, items: [{ productId: p.id, quantity: 1 }] })).status, 200);
  assert.equal((await db.one<any>(`SELECT stock_quantity AS n FROM products WHERE id = $1`, [p.id])).n, before - 1);
  await db.query(`UPDATE products SET stock_quantity = 1 WHERE id = $1`, [p.id]);
  assert.equal((await reserve({ idempotencyKey: randomUUID(), items: [{ productId: p.id, quantity: 2 }] })).status, 409);
  await db.query(`UPDATE products SET stock_quantity = $2 WHERE id = $1`, [p.id, before]);
});
