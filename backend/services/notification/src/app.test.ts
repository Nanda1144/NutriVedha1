import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createApp } from './app.js';

async function call(databaseUp: boolean, path: string) {
  const server = createApp(async () => databaseUp).listen(0);
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}${path}`);
  const body = (await response.json()) as Record<string, unknown>;
  server.close();
  return { status: response.status, body };
}

test('health is 200 when the database is up', async () => {
  const { status, body } = await call(true, '/health');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'notification');
});

test('health is 503 when the database is down', async () => {
  const { status, body } = await call(false, '/health');
  assert.equal(status, 503);
  assert.equal(body.database, 'down');
});

test('internal routes reject a missing token', async () => {
  process.env.INTERNAL_SERVICE_TOKEN = 'test-token';
  const { status } = await call(true, '/internal/anything');
  assert.equal(status, 401);
});
