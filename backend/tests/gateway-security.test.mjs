import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(testDir, '..');
const repoRoot = path.resolve(backendDir, '..');
dotenv.config({ path: path.join(repoRoot, '.env'), override: false });

function signToken(payload) {
  return jwt.sign({ permissions: [], ...payload }, process.env.JWT_SECRET, { expiresIn: '10m' });
}

function waitForExit(child, timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve({ code: child.exitCode, timedOut: false });
      return;
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ code: child.exitCode, timedOut: true });
    }, timeoutMs);
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut: false });
    });
  });
}

async function waitForGateway(port, getOutput, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let problem = 'no response';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
      const body = await response.json();
      if (response.status === 200 && body.status === 'UP') return body;
      problem = `HTTP ${response.status} ${JSON.stringify(body)}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`gateway did not become healthy: ${problem}\n${getOutput()}`);
}

test('gateway rejects spoofed identity, unauthorized roles and internal routes while injecting verified claims', { timeout: 60_000 }, async () => {
  assert.ok(process.env.JWT_SECRET, 'JWT_SECRET is required');
  const received = [];
  const upstream = http.createServer((req, res) => {
    received.push({ method: req.method, url: req.url, headers: req.headers });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ path: req.url, headers: req.headers }));
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = upstream.address().port;
  const upstreamUrl = `http://127.0.0.1:${upstreamPort}`;

  const notificationReceived = [];
  const notificationUpstream = http.createServer((req, res) => {
    notificationReceived.push({ method: req.method, url: req.url, headers: req.headers });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: { path: req.url } }));
  });
  await new Promise((resolve) => notificationUpstream.listen(0, '127.0.0.1', resolve));
  const notificationUpstreamUrl = `http://127.0.0.1:${notificationUpstream.address().port}`;

  const port = 32421;
  let output = '';
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.join(backendDir, 'gateway'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      GATEWAY_MAINTENANCE_CHECK: 'false',
      USER_SERVICE_URL: upstreamUrl,
      TELEMEDICINE_SERVICE_URL: upstreamUrl,
      AUTH_SERVICE_URL: upstreamUrl,
      NUTRITIONIST_SERVICE_URL: upstreamUrl,
      NOTIFICATION_SERVICE_URL: notificationUpstreamUrl,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });

  try {
    await waitForGateway(port, () => output);
    const baseUrl = `http://127.0.0.1:${port}`;
    const userId = '11111111-1111-4111-8111-111111111111';

    const spoofedNoAuth = await fetch(`${baseUrl}/api/v1/users/echo`, {
      headers: {
        'x-user-id': '00000000-0000-4000-8000-000000000001',
        'x-user-role': 'ADMIN',
        'x-user-email': 'spoofed@example.com',
        'x-permissions': '*',
        'x-portal': 'admin',
      },
    });
    assert.equal(spoofedNoAuth.status, 401, 'unauthenticated request with spoofed identity must be rejected');
    assert.equal(received.length, 0, 'rejected requests must not reach upstream');

    const wrongRole = await fetch(`${baseUrl}/api/v1/admin/users/echo`, {
      headers: {
        Authorization: `Bearer ${signToken({ sub: userId, role: 'USER', email: 'user@example.com' })}`,
      },
    });
    assert.equal(wrongRole.status, 403, 'USER must not access ADMIN gateway routes');

    const doctorRouteWrongRole = await fetch(`${baseUrl}/api/v1/doctor/profile`, {
      headers: {
        Authorization: `Bearer ${signToken({ sub: userId, role: 'USER', email: 'user@example.com' })}`,
      },
    });
    assert.equal(doctorRouteWrongRole.status, 403, 'USER must not access doctor gateway routes');

    const internalRoute = await fetch(`${baseUrl}/internal/settings/maintenance`, {
      headers: { 'x-internal-service-token': process.env.INTERNAL_SERVICE_TOKEN ?? '' },
    });
    assert.equal(internalRoute.status, 404, 'gateway must block internal service routes');
    assert.equal(received.length, 0, 'blocked requests must not reach upstream');

    const validToken = signToken({
      sub: userId,
      role: 'USER',
      email: 'verified@example.com',
      portal: 'user',
      permissions: ['profile:read', 'appointments:read'],
    });
    const allowed = await fetch(`${baseUrl}/api/v1/users/echo?probe=1`, {
      headers: {
        Authorization: `Bearer ${validToken}`,
        'x-request-id': 'gateway-security-test',
        'x-user-id': '00000000-0000-4000-8000-000000000001',
        'x-user-role': 'ADMIN',
        'x-user-email': 'spoofed@example.com',
        'x-permissions': '*',
        'x-portal': 'admin',
      },
    });
    assert.equal(allowed.status, 200, `allowed request failed: ${output}`);
    assert.equal(received.length, 1, 'allowed request should reach upstream once');

    const forwarded = received[0].headers;
    assert.equal(forwarded['x-user-id'], userId);
    assert.equal(forwarded['x-user-role'], 'USER');
    assert.equal(forwarded['x-user-email'], 'verified@example.com');
    assert.equal(forwarded['x-permissions'], 'profile:read,appointments:read');
    assert.equal(forwarded['x-portal'], 'user');
    assert.equal(forwarded['x-request-id'], 'gateway-security-test');

    const nutritionistToken = signToken({
      sub: userId,
      role: 'NUTRITIONIST',
      email: 'nutritionist@example.com',
    });
    const providerNotifications = await fetch(
      `${baseUrl}/api/v1/nutritionist/notifications?filter=unread&access_token=gateway-log-secret`,
      { headers: { Authorization: `Bearer ${nutritionistToken}` } },
    );
    assert.equal(providerNotifications.status, 200, `notification proxy failed: ${output}`);
    assert.equal(notificationReceived.length, 1, 'notification route must reach the notification service');
    assert.equal(received.length, 1, 'nutritionist notification route must bypass the nutritionist service');
    assert.equal(
      notificationReceived[0].url,
      '/nutritionist/notifications?filter=unread&access_token=gateway-log-secret',
      'notification route must preserve query parameters and rewrite the prefix',
    );

    const nutritionistProfile = await fetch(`${baseUrl}/api/v1/nutritionist/profile`, {
      headers: { Authorization: `Bearer ${nutritionistToken}` },
    });
    assert.equal(nutritionistProfile.status, 200, `nutritionist upstream failed: ${output}`);
    assert.equal(received.length, 2, 'generic nutritionist route must still reach the nutritionist service');
    assert.equal(received[1].url, '/nutritionist/profile');

    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(output.includes('"path":"/api/v1/users/echo"'), 'access log should contain query-free request path');
    assert.ok(!output.includes('probe=1'), 'access log must not include query strings');
    assert.ok(!output.includes('gateway-log-secret'), 'access log must not include sensitive query parameters');
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await waitForExit(child);
    }
    await new Promise((resolve) => upstream.close(resolve));
    await new Promise((resolve) => notificationUpstream.close(resolve));
  }
});
