// Integration tests: need the local database (npm run db:up) and the root .env.
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { closeDb } from '@nutrivedha/shared';
import { createApp } from './app.js';
import { checkHealth, connectionStatus } from './monitoring.js';

const servers: Server[] = [];
const listen = (server: Server) => {
  servers.push(server.listen(0));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
const fake = (body: string, delayMs = 0) =>
  listen(createServer((_req, res) => setTimeout(() => res.end(body), delayMs)));

let base = '';
before(() => {
  process.env.MONITOR_SLOW_MS = '200';
  process.env.MONITOR_TIMEOUT_MS = '1000';
  process.env.AUTH_SERVICE_URL = fake('{"status":"UP","db":"UP","version":"1.0.0"}');
  base = listen(createServer(createApp()));
});
after(async () => {
  servers.forEach((server) => server.close());
  await closeDb();
});

const call = async (path: string, method = 'GET', role = 'ADMIN') => {
  const token = jwt.sign({ sub: '44444444-4444-4444-4444-444444444401', role }, process.env.JWT_SECRET!);
  const res = await fetch(`${base}/api/v1/admin/monitoring${path}`, { method, headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, body: (await res.json()) as any };
};

test('classifies healthy, slow, invalid and unreachable services', async () => {
  assert.equal((await checkHealth(fake('{"status":"ok"}'))).status, 'HEALTHY');
  assert.equal((await checkHealth(fake('{"status":"ok"}', 400))).status, 'DEGRADED');
  assert.equal((await checkHealth(fake('not json'))).status, 'DOWN');
  assert.equal((await checkHealth('http://127.0.0.1:1')).status, 'DOWN');
});

test('MO1 lists all 12 services', async () => {
  const { status, body } = await call('/services');
  assert.equal(status, 200);
  assert.equal(body.length, 12);
});

test('MO2 returns database figures to admins only', async () => {
  const { body } = await call('/database');
  assert.ok(body.connectionsMax > 0);
  assert.ok(body.storageUsedMb > 0);
  assert.equal((await call('/database', 'GET', 'USER')).status, 403);
  assert.equal(connectionStatus(95, 100), 'CRITICAL');
});

test('MO3 pings known services and rejects unknown ones', async () => {
  const known = await call('/ping/svc_auth', 'POST');
  assert.equal(known.body.success, true);
  assert.equal((await call('/ping/anything', 'POST')).status, 404);
});
