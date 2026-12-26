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
const PORT = 32549;
const NUTRITIONIST_USER_A = '88888888-8888-8888-8888-000000000004';
const NUTRITIONIST_PROFILE_A = '99999999-9999-9999-9999-000000000001';
const PATIENT_A = '44444444-4444-4444-4444-444444444401';
const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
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

function signToken(sub, role = 'USER', permissions = [], email = `${role.toLowerCase()}@nutrivedha.local`) {
  return jwt.sign({ sub, role, email, permissions }, jwtSecret, { expiresIn: '15m' });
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

async function waitFor(predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return predicate();
}

async function insertNutritionist(client, overrides = {}) {
  const id = overrides.id ?? randomUUID();
  const email = overrides.email ?? `governance.${id.slice(0, 8)}@nutrigov.test`;
  const registration = overrides.registrationNumber ?? `NUT-GOV-${id.slice(0, 8).toUpperCase()}`;
  const row = {
    id,
    fullName: overrides.fullName ?? 'Governance Nutritionist',
    email,
    mobile: overrides.mobile ?? '+919000000001',
    city: overrides.city ?? 'Pune',
    state: overrides.state ?? 'Maharashtra',
    specialization: overrides.specialization ?? 'Clinical Nutrition',
    registrationNumber: registration,
    experienceYears: overrides.experienceYears ?? 6,
    clinic: overrides.clinic ?? 'Governance Nutrition Clinic',
    status: overrides.status ?? 'PENDING',
    submittedAt: overrides.submittedAt ?? '2024-02-01T10:00:00.000Z',
    approvedAt: overrides.approvedAt ?? null,
    adminNotes: overrides.adminNotes ?? null,
    clinicValue: overrides.clinic ?? 'Governance Nutrition Clinic',
  };
  await client.query(
    `INSERT INTO nutritionist_profiles
       (id, user_id, full_name, email, mobile, city, state, specialization, qualifications, registration_number,
        experience_years, clinic, languages, bio, verification_status, verification_remarks, submitted_at,
        reviewed_at, approved_at, admin_notes, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$17,$17)`,
    [
      id,
      overrides.userId ?? null,
      row.fullName,
      row.email,
      row.mobile,
      row.city,
      row.state,
      row.specialization,
      overrides.qualifications ?? 'MSc Clinical Nutrition',
      row.registrationNumber,
      row.experienceYears,
      row.clinic,
      overrides.languages ?? ['English', 'Hindi'],
      overrides.bio ?? 'Preventive nutrition specialist.',
      row.status,
      overrides.remarks ?? null,
      row.submittedAt,
      overrides.reviewedAt ?? null,
      row.approvedAt,
      row.adminNotes,
    ],
  );
  return row;
}

async function insertDocument(client, nutritionistId, overrides = {}) {
  const id = randomUUID();
  await client.query(
    `INSERT INTO nutritionist_documents
       (id, nutritionist_id, label, name, type, file_name, file_url, status, verified, verified_by, verified_at, remarks, uploaded_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      id,
      nutritionistId,
      overrides.label ?? 'Degree Certificate',
      overrides.name ?? overrides.label ?? 'Degree Certificate',
      overrides.type ?? 'PDF',
      overrides.fileName ?? 'degree.pdf',
      overrides.fileUrl ?? 'https://cdn.example.test/private/degree.pdf',
      overrides.status ?? 'Submitted',
      overrides.verified ?? false,
      overrides.verifiedBy ?? null,
      overrides.verifiedAt ?? null,
      overrides.remarks ?? null,
      overrides.uploadedAt ?? '2024-02-01T10:05:00.000Z',
    ],
  );
  return id;
}

async function insertHistory(client, nutritionistId, previousStatus, newStatus, changedByName = 'Nutritionist Portal', reason = null, createdAt = '2024-02-01T10:10:00.000Z') {
  await client.query(
    `INSERT INTO nutritionist_status_history
       (nutritionist_id, previous_status, new_status, changed_by_name, reason, created_at)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [nutritionistId, previousStatus, newStatus, changedByName, reason, createdAt],
  );
}

test('ND1 admin nutritionist governance and ND2 internal food/recipe APIs', { timeout: 240_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `nutritionist_nd1nd2_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  const audits = [];
  const notifications = [];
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
          notifications.push(parsed);
          return sendJson(res, 201, { success: true, data: { id: randomUUID(), skipped: false } });
        }
        return sendJson(res, 200, { success: true, data: {} });
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;

    service = startService(scopedUrl, mockPort);
    await waitForHealth(service);

    const adminToken = signToken(ADMIN_ID, 'ADMIN', [
      'nutritionists:read',
      'providers:read',
      'nutritionists:verify',
      'providers:verify',
    ]);
    const narrowAdminToken = signToken(ADMIN_ID, 'ADMIN', ['users:read']);
    const userToken = signToken(PATIENT_A, 'USER', [], 'user@nutrivedha.local');
    const nutritionistToken = signToken(NUTRITIONIST_USER_A, 'NUTRITIONIST', [], 'meera@nutrivedha.local');

    // ND1 fixtures with a unique searchable marker.
    const marker = 'nutrigov.test';
    const pending = await insertNutritionist(client, {
      fullName: 'Pending Governance Target',
      email: `pending.${marker}`,
      registrationNumber: 'REG-NUTGOV-001',
      status: 'UNDER_REVIEW',
      submittedAt: '2024-02-06T10:00:00.000Z',
      adminNotes: 'Pending review note',
      city: 'Nutrigov Nagpur',
    });
    const additional = await insertNutritionist(client, {
      fullName: 'Additional Docs Target',
      email: `additional.${marker}`,
      registrationNumber: 'REG-NUTGOV-002',
      status: 'ADDITIONAL_DOCUMENTS',
      submittedAt: '2024-02-05T10:00:00.000Z',
    });
    const approved = await insertNutritionist(client, {
      fullName: 'Approved Governance Target',
      email: `approved.${marker}`,
      registrationNumber: 'REG-NUTGOV-003',
      status: 'APPROVED',
      submittedAt: '2024-02-04T10:00:00.000Z',
      approvedAt: '2024-02-04T12:00:00.000Z',
      adminNotes: 'Internal note only',
    });
    const rejected = await insertNutritionist(client, {
      fullName: 'Rejected Governance Target',
      email: `rejected.${marker}`,
      registrationNumber: 'REG-NUTGOV-004',
      status: 'REJECTED',
      submittedAt: '2024-02-03T10:00:00.000Z',
    });
    const suspended = await insertNutritionist(client, {
      fullName: 'Suspended Governance Target',
      email: `suspended.${marker}`,
      registrationNumber: 'REG-NUTGOV-005',
      status: 'SUSPENDED',
      submittedAt: '2024-02-02T10:00:00.000Z',
    });
    const inactive = await insertNutritionist(client, {
      fullName: 'Inactive Governance Target',
      email: `inactive.${marker}`,
      registrationNumber: 'REG-NUTGOV-006',
      status: 'INACTIVE',
      submittedAt: '2024-02-01T10:00:00.000Z',
    });

    const pendingDocOne = await insertDocument(client, pending.id, { label: 'Degree Certificate', verified: true, status: 'Approved', verifiedAt: '2024-02-01T10:20:00.000Z' });
    await insertDocument(client, pending.id, { label: 'Clinic Registration', verified: false, uploadedAt: '2024-02-01T10:04:00.000Z' });
    await insertDocument(client, approved.id, { label: 'Approved Degree' });
    await insertHistory(client, pending.id, 'NOT_SUBMITTED', 'UNDER_REVIEW');
    await insertHistory(client, approved.id, 'PENDING', 'APPROVED', 'Admin', 'Verified', '2024-02-04T12:00:00.000Z');
    await insertHistory(client, additional.id, 'ADDITIONAL_DOCUMENTS', 'ADDITIONAL_DOCUMENTS');

    // ND1: authentication, role and permission enforcement.
    assert.equal((await apiRequest('GET', '/api/v1/admin/nutritionists')).status, 401);
    assert.equal((await apiRequest('GET', '/api/v1/admin/nutritionists', { token: userToken })).status, 403);
    assert.equal((await apiRequest('GET', '/api/v1/admin/nutritionists', { token: narrowAdminToken })).status, 403);
    assert.equal((await apiRequest('GET', `/api/v1/admin/nutritionists/${approved.id}`, { token: narrowAdminToken })).status, 403);
    assert.equal(
      (await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/status`, { token: narrowAdminToken, body: { status: 'APPROVED' } })).status,
      403,
    );

    const listResponse = await apiRequest('GET', `/api/v1/admin/nutritionists?search=${encodeURIComponent(marker)}&limit=100`, { token: adminToken });
    assert.equal(listResponse.status, 200, JSON.stringify(listResponse.body));
    const listBody = listResponse.body;
    assert.equal(listBody.success, undefined);
    assert.equal(listBody.meta, undefined);
    assert.ok(Array.isArray(listBody.data));
    assert.equal(listBody.total, 6);
    assert.equal(listBody.page, 1);
    assert.equal(listBody.pageSize, 100);
    assert.equal(listBody.totalPages, 1);
    assert.deepEqual(
      listBody.data.map((item) => item.id),
      [pending.id, additional.id, approved.id, rejected.id, suspended.id, inactive.id],
    );
    for (const item of listBody.data) {
      assert.equal(item.kind, 'NUTRITIONIST');
      assert.ok(!('verification_status' in item));
      for (const doc of item.documents) {
        assert.equal(typeof doc.verified, 'boolean');
        assert.ok(!('fileUrl' in doc));
      }
    }
    const pendingItem = listBody.data.find((item) => item.id === pending.id);
    assert.equal(pendingItem.status, 'PENDING');
    assert.equal(pendingItem.documentsCount, 2);
    assert.equal(pendingItem.documents.length, 2);
    assert.equal(pendingItem.notes, 'Pending review note');
    assert.equal(pendingItem.appliedAt, '2024-02-06T10:00:00.000Z');
    assert.equal(pendingItem.stats.experienceYears, 6);
    assert.equal(pendingItem.stats.documentsCount, 2);
    assert.equal(pendingItem.stats.assignedPatients, 0);
    assert.equal(pendingItem.statusHistory[0].newStatus, 'PENDING');
    assert.equal(pendingItem.statusHistory[0].previousStatus, 'PENDING');
    assert.equal(pendingItem.statusHistory[0].changedBy, 'Nutritionist Portal');
    assert.equal(listBody.data.find((item) => item.id === additional.id).status, 'PENDING');
    assert.equal(listBody.data.find((item) => item.id === approved.id).status, 'APPROVED');
    assert.equal(listBody.data.find((item) => item.id === rejected.id).status, 'REJECTED');
    assert.equal(listBody.data.find((item) => item.id === suspended.id).status, 'SUSPENDED');
    assert.equal(listBody.data.find((item) => item.id === inactive.id).status, 'INACTIVE');
    const approvedItem = listBody.data.find((item) => item.id === approved.id);
    assert.equal(approvedItem.documentsCount, 1);
    assert.equal(approvedItem.approvedAt, '2024-02-04T12:00:00.000Z');

    const byName = await apiRequest('GET', `/api/v1/admin/nutritionists?search=${encodeURIComponent('Approved Governance Target')}`, { token: adminToken });
    assert.equal(byName.status, 200);
    assert.equal(byName.body.total, 1);
    assert.equal(byName.body.data[0].id, approved.id);
    const byRegistration = await apiRequest('GET', '/api/v1/admin/nutritionists?search=REG-NUTGOV-003', { token: adminToken });
    assert.equal(byRegistration.status, 200);
    assert.equal(byRegistration.body.data[0].id, approved.id);
    const byCity = await apiRequest('GET', '/api/v1/admin/nutritionists?search=Nutrigov%20Nagpur', { token: adminToken });
    assert.equal(byCity.status, 200);
    assert.equal(byCity.body.total, 1);
    assert.equal(byCity.body.data[0].id, pending.id);

    const pendingFilter = await apiRequest('GET', `/api/v1/admin/nutritionists?search=${encodeURIComponent(marker)}&status=pending`, { token: adminToken });
    assert.equal(pendingFilter.status, 200);
    assert.equal(pendingFilter.body.total, 2);
    assert.deepEqual(pendingFilter.body.data.map((item) => item.id).sort(), [pending.id, additional.id].sort());
    for (const [status, expectedId] of [['APPROVED', approved.id], ['REJECTED', rejected.id], ['SUSPENDED', suspended.id], ['INACTIVE', inactive.id]]) {
      const filtered = await apiRequest('GET', `/api/v1/admin/nutritionists?search=${encodeURIComponent(marker)}&status=${status}`, { token: adminToken });
      assert.equal(filtered.status, 200);
      assert.equal(filtered.body.total, 1);
      assert.equal(filtered.body.data[0].id, expectedId);
    }
    assert.equal((await apiRequest('GET', '/api/v1/admin/nutritionists?status=BOGUS', { token: adminToken })).status, 400);

    const pageOne = await apiRequest('GET', `/api/v1/admin/nutritionists?search=${encodeURIComponent(marker)}&page=1&limit=2`, { token: adminToken });
    assert.equal(pageOne.status, 200);
    assert.equal(pageOne.body.total, 6);
    assert.equal(pageOne.body.page, 1);
    assert.equal(pageOne.body.pageSize, 2);
    assert.equal(pageOne.body.totalPages, 3);
    const pageOneRepeat = await apiRequest('GET', `/api/v1/admin/nutritionists?search=${encodeURIComponent(marker)}&page=1&limit=2`, { token: adminToken });
    assert.deepEqual(pageOneRepeat.body.data.map((item) => item.id), pageOne.body.data.map((item) => item.id));
    const pageTwo = await apiRequest('GET', `/api/v1/admin/nutritionists?search=${encodeURIComponent(marker)}&page=2&limit=2`, { token: adminToken });
    const pageThree = await apiRequest('GET', `/api/v1/admin/nutritionists?search=${encodeURIComponent(marker)}&page=3&limit=2`, { token: adminToken });
    assert.equal(new Set([...pageOne.body.data, ...pageTwo.body.data, ...pageThree.body.data].map((item) => item.id)).size, 6);

    const unknownId = randomUUID();
    assert.equal((await apiRequest('GET', `/api/v1/admin/nutritionists/${unknownId}`, { token: adminToken })).status, 404);
    assert.equal((await apiRequest('GET', '/api/v1/admin/nutritionists/not-a-uuid', { token: adminToken })).status, 404);
    const detailResponse = await apiRequest('GET', `/api/v1/admin/nutritionists/${approved.id}`, { token: adminToken });
    assert.equal(detailResponse.status, 200, JSON.stringify(detailResponse.body));
    const detail = detailResponse.body;
    assert.equal(detail.success, undefined);
    assert.equal(detail.meta, undefined);
    assert.equal(detail.id, approved.id);
    assert.equal(detail.kind, 'NUTRITIONIST');
    assert.equal(detail.fullName, 'Approved Governance Target');
    assert.equal(detail.businessName, 'Governance Nutrition Clinic');
    assert.equal(detail.email, `approved.${marker}`);
    assert.equal(detail.mobile, '+919000000001');
    assert.equal(detail.city, 'Pune');
    assert.equal(detail.state, 'Maharashtra');
    assert.equal(detail.specialty, 'Clinical Nutrition');
    assert.equal(detail.experienceYears, 6);
    assert.equal(detail.status, 'APPROVED');
    assert.equal(detail.approvedAt, '2024-02-04T12:00:00.000Z');
    assert.equal(detail.notes, 'Internal note only');
    assert.equal(detail.documentsCount, 1);
    assert.equal(detail.documents[0].verified, false);
    assert.equal(detail.documents[0].fileUrl, 'https://cdn.example.test/private/degree.pdf');
    assert.ok(detail.statusHistory.some((entry) => entry.previousStatus === 'PENDING' && entry.newStatus === 'APPROVED'));
    assert.equal(detail.stats.experienceYears, 6);
    assert.equal(detail.stats.documentsCount, 1);

    // ND1: status transition validation and side effects.
    assert.equal(
      (await apiRequest('PATCH', `/api/v1/admin/nutritionists/${unknownId}/status`, { token: adminToken, body: { status: 'APPROVED' } })).status,
      404,
    );
    assert.equal(
      (await apiRequest('PATCH', '/api/v1/admin/nutritionists/not-a-uuid/status', { token: adminToken, body: { status: 'APPROVED' } })).status,
      404,
    );
    for (const invalidTarget of ['PENDING', 'INACTIVE', 'HACKED', '']) {
      const invalid = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/status`, {
        token: adminToken,
        body: { status: invalidTarget, reason: 'Testing invalid target.' },
      });
      assert.equal(invalid.status, 400, `status=${JSON.stringify(invalidTarget)} must be rejected`);
    }
    assert.equal(
      (await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/status`, { token: adminToken, body: { reason: 'Missing' } })).status,
      400,
    );
    const historyCountBefore = Number((await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_status_history WHERE nutritionist_id = $1`, [pending.id])).rows[0].count);
    for (const reason of [undefined, '', '   ']) {
      const body = reason === undefined ? { status: 'REJECTED' } : { status: 'REJECTED', reason };
      assert.equal((await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/status`, { token: adminToken, body })).status, 400);
    }
    assert.equal(
      (await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/status`, { token: adminToken, body: { status: 'SUSPENDED', reason: 'Forbidden' } })).status,
      409,
    );
    const historyCountAfter = Number((await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_status_history WHERE nutritionist_id = $1`, [pending.id])).rows[0].count);
    assert.equal(historyCountAfter, historyCountBefore);

    notifications.length = 0;
    audits.length = 0;

    const approvePending = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/status`, { token: adminToken, body: { status: 'approved' } });
    assert.equal(approvePending.status, 200, JSON.stringify(approvePending.body));
    assert.equal(approvePending.body.success, undefined);
    assert.equal(approvePending.body.id, pending.id);
    assert.equal(approvePending.body.status, 'APPROVED');
    assert.ok(approvePending.body.approvedAt);
    const pendingRow = (await client.query(`SELECT verification_status, approved_at, reviewed_at, reviewed_by FROM nutritionist_profiles WHERE id = $1`, [pending.id])).rows[0];
    assert.equal(pendingRow.verification_status, 'APPROVED');
    assert.ok(pendingRow.approved_at);
    assert.ok(pendingRow.reviewed_at);
    assert.equal(pendingRow.reviewed_by, ADMIN_ID);
    const pendingHistory = (await client.query(`SELECT * FROM nutritionist_status_history WHERE nutritionist_id = $1 ORDER BY created_at DESC, id DESC`, [pending.id])).rows;
    const latestHistory = pendingHistory.find((row) => row.new_status === 'APPROVED');
    assert.equal(latestHistory.previous_status, 'UNDER_REVIEW');
    assert.equal(latestHistory.changed_by, ADMIN_ID);
    assert.equal(latestHistory.changed_by_name, 'Admin');
    const approveNotification = await waitFor(() => notifications.find((item) => item.recipientId === pending.id && item.type === 'VERIFICATION_UPDATE'));
    assert.ok(approveNotification, 'approval notification must be emitted');
    assert.equal(approveNotification.recipientType, 'NUTRITIONIST');
    assert.equal(approveNotification.title, 'Profile approved');
    const approveAudit = await waitFor(() => audits.find((item) => item.action === 'ADMIN_NUTRITIONIST_APPROVED' && item.targetId === pending.id));
    assert.ok(approveAudit, 'approval audit must be emitted');
    assert.equal(approveAudit.actorId, ADMIN_ID);
    assert.equal(approveAudit.actorRole, 'ADMIN');
    assert.equal(approveAudit.metadata.previousStatus, 'PENDING');
    assert.equal(approveAudit.metadata.newStatus, 'APPROVED');

    const approveAdditional = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${additional.id}/status`, { token: adminToken, body: { status: 'APPROVED' } });
    assert.equal(approveAdditional.status, 200, JSON.stringify(approveAdditional.body));
    assert.equal(approveAdditional.body.status, 'APPROVED');
    const approveRejected = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${rejected.id}/status`, { token: adminToken, body: { status: 'APPROVED' } });
    assert.equal(approveRejected.status, 200, JSON.stringify(approveRejected.body));
    assert.equal(approveRejected.body.status, 'APPROVED');
    const approveInactive = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${inactive.id}/status`, { token: adminToken, body: { status: 'APPROVED' } });
    assert.equal(approveInactive.status, 200, JSON.stringify(approveInactive.body));
    assert.equal(approveInactive.body.status, 'APPROVED');
    const approveSuspended = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${suspended.id}/status`, { token: adminToken, body: { status: 'APPROVED' } });
    assert.equal(approveSuspended.status, 200, JSON.stringify(approveSuspended.body));
    assert.equal(approveSuspended.body.status, 'APPROVED');

    const rejectApproved = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${approved.id}/status`, { token: adminToken, body: { status: 'REJECTED', reason: 'Audit issue' } });
    assert.equal(rejectApproved.status, 200, JSON.stringify(rejectApproved.body));
    assert.equal(rejectApproved.body.status, 'REJECTED');
    assert.equal(rejectApproved.body.verificationRemarks, 'Audit issue');
    const rejectedRow = (await client.query(`SELECT verification_status, verification_remarks, approved_at FROM nutritionist_profiles WHERE id = $1`, [approved.id])).rows[0];
    assert.equal(rejectedRow.verification_status, 'REJECTED');
    assert.equal(rejectedRow.verification_remarks, 'Audit issue');
    assert.ok(rejectedRow.approved_at);
    const rejectNotification = await waitFor(() => notifications.find((item) => item.recipientId === approved.id && item.title === 'Verification rejected'));
    assert.ok(rejectNotification, 'rejection notification must be emitted');
    assert.equal(rejectNotification.message, 'Audit issue');

    const suspendApproved = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/status`, { token: adminToken, body: { status: 'SUSPENDED', reason: 'Safety review' } });
    assert.equal(suspendApproved.status, 200, JSON.stringify(suspendApproved.body));
    assert.equal(suspendApproved.body.status, 'SUSPENDED');
    const suspendNotification = await waitFor(() => notifications.find((item) => item.recipientId === pending.id && item.title === 'Profile suspended'));
    assert.ok(suspendNotification, 'suspension notification must be emitted');
    const suspendAudit = await waitFor(() => audits.find((item) => item.action === 'ADMIN_NUTRITIONIST_SUSPENDED' && item.targetId === pending.id));
    assert.ok(suspendAudit, 'suspension audit must be emitted');
    assert.equal(suspendAudit.metadata.reason, 'Safety review');

    const forbiddenFixtures = {
      pending: await insertNutritionist(client, { status: 'PENDING' }),
      approved: await insertNutritionist(client, { status: 'APPROVED' }),
      rejected: await insertNutritionist(client, { status: 'REJECTED' }),
      suspended: await insertNutritionist(client, { status: 'SUSPENDED' }),
      inactive: await insertNutritionist(client, { status: 'INACTIVE' }),
    };
    for (const [fixture, from, target, reason] of [
      [forbiddenFixtures.pending, 'PENDING', 'SUSPENDED', 'No'],
      [forbiddenFixtures.approved, 'APPROVED', 'APPROVED', undefined],
      [forbiddenFixtures.rejected, 'REJECTED', 'REJECTED', 'No'],
      [forbiddenFixtures.rejected, 'REJECTED', 'SUSPENDED', 'No'],
      [forbiddenFixtures.suspended, 'SUSPENDED', 'REJECTED', 'No'],
      [forbiddenFixtures.inactive, 'INACTIVE', 'REJECTED', 'No'],
    ]) {
      const blocked = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${fixture.id}/status`, {
        token: adminToken,
        body: reason === undefined ? { status: target } : { status: target, reason },
      });
      assert.equal(blocked.status, 409, `${from} -> ${target} must be rejected`);
      const row = (await client.query(`SELECT verification_status FROM nutritionist_profiles WHERE id = $1`, [fixture.id])).rows[0];
      assert.equal(row.verification_status, from);
    }

    // ND1: document verification.
    assert.equal((await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/documents/${pendingDocOne}/verify`, { token: narrowAdminToken, body: {} })).status, 403);
    assert.equal((await apiRequest('PATCH', `/api/v1/admin/nutritionists/not-a-uuid/documents/${pendingDocOne}/verify`, { token: adminToken, body: {} })).status, 404);
    assert.equal((await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/documents/${randomUUID()}/verify`, { token: adminToken, body: {} })).status, 404);
    assert.equal((await apiRequest('PATCH', `/api/v1/admin/nutritionists/${approved.id}/documents/${pendingDocOne}/verify`, { token: adminToken, body: {} })).status, 404);
    audits.length = 0;
    const verifiedDoc = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/documents/${pendingDocOne}/verify`, {
      token: adminToken,
      body: { verified: false, remarks: '  Blurry scan  ' },
    });
    assert.equal(verifiedDoc.status, 200, JSON.stringify(verifiedDoc.body));
    assert.equal(verifiedDoc.body.success, undefined);
    assert.equal(verifiedDoc.body.id, pendingDocOne);
    assert.equal(verifiedDoc.body.verified, false);
    assert.equal(verifiedDoc.body.status, 'Submitted');
    assert.equal(verifiedDoc.body.remarks, 'Blurry scan');
    const docRow = (await client.query(`SELECT verified, status, verified_by, verified_at, remarks FROM nutritionist_documents WHERE id = $1`, [pendingDocOne])).rows[0];
    assert.equal(docRow.verified, false);
    assert.equal(docRow.status, 'Submitted');
    assert.equal(docRow.verified_by, null);
    assert.equal(docRow.verified_at, null);
    assert.equal(docRow.remarks, 'Blurry scan');
    const docAudit = await waitFor(() => audits.find((item) => item.action === 'NUTRITIONIST_DOCUMENT_UNVERIFIED' && item.targetId === pendingDocOne));
    assert.ok(docAudit);
    assert.equal(docAudit.metadata.nutritionistId, pending.id);
    assert.equal(docAudit.metadata.previousVerified, true);
    audits.length = 0;
    const reverifiedDoc = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/documents/${pendingDocOne}/verify`, {
      token: adminToken,
      body: { verified: true, remark: 'Clear now' },
    });
    assert.equal(reverifiedDoc.status, 200, JSON.stringify(reverifiedDoc.body));
    assert.equal(reverifiedDoc.body.verified, true);
    assert.equal(reverifiedDoc.body.status, 'Approved');
    assert.equal(reverifiedDoc.body.remarks, 'Clear now');
    const reverifiedRow = (await client.query(`SELECT verified, status, verified_by, verified_at, remarks FROM nutritionist_documents WHERE id = $1`, [pendingDocOne])).rows[0];
    assert.equal(reverifiedRow.verified_by, ADMIN_ID);
    assert.ok(reverifiedRow.verified_at);
    const verifyAudit = await waitFor(() => audits.find((item) => item.action === 'NUTRITIONIST_DOCUMENT_VERIFIED' && item.targetId === pendingDocOne));
    assert.ok(verifyAudit);
    assert.equal(verifyAudit.metadata.verified, true);

    // ND1: internal notes.
    assert.equal((await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/notes`, { token: narrowAdminToken, body: { notes: 'No access' } })).status, 403);
    assert.equal((await apiRequest('PATCH', '/api/v1/admin/nutritionists/not-a-uuid/notes', { token: adminToken, body: { notes: 'Bad id' } })).status, 404);
    assert.equal((await apiRequest('PATCH', `/api/v1/admin/nutritionists/${unknownId}/notes`, { token: adminToken, body: { notes: 'Missing' } })).status, 404);
    for (const invalidBody of [{}, { notes: '' }, { notes: '   ' }, { note: '' }, { notes: 'x'.repeat(10001) }]) {
      const invalidNotes = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/notes`, { token: adminToken, body: invalidBody });
      assert.equal(invalidNotes.status, 400, `notes body ${JSON.stringify(invalidBody).slice(0, 80)} must be rejected`);
    }
    const untouched = (await client.query(`SELECT admin_notes, admin_notes_updated_by FROM nutritionist_profiles WHERE id = $1`, [pending.id])).rows[0];
    assert.equal(untouched.admin_notes, 'Pending review note');
    assert.equal(untouched.admin_notes_updated_by, null);
    audits.length = 0;
    const notesResponse = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/notes`, { token: adminToken, body: { notes: '  Priority review requested  ' } });
    assert.equal(notesResponse.status, 200, JSON.stringify(notesResponse.body));
    assert.equal(notesResponse.body.success, undefined);
    assert.equal(notesResponse.body.id, pending.id);
    assert.equal(notesResponse.body.notes, 'Priority review requested');
    assert.equal(notesResponse.body.updatedBy, ADMIN_ID);
    assert.ok(notesResponse.body.updatedAt);
    const savedNotes = (await client.query(`SELECT admin_notes, admin_notes_updated_by, admin_notes_updated_at FROM nutritionist_profiles WHERE id = $1`, [pending.id])).rows[0];
    assert.equal(savedNotes.admin_notes, 'Priority review requested');
    assert.equal(savedNotes.admin_notes_updated_by, ADMIN_ID);
    assert.ok(savedNotes.admin_notes_updated_at);
    const notesAudit = await waitFor(() => audits.find((item) => item.action === 'NUTRITIONIST_ADMIN_NOTES_UPDATED' && item.targetId === pending.id));
    assert.ok(notesAudit);
    assert.equal(notesAudit.metadata.updatedBy, ADMIN_ID);
    const noteAliasResponse = await apiRequest('PATCH', `/api/v1/admin/nutritionists/${pending.id}/notes`, { token: adminToken, body: { note: 'Updated via note alias' } });
    assert.equal(noteAliasResponse.status, 200);
    assert.equal(noteAliasResponse.body.notes, 'Updated via note alias');
    const detailAfterNotes = await apiRequest('GET', `/api/v1/admin/nutritionists/${pending.id}`, { token: adminToken });
    assert.equal(detailAfterNotes.status, 200);
    assert.equal(detailAfterNotes.body.notes, 'Updated via note alias');
    assert.equal(detailAfterNotes.body.notesUpdatedBy, ADMIN_ID);
    assert.ok(detailAfterNotes.body.notesUpdatedAt);

    // ND2: internal catalog authentication and private record filtering.
    assert.equal((await apiRequest('GET', '/internal/nutritionist/foods')).status, 401);
    assert.equal((await apiRequest('GET', '/internal/nutritionist/foods', { internalToken: 'wrong-token' })).status, 403);
    assert.equal((await apiRequest('GET', '/internal/nutritionist/recipes')).status, 401);
    assert.equal((await apiRequest('GET', '/internal/nutritionist/recipes', { internalToken: 'wrong-token' })).status, 403);

    const publicFoods = await apiRequest('GET', '/api/v1/nutritionist/foods?limit=500', { token: nutritionistToken });
    assert.equal(publicFoods.status, 200);
    const sharedFoodCount = publicFoods.body.data.length;
    assert.ok(sharedFoodCount >= 1);

    const customFoodResponse = await apiRequest('POST', '/api/v1/nutritionist/foods', {
      token: nutritionistToken,
      body: {
        name: 'Private Nutrigov Custom Food',
        category: 'Fruits',
        servingSize: '100g',
        calories: 51,
        protein: 1,
        carbs: 13,
        fat: 0.2,
        fibre: 2,
      },
    });
    assert.equal(customFoodResponse.status, 201, JSON.stringify(customFoodResponse.body));
    const customFoodId = customFoodResponse.body.data.id;

    const internalFoods = await apiRequest('GET', '/internal/nutritionist/foods?limit=500', { internalToken: INTERNAL_TOKEN });
    assert.equal(internalFoods.status, 200, JSON.stringify(internalFoods.body));
    assert.equal(internalFoods.body.success, true);
    assert.equal(internalFoods.body.meta.page, 1);
    assert.equal(internalFoods.body.meta.limit, 500);
    assert.equal(internalFoods.body.meta.total, sharedFoodCount);
    assert.equal(internalFoods.body.meta.totalPages, 1);
    assert.equal(internalFoods.body.data.length, sharedFoodCount);
    assert.ok(!internalFoods.body.data.some((food) => food.id === customFoodId));
    assert.ok(!internalFoods.body.data.some((food) => food.custom === true));
    for (const food of internalFoods.body.data) {
      assert.equal(typeof food.name, 'string');
      assert.equal(typeof food.calories, 'number');
      assert.equal(typeof food.protein, 'number');
      assert.equal(typeof food.carbs, 'number');
      assert.equal(typeof food.fat, 'number');
      assert.equal(typeof food.fibre, 'number');
    }

    const internalCustomSearch = await apiRequest('GET', '/internal/nutritionist/foods?search=Private%20Nutrigov%20Custom%20Food', { internalToken: INTERNAL_TOKEN });
    assert.equal(internalCustomSearch.status, 200);
    assert.equal(internalCustomSearch.body.meta.total, 0);
    assert.deepEqual(internalCustomSearch.body.data, []);
    assert.equal((await apiRequest('GET', `/internal/nutritionist/foods/${customFoodId}`, { internalToken: INTERNAL_TOKEN })).status, 404);
    assert.equal((await apiRequest('GET', '/internal/nutritionist/foods/not-a-uuid', { internalToken: INTERNAL_TOKEN })).status, 404);

    const sharedFood = internalFoods.body.data[0];
    const internalFoodDetail = await apiRequest('GET', `/internal/nutritionist/foods/${sharedFood.id}`, { internalToken: INTERNAL_TOKEN });
    assert.equal(internalFoodDetail.status, 200);
    assert.equal(internalFoodDetail.body.data.id, sharedFood.id);
    assert.equal(internalFoodDetail.body.data.calories, sharedFood.calories);

    const foodCategoryFilter = await apiRequest('GET', '/internal/nutritionist/foods?category=Fruits&maxCalories=200&minProtein=0&sort=protein_desc&page=1&limit=2', { internalToken: INTERNAL_TOKEN });
    assert.equal(foodCategoryFilter.status, 200);
    assert.ok(foodCategoryFilter.body.data.length <= 2);
    for (const food of foodCategoryFilter.body.data) {
      assert.equal(String(food.category).toLowerCase(), 'fruits');
      assert.ok(food.calories <= 200);
      assert.ok(food.protein >= 0);
    }
    for (const invalidQuery of [
      'page=0',
      'limit=abc',
      'maxCalories=-1',
      'minProtein=-1',
      'search=a&search=b',
      `search=${'x'.repeat(201)}`,
      'category=a&category=b',
    ]) {
      const invalid = await apiRequest('GET', `/internal/nutritionist/foods?${invalidQuery}`, { internalToken: INTERNAL_TOKEN });
      assert.equal(invalid.status, 400, `food query ${invalidQuery} must be rejected`);
    }

    const privateRecipeId = randomUUID();
    await client.query(
      `INSERT INTO recipes
         (id, name, description, category, dietary_preferences, calories, protein, carbs, fat, fibre,
          prep_time_minutes, cook_time_minutes, servings, ingredients, steps, tags, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb,$16,$17)`,
      [
        privateRecipeId,
        'Private Nutrigov Recipe',
        'Private nutritionist recipe that must not leak internally.',
        'Private Main',
        ['Vegan'],
        300,
        12,
        40,
        8,
        6,
        10,
        15,
        2,
        JSON.stringify([{ name: 'Private ingredient', amount: '1 cup' }]),
        JSON.stringify(['Private step']),
        ['private'],
        NUTRITIONIST_USER_A,
      ],
    );

    const publicRecipes = await apiRequest('GET', '/api/v1/nutritionist/recipes?limit=500', { token: nutritionistToken });
    assert.equal(publicRecipes.status, 200);
    const sharedRecipeCount = publicRecipes.body.data.length;
    assert.ok(sharedRecipeCount >= 1);
    assert.ok(publicRecipes.body.data.some((recipe) => recipe.id === privateRecipeId));

    const internalRecipes = await apiRequest('GET', '/internal/nutritionist/recipes?limit=500', { internalToken: INTERNAL_TOKEN });
    assert.equal(internalRecipes.status, 200, JSON.stringify(internalRecipes.body));
    assert.equal(internalRecipes.body.success, true);
    assert.equal(internalRecipes.body.meta.total, sharedRecipeCount - 1);
    assert.ok(!internalRecipes.body.data.some((recipe) => recipe.id === privateRecipeId));
    for (const recipe of internalRecipes.body.data) {
      assert.equal(typeof recipe.name, 'string');
      assert.ok(Array.isArray(recipe.dietaryPreferences));
      assert.ok(Array.isArray(recipe.ingredients));
      assert.ok(Array.isArray(recipe.steps));
      assert.ok(Array.isArray(recipe.tags));
      assert.ok(Array.isArray(recipe.doshaAffinity));
      assert.ok(Array.isArray(recipe.ayurvedicBenefits));
    }

    const internalPrivateSearch = await apiRequest('GET', '/internal/nutritionist/recipes?search=Private%20Nutrigov%20Recipe', { internalToken: INTERNAL_TOKEN });
    assert.equal(internalPrivateSearch.status, 200);
    assert.equal(internalPrivateSearch.body.meta.total, 0);
    assert.deepEqual(internalPrivateSearch.body.data, []);
    assert.equal((await apiRequest('GET', `/internal/nutritionist/recipes/${privateRecipeId}`, { internalToken: INTERNAL_TOKEN })).status, 404);
    assert.equal((await apiRequest('GET', '/internal/nutritionist/recipes/not-a-uuid', { internalToken: INTERNAL_TOKEN })).status, 404);

    const sharedRecipe = internalRecipes.body.data[0];
    const recipeDetail = await apiRequest('GET', `/internal/nutritionist/recipes/${sharedRecipe.id}`, { internalToken: INTERNAL_TOKEN });
    assert.equal(recipeDetail.status, 200);
    assert.equal(recipeDetail.body.data.id, sharedRecipe.id);
    assert.ok(Array.isArray(recipeDetail.body.data.ingredients));

    const recipePaged = await apiRequest('GET', '/internal/nutritionist/recipes?page=1&limit=1', { internalToken: INTERNAL_TOKEN });
    assert.equal(recipePaged.status, 200);
    assert.equal(recipePaged.body.data.length, 1);
    assert.equal(recipePaged.body.meta.page, 1);
    assert.equal(recipePaged.body.meta.limit, 1);
    assert.equal(recipePaged.body.meta.total, sharedRecipeCount - 1);
    assert.equal(recipePaged.body.meta.totalPages, sharedRecipeCount - 1);

    const categoryRecipeQuery = await apiRequest(
      'GET',
      `/internal/nutritionist/recipes?category=${encodeURIComponent(sharedRecipe.category)}&page=1&limit=2`,
      { internalToken: INTERNAL_TOKEN },
    );
    assert.equal(categoryRecipeQuery.status, 200);
    assert.ok(categoryRecipeQuery.body.meta.total >= 1);
    assert.ok(categoryRecipeQuery.body.data.every((recipe) => recipe.category === sharedRecipe.category));

    const preference = sharedRecipe.dietaryPreferences[0];
    if (preference) {
      const preferenceQuery = await apiRequest(
        'GET',
        `/internal/nutritionist/recipes?dietaryPreference=${encodeURIComponent(preference)}&limit=500`,
        { internalToken: INTERNAL_TOKEN },
      );
      assert.equal(preferenceQuery.status, 200);
      assert.ok(preferenceQuery.body.meta.total >= 1);
      assert.ok(
        preferenceQuery.body.data.every((recipe) =>
          recipe.dietaryPreferences.some((item) => String(item).toLowerCase() === String(preference).toLowerCase()),
        ),
      );
    }

    for (const invalidQuery of ['page=0', 'limit=abc', 'search=a&search=b', 'dietaryPreference=a&dietaryPreference=b', `tag=${'x'.repeat(101)}`]) {
      const invalid = await apiRequest('GET', `/internal/nutritionist/recipes?${invalidQuery}`, { internalToken: INTERNAL_TOKEN });
      assert.equal(invalid.status, 400, `recipe query ${invalidQuery} must be rejected`);
    }
  } finally {
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    await stopService(service);
    await client.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
