import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import pg from 'pg';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(testDir, '..');
const repoRoot = path.resolve(backendDir, '..');
dotenv.config({ path: path.join(repoRoot, '.env'), override: false });

const baseDatabaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.JWT_SECRET;
const PORT = 32548;
const NUTRITIONIST_USER_A = '88888888-8888-8888-8888-000000000004';
const NUTRITIONIST_USER_B = '88888888-8888-8888-8888-000000000005';
const NUTRITIONIST_PROFILE_A = '99999999-9999-9999-9999-000000000001';
const NUTRITIONIST_PROFILE_B = '99999999-9999-9999-9999-000000000002';
const PATIENT_A = '44444444-4444-4444-4444-444444444401';
const PATIENT_B = '44444444-4444-4444-4444-444444444402';
const INTERNAL_TOKEN = 'test-internal-token';

function scopedDatabaseUrl(schema) {
  const url = new URL(baseDatabaseUrl);
  url.searchParams.set('options', `-c search_path=${schema},public`);
  return url.toString();
}

function runMigrations(databaseUrl) {
  return spawnSync(process.execPath, [path.join(backendDir, 'scripts', 'apply-migrations.mjs')], {
    cwd: backendDir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
    timeout: 60_000,
  });
}

function signToken(sub, role = 'USER', email = `${role.toLowerCase()}@nutrivedha.local`) {
  return jwt.sign({ sub, role, email, permissions: [] }, jwtSecret, { expiresIn: '15m' });
}

async function ensureSharedExtensions(client) {
  for (const extension of ['pgcrypto', 'uuid-ossp']) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        await client.query(`CREATE EXTENSION IF NOT EXISTS "${extension}" SCHEMA public`);
        break;
      } catch (error) {
        if (error?.code !== '23505') throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (attempt === 19) throw error;
      }
    }
  }
}

function startService(databaseUrl, mockPort) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.join(backendDir, 'services/nutritionist'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: databaseUrl,
      PORT: String(PORT),
      NUTRITIONIST_SERVICE_PORT: String(PORT),
      TRUST_GATEWAY_HEADERS: 'false',
      NOTIFICATION_SERVICE_URL: `http://127.0.0.1:${mockPort}`,
      ANALYTICS_SERVICE_URL: `http://127.0.0.1:${mockPort}`,
      INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
      INTERNAL_CALL_TIMEOUT_MS: '2000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let output = '';
  const collect = (chunk) => {
    output += chunk.toString();
    if (output.length > 50_000) output = output.slice(-25_000);
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  return { child, getOutput: () => output };
}

async function waitForHealth(service, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let problem = 'no response';
  while (Date.now() < deadline) {
    if (service.child.exitCode !== null) {
      throw new Error(`nutritionist service exited (${service.child.exitCode})\n${service.getOutput()}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(2000) });
      const body = await response.json();
      if (response.status === 200 && body.status === 'UP' && body.db === 'UP') return;
      problem = `HTTP ${response.status} ${JSON.stringify(body)}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`nutritionist service health timeout: ${problem}\n${service.getOutput()}`);
}

async function stopService(service) {
  if (!service || service.child.exitCode !== null) return;
  service.child.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      service.child.kill('SIGKILL');
      resolve();
    }, 3000);
    service.child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function apiRequest(method, urlPath, options = {}) {
  const headers = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.internalToken) headers['x-internal-service-token'] = options.internalToken;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`http://127.0.0.1:${PORT}${urlPath}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { response, status: response.status, body: parsed };
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function delay(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

test('N12 settings and N13 internal patient assignment', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `nutritionist_n12n13_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  const audits = [];
  const internalNotifications = [];
  let service;
  let mockServer;

  try {
    await adminClient.connect();
    await ensureSharedExtensions(adminClient);
    await adminClient.query(`CREATE SCHEMA "${schema}"`);
    await client.connect();
    await client.query(`SET search_path TO "${schema}", public`);

    const initialSql = await fs.readFile(path.join(repoRoot, 'database/schema/initial_schema.sql'), 'utf8');
    await client.query(initialSql);
    const migrated = runMigrations(scopedUrl);
    assert.equal(migrated.status, 0, `${migrated.stdout}\n${migrated.stderr}`);
    const seedSql = await fs.readFile(path.join(repoRoot, 'database/seed/seed.sql'), 'utf8');
    await client.query(seedSql);

    mockServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk.toString();
      });
      req.on('end', () => {
        let parsed = null;
        try {
          parsed = raw ? JSON.parse(raw) : null;
        } catch {
          parsed = { raw };
        }
        const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
        if (pathname === '/internal/analytics/audit-logs') {
          audits.push(parsed);
          return sendJson(res, 200, { success: true, data: { id: randomUUID() } });
        }
        if (pathname === '/internal/notifications') {
          internalNotifications.push(parsed);
          return sendJson(res, 201, { success: true, data: { id: randomUUID(), skipped: false } });
        }
        return sendJson(res, 200, { success: true, data: {} });
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;

    service = startService(scopedUrl, mockPort);
    await waitForHealth(service);

    const tokenA = signToken(NUTRITIONIST_USER_A, 'NUTRITIONIST', 'meera@nutrivedha.local');
    const tokenB = signToken(NUTRITIONIST_USER_B, 'NUTRITIONIST', 'arjun.nutri@nutrivedha.local');
    const userToken = signToken(PATIENT_A, 'USER', 'user@nutrivedha.local');

    // N12: authentication and role enforcement.
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/settings')).status, 401);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/settings', { token: userToken })).status, 403);
    assert.equal((await apiRequest('PUT', '/api/v1/nutritionist/settings', { token: userToken, body: {} })).status, 403);

    const initialSettings = await apiRequest('GET', '/api/v1/nutritionist/settings', { token: tokenA });
    assert.equal(initialSettings.status, 200, JSON.stringify(initialSettings.body));
    assert.deepEqual(Object.keys(initialSettings.body.data).sort(), ['availability', 'notificationPreferences']);
    assert.equal(initialSettings.body.data.availability, 'Mon-Fri 09:00-17:00 IST');
    assert.deepEqual(initialSettings.body.data.notificationPreferences, {
      newAssignments: true,
      consultations: true,
      planReviews: true,
      progressUpdates: true,
      announcements: true,
    });

    const updatedSettings = await apiRequest('PUT', '/api/v1/nutritionist/settings', {
      token: tokenA,
      body: {
        notificationPreferences: { newAssignments: false, announcements: false },
        availability: 'Mon-Fri 09:00-17:00',
        verificationStatus: 'REJECTED',
        role: 'ADMIN',
      },
    });
    assert.equal(updatedSettings.status, 200, JSON.stringify(updatedSettings.body));
    assert.equal(updatedSettings.body.data.availability, 'Mon-Fri 09:00-17:00');
    assert.deepEqual(updatedSettings.body.data.notificationPreferences, {
      newAssignments: false,
      consultations: true,
      planReviews: true,
      progressUpdates: true,
      announcements: false,
    });

    const profileAfterSettings = (
      await client.query(
        `SELECT verification_status, notification_preferences, availability FROM nutritionist_profiles WHERE id = $1`,
        [NUTRITIONIST_PROFILE_A],
      )
    ).rows[0];
    assert.equal(profileAfterSettings.verification_status, 'APPROVED');
    assert.deepEqual(profileAfterSettings.notification_preferences, updatedSettings.body.data.notificationPreferences);
    assert.equal(profileAfterSettings.availability, 'Mon-Fri 09:00-17:00');
    const rolesAfterSettings = await client.query(
      `SELECT u.id, r.name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id IN ($1, $2) ORDER BY u.id`,
      [NUTRITIONIST_USER_A, PATIENT_A],
    );
    assert.deepEqual(
      rolesAfterSettings.rows.map((row) => row.name),
      ['User', 'Nutritionist'],
    );

    const preferencesOnly = await apiRequest('PUT', '/api/v1/nutritionist/settings', {
      token: tokenA,
      body: { notificationPreferences: { consultations: false } },
    });
    assert.equal(preferencesOnly.status, 200, JSON.stringify(preferencesOnly.body));
    assert.equal(preferencesOnly.body.data.availability, 'Mon-Fri 09:00-17:00');
    assert.deepEqual(preferencesOnly.body.data.notificationPreferences, {
      newAssignments: false,
      consultations: false,
      planReviews: true,
      progressUpdates: true,
      announcements: false,
    });

    const availabilityOnly = await apiRequest('PUT', '/api/v1/nutritionist/settings', {
      token: tokenA,
      body: { availability: 'Mon-Sat 10:00-18:00' },
    });
    assert.equal(availabilityOnly.status, 200, JSON.stringify(availabilityOnly.body));
    assert.equal(availabilityOnly.body.data.availability, 'Mon-Sat 10:00-18:00');
    assert.deepEqual(availabilityOnly.body.data.notificationPreferences, preferencesOnly.body.data.notificationPreferences);

    assert.equal(
      (await apiRequest('PUT', '/api/v1/nutritionist/settings', {
        token: tokenA,
        body: { notificationPreferences: { newAssignments: 'false' } },
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('PUT', '/api/v1/nutritionist/settings', {
        token: tokenA,
        body: { notificationPreferences: { unknownPreference: true } },
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('PUT', '/api/v1/nutritionist/settings', {
        token: tokenA,
        body: { availability: 123 },
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('PUT', '/api/v1/nutritionist/settings', {
        token: tokenA,
        body: { availability: 'x'.repeat(2001) },
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('PUT', '/api/v1/nutritionist/settings', {
        token: tokenA,
        body: { availability: 'Mon-Fri 25:99-26:00' },
      })).status,
      400,
    );

    const settingsAfterRejected = await apiRequest('GET', '/api/v1/nutritionist/settings', { token: tokenA });
    assert.equal(settingsAfterRejected.body.data.availability, 'Mon-Sat 10:00-18:00');
    assert.deepEqual(settingsAfterRejected.body.data.notificationPreferences, preferencesOnly.body.data.notificationPreferences);
    assert.ok(
      await (async () => {
        for (let i = 0; i < 20; i += 1) {
          if (audits.some((item) => item?.action === 'NUTRITIONIST_SETTINGS_UPDATED')) return true;
          await delay(50);
        }
        return false;
      })(),
    );

    // N13: internal endpoint requires service token and is not public.
    assert.equal(
      (await apiRequest('POST', '/internal/nutritionist/patients/assign', {
        body: { nutritionistId: NUTRITIONIST_PROFILE_B, patientUserId: PATIENT_A },
      })).status,
      401,
    );
    assert.equal(
      (await apiRequest('POST', '/internal/nutritionist/patients/assign', {
        internalToken: 'wrong-token',
        body: { nutritionistId: NUTRITIONIST_PROFILE_B, patientUserId: PATIENT_A },
      })).status,
      403,
    );
    assert.equal(
      (await apiRequest('POST', '/internal/nutritionist/patients/assign', {
        token: tokenB,
        body: { nutritionistId: NUTRITIONIST_PROFILE_B, patientUserId: PATIENT_A },
      })).status,
      401,
    );
    assert.equal(
      (await apiRequest('POST', '/api/v1/nutritionist/patients/assign', {
        token: tokenB,
        body: { nutritionistId: NUTRITIONIST_PROFILE_B, patientUserId: PATIENT_A },
      })).status,
      404,
    );

    const assignBody = {
      nutritionistId: NUTRITIONIST_PROFILE_B,
      patientUserId: PATIENT_A,
      accessLevel: 'Limited access',
      authorizedFields: ['profile', 'progress'],
      primaryGoal: 'Recovery support',
      restrictions: ['Low sodium'],
      notes: 'Assigned by onboarding.',
      actorId: randomUUID(),
    };
    const assigned = await apiRequest('POST', '/internal/nutritionist/patients/assign', {
      internalToken: INTERNAL_TOKEN,
      body: assignBody,
    });
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
    assert.equal(assigned.body.data.patientUserId, PATIENT_A);
    assert.equal(assigned.body.data.patientId, PATIENT_A);
    assert.equal(assigned.body.data.nutritionistId, NUTRITIONIST_PROFILE_B);
    assert.equal(assigned.body.data.accessLevel, 'Limited access');
    assert.deepEqual(assigned.body.data.authorizedFields, ['profile', 'progress']);
    assert.equal(assigned.body.data.planStatus, 'No plan');
    assert.equal(assigned.body.data.progressStatus, 'On Track');
    assert.equal(assigned.body.data.created, true);
    assert.match(assigned.body.data.assignedDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(assigned.body.data.referenceId, /^NV-PT-/);
    const firstAssignmentId = assigned.body.data.id;

    const storedAssignment = (
      await client.query(
        `SELECT * FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`,
        [NUTRITIONIST_PROFILE_B, PATIENT_A],
      )
    ).rows[0];
    assert.equal(storedAssignment.id, firstAssignmentId);
    assert.equal(storedAssignment.access_level, 'Limited access');
    assert.deepEqual(storedAssignment.authorized_fields, ['profile', 'progress']);
    assert.equal(storedAssignment.plan_status, 'No plan');
    assert.equal(storedAssignment.progress_status, 'On Track');
    assert.equal(storedAssignment.primary_goal, 'Recovery support');
    assert.deepEqual(storedAssignment.restrictions, ['Low sodium']);
    assert.equal(storedAssignment.notes, 'Assigned by onboarding.');
    const storedAssignedDate = [
      storedAssignment.assigned_date.getFullYear(),
      String(storedAssignment.assigned_date.getMonth() + 1).padStart(2, '0'),
      String(storedAssignment.assigned_date.getDate()).padStart(2, '0'),
    ].join('-');
    assert.equal(storedAssignedDate, assigned.body.data.assignedDate);

    const patientListB = await apiRequest('GET', '/api/v1/nutritionist/patients?sort=name', { token: tokenB });
    assert.equal(patientListB.status, 200, JSON.stringify(patientListB.body));
    assert.ok(patientListB.body.data.some((patient) => patient.id === PATIENT_A));

    assert.ok(
      await (async () => {
        for (let i = 0; i < 20; i += 1) {
          if (internalNotifications.some((item) => item?.recipientId === NUTRITIONIST_USER_B && item?.type === 'PATIENT_ASSIGNMENT')) {
            return true;
          }
          await delay(50);
        }
        return false;
      })(),
    );
    assert.ok(
      audits.some(
        (item) =>
          item?.action === 'NUTRITIONIST_PATIENT_ASSIGNED' &&
          item?.targetId === firstAssignmentId &&
          item?.actorId === assignBody.actorId,
      ),
    );

    // Re-assigning updates the existing pair instead of creating duplicates and preserves unspecified fields.
    const reassigned = await apiRequest('POST', '/internal/nutritionist/patients/assign', {
      internalToken: INTERNAL_TOKEN,
      body: {
        nutritionistId: NUTRITIONIST_PROFILE_B,
        patientUserId: PATIENT_A,
        accessLevel: 'Full access',
      },
    });
    assert.equal(reassigned.status, 200, JSON.stringify(reassigned.body));
    assert.equal(reassigned.body.data.id, firstAssignmentId);
    assert.equal(reassigned.body.data.referenceId, assigned.body.data.referenceId);
    assert.equal(reassigned.body.data.assignedDate, assigned.body.data.assignedDate);
    assert.equal(reassigned.body.data.accessLevel, 'Full access');
    assert.deepEqual(reassigned.body.data.authorizedFields, [
      'profile',
      'dietary_profile',
      'diet_plans',
      'nutrition_logs',
      'progress',
      'consultations',
    ]);
    assert.equal(reassigned.body.data.created, false);
    const duplicateCheck = (
      await client.query(
        `SELECT COUNT(*)::int AS count FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`,
        [NUTRITIONIST_PROFILE_B, PATIENT_A],
      )
    ).rows[0];
    assert.equal(duplicateCheck.count, 1);
    const preserved = (
      await client.query(
        `SELECT primary_goal, restrictions, plan_status, progress_status, notes FROM nutritionist_patients WHERE id = $1`,
        [firstAssignmentId],
      )
    ).rows[0];
    assert.equal(preserved.primary_goal, 'Recovery support');
    assert.deepEqual(preserved.restrictions, ['Low sodium']);
    assert.equal(preserved.plan_status, 'No plan');
    assert.equal(preserved.progress_status, 'On Track');
    assert.equal(preserved.notes, 'Assigned by onboarding.');

    // Assignment validation failures.
    const assign = (body) =>
      apiRequest('POST', '/internal/nutritionist/patients/assign', { internalToken: INTERNAL_TOKEN, body });
    assert.equal((await assign({ nutritionistId: NUTRITIONIST_PROFILE_B })).status, 400);
    assert.equal((await assign({ patientUserId: PATIENT_A })).status, 400);
    assert.equal((await assign({ nutritionistId: 'not-a-uuid', patientUserId: PATIENT_A })).status, 400);
    assert.equal((await assign({ nutritionistId: NUTRITIONIST_PROFILE_B, patientUserId: 'not-a-uuid' })).status, 400);
    assert.equal((await assign({ nutritionistId: randomUUID(), patientUserId: PATIENT_A })).status, 404);
    assert.equal((await assign({ nutritionistId: NUTRITIONIST_PROFILE_B, patientUserId: randomUUID() })).status, 404);
    assert.equal(
      (await assign({ nutritionistId: NUTRITIONIST_PROFILE_B, patientUserId: NUTRITIONIST_USER_A })).status,
      400,
    );
    assert.equal(
      (await assign({
        nutritionistId: NUTRITIONIST_PROFILE_B,
        patientUserId: PATIENT_B,
        accessLevel: 'Super admin',
      })).status,
      400,
    );
    assert.equal(
      (await assign({
        nutritionistId: NUTRITIONIST_PROFILE_B,
        patientUserId: PATIENT_B,
        accessLevel: 'Limited access',
        authorizedFields: ['profile', 'billing'],
      })).status,
      400,
    );
    assert.equal(
      (await assign({
        nutritionistId: NUTRITIONIST_PROFILE_B,
        patientUserId: PATIENT_B,
        nextConsultation: 'not-a-date',
      })).status,
      400,
    );

    // Ineligible nutritionist status and inactive patient are rejected.
    await client.query(`UPDATE nutritionist_profiles SET verification_status = 'SUSPENDED' WHERE id = $1`, [NUTRITIONIST_PROFILE_B]);
    assert.equal(
      (await assign({ nutritionistId: NUTRITIONIST_PROFILE_B, patientUserId: PATIENT_B })).status,
      403,
    );
    await client.query(`UPDATE nutritionist_profiles SET verification_status = 'APPROVED' WHERE id = $1`, [NUTRITIONIST_PROFILE_B]);
    await client.query(`UPDATE users SET is_active = FALSE WHERE id = $1`, [PATIENT_B]);
    assert.equal(
      (await assign({ nutritionistId: NUTRITIONIST_PROFILE_B, patientUserId: PATIENT_B })).status,
      403,
    );
    await client.query(`UPDATE users SET is_active = TRUE WHERE id = $1`, [PATIENT_B]);
  } finally {
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    await stopService(service);
    await client.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
