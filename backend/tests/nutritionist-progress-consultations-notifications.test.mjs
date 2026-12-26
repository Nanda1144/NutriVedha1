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
const PORT = 32541;
const NUTRITIONIST_USER_A = '88888888-8888-8888-8888-000000000004';
const NUTRITIONIST_USER_B = '88888888-8888-8888-8888-000000000005';
const PATIENT_A = '44444444-4444-4444-4444-444444444401';
const PATIENT_C = '44444444-4444-4444-4444-444444444403';
const PROGRESS_SEED = 'dddddddd-dddd-dddd-dddd-000000000301';
const NOTIFICATION_1 = '12121212-1212-1212-1212-000000000001';
const NOTIFICATION_2 = '12121212-1212-1212-1212-000000000002';
const NOTIFICATION_3 = '12121212-1212-1212-1212-000000000003';
const NOTIFICATION_4 = '12121212-1212-1212-1212-000000000004';
const NOTIFICATION_5 = '12121212-1212-1212-1212-000000000005';
const NOTIFICATION_6 = '12121212-1212-1212-1212-000000000006';
const OTHER_NOTIFICATION = '12121212-1212-1212-1212-000000000099';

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
      INTERNAL_SERVICE_TOKEN: 'test-internal-token',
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

async function waitForCondition(check, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return check();
}

async function apiRequest(method, urlPath, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`http://127.0.0.1:${PORT}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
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

test('N9/N10/N11 progress, consultations and notifications workflows', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `nutritionist_n9n11_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
  const audits = [];
  const internalNotifications = [];
  const providerRequests = [];
  let notificationFailure = false;
  const providerItems = [
    {
      id: NOTIFICATION_1,
      type: 'PROGRESS_ALERT',
      category: 'Progress',
      title: 'Patient progress alert',
      message: 'Adherence needs attention.',
      isRead: false,
      createdAt: '2026-12-18T10:00:00Z',
    },
    {
      id: NOTIFICATION_2,
      type: 'PATIENT_ASSIGNMENT',
      category: 'Assignment',
      title: 'New patient assigned',
      message: 'A patient was assigned to you.',
      isRead: true,
      createdAt: '2026-12-17T08:30:00.000Z',
    },
    {
      id: NOTIFICATION_3,
      type: 'CONSULTATION_SCHEDULED',
      category: 'Consultation',
      title: 'Consultation scheduled',
      message: 'A consultation was scheduled.',
      isRead: false,
      createdAt: '2026-12-16T12:00:00.000Z',
    },
    {
      id: NOTIFICATION_4,
      type: 'PLAN_REVIEW_READY',
      category: 'Plan Review',
      title: 'Plan review ready',
      message: 'An AI plan is ready for review.',
      isRead: false,
      createdAt: '2026-12-15T12:00:00.000Z',
    },
    {
      id: NOTIFICATION_5,
      type: 'NUTRITIONIST_VERIFICATION_SUBMITTED',
      category: 'Verification',
      title: 'Verification submitted',
      message: 'Verification documents were submitted.',
      isRead: true,
      createdAt: '2026-12-14T12:00:00.000Z',
    },
    {
      id: NOTIFICATION_6,
      type: 'GENERAL',
      category: 'Announcement',
      title: 'Platform announcement',
      message: 'A new announcement is available.',
      isRead: false,
      createdAt: '2026-12-13T12:00:00.000Z',
    },
  ];
  const ownedNotificationIds = new Set([NOTIFICATION_1, NOTIFICATION_2]);

  function sendJson(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  }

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
        if (pathname.startsWith('/api/v1/nutritionist/notifications')) {
          providerRequests.push({
            method: req.method,
            path: req.url,
            authorization: req.headers.authorization,
          });
          if (notificationFailure) {
            return sendJson(res, 500, { success: false, error: { code: 'INTERNAL_ERROR', message: 'Notification service failed.' } });
          }
          if (req.method === 'GET' && pathname === '/api/v1/nutritionist/notifications') {
            return sendJson(res, 200, {
              success: true,
              data: providerItems,
              meta: { total: providerItems.length, unreadCount: 4, page: 1, limit: 100, totalPages: 1 },
            });
          }
          if (req.method === 'PATCH' && pathname === '/api/v1/nutritionist/notifications/read-all') {
            return sendJson(res, 200, { success: true, data: { updated: true } });
          }
          const readMatch = pathname.match(/^\/api\/v1\/nutritionist\/notifications\/([^/]+)\/read$/);
          if (req.method === 'PATCH' && readMatch) {
            const id = decodeURIComponent(readMatch[1]);
            if (!ownedNotificationIds.has(id)) {
              return sendJson(res, 404, { success: false, error: { code: 'NOT_FOUND', message: 'Notification not found.' } });
            }
            return sendJson(res, 200, { success: true, data: { id, isRead: true } });
          }
          return sendJson(res, 404, { success: false, error: { code: 'NOT_FOUND', message: 'Route not found.' } });
        }
        return sendJson(res, 200, { success: true, data: { id: randomUUID() } });
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;
    service = startService(scopedUrl, mockPort);
    await waitForHealth(service);

    const tokenA = signToken(NUTRITIONIST_USER_A, 'NUTRITIONIST', 'meera@nutrivedha.local');
    const tokenB = signToken(NUTRITIONIST_USER_B, 'NUTRITIONIST', 'arjun.nutri@nutrivedha.local');
    const userToken = signToken(PATIENT_A, 'USER', 'user@nutrivedha.local');

    // N9: progress listing, validation and creation.
    const progressList = await apiRequest('GET', '/api/v1/nutritionist/progress', tokenA);
    assert.equal(progressList.status, 200, JSON.stringify(progressList.body));
    assert.equal(progressList.body.meta.total, 1);
    assert.equal(progressList.body.data[0].id, PROGRESS_SEED);
    assert.equal(progressList.body.data[0].patientId, PATIENT_A);
    assert.match(progressList.body.data[0].date, /^\d{4}-\d{2}-\d{2}$/);

    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/progress', null)).status, 401);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/progress', userToken)).status, 403);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/progress?status=Unknown', tokenA)).status, 400);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/progress?sort=unknown', tokenA)).status, 400);
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/progress?patientId=${PATIENT_C}`, tokenA)).status, 404);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/progress', tokenA, { date: '2026-12-01' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/progress', tokenA, { patientId: PATIENT_A, date: '2026-02-30' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/progress', tokenA, { patientId: PATIENT_A, weightKg: 1 })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/progress', tokenA, { patientId: PATIENT_A, adherence: 101 })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/progress', tokenA, { patientId: PATIENT_A, weightKg: 'abc' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/progress', tokenA, { patientId: PATIENT_C, weightKg: 60 })).status, 404);

    const riskProgress = await apiRequest('POST', '/api/v1/nutritionist/progress', tokenA, {
      patient: PATIENT_A,
      record_date: '2026-02-10',
      weight: '60',
      bmi: 35,
      calories: 1800,
      target_calories: 1900,
      adherence: 45,
      water_litres: '2.5',
      goal_completion: 35,
      notes: 'Low adherence this week',
    });
    assert.equal(riskProgress.status, 201, JSON.stringify(riskProgress.body));
    assert.equal(riskProgress.body.data.patientId, PATIENT_A);
    assert.equal(riskProgress.body.data.date, '2026-02-10');
    assert.equal(riskProgress.body.data.weightKg, 60);
    assert.equal(riskProgress.body.data.bmi, 22);
    assert.equal(riskProgress.body.data.adherence, 45);
    assert.equal(riskProgress.body.data.goalCompletion, 35);
    assert.equal(riskProgress.body.data.note, 'Low adherence this week');
    const riskProgressId = riskProgress.body.data.id;

    const assignmentRisk = await client.query(
      `SELECT progress_status FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`,
      ['99999999-9999-9999-9999-000000000001', PATIENT_A],
    );
    assert.equal(assignmentRisk.rows[0].progress_status, 'At Risk');
    const riskNotices = () => internalNotifications.filter((item) => item?.recipientId === NUTRITIONIST_USER_A || item?.recipientId === PATIENT_A);
    assert.ok(
      await waitForCondition(
        () =>
          riskNotices().some((item) => item?.recipientType === 'NUTRITIONIST' && item?.title?.includes('At Risk')) &&
          riskNotices().some((item) => item?.recipientType === 'USER' && item?.recipientId === PATIENT_A),
      ),
      JSON.stringify(internalNotifications),
    );

    const riskList = await apiRequest('GET', '/api/v1/nutritionist/progress?status=at%20risk', tokenA);
    assert.equal(riskList.status, 200, JSON.stringify(riskList.body));
    assert.equal(riskList.body.meta.total, 2);
    assert.ok(riskList.body.data.every((item) => item.patientId === PATIENT_A));
    const goalList = await apiRequest(
      'GET',
      `/api/v1/nutritionist/progress?goal=${encodeURIComponent('Metabolic balance and sustained energy')}&sort=adherence_asc`,
      tokenA,
    );
    assert.equal(goalList.status, 200, JSON.stringify(goalList.body));
    assert.equal(goalList.body.meta.total, 2);
    assert.equal(goalList.body.data[0].id, riskProgressId);
    const weightSort = await apiRequest('GET', '/api/v1/nutritionist/progress?sort=weight_desc', tokenA);
    assert.equal(weightSort.body.data[0].id, PROGRESS_SEED);

    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/progress/${riskProgressId}/note`, tokenA, {})).status, 400);
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/progress/${PROGRESS_SEED}/note`, tokenA, { note: '   ' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/progress/not-a-uuid/note', tokenA, { note: 'x' })).status, 404);
    const progressNote = await apiRequest('POST', `/api/v1/nutritionist/progress/${riskProgressId}/note`, tokenA, {
      notes: 'Follow-up call scheduled',
    });
    assert.equal(progressNote.status, 201, JSON.stringify(progressNote.body));
    assert.notEqual(progressNote.body.data.id, riskProgressId);
    assert.equal(progressNote.body.data.weightKg, 60);
    assert.equal(progressNote.body.data.bmi, 22);
    assert.equal(progressNote.body.data.note, 'Follow-up call scheduled');
    assert.match(progressNote.body.data.date, /^\d{4}-\d{2}-\d{2}$/);

    // N10: consultations, timeline filters, follow-ups and notes.
    const emptyConsultations = await apiRequest('GET', '/api/v1/nutritionist/consultations', tokenA);
    assert.equal(emptyConsultations.status, 200, JSON.stringify(emptyConsultations.body));
    assert.deepEqual(emptyConsultations.body.data, []);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/consultations', userToken)).status, 403);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/consultations?filter=weird', tokenA)).status, 400);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/consultations?type=weird', tokenA)).status, 400);

    const nextBefore = await client.query(
      `SELECT next_consultation_at FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`,
      ['99999999-9999-9999-9999-000000000001', PATIENT_A],
    );
    const pastConsultation = await apiRequest('POST', '/api/v1/nutritionist/consultations', tokenA, {
      patient: PATIENT_A,
      date: '2020-01-10T10:00:00Z',
      type: 'in person',
      goals: 'Weight loss, Better sleep',
      summary: 'Initial consultation',
      recommended_plan: 'Warm meals and hydration',
      note: 'Initial notes',
    });
    assert.equal(pastConsultation.status, 201, JSON.stringify(pastConsultation.body));
    assert.equal(pastConsultation.body.data.patientId, PATIENT_A);
    assert.equal(pastConsultation.body.data.patientName, 'Demo User');
    assert.equal(pastConsultation.body.data.type, 'In-person');
    assert.deepEqual(pastConsultation.body.data.goals, ['Weight loss', 'Better sleep']);
    assert.equal(pastConsultation.body.data.recommendedPlan, 'Warm meals and hydration');
    assert.equal(pastConsultation.body.data.notes, 'Initial notes');
    assert.equal(pastConsultation.body.data.date, '2020-01-10T10:00:00.000Z');
    const pastConsultationId = pastConsultation.body.data.id;

    const nextAfterPast = await client.query(
      `SELECT next_consultation_at FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`,
      ['99999999-9999-9999-9999-000000000001', PATIENT_A],
    );
    assert.equal(
      new Date(nextAfterPast.rows[0].next_consultation_at).getTime(),
      new Date(nextBefore.rows[0].next_consultation_at).getTime(),
    );

    const futureConsultation = await apiRequest('POST', '/api/v1/nutritionist/consultations', tokenA, {
      patient_id: PATIENT_A,
      consultationDate: '2099-01-01T09:00:00.000Z',
      consultationType: 'chat',
      goals: ['Review progress'],
      summary: 'Future follow-up',
      plan: 'Continue plan',
      notes: 'Future notes',
      follow_up_date: '2099-01-15',
    });
    assert.equal(futureConsultation.status, 201, JSON.stringify(futureConsultation.body));
    assert.equal(futureConsultation.body.data.type, 'Chat');
    assert.equal(futureConsultation.body.data.followUpDate, '2099-01-15');
    const futureConsultationId = futureConsultation.body.data.id;
    const nextAfterFuture = await client.query(
      `SELECT next_consultation_at FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`,
      ['99999999-9999-9999-9999-000000000001', PATIENT_A],
    );
    assert.equal(new Date(nextAfterFuture.rows[0].next_consultation_at).toISOString().slice(0, 10), '2099-01-15');

    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/consultations', tokenA, { summary: 'Missing patient' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/consultations', tokenA, { patientId: PATIENT_A, type: 'Hologram' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/consultations', tokenA, { patientId: PATIENT_A, date: '2026-02-30T10:00:00Z' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/consultations', tokenA, { patientId: PATIENT_A, followUpDate: '2026-02-30' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/consultations', tokenA, { patientId: PATIENT_C })).status, 404);

    const allConsultations = await apiRequest('GET', '/api/v1/nutritionist/consultations?filter=All', tokenA);
    assert.equal(allConsultations.status, 200, JSON.stringify(allConsultations.body));
    assert.equal(allConsultations.body.meta.total, 2);
    assert.equal(allConsultations.body.data[0].id, futureConsultationId);
    const pastConsultations = await apiRequest('GET', '/api/v1/nutritionist/consultations?filter=Past', tokenA);
    assert.equal(pastConsultations.body.meta.total, 1);
    assert.equal(pastConsultations.body.data[0].id, pastConsultationId);
    const upcomingConsultations = await apiRequest('GET', '/api/v1/nutritionist/consultations?filter=Upcoming', tokenA);
    assert.equal(upcomingConsultations.body.meta.total, 1);
    assert.equal(upcomingConsultations.body.data[0].id, futureConsultationId);
    const followUps = await apiRequest('GET', '/api/v1/nutritionist/consultations?filter=Follow-ups', tokenA);
    assert.equal(followUps.body.meta.total, 1);
    assert.equal(followUps.body.data[0].id, futureConsultationId);
    const chatConsultations = await apiRequest('GET', '/api/v1/nutritionist/consultations?type=Chat', tokenA);
    assert.equal(chatConsultations.body.meta.total, 1);
    assert.equal(chatConsultations.body.data[0].id, futureConsultationId);
    const allTypes = await apiRequest('GET', '/api/v1/nutritionist/consultations?type=All', tokenA);
    assert.equal(allTypes.body.meta.total, 2);

    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/consultations/${pastConsultationId}/notes`, tokenA, {})).status, 400);
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/consultations/${pastConsultationId}/notes`, tokenA, { note: '  ' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/consultations/not-a-uuid/notes', tokenA, { note: 'x' })).status, 400);
    const updatedNotes = await apiRequest('POST', `/api/v1/nutritionist/consultations/${pastConsultationId}/notes`, tokenA, {
      note: 'Second note',
    });
    assert.equal(updatedNotes.status, 200, JSON.stringify(updatedNotes.body));
    assert.equal(updatedNotes.body.data.notes, 'Initial notes\nSecond note');
    assert.equal(updatedNotes.body.data.id, pastConsultationId);

    const consultationB = await apiRequest('POST', '/api/v1/nutritionist/consultations', tokenB, {
      patientId: PATIENT_C,
      type: 'Phone',
      summary: 'Owned by B',
    });
    assert.equal(consultationB.status, 201, JSON.stringify(consultationB.body));
    assert.equal(
      (await apiRequest('POST', `/api/v1/nutritionist/consultations/${consultationB.body.data.id}/notes`, tokenA, { note: 'Unauthorized' })).status,
      404,
    );

    // N11: notification proxy list, filters, read state and error mapping.
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/notifications', null)).status, 401);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/notifications', userToken)).status, 403);

    const notifications = await apiRequest('GET', '/api/v1/nutritionist/notifications', tokenA);
    assert.equal(notifications.status, 200, JSON.stringify(notifications.body));
    assert.equal(notifications.body.data.length, 6);
    assert.equal(notifications.body.meta.total, 6);
    assert.equal(notifications.body.meta.unreadCount, 4);
    const byId = new Map(notifications.body.data.map((item) => [item.id, item]));
    assert.deepEqual(byId.get(NOTIFICATION_1), {
      id: NOTIFICATION_1,
      type: 'Progress',
      title: 'Patient progress alert',
      message: 'Adherence needs attention.',
      createdAt: '2026-12-18T10:00:00.000Z',
      read: false,
    });
    assert.equal(byId.get(NOTIFICATION_2).type, 'Assignment');
    assert.equal(byId.get(NOTIFICATION_2).read, true);
    assert.equal(byId.get(NOTIFICATION_3).type, 'Consultation');
    assert.equal(byId.get(NOTIFICATION_4).type, 'Plan Review');
    assert.equal(byId.get(NOTIFICATION_5).type, 'Verification');
    assert.equal(byId.get(NOTIFICATION_6).type, 'Announcement');
    assert.equal(providerRequests[0].authorization, `Bearer ${tokenA}`);
    assert.match(providerRequests[0].path, /page=1/);
    assert.match(providerRequests[0].path, /limit=100/);

    const unread = await apiRequest('GET', '/api/v1/nutritionist/notifications?unread=true', tokenA);
    assert.equal(unread.status, 200, JSON.stringify(unread.body));
    assert.equal(unread.body.data.length, 4);
    assert.ok(unread.body.data.every((item) => item.read === false));
    const unreadFilter = await apiRequest('GET', '/api/v1/nutritionist/notifications?filter=Unread', tokenA);
    assert.equal(unreadFilter.body.data.length, 4);
    const consultationNotifications = await apiRequest('GET', '/api/v1/nutritionist/notifications?type=Consultation', tokenA);
    assert.equal(consultationNotifications.body.data.length, 1);
    assert.equal(consultationNotifications.body.data[0].id, NOTIFICATION_3);
    const progressCategory = await apiRequest('GET', '/api/v1/nutritionist/notifications?category=Progress', tokenA);
    assert.equal(progressCategory.body.data.length, 1);
    assert.equal(progressCategory.body.data[0].id, NOTIFICATION_1);
    const allNotificationTypes = await apiRequest('GET', '/api/v1/nutritionist/notifications?type=all', tokenA);
    assert.equal(allNotificationTypes.body.data.length, 6);

    const readOne = await apiRequest('PATCH', `/api/v1/nutritionist/notifications/${NOTIFICATION_1}/read`, tokenA);
    assert.equal(readOne.status, 200, JSON.stringify(readOne.body));
    const readRequest = providerRequests.find((item) => item.method === 'PATCH' && item.path.includes(`${NOTIFICATION_1}/read`));
    assert.ok(readRequest);
    assert.equal(readRequest.authorization, `Bearer ${tokenA}`);
    assert.equal((await apiRequest('PATCH', '/api/v1/nutritionist/notifications/not-a-uuid/read', tokenA)).status, 400);
    const beforeOther = providerRequests.length;
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/notifications/${OTHER_NOTIFICATION}/read`, tokenA)).status, 404);
    assert.equal(providerRequests.length, beforeOther + 1);

    const readAll = await apiRequest('PATCH', '/api/v1/nutritionist/notifications/read-all', tokenA);
    assert.equal(readAll.status, 200, JSON.stringify(readAll.body));
    assert.equal(readAll.body.data.deleted, true);
    assert.ok(providerRequests.some((item) => item.method === 'PATCH' && item.path.includes('/read-all')));

    notificationFailure = true;
    const unavailableList = await apiRequest('GET', '/api/v1/nutritionist/notifications', tokenA);
    assert.equal(unavailableList.status, 503);
    assert.equal(unavailableList.body.error.code, 'NOTIFICATION_SERVICE_UNAVAILABLE');
    const unavailableRead = await apiRequest('PATCH', `/api/v1/nutritionist/notifications/${NOTIFICATION_1}/read`, tokenA);
    assert.equal(unavailableRead.status, 503);
    assert.equal(unavailableRead.body.error.code, 'NOTIFICATION_SERVICE_UNAVAILABLE');
    const unavailableReadAll = await apiRequest('PATCH', '/api/v1/nutritionist/notifications/read-all', tokenA);
    assert.equal(unavailableReadAll.status, 503);
    assert.equal(unavailableReadAll.body.error.code, 'NOTIFICATION_SERVICE_UNAVAILABLE');

    assert.ok(audits.some((item) => item?.action === 'PROGRESS_RECORDED'));
    assert.ok(audits.some((item) => item?.action === 'PROGRESS_NOTE_ADDED'));
    assert.ok(audits.some((item) => item?.action === 'CONSULTATION_CREATED'));
    assert.ok(audits.some((item) => item?.action === 'CONSULTATION_NOTES_ADDED'));
  } finally {
    if (service) await stopService(service);
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    await client.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
