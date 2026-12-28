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
const PORT = 32534;
const ADMIN_ID = '33333333-3333-3333-3333-333333333301';
const PATIENT_ID = '44444444-4444-4444-4444-444444444401';
const UNKNOWN_DOCTOR_ID = '99999999-9999-4999-8999-999999999999';

const DOCTOR_PENDING_ONE = '10000000-0000-4000-8000-000000000001';
const DOCTOR_PENDING_TWO = '10000000-0000-4000-8000-000000000002';
const DOCTOR_APPROVED_ONE = '10000000-0000-4000-8000-000000000003';
const DOCTOR_REJECTED_ONE = '10000000-0000-4000-8000-000000000004';
const DOCTOR_SUSPENDED_ONE = '10000000-0000-4000-8000-000000000005';
const DOCTOR_INACTIVE_ONE = '10000000-0000-4000-8000-000000000006';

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
    cwd: path.join(backendDir, 'services/telemedicine'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: databaseUrl,
      PORT: String(PORT),
      TELEMEDICINE_SERVICE_PORT: String(PORT),
      TRUST_GATEWAY_HEADERS: 'false',
      NOTIFICATION_SERVICE_URL: `http://127.0.0.1:${mockPort}`,
      ANALYTICS_SERVICE_URL: `http://127.0.0.1:${mockPort}`,
      INTERNAL_SERVICE_TOKEN: 'test-internal-token',
      INTERNAL_CALL_TIMEOUT_MS: '1000',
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
      throw new Error(`telemedicine service exited (${service.child.exitCode})\n${service.getOutput()}`);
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
  throw new Error(`telemedicine service health timeout: ${problem}\n${service.getOutput()}`);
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

async function waitFor(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return null;
}

async function insertDoctor(client, overrides = {}) {
  const id = overrides.id ?? randomUUID();
  const submittedAt = overrides.submittedAt ?? '2024-01-01T10:00:00Z';
  const approvedAt =
    overrides.approvedAt !== undefined
      ? overrides.approvedAt
      : overrides.status === 'APPROVED'
        ? '2024-01-08T10:00:00Z'
        : null;
  await client.query(
    `INSERT INTO doctor_profiles
      (id, full_name, email, mobile, avatar_url, specialization, qualifications, registration_number,
       experience_years, hospital, clinic_address, city, state, bio, consultation_fee, rating, review_count,
       verification_status, verification_remarks, submitted_at, reviewed_at, approved_at, admin_notes,
       is_available, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
    [
      id,
      overrides.fullName ?? 'Dr. Governance Fixture',
      overrides.email ?? `doctor.${id}@adgov.test`,
      overrides.mobile ?? '+919000001234',
      overrides.avatarUrl ?? null,
      overrides.specialization ?? 'Panchakarma',
      overrides.qualifications ?? 'BAMS, MD (Ayu)',
      overrides.registrationNumber ?? `REG-${id}`,
      overrides.experienceYears ?? 5,
      overrides.hospital ?? 'Governance Ayurveda Hospital',
      overrides.clinicAddress ?? '12 Governance Road',
      overrides.city ?? 'Pune',
      overrides.state ?? 'Maharashtra',
      overrides.bio ?? 'Governance fixture profile.',
      overrides.consultationFee ?? 500,
      overrides.rating ?? 4.5,
      overrides.reviewCount ?? 0,
      overrides.status ?? 'PENDING',
      overrides.verificationRemarks ?? null,
      submittedAt,
      overrides.reviewedAt ?? null,
      approvedAt,
      overrides.adminNotes ?? null,
      overrides.isAvailable ?? (overrides.status ?? 'PENDING') === 'APPROVED',
      submittedAt,
      submittedAt,
    ],
  );
  return { ...overrides, id, submittedAt, approvedAt };
}

async function insertDocument(client, doctorId, { label, fileName, verified = false, uploadedAt }) {
  await client.query(
    `INSERT INTO doctor_documents
      (doctor_id, label, file_name, file_url, file_type, status, verified, verified_at, uploaded_at)
     VALUES ($1,$2,$3,$4,'application/pdf',$5,$6,$7,$8)`,
    [
      doctorId,
      label,
      fileName,
      `https://files.example.test/${encodeURIComponent(fileName)}`,
      verified ? 'Approved' : 'Submitted',
      verified,
      verified ? uploadedAt ?? '2024-01-02T10:00:00Z' : null,
      uploadedAt ?? '2024-01-02T10:00:00Z',
    ],
  );
}

async function insertHistory(client, doctorId, previousStatus, newStatus, { reason = null, changedByName = 'Doctor Portal', createdAt } = {}) {
  await client.query(
    `INSERT INTO doctor_status_history
      (doctor_id, previous_status, new_status, changed_by_name, reason, created_at)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [doctorId, previousStatus, newStatus, changedByName, reason, createdAt ?? '2024-01-01T09:00:00Z'],
  );
}

async function insertAppointment(client, doctorId, userId, status, date, timeSlot) {
  await client.query(
    `INSERT INTO appointments
      (id, reference, user_id, doctor_id, appointment_date, time_slot, appointment_time, mode, consultation_type, status)
     VALUES ($1,$2,$3,$4,$5,$6,NOW(),'Video','Video',$7)`,
    [randomUUID(), `APT-ADGOV-${randomUUID().slice(0, 8)}`, userId, doctorId, date, timeSlot, status],
  );
}

async function doctorRow(client, doctorId) {
  const result = await client.query(
    `SELECT verification_status, verification_remarks, approved_at, reviewed_at, reviewed_by, is_available
       FROM doctor_profiles WHERE id = $1`,
    [doctorId],
  );
  return result.rows[0];
}

async function historyRows(client, doctorId) {
  const result = await client.query(
    `SELECT previous_status, new_status, changed_by, changed_by_name, reason, created_at
       FROM doctor_status_history
      WHERE doctor_id = $1
      ORDER BY created_at ASC, id ASC`,
    [doctorId],
  );
  return result.rows;
}

test('AD1/AD2/AD3 admin doctor governance endpoints', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `telemedicine_adgov_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
  let failDownstream = false;
  const notifications = [];
  const audits = [];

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

    await insertDoctor(client, {
      id: DOCTOR_PENDING_ONE,
      fullName: 'Dr. Governance Search Target',
      email: 'doctor.one@adgov.test',
      registrationNumber: 'REG-ADGOV-001',
      specialization: 'Panchakarma',
      experienceYears: 7,
      consultationFee: 650,
      rating: 4.25,
      reviewCount: 11,
      city: 'Pune',
      state: 'Maharashtra',
      status: 'PENDING',
      submittedAt: '2024-01-06T10:00:00Z',
      adminNotes: 'Pending review note',
    });
    await insertDoctor(client, {
      id: DOCTOR_PENDING_TWO,
      fullName: 'Dr. Governance Review Two',
      email: 'doctor.two@adgov.test',
      registrationNumber: 'REG-ADGOV-002',
      status: 'UNDER_REVIEW',
      submittedAt: '2024-01-05T10:00:00Z',
    });
    await insertDoctor(client, {
      id: DOCTOR_APPROVED_ONE,
      fullName: 'Dr. Governance Approved',
      email: 'doctor.three@adgov.test',
      registrationNumber: 'REG-ADGOV-003',
      specialization: 'Kayachikitsa',
      experienceYears: 12,
      consultationFee: 900,
      rating: 4.8,
      reviewCount: 42,
      city: 'Bengaluru',
      state: 'Karnataka',
      avatarUrl: 'https://cdn.example.test/approved-one.png',
      status: 'APPROVED',
      submittedAt: '2024-01-07T10:00:00Z',
      approvedAt: '2024-01-08T10:00:00Z',
      adminNotes: 'Internal governance note only',
    });
    await insertDoctor(client, {
      id: DOCTOR_REJECTED_ONE,
      fullName: 'Dr. Governance Rejected',
      email: 'doctor.four@adgov.test',
      registrationNumber: 'REG-ADGOV-004',
      status: 'REJECTED',
      submittedAt: '2024-01-03T08:00:00Z',
      verificationRemarks: 'Documents incomplete',
    });
    await insertDoctor(client, {
      id: DOCTOR_SUSPENDED_ONE,
      fullName: 'Dr. Governance Suspended',
      email: 'doctor.five@adgov.test',
      registrationNumber: 'REG-ADGOV-005',
      status: 'SUSPENDED',
      submittedAt: '2024-01-02T10:00:00Z',
      approvedAt: '2024-01-02T12:00:00Z',
    });
    await insertDoctor(client, {
      id: DOCTOR_INACTIVE_ONE,
      fullName: 'Dr. Governance Inactive',
      email: 'doctor.six@adgov.test',
      registrationNumber: 'REG-ADGOV-006',
      status: 'INACTIVE',
      submittedAt: '2024-01-03T08:00:00Z',
    });

    await insertDocument(client, DOCTOR_PENDING_ONE, {
      label: 'Medical Council Registration Certificate',
      fileName: 'pending-one-council.pdf',
      verified: true,
      uploadedAt: '2024-01-04T10:00:00Z',
    });
    await insertDocument(client, DOCTOR_PENDING_ONE, {
      label: 'Degree Certificate (BAMS/MD)',
      fileName: 'pending-one-degree.pdf',
      verified: false,
      uploadedAt: '2024-01-03T10:00:00Z',
    });
    await insertDocument(client, DOCTOR_PENDING_TWO, {
      label: 'Government ID Proof',
      fileName: 'pending-two-id.pdf',
      verified: false,
      uploadedAt: '2024-01-04T10:00:00Z',
    });
    await insertDocument(client, DOCTOR_APPROVED_ONE, {
      label: 'Medical Council Registration Certificate',
      fileName: 'approved-council.pdf',
      verified: true,
      uploadedAt: '2024-01-06T10:00:00Z',
    });
    await insertDocument(client, DOCTOR_APPROVED_ONE, {
      label: 'Degree Certificate (BAMS/MD)',
      fileName: 'approved-degree.pdf',
      verified: true,
      uploadedAt: '2024-01-05T10:00:00Z',
    });
    await insertDocument(client, DOCTOR_APPROVED_ONE, {
      label: 'Clinic Address Proof',
      fileName: 'approved-clinic.pdf',
      verified: false,
      uploadedAt: '2024-01-04T10:00:00Z',
    });
    await insertDocument(client, DOCTOR_REJECTED_ONE, {
      label: 'Government ID Proof',
      fileName: 'rejected-id.pdf',
      verified: false,
      uploadedAt: '2024-01-02T10:00:00Z',
    });
    await insertDocument(client, DOCTOR_SUSPENDED_ONE, {
      label: 'Government ID Proof',
      fileName: 'suspended-id.pdf',
      verified: true,
      uploadedAt: '2024-01-02T10:00:00Z',
    });

    await insertHistory(client, DOCTOR_PENDING_ONE, 'NOT_SUBMITTED', 'PENDING', {
      reason: 'Submitted for review.',
      createdAt: '2024-01-06T09:00:00Z',
    });
    await insertHistory(client, DOCTOR_APPROVED_ONE, 'NOT_SUBMITTED', 'PENDING', {
      reason: 'Submitted for review.',
      createdAt: '2024-01-07T09:00:00Z',
    });
    await insertHistory(client, DOCTOR_APPROVED_ONE, 'PENDING', 'APPROVED', {
      reason: 'Documents verified.',
      changedByName: 'Admin',
      createdAt: '2024-01-08T09:00:00Z',
    });

    await insertAppointment(client, DOCTOR_APPROVED_ONE, PATIENT_ID, 'COMPLETED', '2024-02-01', '10:00');
    await insertAppointment(client, DOCTOR_APPROVED_ONE, PATIENT_ID, 'CANCELLED', '2024-02-02', '11:00');

    mockServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk.toString();
      });
      req.on('end', () => {
        let payload = null;
        try {
          payload = JSON.parse(raw);
        } catch {
          payload = { raw };
        }
        if (failDownstream) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: { code: 'DOWNSTREAM_FAILURE', message: 'Downstream down.' } }));
          return;
        }
        if (req.url === '/internal/notifications') notifications.push(payload);
        if (req.url === '/internal/analytics/audit-logs') audits.push(payload);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { id: randomUUID() } }));
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;

    service = startService(scopedUrl, mockPort);
    await waitForHealth(service);

    const userToken = signToken(PATIENT_ID, 'USER', [], 'patient@nutrivedha.local');
    const adminToken = signToken(
      ADMIN_ID,
      'ADMIN',
      ['doctors:read', 'providers:read', 'doctors:verify', 'providers:verify'],
      'admin@nutrivedha.local',
    );
    const narrowAdminToken = signToken(ADMIN_ID, 'ADMIN', ['users:read'], 'narrow-admin@nutrivedha.local');

    const listNoAuth = await apiRequest('GET', '/api/v1/admin/doctors');
    assert.equal(listNoAuth.status, 401);
    const listUser = await apiRequest('GET', '/api/v1/admin/doctors', userToken);
    assert.equal(listUser.status, 403);
    const listNarrow = await apiRequest('GET', '/api/v1/admin/doctors', narrowAdminToken);
    assert.equal(listNarrow.status, 403);

    const listResponse = await apiRequest('GET', '/api/v1/admin/doctors?search=adgov.test&limit=100', adminToken);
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
      [DOCTOR_APPROVED_ONE, DOCTOR_PENDING_ONE, DOCTOR_PENDING_TWO, DOCTOR_INACTIVE_ONE, DOCTOR_REJECTED_ONE, DOCTOR_SUSPENDED_ONE],
    );
    for (const item of listBody.data) {
      assert.equal(item.kind, 'DOCTOR');
      assert.ok(!('verification_status' in item));
      assert.ok(!('medicalReports' in item));
      assert.ok(!('medicalReportContents' in item));
      for (const doc of item.documents) {
        assert.equal(typeof doc.verified, 'boolean');
        assert.ok(!('fileUrl' in doc));
        assert.ok(!('content' in doc));
      }
    }

    const pendingItem = listBody.data.find((item) => item.id === DOCTOR_PENDING_ONE);
    assert.equal(pendingItem.fullName, 'Dr. Governance Search Target');
    assert.equal(pendingItem.status, 'PENDING');
    assert.equal(pendingItem.documentsCount, 2);
    assert.equal(pendingItem.documents.length, 2);
    assert.equal(pendingItem.documents.filter((doc) => doc.verified).length, 1);
    assert.equal(pendingItem.statusHistory.length, 1);
    assert.equal(pendingItem.statusHistory[0].previousStatus, 'PENDING');
    assert.equal(pendingItem.statusHistory[0].newStatus, 'PENDING');
    assert.equal(pendingItem.statusHistory[0].changedBy, 'Doctor Portal');
    assert.equal(pendingItem.stats.experienceYears, 7);
    assert.equal(pendingItem.stats.consultationFee, 650);
    assert.equal(pendingItem.stats.rating, 4.25);
    assert.equal(pendingItem.stats.reviewCount, 11);
    assert.equal(pendingItem.stats.documentsCount, 2);
    assert.equal(pendingItem.stats.totalAppointments, 0);
    assert.equal(pendingItem.stats.completedAppointments, 0);
    assert.equal(pendingItem.notes, 'Pending review note');
    assert.equal(pendingItem.approvedAt, undefined);
    assert.equal(pendingItem.appliedAt, '2024-01-06T10:00:00.000Z');

    const pendingTwoItem = listBody.data.find((item) => item.id === DOCTOR_PENDING_TWO);
    assert.equal(pendingTwoItem.status, 'PENDING');

    const approvedItem = listBody.data.find((item) => item.id === DOCTOR_APPROVED_ONE);
    assert.equal(approvedItem.status, 'APPROVED');
    assert.equal(approvedItem.documentsCount, 3);
    assert.equal(approvedItem.stats.totalAppointments, 2);
    assert.equal(approvedItem.stats.completedAppointments, 1);
    assert.equal(approvedItem.stats.documentsCount, 3);
    assert.equal(approvedItem.approvedAt, '2024-01-08T10:00:00.000Z');

    const byName = await apiRequest('GET', `/api/v1/admin/doctors?search=${encodeURIComponent('Search Target')}`, adminToken);
    assert.equal(byName.status, 200);
    assert.equal(byName.body.total, 1);
    assert.equal(byName.body.data[0].id, DOCTOR_PENDING_ONE);

    const byRegistration = await apiRequest('GET', '/api/v1/admin/doctors?search=REG-ADGOV-003', adminToken);
    assert.equal(byRegistration.status, 200);
    assert.equal(byRegistration.body.total, 1);
    assert.equal(byRegistration.body.data[0].id, DOCTOR_APPROVED_ONE);

    const pendingFilter = await apiRequest('GET', '/api/v1/admin/doctors?search=adgov.test&status=pending', adminToken);
    assert.equal(pendingFilter.status, 200);
    assert.equal(pendingFilter.body.total, 2);
    assert.deepEqual(pendingFilter.body.data.map((item) => item.id).sort(), [DOCTOR_PENDING_ONE, DOCTOR_PENDING_TWO].sort());

    const approvedFilter = await apiRequest('GET', '/api/v1/admin/doctors?search=adgov.test&status=APPROVED', adminToken);
    assert.equal(approvedFilter.status, 200);
    assert.equal(approvedFilter.body.total, 1);
    assert.equal(approvedFilter.body.data[0].id, DOCTOR_APPROVED_ONE);

    for (const [status, expectedId] of [
      ['REJECTED', DOCTOR_REJECTED_ONE],
      ['SUSPENDED', DOCTOR_SUSPENDED_ONE],
      ['INACTIVE', DOCTOR_INACTIVE_ONE],
    ]) {
      const filtered = await apiRequest('GET', `/api/v1/admin/doctors?search=adgov.test&status=${status}`, adminToken);
      assert.equal(filtered.status, 200);
      assert.equal(filtered.body.total, 1);
      assert.equal(filtered.body.data[0].id, expectedId);
    }

    const invalidStatusFilter = await apiRequest('GET', '/api/v1/admin/doctors?status=BOGUS', adminToken);
    assert.equal(invalidStatusFilter.status, 400);

    const pageOne = await apiRequest('GET', '/api/v1/admin/doctors?search=adgov.test&page=1&limit=2', adminToken);
    assert.equal(pageOne.status, 200);
    assert.equal(pageOne.body.total, 6);
    assert.equal(pageOne.body.page, 1);
    assert.equal(pageOne.body.pageSize, 2);
    assert.equal(pageOne.body.totalPages, 3);
    assert.deepEqual(pageOne.body.data.map((item) => item.id), [DOCTOR_APPROVED_ONE, DOCTOR_PENDING_ONE]);
    const pageOneRepeat = await apiRequest('GET', '/api/v1/admin/doctors?search=adgov.test&page=1&limit=2', adminToken);
    assert.deepEqual(pageOneRepeat.body.data.map((item) => item.id), pageOne.body.data.map((item) => item.id));
    const pageTwo = await apiRequest('GET', '/api/v1/admin/doctors?search=adgov.test&page=2&limit=2', adminToken);
    assert.deepEqual(pageTwo.body.data.map((item) => item.id), [DOCTOR_PENDING_TWO, DOCTOR_INACTIVE_ONE]);
    const pageThree = await apiRequest('GET', '/api/v1/admin/doctors?search=adgov.test&page=3&limit=2', adminToken);
    assert.deepEqual(pageThree.body.data.map((item) => item.id), [DOCTOR_REJECTED_ONE, DOCTOR_SUSPENDED_ONE]);
    const allPageIds = [
      ...pageOne.body.data.map((item) => item.id),
      ...pageTwo.body.data.map((item) => item.id),
      ...pageThree.body.data.map((item) => item.id),
    ];
    assert.equal(new Set(allPageIds).size, 6);

    const detailNoAuth = await apiRequest('GET', `/api/v1/admin/doctors/${DOCTOR_APPROVED_ONE}`);
    assert.equal(detailNoAuth.status, 401);
    const detailUser = await apiRequest('GET', `/api/v1/admin/doctors/${DOCTOR_APPROVED_ONE}`, userToken);
    assert.equal(detailUser.status, 403);
    const detailNarrow = await apiRequest('GET', `/api/v1/admin/doctors/${DOCTOR_APPROVED_ONE}`, narrowAdminToken);
    assert.equal(detailNarrow.status, 403);
    const detailUnknown = await apiRequest('GET', `/api/v1/admin/doctors/${UNKNOWN_DOCTOR_ID}`, adminToken);
    assert.equal(detailUnknown.status, 404);
    const detailMalformed = await apiRequest('GET', '/api/v1/admin/doctors/not-a-doctor-id', adminToken);
    assert.equal(detailMalformed.status, 404);

    const detailResponse = await apiRequest('GET', `/api/v1/admin/doctors/${DOCTOR_APPROVED_ONE}`, adminToken);
    assert.equal(detailResponse.status, 200, JSON.stringify(detailResponse.body));
    const detail = detailResponse.body;
    assert.equal(detail.success, undefined);
    assert.equal(detail.meta, undefined);
    assert.equal(detail.id, DOCTOR_APPROVED_ONE);
    assert.equal(detail.kind, 'DOCTOR');
    assert.equal(detail.fullName, 'Dr. Governance Approved');
    assert.equal(detail.businessName, 'Governance Ayurveda Hospital');
    assert.equal(detail.email, 'doctor.three@adgov.test');
    assert.equal(detail.mobile, '+919000001234');
    assert.equal(detail.city, 'Bengaluru');
    assert.equal(detail.state, 'Karnataka');
    assert.equal(detail.specialty, 'Kayachikitsa');
    assert.equal(detail.experienceYears, 12);
    assert.equal(detail.rating, 4.8);
    assert.equal(detail.consultationFee, 900);
    assert.equal(detail.status, 'APPROVED');
    assert.equal(detail.avatarUrl, 'https://cdn.example.test/approved-one.png');
    assert.equal(detail.appliedAt, '2024-01-07T10:00:00.000Z');
    assert.equal(detail.approvedAt, '2024-01-08T10:00:00.000Z');
    assert.equal(detail.notes, 'Internal governance note only');
    assert.equal(detail.documentsCount, 3);
    assert.equal(detail.documents.length, 3);
    const approvedDocuments = new Map(detail.documents.map((doc) => [doc.label, doc]));
    assert.equal(approvedDocuments.get('Medical Council Registration Certificate').verified, true);
    assert.equal(approvedDocuments.get('Degree Certificate (BAMS/MD)').verified, true);
    assert.equal(approvedDocuments.get('Clinic Address Proof').verified, false);
    for (const doc of detail.documents) {
      assert.ok(doc.id);
      assert.equal(typeof doc.label, 'string');
      assert.equal(typeof doc.fileName, 'string');
      assert.equal(typeof doc.uploadedAt, 'string');
      assert.equal(typeof doc.verified, 'boolean');
      for (const forbidden of ['content', 'data', 'encryptedData', 'encrypted_data', 'fileData', 'medicalReport']) {
        assert.ok(!(forbidden in doc), `document must not expose ${forbidden}`);
      }
    }
    assert.ok(detail.statusHistory.length >= 2);
    for (const entry of detail.statusHistory) {
      assert.ok(['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE'].includes(entry.previousStatus));
      assert.ok(['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE'].includes(entry.newStatus));
      assert.equal(typeof entry.changedBy, 'string');
      assert.equal(typeof entry.reason, 'string');
      assert.equal(typeof entry.timestamp, 'string');
    }
    assert.equal(detail.stats.experienceYears, 12);
    assert.equal(detail.stats.consultationFee, 900);
    assert.equal(detail.stats.rating, 4.8);
    assert.equal(detail.stats.reviewCount, 42);
    assert.equal(detail.stats.documentsCount, 3);
    assert.equal(detail.stats.totalAppointments, 2);
    assert.equal(detail.stats.completedAppointments, 1);

    const statusNoAuth = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_PENDING_TWO}/status`, null, {
      status: 'APPROVED',
    });
    assert.equal(statusNoAuth.status, 401);
    const statusUser = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_PENDING_TWO}/status`, userToken, {
      status: 'APPROVED',
    });
    assert.equal(statusUser.status, 403);
    const statusNarrow = await apiRequest(
      'PATCH',
      `/api/v1/admin/doctors/${DOCTOR_PENDING_TWO}/status`,
      narrowAdminToken,
      { status: 'APPROVED' },
    );
    assert.equal(statusNarrow.status, 403);
    assert.equal((await doctorRow(client, DOCTOR_PENDING_TWO)).verification_status, 'UNDER_REVIEW');

    const statusUnknown = await apiRequest('PATCH', `/api/v1/admin/doctors/${UNKNOWN_DOCTOR_ID}/status`, adminToken, {
      status: 'APPROVED',
    });
    assert.equal(statusUnknown.status, 404);
    const statusMalformedId = await apiRequest('PATCH', '/api/v1/admin/doctors/not-a-doctor-id/status', adminToken, {
      status: 'APPROVED',
    });
    assert.equal(statusMalformedId.status, 404);

    for (const invalidTarget of ['PENDING', 'INACTIVE', 'HACKED', '']) {
      const invalid = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_PENDING_TWO}/status`, adminToken, {
        status: invalidTarget,
        reason: 'Testing invalid status.',
      });
      assert.equal(invalid.status, 400, `status=${JSON.stringify(invalidTarget)} must be rejected`);
    }
    const missingStatus = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_PENDING_TWO}/status`, adminToken, {
      reason: 'No status provided.',
    });
    assert.equal(missingStatus.status, 400);

    const pendingTwoHistoryBefore = (await historyRows(client, DOCTOR_PENDING_TWO)).length;
    for (const reason of [undefined, '', '   ']) {
      const body = reason === undefined ? { status: 'REJECTED' } : { status: 'REJECTED', reason };
      const missingReason = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_PENDING_TWO}/status`, adminToken, body);
      assert.equal(missingReason.status, 400, `reason=${JSON.stringify(reason)} must be rejected`);
    }
    assert.equal((await doctorRow(client, DOCTOR_PENDING_TWO)).verification_status, 'UNDER_REVIEW');
    assert.equal((await historyRows(client, DOCTOR_PENDING_TWO)).length, pendingTwoHistoryBefore);

    const pendingSuspend = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_PENDING_TWO}/status`, adminToken, {
      status: 'SUSPENDED',
      reason: 'Forbidden transition check.',
    });
    assert.equal(pendingSuspend.status, 409);
    assert.equal((await doctorRow(client, DOCTOR_PENDING_TWO)).verification_status, 'UNDER_REVIEW');
    assert.equal((await historyRows(client, DOCTOR_PENDING_TWO)).length, pendingTwoHistoryBefore);

    notifications.length = 0;
    audits.length = 0;

    const pendingApproveHistoryBefore = (await historyRows(client, DOCTOR_PENDING_ONE)).length;
    const approvePending = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_PENDING_ONE}/status`, adminToken, {
      status: 'approved',
    });
    assert.equal(approvePending.status, 200, JSON.stringify(approvePending.body));
    assert.equal(approvePending.body.success, undefined);
    assert.equal(approvePending.body.meta, undefined);
    assert.equal(approvePending.body.id, DOCTOR_PENDING_ONE);
    assert.equal(approvePending.body.status, 'APPROVED');
    assert.ok(approvePending.body.approvedAt);
    const pendingApprovedRow = await doctorRow(client, DOCTOR_PENDING_ONE);
    assert.equal(pendingApprovedRow.verification_status, 'APPROVED');
    assert.ok(pendingApprovedRow.approved_at);
    assert.ok(pendingApprovedRow.reviewed_at);
    assert.equal(pendingApprovedRow.reviewed_by, ADMIN_ID);
    const pendingApproveHistory = await historyRows(client, DOCTOR_PENDING_ONE);
    assert.equal(pendingApproveHistory.length, pendingApproveHistoryBefore + 1);
    const pendingApproveEvent = pendingApproveHistory[pendingApproveHistory.length - 1];
    assert.equal(pendingApproveEvent.previous_status, 'PENDING');
    assert.equal(pendingApproveEvent.new_status, 'APPROVED');
    assert.equal(pendingApproveEvent.changed_by, ADMIN_ID);
    assert.equal(pendingApproveEvent.changed_by_name, 'Admin');
    const pendingApproveNotification = await waitFor(() =>
      notifications.find((item) => item.recipientId === DOCTOR_PENDING_ONE && item.type === 'VERIFICATION_UPDATE'),
    );
    assert.ok(pendingApproveNotification, 'approval notification must be emitted');
    assert.equal(pendingApproveNotification.recipientType, 'DOCTOR');
    assert.equal(pendingApproveNotification.title, 'Profile approved');
    const pendingApproveAudit = await waitFor(() =>
      audits.find((item) => item.action === 'ADMIN_DOCTOR_APPROVED' && item.targetId === DOCTOR_PENDING_ONE),
    );
    assert.ok(pendingApproveAudit, 'approval audit must be emitted');
    assert.equal(pendingApproveAudit.actorId, ADMIN_ID);
    assert.equal(pendingApproveAudit.actorRole, 'ADMIN');
    assert.equal(pendingApproveAudit.metadata.previousStatus, 'PENDING');
    assert.equal(pendingApproveAudit.metadata.newStatus, 'APPROVED');

    const approveRejected = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_REJECTED_ONE}/status`, adminToken, {
      status: 'APPROVED',
    });
    assert.equal(approveRejected.status, 200, JSON.stringify(approveRejected.body));
    assert.equal(approveRejected.body.status, 'APPROVED');
    assert.ok(approveRejected.body.approvedAt);
    const approvedFromRejectedRow = await doctorRow(client, DOCTOR_REJECTED_ONE);
    assert.equal(approvedFromRejectedRow.verification_status, 'APPROVED');
    assert.ok(approvedFromRejectedRow.approved_at);
    const rejectedApproveHistory = await historyRows(client, DOCTOR_REJECTED_ONE);
    assert.equal(rejectedApproveHistory[rejectedApproveHistory.length - 1].previous_status, 'REJECTED');
    assert.equal(rejectedApproveHistory[rejectedApproveHistory.length - 1].new_status, 'APPROVED');

    const approveInactive = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_INACTIVE_ONE}/status`, adminToken, {
      status: 'APPROVED',
    });
    assert.equal(approveInactive.status, 200, JSON.stringify(approveInactive.body));
    assert.equal(approveInactive.body.status, 'APPROVED');
    assert.ok(approveInactive.body.approvedAt);
    const approvedFromInactiveRow = await doctorRow(client, DOCTOR_INACTIVE_ONE);
    assert.equal(approvedFromInactiveRow.verification_status, 'APPROVED');
    assert.ok(approvedFromInactiveRow.approved_at);
    const inactiveApproveHistory = await historyRows(client, DOCTOR_INACTIVE_ONE);
    assert.equal(inactiveApproveHistory[inactiveApproveHistory.length - 1].previous_status, 'INACTIVE');
    assert.equal(inactiveApproveHistory[inactiveApproveHistory.length - 1].new_status, 'APPROVED');

    const rejectPending = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_PENDING_TWO}/status`, adminToken, {
      status: 'REJECTED',
      reason: 'Degree unclear',
    });
    assert.equal(rejectPending.status, 200, JSON.stringify(rejectPending.body));
    assert.equal(rejectPending.body.status, 'REJECTED');
    const rejectedPendingRow = await doctorRow(client, DOCTOR_PENDING_TWO);
    assert.equal(rejectedPendingRow.verification_status, 'REJECTED');
    assert.equal(rejectedPendingRow.verification_remarks, 'Degree unclear');
    assert.equal(rejectedPendingRow.approved_at, null);
    const pendingRejectHistory = await historyRows(client, DOCTOR_PENDING_TWO);
    const pendingRejectEvent = pendingRejectHistory[pendingRejectHistory.length - 1];
    assert.equal(pendingRejectEvent.previous_status, 'UNDER_REVIEW');
    assert.equal(pendingRejectEvent.new_status, 'REJECTED');
    assert.equal(pendingRejectEvent.reason, 'Degree unclear');
    const rejectNotification = await waitFor(() =>
      notifications.find((item) => item.recipientId === DOCTOR_PENDING_TWO && item.title === 'Verification rejected'),
    );
    assert.ok(rejectNotification, 'rejection notification must be emitted');
    assert.equal(rejectNotification.message, 'Degree unclear');

    const suspendApproved = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_APPROVED_ONE}/status`, adminToken, {
      status: 'SUSPENDED',
      reason: 'Safety review',
    });
    assert.equal(suspendApproved.status, 200, JSON.stringify(suspendApproved.body));
    assert.equal(suspendApproved.body.status, 'SUSPENDED');
    const suspendedApprovedRow = await doctorRow(client, DOCTOR_APPROVED_ONE);
    assert.equal(suspendedApprovedRow.verification_status, 'SUSPENDED');
    assert.equal(suspendedApprovedRow.verification_remarks, 'Safety review');
    assert.ok(suspendedApprovedRow.approved_at);
    assert.equal(suspendedApprovedRow.is_available, false);
    const suspendHistory = await historyRows(client, DOCTOR_APPROVED_ONE);
    const suspendEvent = suspendHistory[suspendHistory.length - 1];
    assert.equal(suspendEvent.previous_status, 'APPROVED');
    assert.equal(suspendEvent.new_status, 'SUSPENDED');
    assert.equal(suspendEvent.reason, 'Safety review');
    const suspendNotification = await waitFor(() =>
      notifications.find((item) => item.recipientId === DOCTOR_APPROVED_ONE && item.title === 'Profile suspended'),
    );
    assert.ok(suspendNotification, 'suspension notification must be emitted');
    const suspendAudit = await waitFor(() =>
      audits.find((item) => item.action === 'ADMIN_DOCTOR_SUSPENDED' && item.targetId === DOCTOR_APPROVED_ONE),
    );
    assert.ok(suspendAudit, 'suspension audit must be emitted');
    assert.equal(suspendAudit.metadata.reason, 'Safety review');

    const approveSuspended = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_SUSPENDED_ONE}/status`, adminToken, {
      status: 'APPROVED',
    });
    assert.equal(approveSuspended.status, 200, JSON.stringify(approveSuspended.body));
    assert.equal(approveSuspended.body.status, 'APPROVED');
    const approvedFromSuspendedRow = await doctorRow(client, DOCTOR_SUSPENDED_ONE);
    assert.equal(approvedFromSuspendedRow.verification_status, 'APPROVED');
    assert.ok(approvedFromSuspendedRow.approved_at);
    const suspendedApproveHistory = await historyRows(client, DOCTOR_SUSPENDED_ONE);
    assert.equal(suspendedApproveHistory[suspendedApproveHistory.length - 1].previous_status, 'SUSPENDED');
    assert.equal(suspendedApproveHistory[suspendedApproveHistory.length - 1].new_status, 'APPROVED');

    const reinstateApproved = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_APPROVED_ONE}/status`, adminToken, {
      status: 'APPROVED',
    });
    assert.equal(reinstateApproved.status, 200, JSON.stringify(reinstateApproved.body));
    assert.equal(reinstateApproved.body.status, 'APPROVED');
    const reinstateRow = await doctorRow(client, DOCTOR_APPROVED_ONE);
    assert.equal(reinstateRow.verification_status, 'APPROVED');
    const reinstateHistory = await historyRows(client, DOCTOR_APPROVED_ONE);
    assert.equal(reinstateHistory.length, suspendHistory.length + 1);
    assert.equal(reinstateHistory[reinstateHistory.length - 1].previous_status, 'SUSPENDED');
    assert.equal(reinstateHistory[reinstateHistory.length - 1].new_status, 'APPROVED');

    const rejectApproved = await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_APPROVED_ONE}/status`, adminToken, {
      status: 'REJECTED',
      reason: 'Audit issue',
    });
    assert.equal(rejectApproved.status, 200, JSON.stringify(rejectApproved.body));
    assert.equal(rejectApproved.body.status, 'REJECTED');
    const rejectedApprovedRow = await doctorRow(client, DOCTOR_APPROVED_ONE);
    assert.equal(rejectedApprovedRow.verification_status, 'REJECTED');
    assert.equal(rejectedApprovedRow.verification_remarks, 'Audit issue');
    assert.ok(rejectedApprovedRow.approved_at);
    assert.equal(rejectedApprovedRow.is_available, false);
    const rejectApprovedHistory = await historyRows(client, DOCTOR_APPROVED_ONE);
    assert.equal(rejectApprovedHistory[rejectApprovedHistory.length - 1].previous_status, 'APPROVED');
    assert.equal(rejectApprovedHistory[rejectApprovedHistory.length - 1].new_status, 'REJECTED');

    const forbiddenFixtures = {
      pending: await insertDoctor(client, { email: 'transition.pending@adgov-transition.test', status: 'PENDING' }),
      approved: await insertDoctor(client, { email: 'transition.approved@adgov-transition.test', status: 'APPROVED' }),
      rejected: await insertDoctor(client, { email: 'transition.rejected@adgov-transition.test', status: 'REJECTED' }),
      suspended: await insertDoctor(client, { email: 'transition.suspended@adgov-transition.test', status: 'SUSPENDED' }),
      inactive: await insertDoctor(client, { email: 'transition.inactive@adgov-transition.test', status: 'INACTIVE' }),
    };

    const forbiddenCases = [
      [forbiddenFixtures.pending, 'PENDING', 'SUSPENDED', 'Suspension not allowed from pending.'],
      [forbiddenFixtures.approved, 'APPROVED', 'APPROVED', undefined],
      [forbiddenFixtures.rejected, 'REJECTED', 'REJECTED', 'Rejecting a rejected profile.'],
      [forbiddenFixtures.rejected, 'REJECTED', 'SUSPENDED', 'Suspension not allowed from rejected.'],
      [forbiddenFixtures.suspended, 'SUSPENDED', 'REJECTED', 'Rejection not allowed from suspended.'],
      [forbiddenFixtures.suspended, 'SUSPENDED', 'SUSPENDED', 'Suspending a suspended profile.'],
      [forbiddenFixtures.inactive, 'INACTIVE', 'REJECTED', 'Rejection not allowed from inactive.'],
      [forbiddenFixtures.inactive, 'INACTIVE', 'SUSPENDED', 'Suspension not allowed from inactive.'],
    ];
    for (const [fixture, expectedFrom, targetStatus, reason] of forbiddenCases) {
      const beforeHistory = await historyRows(client, fixture.id);
      const body = reason === undefined ? { status: targetStatus } : { status: targetStatus, reason };
      const blocked = await apiRequest('PATCH', `/api/v1/admin/doctors/${fixture.id}/status`, adminToken, body);
      assert.equal(blocked.status, 409, `${expectedFrom} -> ${targetStatus} must be rejected: ${JSON.stringify(blocked.body)}`);
      const afterRow = await doctorRow(client, fixture.id);
      assert.equal(afterRow.verification_status, expectedFrom);
      assert.equal((await historyRows(client, fixture.id)).length, beforeHistory.length);
    }

    const downstreamFailureDoctor = await insertDoctor(client, {
      email: 'failure@adgov-transition.test',
      status: 'PENDING',
    });
    failDownstream = true;
    const failureTransition = await apiRequest(
      'PATCH',
      `/api/v1/admin/doctors/${downstreamFailureDoctor.id}/status`,
      adminToken,
      { status: 'APPROVED' },
    );
    assert.equal(failureTransition.status, 200, JSON.stringify(failureTransition.body));
    assert.equal(failureTransition.body.status, 'APPROVED');
    const failureRow = await doctorRow(client, downstreamFailureDoctor.id);
    assert.equal(failureRow.verification_status, 'APPROVED');
    assert.ok(failureRow.approved_at);
    const failureHistory = await historyRows(client, downstreamFailureDoctor.id);
    assert.equal(failureHistory.length, 1);
    assert.equal(failureHistory[0].previous_status, 'PENDING');
    assert.equal(failureHistory[0].new_status, 'APPROVED');
    await new Promise((resolve) => setTimeout(resolve, 300));
    failDownstream = false;
  } finally {
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    await stopService(service);
    await client.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
