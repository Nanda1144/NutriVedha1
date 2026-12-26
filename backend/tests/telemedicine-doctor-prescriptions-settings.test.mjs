import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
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
const PORT = 32536;
const PATIENT_A = '44444444-4444-4444-4444-444444444401';
const PATIENT_B = '44444444-4444-4444-4444-444444444402';
const DOCTOR_ONE_USER = '88888888-8888-8888-8888-000000000001';
const DOCTOR_TWO_USER = '88888888-8888-8888-8888-000000000002';
const DOCTOR_ONE_PROFILE = '77777777-7777-7777-7777-000000000001';
const NOTIF_ONE = '11111111-1111-4111-8111-111111111101';
const NOTIF_TWO = '11111111-1111-4111-8111-111111111102';
const NOTIF_THREE = '11111111-1111-4111-8111-111111111103';
const NOTIF_FOUR = '11111111-1111-4111-8111-111111111104';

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

function signToken(sub, role = 'USER') {
  return jwt.sign(
    { sub, role, email: `${role.toLowerCase()}@nutrivedha.local`, permissions: [] },
    jwtSecret,
    { expiresIn: '15m' },
  );
}

function dateOffset(days) {
  const date = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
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
      INTERNAL_CALL_TIMEOUT_MS: '2000',
      TELEMEDICINE_MEETING_BASE_URL: 'https://meet.example.test/rooms/',
      MEDICAL_SERVICE_URL: `http://127.0.0.1:${mockPort}`,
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

async function insertAppointmentRow(client, values) {
  const row = {
    userId: PATIENT_A,
    doctorId: DOCTOR_ONE_PROFILE,
    date: dateOffset(8),
    timeSlot: '11:00 AM',
    startTime: '11:00',
    mode: 'Video',
    status: 'PENDING',
    fee: 799,
    reason: 'Test consultation',
    notes: null,
    requestedAt: new Date().toISOString(),
    confirmedAt: null,
    completedAt: null,
    cancelledAt: null,
    rejectionReason: null,
    ...values,
  };
  if (row.status === 'CONFIRMED' && !row.confirmedAt) row.confirmedAt = new Date().toISOString();
  const reference = `APT-D1922TEST-${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;
  const result = await client.query(
    `INSERT INTO appointments
       (reference, user_id, doctor_id, appointment_date, time_slot, appointment_time, mode, consultation_type,
        reason, status, fee, payment_status, notes, requested_at, confirmed_at, completed_at, cancelled_at,
        rejection_reason)
     VALUES ($1,$2,$3,$4::date,$5,$6::timestamptz,$7,$7,$8,$9,$10,'PENDING',$11,$12,$13,$14,$15,$16)
     RETURNING id, reference`,
    [
      reference,
      row.userId,
      row.doctorId,
      row.date,
      row.timeSlot,
      `${row.date}T${row.startTime}:00Z`,
      row.mode,
      row.reason,
      row.status,
      row.fee,
      row.notes,
      row.requestedAt,
      row.confirmedAt,
      row.completedAt,
      row.cancelledAt,
      row.rejectionReason,
    ],
  );
  return result.rows[0];
}

test('D19-D22 prescriptions, notifications, settings and dashboard', { timeout: 240_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `telemedicine_d19d22_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'telemedicine-d19d22-'));
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
  const received = { notifications: [], audits: [], medicalRequests: [] };
  const notificationCalls = [];
  let notificationDown = false;
  const notificationState = new Map([
    [DOCTOR_ONE_USER, [
      { id: NOTIF_ONE, title: 'New appointment request', message: 'Patient A requested a consultation.', category: 'APPOINTMENT_REQUEST', isRead: false, createdAt: '2026-12-18T10:00:00.000Z', link: '/doctor/appointment-requests' },
      { id: NOTIF_TWO, title: 'Reschedule requested', message: 'Patient A requested a new slot.', category: 'RESCHEDULE_REQUEST', isRead: false, createdAt: '2026-12-18T09:00:00.000Z' },
      { id: NOTIF_THREE, title: 'Verification reviewed', message: 'Your profile was reviewed.', category: 'VERIFICATION_UPDATE', isRead: true, createdAt: '2026-12-17T09:00:00.000Z' },
    ]],
    [DOCTOR_TWO_USER, [
      { id: NOTIF_FOUR, title: 'New appointment request', message: 'Patient B requested a consultation.', category: 'APPOINTMENT_REQUEST', isRead: false, createdAt: '2026-12-18T11:00:00.000Z' },
    ]],
  ]);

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
        const requestUrl = new URL(req.url, 'http://127.0.0.1');
        if (requestUrl.pathname === '/internal/notifications') {
          try {
            received.notifications.push(JSON.parse(raw));
          } catch {
            received.notifications.push({ raw });
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: { id: randomUUID() } }));
          return;
        }
        if (requestUrl.pathname === '/internal/analytics/audit-logs') {
          try {
            received.audits.push(JSON.parse(raw));
          } catch {
            received.audits.push({ raw });
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: { id: randomUUID() } }));
          return;
        }
        if (requestUrl.pathname === '/internal/medical/reports') {
          const patientId = requestUrl.searchParams.get('patientId');
          received.medicalRequests.push({
            patientId,
            providerType: requestUrl.searchParams.get('providerType'),
            providerId: requestUrl.searchParams.get('providerId'),
          });
          const byPatient = {
            [PATIENT_A]: [
              { id: 'rep-a-blood', reportTitle: 'Annual blood panel', reportType: 'Blood Test', uploadedAt: '2026-04-03T10:00:00Z', accessStatus: 'GRANTED', fileName: 'blood-panel.pdf', fileType: 'pdf' },
              { id: 'rep-a-scan', reportTitle: 'Skin scan', reportType: 'Skin Scan', uploadedAt: '2026-04-04T10:00:00Z', accessStatus: 'EXPIRED', fileName: 'skin-scan.jpg', fileType: 'image/jpeg' },
            ],
            [PATIENT_B]: [
              { id: 'rep-b-rx', reportTitle: 'Prescription', reportType: 'Medical Prescription', uploadedAt: '2026-04-05T10:00:00Z', accessStatus: 'GRANTED', fileName: 'prescription.pdf', fileType: 'pdf' },
            ],
          };
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: byPatient[patientId] ?? [] }));
          return;
        }
        if (requestUrl.pathname.startsWith('/api/v1/doctor/notifications')) {
          const authorization = String(req.headers.authorization ?? '');
          notificationCalls.push({
            method: req.method,
            path: requestUrl.pathname,
            search: requestUrl.search,
            authorization,
          });
          if (notificationDown) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: { code: 'UNAVAILABLE', message: 'Notification service down' } }));
            return;
          }
          let callerId = '';
          try {
            const decoded = jwt.verify(authorization.replace(/^Bearer\s+/i, ''), jwtSecret);
            callerId = String(decoded.sub);
          } catch {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }));
            return;
          }
          const list = notificationState.get(callerId) ?? [];
          if (req.method === 'GET' && requestUrl.pathname === '/api/v1/doctor/notifications') {
            const unreadCount = list.filter((item) => !item.isRead).length;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              success: true,
              data: list,
              meta: { total: list.length, unreadCount, page: 1, limit: Number(requestUrl.searchParams.get('limit') ?? 20), totalPages: 1 },
            }));
            return;
          }
          if (req.method === 'PATCH' && requestUrl.pathname === '/api/v1/doctor/notifications/read-all') {
            for (const item of list) item.isRead = true;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: { updated: true } }));
            return;
          }
          const readMatch = requestUrl.pathname.match(/^\/api\/v1\/doctor\/notifications\/([^/]+)\/read$/);
          if (req.method === 'PATCH' && readMatch) {
            const target = list.find((item) => item.id === readMatch[1]);
            if (!target) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: 'Notification not found.' } }));
              return;
            }
            target.isRead = true;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: target }));
            return;
          }
        }
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false }));
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;

    service = startService(scopedUrl, mockPort);
    await waitForHealth(service);

    const doctorOneToken = signToken(DOCTOR_ONE_USER, 'DOCTOR');
    const doctorTwoToken = signToken(DOCTOR_TWO_USER, 'DOCTOR');
    const userToken = signToken(PATIENT_A, 'USER');
    const today = new Date().toISOString().slice(0, 10);

    const confirmedFuture = await insertAppointmentRow(client, {
      userId: PATIENT_A,
      date: dateOffset(3),
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'CONFIRMED',
    });
    await insertAppointmentRow(client, {
      userId: PATIENT_A,
      date: today,
      timeSlot: '09:00 AM',
      startTime: '09:00',
      status: 'CONFIRMED',
    });
    await insertAppointmentRow(client, {
      userId: PATIENT_B,
      date: dateOffset(4),
      timeSlot: '12:00 PM',
      startTime: '12:00',
      status: 'PENDING',
    });

    const consultationCreated = await apiRequest('POST', '/api/v1/doctor/consultations', doctorOneToken, {
      appointmentId: confirmedFuture.id,
      summary: 'Reviewed symptoms and reports',
      date: today,
    });
    assert.equal(consultationCreated.status, 201, JSON.stringify(consultationCreated.body));
    const consultation = consultationCreated.body.data;

    const emptyList = await apiRequest('GET', '/api/v1/doctor/prescriptions', doctorOneToken);
    assert.equal(emptyList.status, 200, JSON.stringify(emptyList.body));
    assert.deepEqual(emptyList.body.data, []);

    const missingDiagnosis = await apiRequest('POST', '/api/v1/doctor/prescriptions', doctorOneToken, {
      patientId: PATIENT_A,
      diagnosis: '   ',
      medicines: [{ name: 'Paracetamol', dosage: '500 mg' }],
    });
    assert.equal(missingDiagnosis.status, 400, JSON.stringify(missingDiagnosis.body));

    const missingDosage = await apiRequest('POST', '/api/v1/doctor/prescriptions', doctorOneToken, {
      patientId: PATIENT_A,
      diagnosis: 'Fever',
      medicines: [{ name: 'Paracetamol', dosage: '   ' }],
    });
    assert.equal(missingDosage.status, 400, JSON.stringify(missingDosage.body));

    const emptyMedicines = await apiRequest('POST', '/api/v1/doctor/prescriptions', doctorOneToken, {
      patientId: PATIENT_A,
      diagnosis: 'Fever',
      medicines: [],
    });
    assert.equal(emptyMedicines.status, 400, JSON.stringify(emptyMedicines.body));

    const invalidDate = await apiRequest('POST', '/api/v1/doctor/prescriptions', doctorOneToken, {
      patientId: PATIENT_A,
      diagnosis: 'Fever',
      medicines: [{ name: 'Paracetamol', dosage: '500 mg' }],
      date: '2026-02-31',
    });
    assert.equal(invalidDate.status, 400, JSON.stringify(invalidDate.body));

    const invalidStatus = await apiRequest('POST', '/api/v1/doctor/prescriptions', doctorOneToken, {
      patientId: PATIENT_A,
      diagnosis: 'Fever',
      medicines: [{ name: 'Paracetamol', dosage: '500 mg' }],
      status: 'ARCHIVED',
    });
    assert.equal(invalidStatus.status, 400, JSON.stringify(invalidStatus.body));

    const crossDoctorCreate = await apiRequest('POST', '/api/v1/doctor/prescriptions', doctorTwoToken, {
      patientId: PATIENT_A,
      diagnosis: 'Fever',
      medicines: [{ name: 'Paracetamol', dosage: '500 mg' }],
    });
    assert.equal(crossDoctorCreate.status, 403, JSON.stringify(crossDoctorCreate.body));

    const mismatchedConsultation = await apiRequest('POST', '/api/v1/doctor/prescriptions', doctorOneToken, {
      patientId: PATIENT_B,
      diagnosis: 'Fever',
      medicines: [{ name: 'Paracetamol', dosage: '500 mg' }],
      consultationId: consultation.id,
    });
    assert.equal(mismatchedConsultation.status, 400, JSON.stringify(mismatchedConsultation.body));

    const created = await apiRequest('POST', '/api/v1/doctor/prescriptions', doctorOneToken, {
      patientId: PATIENT_A,
      diagnosis: 'Acute viral fever',
      medicines: [
        { name: 'Paracetamol', dosage: '650 mg', frequency: 'TDS', duration: '3 days', instructions: 'After food' },
        { name: 'Cetirizine', dosage: '10 mg', frequency: 'OD', duration: '5 days', instructions: 'At night' },
      ],
      advice: 'Hydration and rest',
      followUp: 'Review after 3 days',
      notes: 'No known drug allergies',
      consultationId: consultation.id,
      date: today,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const prescription = created.body.data;
    assert.ok(prescription.id);
    assert.ok(prescription.reference.startsWith('RX-'));
    assert.equal(prescription.patientId, PATIENT_A);
    assert.ok(prescription.patientName.length > 0);
    assert.equal(prescription.patientReference.length > 0, true);
    assert.equal(prescription.consultationRef, consultation.reference);
    assert.equal(prescription.date, today);
    assert.equal(prescription.diagnosis, 'Acute viral fever');
    assert.equal(prescription.status, 'DRAFT');
    assert.equal(prescription.medicines.length, 2);
    assert.equal(prescription.medicines[0].name, 'Paracetamol');
    assert.equal(prescription.medicines[0].dosage, '650 mg');
    assert.equal(prescription.advice, 'Hydration and rest');
    assert.equal(prescription.followUp, 'Review after 3 days');
    assert.equal(prescription.notes, 'No known drug allergies');

    const updated = await apiRequest('PUT', `/api/v1/doctor/prescriptions/${prescription.id}`, doctorOneToken, {
      diagnosis: 'Acute viral fever with body ache',
      medicines: [
        { name: 'Paracetamol', dosage: '650 mg', frequency: 'QID', duration: '3 days', instructions: 'After food' },
      ],
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.equal(updated.body.data.diagnosis, 'Acute viral fever with body ache');
    assert.equal(updated.body.data.medicines.length, 1);
    assert.equal(updated.body.data.medicines[0].frequency, 'QID');
    assert.equal(updated.body.data.status, 'DRAFT');

    const invalidUpdateDate = await apiRequest('PUT', `/api/v1/doctor/prescriptions/${prescription.id}`, doctorOneToken, {
      date: 'not-a-date',
    });
    assert.equal(invalidUpdateDate.status, 400, JSON.stringify(invalidUpdateDate.body));

    await client.query(`
      CREATE OR REPLACE FUNCTION ${schema}.fail_medication_insert() RETURNS trigger AS $$
      BEGIN
        IF NEW.name = 'FAIL_TRANSACTION' THEN
          RAISE EXCEPTION 'forced medication failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_medication_insert BEFORE INSERT ON prescription_medicines
      FOR EACH ROW EXECUTE FUNCTION ${schema}.fail_medication_insert();
    `);
    const rollbackAttempt = await apiRequest('POST', '/api/v1/doctor/prescriptions', doctorOneToken, {
      patientId: PATIENT_A,
      diagnosis: 'Rollback check',
      medicines: [
        { name: 'Paracetamol', dosage: '500 mg' },
        { name: 'FAIL_TRANSACTION', dosage: '1 mg' },
      ],
    });
    assert.ok(rollbackAttempt.status >= 400, JSON.stringify(rollbackAttempt.body));
    const rolledBack = await client.query(
      `SELECT COUNT(*)::int AS total FROM prescriptions WHERE doctor_id = $1 AND diagnosis = 'Rollback check'`,
      [DOCTOR_ONE_PROFILE],
    );
    assert.equal(rolledBack.rows[0].total, 0);
    await client.query('DROP TRIGGER fail_medication_insert ON prescription_medicines');
    await client.query(`DROP FUNCTION ${schema}.fail_medication_insert()`);

    const completed = await apiRequest('PATCH', `/api/v1/doctor/prescriptions/${prescription.id}/complete`, doctorOneToken);
    assert.equal(completed.status, 200, JSON.stringify(completed.body));
    assert.equal(completed.body.data.status, 'COMPLETED');
    assert.equal(completed.body.data.medicines.length, 1);
    const completedRow = await client.query(`SELECT status, completed_at FROM prescriptions WHERE id = $1`, [prescription.id]);
    assert.equal(completedRow.rows[0].status, 'COMPLETED');
    assert.ok(completedRow.rows[0].completed_at);
    assert.ok(received.notifications.some((item) => item.type === 'PRESCRIPTION_READY'));

    const editCompleted = await apiRequest('PUT', `/api/v1/doctor/prescriptions/${prescription.id}`, doctorOneToken, {
      diagnosis: 'Changed after completion',
    });
    assert.equal(editCompleted.status, 409, JSON.stringify(editCompleted.body));
    const afterBlockedEdit = await client.query(`SELECT diagnosis FROM prescriptions WHERE id = $1`, [prescription.id]);
    assert.equal(afterBlockedEdit.rows[0].diagnosis, 'Acute viral fever with body ache');

    const printRecord = await apiRequest('GET', `/api/v1/doctor/prescriptions?patientId=${PATIENT_A}`, doctorOneToken);
    assert.equal(printRecord.status, 200, JSON.stringify(printRecord.body));
    assert.equal(printRecord.body.data.length, 1);
    assert.equal(printRecord.body.data[0].id, prescription.id);
    assert.equal(printRecord.body.data[0].reference, prescription.reference);
    assert.equal(printRecord.body.data[0].medicines[0].dosage, '650 mg');

    const crossDoctorDelete = await apiRequest('DELETE', `/api/v1/doctor/prescriptions/${prescription.id}`, doctorTwoToken);
    assert.equal(crossDoctorDelete.status, 404, JSON.stringify(crossDoctorDelete.body));
    const stillExists = await client.query(`SELECT COUNT(*)::int AS total FROM prescriptions WHERE id = $1`, [prescription.id]);
    assert.equal(stillExists.rows[0].total, 1);

    const draftToDelete = await apiRequest('POST', '/api/v1/doctor/prescriptions', doctorOneToken, {
      patientId: PATIENT_A,
      diagnosis: 'Draft to delete',
      medicines: [{ name: 'Vitamin C', dosage: '500 mg' }],
    });
    assert.equal(draftToDelete.status, 201, JSON.stringify(draftToDelete.body));
    const deleted = await apiRequest('DELETE', `/api/v1/doctor/prescriptions/${draftToDelete.body.data.id}`, doctorOneToken);
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
    assert.equal(deleted.body.data.deleted, true);
    const medsAfterDelete = await client.query(
      `SELECT COUNT(*)::int AS total FROM prescription_medicines WHERE prescription_id = $1`,
      [draftToDelete.body.data.id],
    );
    assert.equal(medsAfterDelete.rows[0].total, 0);

    const doctorTwoList = await apiRequest('GET', '/api/v1/doctor/prescriptions', doctorTwoToken);
    assert.equal(doctorTwoList.status, 200, JSON.stringify(doctorTwoList.body));
    assert.deepEqual(doctorTwoList.body.data, []);

    const notifications = await apiRequest('GET', '/api/v1/doctor/notifications', doctorOneToken);
    assert.equal(notifications.status, 200, JSON.stringify(notifications.body));
    assert.equal(notifications.body.data.length, 3);
    assert.equal(notifications.body.meta.unreadCount, 2);
    assert.ok(notificationCalls.some((call) => call.authorization === `Bearer ${doctorOneToken}`));
    const firstNotification = notifications.body.data.find((item) => item.id === NOTIF_ONE);
    assert.ok(firstNotification);
    assert.equal(firstNotification.title, 'New appointment request');
    assert.equal(firstNotification.message, 'Patient A requested a consultation.');
    assert.equal(firstNotification.category, 'APPOINTMENT_REQUEST');
    assert.equal(firstNotification.isRead, false);
    assert.equal(firstNotification.createdAt, '2026-12-18T10:00:00.000Z');
    assert.equal(firstNotification.link, '/doctor/appointment-requests');

    const unreadOnly = await apiRequest('GET', '/api/v1/doctor/notifications?unread=true', doctorOneToken);
    assert.equal(unreadOnly.status, 200, JSON.stringify(unreadOnly.body));
    assert.deepEqual(unreadOnly.body.data.map((item) => item.id).sort(), [NOTIF_ONE, NOTIF_TWO].sort());

    const markedRead = await apiRequest('PATCH', `/api/v1/doctor/notifications/${NOTIF_ONE}/read`, doctorOneToken);
    assert.equal(markedRead.status, 200, JSON.stringify(markedRead.body));
    assert.equal(notificationState.get(DOCTOR_ONE_USER).find((item) => item.id === NOTIF_ONE).isRead, true);

    const crossDoctorRead = await apiRequest('PATCH', `/api/v1/doctor/notifications/${NOTIF_FOUR}/read`, doctorOneToken);
    assert.equal(crossDoctorRead.status, 404, JSON.stringify(crossDoctorRead.body));
    assert.equal(notificationState.get(DOCTOR_TWO_USER)[0].isRead, false);

    const dashboard = await apiRequest('GET', '/api/v1/doctor/dashboard', doctorOneToken);
    assert.equal(dashboard.status, 200, JSON.stringify(dashboard.body));
    assert.equal(dashboard.body.data.pendingRequests, 1);
    assert.equal(dashboard.body.data.todayAppointments, 1);
    assert.equal(dashboard.body.data.totalPatients, 2);
    assert.equal(dashboard.body.data.unreadNotifications, 1);
    assert.equal(dashboard.body.data.sharedReports, 2);
    assert.equal(dashboard.body.data.recentPrescriptions.length, 1);
    assert.equal(dashboard.body.data.recentPrescriptions[0].id, prescription.id);
    assert.equal(dashboard.body.data.recentConsultations.length, 1);
    assert.equal(dashboard.body.data.recentConsultations[0].id, consultation.id);

    const markAll = await apiRequest('PATCH', '/api/v1/doctor/notifications/read-all', doctorOneToken);
    assert.equal(markAll.status, 200, JSON.stringify(markAll.body));
    assert.equal(notificationState.get(DOCTOR_ONE_USER).every((item) => item.isRead), true);
    assert.equal(notificationState.get(DOCTOR_TWO_USER)[0].isRead, false);
    const doctorTwoNotifications = await apiRequest('GET', '/api/v1/doctor/notifications', doctorTwoToken);
    assert.equal(doctorTwoNotifications.status, 200, JSON.stringify(doctorTwoNotifications.body));
    assert.equal(doctorTwoNotifications.body.data.length, 1);
    assert.equal(doctorTwoNotifications.body.data[0].id, NOTIF_FOUR);

    const settingsDefault = await apiRequest('GET', '/api/v1/doctor/settings', doctorOneToken);
    assert.equal(settingsDefault.status, 200, JSON.stringify(settingsDefault.body));
    assert.equal(settingsDefault.body.data.defaultMode, 'Video');
    assert.equal(settingsDefault.body.data.slotDurationMinutes, 30);
    assert.equal(settingsDefault.body.data.bufferMinutes, 5);
    assert.equal(typeof settingsDefault.body.data.emailNotifications, 'boolean');

    const profileBefore = await client.query(`SELECT verification_status, is_available FROM doctor_profiles WHERE id = $1`, [DOCTOR_ONE_PROFILE]);
    const settingsUpdated = await apiRequest('PUT', '/api/v1/doctor/settings', doctorOneToken, {
      emailNotifications: false,
      smsNotifications: true,
      pushNotifications: false,
      appointmentReminders: false,
      autoAcceptAppointments: true,
      defaultMode: 'IN_PERSON',
      slotDurationMinutes: '45',
      bufferMinutes: 15,
      shareProfilePublicly: false,
      allowPatientReports: true,
      showFee: false,
      verificationStatus: 'APPROVED',
      role: 'ADMIN',
      isAvailable: false,
    });
    assert.equal(settingsUpdated.status, 200, JSON.stringify(settingsUpdated.body));
    assert.equal(settingsUpdated.body.data.emailNotifications, false);
    assert.equal(settingsUpdated.body.data.smsNotifications, true);
    assert.equal(settingsUpdated.body.data.autoAcceptAppointments, true);
    assert.equal(settingsUpdated.body.data.defaultMode, 'In-Clinic');
    assert.equal(settingsUpdated.body.data.slotDurationMinutes, 45);
    assert.equal(settingsUpdated.body.data.bufferMinutes, 15);
    assert.equal(settingsUpdated.body.data.shareProfilePublicly, false);
    assert.equal(settingsUpdated.body.data.allowPatientReports, true);
    assert.equal(settingsUpdated.body.data.showFee, false);
    const profileAfter = await client.query(`SELECT verification_status, is_available FROM doctor_profiles WHERE id = $1`, [DOCTOR_ONE_PROFILE]);
    assert.deepEqual(profileAfter.rows[0], profileBefore.rows[0]);

    const settingsPersisted = await apiRequest('GET', '/api/v1/doctor/settings', doctorOneToken);
    assert.equal(settingsPersisted.status, 200, JSON.stringify(settingsPersisted.body));
    assert.equal(settingsPersisted.body.data.defaultMode, 'In-Clinic');
    assert.equal(settingsPersisted.body.data.slotDurationMinutes, 45);
    assert.equal(settingsPersisted.body.data.bufferMinutes, 15);

    const invalidMode = await apiRequest('PUT', '/api/v1/doctor/settings', doctorOneToken, {
      defaultMode: 'Telepathy',
    });
    assert.equal(invalidMode.status, 400, JSON.stringify(invalidMode.body));

    const invalidSlot = await apiRequest('PUT', '/api/v1/doctor/settings', doctorOneToken, {
      slotDurationMinutes: 5,
    });
    assert.equal(invalidSlot.status, 400, JSON.stringify(invalidSlot.body));

    const invalidBuffer = await apiRequest('PUT', '/api/v1/doctor/settings', doctorOneToken, {
      bufferMinutes: 61,
    });
    assert.equal(invalidBuffer.status, 400, JSON.stringify(invalidBuffer.body));

    const settingsAfterInvalid = await apiRequest('GET', '/api/v1/doctor/settings', doctorOneToken);
    assert.equal(settingsAfterInvalid.body.data.defaultMode, 'In-Clinic');
    assert.equal(settingsAfterInvalid.body.data.slotDurationMinutes, 45);
    assert.equal(settingsAfterInvalid.body.data.bufferMinutes, 15);

    const doctorTwoSettings = await apiRequest('GET', '/api/v1/doctor/settings', doctorTwoToken);
    assert.equal(doctorTwoSettings.status, 200, JSON.stringify(doctorTwoSettings.body));
    assert.equal(doctorTwoSettings.body.data.defaultMode, 'Video');
    assert.equal(doctorTwoSettings.body.data.slotDurationMinutes, 45);
    assert.equal(doctorTwoSettings.body.data.bufferMinutes, 5);

    const userDashboard = await apiRequest('GET', '/api/v1/doctor/dashboard', userToken);
    assert.equal(userDashboard.status, 403, JSON.stringify(userDashboard.body));
    const anonymousDashboard = await apiRequest('GET', '/api/v1/doctor/dashboard');
    assert.equal(anonymousDashboard.status, 401, JSON.stringify(anonymousDashboard.body));

    notificationDown = true;
    const notificationsUnavailable = await apiRequest('GET', '/api/v1/doctor/notifications', doctorOneToken);
    assert.equal(notificationsUnavailable.status, 503, JSON.stringify(notificationsUnavailable.body));
    const markUnavailable = await apiRequest('PATCH', `/api/v1/doctor/notifications/${NOTIF_TWO}/read`, doctorOneToken);
    assert.equal(markUnavailable.status, 503, JSON.stringify(markUnavailable.body));
    const dashboardUnavailable = await apiRequest('GET', '/api/v1/doctor/dashboard', doctorOneToken);
    assert.equal(dashboardUnavailable.status, 200, JSON.stringify(dashboardUnavailable.body));
    assert.equal(dashboardUnavailable.body.data.unreadNotifications, 0);
    assert.equal(dashboardUnavailable.body.data.recentPrescriptions.length, 1);
    notificationDown = false;
  } finally {
    await stopService(service);
    if (mockServer) {
      if (typeof mockServer.closeAllConnections === 'function') mockServer.closeAllConnections();
      await new Promise((resolve) => mockServer.close(resolve));
    }
    await client.end().catch(() => {});
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {});
    await adminClient.end().catch(() => {});
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
});
