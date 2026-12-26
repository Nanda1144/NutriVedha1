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
const PORT = 32535;
const ADMIN_ID = '33333333-3333-3333-3333-333333333301';
const PATIENT_ONE = '44444444-4444-4444-4444-444444444401';
const PATIENT_TWO = '44444444-4444-4444-4444-444444444402';
const PATIENT_THREE = '44444444-4444-4444-4444-444444444403';
const UNKNOWN_ID = '99999999-9999-4999-8999-999999999998';
const DOCTOR_ONE = '20000000-0000-4000-8000-000000000001';
const DOCTOR_TWO = '20000000-0000-4000-8000-000000000002';
const DOCTOR_PUBLIC = '20000000-0000-4000-8000-000000000003';
const DOC_ONE = '30000000-0000-4000-8000-000000000001';
const DOC_TWO = '30000000-0000-4000-8000-000000000002';
const DOC_OTHER = '30000000-0000-4000-8000-000000000003';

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
  await client.query(
    `INSERT INTO doctor_profiles
      (id, full_name, email, mobile, specialization, qualifications, registration_number,
       experience_years, hospital, clinic_address, city, state, bio, consultation_fee, rating, review_count,
       verification_status, admin_notes, is_available, submitted_at, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
    [
      id,
      overrides.fullName ?? 'Dr. Operations Fixture',
      overrides.email ?? `doctor.${id}@adops.test`,
      overrides.mobile ?? '+919000001234',
      overrides.specialization ?? 'Panchakarma',
      overrides.qualifications ?? 'BAMS',
      overrides.registrationNumber ?? `REG-${id}`,
      overrides.experienceYears ?? 8,
      overrides.hospital ?? 'Operations Ayurveda Hospital',
      overrides.clinicAddress ?? '14 Operations Road',
      overrides.city ?? 'Pune',
      overrides.state ?? 'Maharashtra',
      overrides.bio ?? 'Operations fixture profile.',
      overrides.consultationFee ?? 700,
      overrides.rating ?? 4.6,
      overrides.reviewCount ?? 9,
      overrides.status ?? 'PENDING',
      overrides.adminNotes ?? null,
      overrides.isAvailable ?? (overrides.status ?? 'PENDING') === 'APPROVED',
      overrides.submittedAt ?? '2024-03-01T10:00:00Z',
      overrides.createdAt ?? '2024-03-01T10:00:00Z',
      overrides.updatedAt ?? '2024-03-01T10:00:00Z',
    ],
  );
  return id;
}

async function insertDocument(client, id, doctorId, overrides = {}) {
  await client.query(
    `INSERT INTO doctor_documents
      (id, doctor_id, label, file_name, file_url, file_type, status, verified, verified_at, verified_by, remarks, uploaded_at)
     VALUES ($1,$2,$3,$4,$5,'application/pdf',$6,$7,$8,$9,$10,$11)`,
    [
      id,
      doctorId,
      overrides.label ?? 'Medical Council Registration Certificate',
      overrides.fileName ?? `${id}.pdf`,
      `https://files.example.test/${id}.pdf`,
      overrides.verified ? 'Approved' : 'Submitted',
      Boolean(overrides.verified),
      overrides.verifiedAt ?? (overrides.verified ? '2024-03-02T10:00:00Z' : null),
      overrides.verifiedBy ?? null,
      overrides.remarks ?? null,
      overrides.uploadedAt ?? '2024-03-02T09:00:00Z',
    ],
  );
}

async function insertAppointment(client, overrides) {
  const id = overrides.id ?? randomUUID();
  await client.query(
    `INSERT INTO appointments
      (id, reference, user_id, doctor_id, appointment_date, time_slot, appointment_time, mode,
       consultation_type, status, reason, fee, notes, meeting_link, cancellation_reason, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      id,
      overrides.reference ?? `APT-OPS-${id.slice(0, 8)}`,
      overrides.userId ?? PATIENT_ONE,
      overrides.doctorId ?? DOCTOR_ONE,
      overrides.date ?? '2024-04-01',
      overrides.timeSlot ?? '09:00',
      overrides.appointmentTime ?? '2024-04-01T09:00:00Z',
      overrides.mode ?? 'Video',
      overrides.status ?? 'PENDING',
      overrides.reason ?? 'Routine consultation',
      overrides.fee ?? 700,
      overrides.privateNotes ?? 'Doctor private clinical note must stay hidden',
      overrides.meetingLink ?? 'https://meet.example.test/private-room',
      overrides.cancellationReason ?? null,
      overrides.createdAt ?? '2024-03-20T10:00:00Z',
      overrides.updatedAt ?? '2024-03-20T10:00:00Z',
    ],
  );
  return id;
}

test('AD4/AD5/AD6 admin document verification, notes, and appointment oversight', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `telemedicine_adops_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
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
      id: DOCTOR_ONE,
      fullName: 'Dr. Operations One',
      email: 'doctor.one@adops.test',
      registrationNumber: 'REG-ADOPS-001',
      status: 'PENDING',
    });
    await insertDoctor(client, {
      id: DOCTOR_TWO,
      fullName: 'Dr. Operations Two',
      email: 'doctor.two@adops.test',
      registrationNumber: 'REG-ADOPS-002',
      status: 'PENDING',
    });
    await insertDoctor(client, {
      id: DOCTOR_PUBLIC,
      fullName: 'Dr. Public Directory',
      email: 'doctor.public@adops.test',
      registrationNumber: 'REG-ADOPS-003',
      status: 'APPROVED',
      adminNotes: 'Private admin note must not leak publicly',
    });
    await insertDocument(client, DOC_ONE, DOCTOR_ONE, { verified: false });
    await insertDocument(client, DOC_TWO, DOCTOR_ONE, {
      label: 'Degree Certificate',
      verified: true,
      verifiedAt: '2024-03-02T10:00:00Z',
      remarks: 'Existing verified remark',
    });
    await insertDocument(client, DOC_OTHER, DOCTOR_TWO, { verified: false });

    const appointmentPending = await insertAppointment(client, {
      id: '40000000-0000-4000-8000-000000000001',
      reference: 'APT-OPS-ALPHA',
      userId: PATIENT_ONE,
      doctorId: DOCTOR_ONE,
      date: '2024-04-05',
      timeSlot: '10:00',
      appointmentTime: '2024-04-05T10:00:00Z',
      mode: 'Video',
      status: 'PENDING',
      reason: 'Alpha symptoms note',
      fee: 700,
      createdAt: '2024-03-21T10:00:00Z',
    });
    const appointmentReschedule = await insertAppointment(client, {
      id: '40000000-0000-4000-8000-000000000002',
      reference: 'APT-OPS-BETA',
      userId: PATIENT_TWO,
      doctorId: DOCTOR_ONE,
      date: '2024-04-06',
      timeSlot: '11:00',
      appointmentTime: '2024-04-06T11:00:00Z',
      mode: 'In-Clinic',
      status: 'RESCHEDULE_REQUESTED',
      reason: 'Beta symptoms note',
      fee: 800,
      createdAt: '2024-03-22T10:00:00Z',
    });
    const appointmentConfirmed = await insertAppointment(client, {
      id: '40000000-0000-4000-8000-000000000003',
      reference: 'APT-OPS-GAMMA',
      userId: PATIENT_THREE,
      doctorId: DOCTOR_TWO,
      date: '2024-04-07',
      timeSlot: '12:00',
      appointmentTime: '2024-04-07T12:00:00Z',
      mode: 'Chat',
      status: 'CONFIRMED',
      reason: 'Gamma symptoms note',
      fee: 900,
      createdAt: '2024-03-23T10:00:00Z',
    });
    const appointmentCompleted = await insertAppointment(client, {
      id: '40000000-0000-4000-8000-000000000004',
      reference: 'APT-OPS-DELTA',
      userId: PATIENT_ONE,
      doctorId: DOCTOR_TWO,
      date: '2024-04-04',
      timeSlot: '09:30',
      appointmentTime: '2024-04-04T09:30:00Z',
      mode: 'In-Clinic',
      status: 'COMPLETED',
      reason: 'Delta symptoms note',
      fee: 500,
      createdAt: '2024-03-24T10:00:00Z',
    });
    const appointmentCancelled = await insertAppointment(client, {
      id: '40000000-0000-4000-8000-000000000005',
      reference: 'APT-OPS-EPSILON',
      userId: PATIENT_TWO,
      doctorId: DOCTOR_ONE,
      date: '2024-04-03',
      timeSlot: '14:00',
      appointmentTime: '2024-04-03T14:00:00Z',
      mode: 'Video',
      status: 'CANCELLED',
      reason: 'Epsilon symptoms note',
      fee: 650,
      cancellationReason: 'Patient requested cancellation',
      createdAt: '2024-03-25T10:00:00Z',
    });
    void appointmentCancelled;
    void appointmentCompleted;
    void appointmentConfirmed;
    void appointmentReschedule;
    void appointmentPending;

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

    const userToken = signToken(PATIENT_ONE, 'USER', [], 'patient@nutrivedha.local');
    const adminToken = signToken(
      ADMIN_ID,
      'ADMIN',
      ['doctors:read', 'providers:read', 'doctors:verify', 'providers:verify', 'appointments:read', 'appointments:manage'],
      'admin@nutrivedha.local',
    );
    const narrowAdminToken = signToken(ADMIN_ID, 'ADMIN', ['users:read'], 'narrow-admin@nutrivedha.local');

    // AD4: document verification
    const documentUrl = `/api/v1/admin/doctors/${DOCTOR_ONE}/documents/${DOC_ONE}/verify`;
    assert.equal((await apiRequest('PATCH', documentUrl)).status, 401);
    assert.equal((await apiRequest('PATCH', documentUrl, userToken)).status, 403);
    assert.equal((await apiRequest('PATCH', documentUrl, narrowAdminToken)).status, 403);
    assert.equal((await apiRequest('PATCH', `/api/v1/admin/doctors/${UNKNOWN_ID}/documents/${DOC_ONE}/verify`, adminToken)).status, 404);
    assert.equal((await apiRequest('PATCH', `/api/v1/admin/doctors/not-a-doctor/documents/${DOC_ONE}/verify`, adminToken)).status, 404);
    assert.equal((await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_ONE}/documents/not-a-document/verify`, adminToken)).status, 404);
    assert.equal(
      (await apiRequest('PATCH', `/api/v1/admin/doctors/${DOCTOR_TWO}/documents/${DOC_ONE}/verify`, adminToken, { verified: true })).status,
      404,
      'document belonging to another doctor must not be moderated',
    );
    assert.equal(
      (await apiRequest('PATCH', documentUrl, adminToken, { verified: 'yes' })).status,
      400,
      'verified must be a boolean when provided',
    );

    audits.length = 0;
    const verifyResponse = await apiRequest('PATCH', documentUrl, adminToken, {
      verified: true,
      remarks: '  Clear council certificate  ',
    });
    assert.equal(verifyResponse.status, 200, JSON.stringify(verifyResponse.body));
    assert.equal(verifyResponse.body.success, undefined);
    assert.equal(verifyResponse.body.id, DOC_ONE);
    assert.equal(verifyResponse.body.verified, true);
    assert.equal(verifyResponse.body.status, 'Approved');
    assert.equal(verifyResponse.body.remarks, 'Clear council certificate');
    assert.equal(verifyResponse.body.verifiedBy, ADMIN_ID);
    assert.ok(verifyResponse.body.verifiedAt);
    let documentRow = (
      await client.query(
        `SELECT verified, status, verified_by, verified_at, remarks FROM doctor_documents WHERE id = $1`,
        [DOC_ONE],
      )
    ).rows[0];
    assert.equal(documentRow.verified, true);
    assert.equal(documentRow.status, 'Approved');
    assert.equal(documentRow.verified_by, ADMIN_ID);
    assert.ok(documentRow.verified_at);
    assert.equal(documentRow.remarks, 'Clear council certificate');
    const verifyAudit = await waitFor(() =>
      audits.find((item) => item.action === 'DOCTOR_DOCUMENT_VERIFIED' && item.targetId === DOC_ONE),
    );
    assert.ok(verifyAudit, 'document verification audit must be emitted');
    assert.equal(verifyAudit.actorId, ADMIN_ID);
    assert.equal(verifyAudit.metadata.doctorId, DOCTOR_ONE);
    assert.equal(verifyAudit.metadata.verified, true);

    const unverifyResponse = await apiRequest('PATCH', documentUrl, adminToken, { verified: false });
    assert.equal(unverifyResponse.status, 200, JSON.stringify(unverifyResponse.body));
    assert.equal(unverifyResponse.body.verified, false);
    assert.equal(unverifyResponse.body.status, 'Submitted');
    assert.equal(unverifyResponse.body.verifiedAt, undefined);
    assert.equal(unverifyResponse.body.verifiedBy, undefined);
    documentRow = (
      await client.query(
        `SELECT verified, status, verified_by, verified_at, remarks FROM doctor_documents WHERE id = $1`,
        [DOC_ONE],
      )
    ).rows[0];
    assert.equal(documentRow.verified, false);
    assert.equal(documentRow.status, 'Submitted');
    assert.equal(documentRow.verified_by, null);
    assert.equal(documentRow.verified_at, null);

    const toggleVerifyResponse = await apiRequest('PATCH', documentUrl, adminToken);
    assert.equal(toggleVerifyResponse.status, 200, JSON.stringify(toggleVerifyResponse.body));
    assert.equal(toggleVerifyResponse.body.verified, true, 'empty body must toggle verification');
    assert.equal(toggleVerifyResponse.body.verifiedBy, ADMIN_ID);
    const toggleUnverifyResponse = await apiRequest('PATCH', documentUrl, adminToken);
    assert.equal(toggleUnverifyResponse.status, 200, JSON.stringify(toggleUnverifyResponse.body));
    assert.equal(toggleUnverifyResponse.body.verified, false, 'empty body must toggle back off');
    const unverifyAudit = await waitFor(() =>
      audits.find((item) => item.action === 'DOCTOR_DOCUMENT_UNVERIFIED' && item.targetId === DOC_ONE),
    );
    assert.ok(unverifyAudit, 'document unverification audit must be emitted');

    // AD5: internal notes
    const notesUrl = `/api/v1/admin/doctors/${DOCTOR_ONE}/notes`;
    assert.equal((await apiRequest('PATCH', notesUrl, null, { notes: 'No auth' })).status, 401);
    assert.equal((await apiRequest('PATCH', notesUrl, userToken, { notes: 'User forbidden' })).status, 403);
    assert.equal((await apiRequest('PATCH', notesUrl, narrowAdminToken, { notes: 'Narrow forbidden' })).status, 403);
    assert.equal((await apiRequest('PATCH', `/api/v1/admin/doctors/${UNKNOWN_ID}/notes`, adminToken, { notes: 'Missing' })).status, 404);
    assert.equal((await apiRequest('PATCH', '/api/v1/admin/doctors/not-a-doctor/notes', adminToken, { notes: 'Bad id' })).status, 404);
    for (const invalidBody of [{}, { notes: '' }, { notes: '   ' }, { note: '' }, { notes: 'x'.repeat(10001) }]) {
      const invalidNotes = await apiRequest('PATCH', notesUrl, adminToken, invalidBody);
      assert.equal(invalidNotes.status, 400, `notes body ${JSON.stringify(invalidBody).slice(0, 80)} must be rejected`);
    }
    const untouchedDoctor = (await client.query(`SELECT admin_notes, admin_notes_updated_by FROM doctor_profiles WHERE id = $1`, [DOCTOR_ONE])).rows[0];
    assert.equal(untouchedDoctor.admin_notes, null);
    assert.equal(untouchedDoctor.admin_notes_updated_by, null);

    audits.length = 0;
    const notesResponse = await apiRequest('PATCH', notesUrl, adminToken, { notes: '  Priority review requested  ' });
    assert.equal(notesResponse.status, 200, JSON.stringify(notesResponse.body));
    assert.equal(notesResponse.body.success, undefined);
    assert.equal(notesResponse.body.id, DOCTOR_ONE);
    assert.equal(notesResponse.body.notes, 'Priority review requested');
    assert.equal(notesResponse.body.updatedBy, ADMIN_ID);
    assert.ok(notesResponse.body.updatedAt);
    const savedDoctor = (
      await client.query(
        `SELECT admin_notes, admin_notes_updated_by, admin_notes_updated_at FROM doctor_profiles WHERE id = $1`,
        [DOCTOR_ONE],
      )
    ).rows[0];
    assert.equal(savedDoctor.admin_notes, 'Priority review requested');
    assert.equal(savedDoctor.admin_notes_updated_by, ADMIN_ID);
    assert.ok(savedDoctor.admin_notes_updated_at);
    const notesAudit = await waitFor(() =>
      audits.find((item) => item.action === 'DOCTOR_ADMIN_NOTES_UPDATED' && item.targetId === DOCTOR_ONE),
    );
    assert.ok(notesAudit, 'notes audit must be emitted');
    assert.equal(notesAudit.actorId, ADMIN_ID);
    assert.equal(notesAudit.metadata.updatedBy, ADMIN_ID);

    const noteAliasResponse = await apiRequest('PATCH', notesUrl, adminToken, { note: 'Updated via note alias' });
    assert.equal(noteAliasResponse.status, 200, JSON.stringify(noteAliasResponse.body));
    assert.equal(noteAliasResponse.body.notes, 'Updated via note alias');
    assert.equal(noteAliasResponse.body.updatedBy, ADMIN_ID);
    const detailAfterNotes = await apiRequest('GET', `/api/v1/admin/doctors/${DOCTOR_ONE}`, adminToken);
    assert.equal(detailAfterNotes.status, 200, JSON.stringify(detailAfterNotes.body));
    assert.equal(detailAfterNotes.body.notes, 'Updated via note alias');
    assert.equal(detailAfterNotes.body.notesUpdatedBy, ADMIN_ID);
    assert.ok(detailAfterNotes.body.notesUpdatedAt);

    const publicDoctor = await apiRequest('GET', `/api/v1/telemedicine/doctors/${DOCTOR_PUBLIC}`);
    assert.equal(publicDoctor.status, 200, JSON.stringify(publicDoctor.body));
    const publicPayload = publicDoctor.body?.data ?? publicDoctor.body;
    for (const forbidden of ['admin_notes', 'notes', 'adminNotes', 'notesUpdatedBy']) {
      assert.ok(!(forbidden in publicPayload), `public doctor response must not expose ${forbidden}`);
    }

    // AD6: appointment oversight
    const apptListUrl = '/api/v1/admin/appointments';
    assert.equal((await apiRequest('GET', apptListUrl)).status, 401);
    assert.equal((await apiRequest('GET', apptListUrl, userToken)).status, 403);
    assert.equal((await apiRequest('GET', apptListUrl, narrowAdminToken)).status, 403);
    const detailUrl = '/api/v1/admin/appointments/40000000-0000-4000-8000-000000000003';
    assert.equal((await apiRequest('GET', detailUrl)).status, 401);
    assert.equal((await apiRequest('GET', detailUrl, userToken)).status, 403);
    assert.equal((await apiRequest('GET', detailUrl, narrowAdminToken)).status, 403);
    assert.equal((await apiRequest('GET', `/api/v1/admin/appointments/${UNKNOWN_ID}`, adminToken)).status, 404);
    assert.equal((await apiRequest('GET', '/api/v1/admin/appointments/not-a-uuid', adminToken)).status, 404);

    const listResponse = await apiRequest('GET', `${apptListUrl}?limit=100`, adminToken);
    assert.equal(listResponse.status, 200, JSON.stringify(listResponse.body));
    const listBody = listResponse.body;
    assert.equal(listBody.success, undefined);
    assert.equal(listBody.meta, undefined);
    assert.ok(Array.isArray(listBody.data));
    assert.equal(listBody.total, 5);
    assert.equal(listBody.page, 1);
    assert.equal(listBody.pageSize, 100);
    assert.equal(listBody.totalPages, 1);
    assert.deepEqual(
      listBody.data.map((item) => item.reference),
      ['APT-OPS-GAMMA', 'APT-OPS-BETA', 'APT-OPS-ALPHA', 'APT-OPS-DELTA', 'APT-OPS-EPSILON'],
    );
    for (const item of listBody.data) {
      assert.equal(typeof item.id, 'string');
      assert.equal(typeof item.reference, 'string');
      assert.equal(typeof item.patientName, 'string');
      assert.equal(typeof item.patientEmail, 'string');
      assert.equal(typeof item.patientMobile, 'string');
      assert.equal(typeof item.providerName, 'string');
      assert.equal(typeof item.providerSpecialty, 'string');
      assert.ok(['VIDEO', 'CLINIC', 'CHAT'].includes(item.mode));
      assert.equal(typeof item.scheduledAt, 'string');
      assert.equal(typeof item.durationMinutes, 'number');
      assert.equal(typeof item.fee, 'number');
      assert.equal(typeof item.status, 'string');
      assert.equal(typeof item.symptomsNote, 'string');
      assert.equal(typeof item.createdAt, 'string');
      for (const forbidden of [
        'medicalReport',
        'medicalReports',
        'medicalReportContents',
        'notes',
        'meetingLink',
        'meetingUrl',
        'privateNotes',
      ]) {
        assert.ok(!(forbidden in item), `admin appointment must not expose ${forbidden}`);
      }
    }

    const gamma = listBody.data.find((item) => item.reference === 'APT-OPS-GAMMA');
    assert.equal(gamma.patientName, 'Sneha Reddy');
    assert.equal(gamma.patientEmail, 'patient3@nutrivedha.local');
    assert.equal(gamma.patientMobile, '+919000000003');
    assert.equal(gamma.providerName, 'Dr. Operations Two');
    assert.equal(gamma.providerSpecialty, 'Panchakarma');
    assert.equal(gamma.mode, 'CHAT');
    assert.equal(gamma.scheduledAt, '2024-04-07T12:00:00.000Z');
    assert.equal(gamma.status, 'CONFIRMED');
    assert.equal(gamma.fee, 900);
    assert.equal(gamma.symptomsNote, 'Gamma symptoms note');

    const byReference = await apiRequest('GET', `${apptListUrl}?search=APT-OPS-BETA`, adminToken);
    assert.equal(byReference.status, 200);
    assert.deepEqual(byReference.body.data.map((item) => item.id), ['40000000-0000-4000-8000-000000000002']);
    const byPatient = await apiRequest('GET', `${apptListUrl}?search=${encodeURIComponent('Aarav Patel')}`, adminToken);
    assert.equal(byPatient.status, 200);
    assert.deepEqual(byPatient.body.data.map((item) => item.reference), ['APT-OPS-BETA', 'APT-OPS-EPSILON']);
    const byPatientEmail = await apiRequest('GET', `${apptListUrl}?search=${encodeURIComponent('user@nutrivedha.local')}`, adminToken);
    assert.equal(byPatientEmail.status, 200);
    assert.equal(byPatientEmail.body.total, 2);
    const byDoctor = await apiRequest('GET', `${apptListUrl}?search=${encodeURIComponent('Operations Two')}`, adminToken);
    assert.equal(byDoctor.status, 200);
    assert.deepEqual(byDoctor.body.data.map((item) => item.reference), ['APT-OPS-GAMMA', 'APT-OPS-DELTA']);

    const pendingFilter = await apiRequest('GET', `${apptListUrl}?status=pending`, adminToken);
    assert.equal(pendingFilter.status, 200);
    assert.deepEqual(pendingFilter.body.data.map((item) => item.reference), ['APT-OPS-BETA', 'APT-OPS-ALPHA']);
    assert.equal(pendingFilter.body.total, 2);
    const confirmedFilter = await apiRequest('GET', `${apptListUrl}?status=CONFIRMED`, adminToken);
    assert.equal(confirmedFilter.status, 200);
    assert.deepEqual(confirmedFilter.body.data.map((item) => item.reference), ['APT-OPS-GAMMA']);
    const cancelledFilter = await apiRequest('GET', `${apptListUrl}?status=cancelled`, adminToken);
    assert.equal(cancelledFilter.status, 200);
    assert.deepEqual(cancelledFilter.body.data.map((item) => item.reference), ['APT-OPS-EPSILON']);
    const completedFilter = await apiRequest('GET', `${apptListUrl}?status=completed`, adminToken);
    assert.equal(completedFilter.status, 200);
    assert.deepEqual(completedFilter.body.data.map((item) => item.reference), ['APT-OPS-DELTA']);
    const allStatus = await apiRequest('GET', `${apptListUrl}?status=all`, adminToken);
    assert.equal(allStatus.status, 200);
    assert.equal(allStatus.body.total, 5);
    assert.equal((await apiRequest('GET', `${apptListUrl}?status=hacked`, adminToken)).status, 400);

    const videoFilter = await apiRequest('GET', `${apptListUrl}?mode=VIDEO`, adminToken);
    assert.equal(videoFilter.status, 200);
    assert.deepEqual(videoFilter.body.data.map((item) => item.reference), ['APT-OPS-ALPHA', 'APT-OPS-EPSILON']);
    const clinicFilter = await apiRequest('GET', `${apptListUrl}?mode=CLINIC`, adminToken);
    assert.equal(clinicFilter.status, 200);
    assert.deepEqual(clinicFilter.body.data.map((item) => item.reference), ['APT-OPS-BETA', 'APT-OPS-DELTA']);
    const chatFilter = await apiRequest('GET', `${apptListUrl}?mode=chat`, adminToken);
    assert.equal(chatFilter.status, 200);
    assert.deepEqual(chatFilter.body.data.map((item) => item.reference), ['APT-OPS-GAMMA']);
    assert.equal((await apiRequest('GET', `${apptListUrl}?mode=carrier-pigeon`, adminToken)).status, 400);

    const pageOne = await apiRequest('GET', `${apptListUrl}?page=1&limit=2`, adminToken);
    assert.equal(pageOne.status, 200);
    assert.equal(pageOne.body.total, 5);
    assert.equal(pageOne.body.page, 1);
    assert.equal(pageOne.body.pageSize, 2);
    assert.equal(pageOne.body.totalPages, 3);
    assert.deepEqual(pageOne.body.data.map((item) => item.reference), ['APT-OPS-GAMMA', 'APT-OPS-BETA']);
    const pageTwo = await apiRequest('GET', `${apptListUrl}?page=2&limit=2`, adminToken);
    assert.equal(pageTwo.status, 200);
    assert.deepEqual(pageTwo.body.data.map((item) => item.reference), ['APT-OPS-ALPHA', 'APT-OPS-DELTA']);
    const pageThree = await apiRequest('GET', `${apptListUrl}?page=3&limit=2`, adminToken);
    assert.equal(pageThree.status, 200);
    assert.deepEqual(pageThree.body.data.map((item) => item.reference), ['APT-OPS-EPSILON']);

    const detailResponse = await apiRequest('GET', detailUrl, adminToken);
    assert.equal(detailResponse.status, 200, JSON.stringify(detailResponse.body));
    const detail = detailResponse.body;
    assert.equal(detail.success, undefined);
    assert.equal(detail.id, '40000000-0000-4000-8000-000000000003');
    assert.equal(detail.reference, 'APT-OPS-GAMMA');
    assert.equal(detail.patientName, 'Sneha Reddy');
    assert.equal(detail.providerName, 'Dr. Operations Two');
    assert.equal(detail.mode, 'CHAT');
    assert.equal(detail.status, 'CONFIRMED');
    assert.equal(detail.symptomsNote, 'Gamma symptoms note');
    assert.equal(detail.cancellationReason, undefined);
    for (const forbidden of ['medicalReport', 'medicalReports', 'medicalReportContents', 'notes', 'meetingLink', 'privateNotes']) {
      assert.ok(!(forbidden in detail), `appointment detail must not expose ${forbidden}`);
    }
  } finally {
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    await stopService(service);
    await client.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
