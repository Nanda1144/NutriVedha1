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
const PORT = 32535;
const PATIENT_A = '44444444-4444-4444-4444-444444444401';
const PATIENT_B = '44444444-4444-4444-4444-444444444402';
const PATIENT_C = '44444444-4444-4444-4444-444444444403';
const DOCTOR_ONE_USER = '88888888-8888-8888-8888-000000000001';
const DOCTOR_TWO_USER = '88888888-8888-8888-8888-000000000002';
const DOCTOR_THREE_USER = '88888888-8888-8888-8888-000000000003';
const DOCTOR_ONE_PROFILE = '77777777-7777-7777-7777-000000000001';
const DOCTOR_TWO_PROFILE = '77777777-7777-7777-7777-000000000002';
const MEETING_BASE_URL = 'https://meet.example.test/rooms/';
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
function futureWeekdayDate(day, minOffset = 1) {
  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  for (let offset = minOffset; offset <= minOffset + 7; offset += 1) {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() + offset);
    if (weekdays[date.getUTCDay()] === day) return date.toISOString().slice(0, 10);
  }
  throw new Error(`Unable to find future ${day}`);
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
function startService(databaseUrl, mockPort, meetingBaseUrl = MEETING_BASE_URL) {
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
      TELEMEDICINE_MEETING_BASE_URL: meetingBaseUrl,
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
async function waitFor(predicate, timeoutMs = 4000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Timed out waiting for ${label}`);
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
  const reference = `APT-D58TEST-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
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

test('D13-D18 doctor appointments, patients, notes, reports and consultations', { timeout: 240_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `telemedicine_d13d18_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'telemedicine-d13d18-'));
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
  const received = { notifications: [], audits: [], medicalRequests: [] };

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
        if (req.url === '/internal/notifications') {
          try {
            received.notifications.push(JSON.parse(raw));
          } catch {
            received.notifications.push({ raw });
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: { id: randomUUID() } }));
          return;
        }
        if (req.url === '/internal/analytics/audit-logs') {
          try {
            received.audits.push(JSON.parse(raw));
          } catch {
            received.audits.push({ raw });
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: { id: randomUUID() } }));
          return;
        }
        const requestUrl = new URL(req.url, 'http://127.0.0.1');
        if (requestUrl.pathname === '/internal/medical/reports') {
          const patientId = requestUrl.searchParams.get('patientId');
          received.medicalRequests.push({
            patientId,
            providerType: requestUrl.searchParams.get('providerType'),
            providerId: requestUrl.searchParams.get('providerId'),
          });
          const byPatient = {
            [PATIENT_A]: [
              {
                id: 'rep-a-blood',
                reportTitle: 'Annual blood panel',
                reportType: 'Blood Test',
                uploadedAt: '2026-04-03T10:00:00Z',
                dateUploaded: '2026-04-03',
                reportDate: '2026-04-02',
                accessStatus: 'GRANTED',
                accessNote: 'Shared for care',
                fileName: 'blood-panel.pdf',
                fileType: 'pdf',
                previewSnippet: 'Hb 13.5 g/dL',
                notes: 'Fasting sample',
              },
              {
                id: 'rep-a-scan',
                reportTitle: 'Skin scan',
                reportType: 'Skin Scan',
                uploadedAt: '2026-04-04T10:00:00Z',
                accessStatus: 'EXPIRED',
                accessNote: 'Access expired',
                fileName: 'skin-scan.jpg',
                fileType: 'image/jpeg',
                previewSnippet: 'SECRET_IMAGE_PREVIEW',
              },
            ],
            [PATIENT_B]: [
              {
                id: 'rep-b-rx',
                reportTitle: 'Prescription',
                reportType: 'Medical Prescription',
                uploadedAt: '2026-04-05T10:00:00Z',
                dateUploaded: '2026-04-05',
                accessStatus: 'GRANTED',
                fileName: 'prescription.pdf',
                fileType: 'pdf',
                previewSnippet: 'Take after meals',
              },
            ],
          };
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: byPatient[patientId] ?? [] }));
          return;
        }
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false }));
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;

    service = startService(scopedUrl, mockPort, MEETING_BASE_URL);
    await waitForHealth(service);

    const doctorOneToken = signToken(DOCTOR_ONE_USER, 'DOCTOR');
    const doctorTwoToken = signToken(DOCTOR_TWO_USER, 'DOCTOR');
    const today = new Date().toISOString().slice(0, 10);

    const todayPending = await insertAppointmentRow(client, {
      date: today,
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'PENDING',
      userId: PATIENT_A,
    });
    const todayConfirmed = await insertAppointmentRow(client, {
      date: today,
      timeSlot: '09:00 AM',
      startTime: '09:00',
      status: 'CONFIRMED',
      userId: PATIENT_B,
    });
    const futurePending = await insertAppointmentRow(client, {
      date: dateOffset(5),
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'PENDING',
      userId: PATIENT_A,
    });
    const futureReschedule = await insertAppointmentRow(client, {
      date: dateOffset(6),
      timeSlot: '11:00 AM',
      startTime: '11:00',
      status: 'RESCHEDULE_REQUESTED',
      userId: PATIENT_B,
    });
    const futureCancelled = await insertAppointmentRow(client, {
      date: dateOffset(7),
      timeSlot: '12:00 PM',
      startTime: '12:00',
      status: 'CANCELLED',
      userId: PATIENT_A,
    });
    const futureCompleted = await insertAppointmentRow(client, {
      date: dateOffset(8),
      timeSlot: '12:00 PM',
      startTime: '12:00',
      status: 'COMPLETED',
      userId: PATIENT_B,
    });
    const futureRejected = await insertAppointmentRow(client, {
      date: dateOffset(9),
      timeSlot: '12:00 PM',
      startTime: '12:00',
      status: 'REJECTED',
      userId: PATIENT_A,
    });
    const pastCompleted = await insertAppointmentRow(client, {
      date: dateOffset(-2),
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'COMPLETED',
      userId: PATIENT_A,
    });
    const pastConfirmed = await insertAppointmentRow(client, {
      date: dateOffset(-3),
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'CONFIRMED',
      userId: PATIENT_A,
    });
    const pastNoShow = await insertAppointmentRow(client, {
      date: dateOffset(-4),
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'NO_SHOW',
      userId: PATIENT_A,
    });
    const pastCancelled = await insertAppointmentRow(client, {
      date: dateOffset(-5),
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'CANCELLED',
      userId: PATIENT_A,
    });
    const pastPending = await insertAppointmentRow(client, {
      date: dateOffset(-6),
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'PENDING',
      userId: PATIENT_A,
    });

    const todayList = await apiRequest('GET', '/api/v1/doctor/appointments?tab=TODAY', doctorOneToken);
    assert.equal(todayList.status, 200, JSON.stringify(todayList.body));
    assert.deepEqual(todayList.body.data.map((item) => item.id), [todayConfirmed.id, todayPending.id]);

    const upcomingList = await apiRequest('GET', '/api/v1/doctor/appointments?tab=upcoming', doctorOneToken);
    assert.equal(upcomingList.status, 200, JSON.stringify(upcomingList.body));
    assert.deepEqual(upcomingList.body.data.map((item) => item.id), [futureReschedule.id, futurePending.id]);

    const completedList = await apiRequest('GET', '/api/v1/doctor/appointments?tab=COMPLETED', doctorOneToken);
    assert.equal(completedList.status, 200, JSON.stringify(completedList.body));
    assert.deepEqual(completedList.body.data.map((item) => item.id), [futureCompleted.id, pastCompleted.id]);

    const cancelledList = await apiRequest('GET', '/api/v1/doctor/appointments?tab=CANCELLED', doctorOneToken);
    assert.equal(cancelledList.status, 200, JSON.stringify(cancelledList.body));
    assert.deepEqual(
      cancelledList.body.data.map((item) => item.id),
      [futureRejected.id, futureCancelled.id, pastCancelled.id],
    );

    const missedList = await apiRequest('GET', '/api/v1/doctor/appointments?tab=MISSED', doctorOneToken);
    assert.equal(missedList.status, 200, JSON.stringify(missedList.body));
    assert.deepEqual(missedList.body.data.map((item) => item.id), [pastConfirmed.id, pastNoShow.id]);

    const allList = await apiRequest('GET', '/api/v1/doctor/appointments', doctorOneToken);
    assert.equal(allList.status, 200, JSON.stringify(allList.body));
    assert.equal(allList.body.data.length, 12);
    assert.ok(allList.body.data.some((item) => item.id === pastPending.id));
    assert.equal(allList.body.meta.total, 12);

    const rangedList = await apiRequest(
      'GET',
      `/api/v1/doctor/appointments?tab=ALL&from=${dateOffset(5)}&to=${dateOffset(7)}`,
      doctorOneToken,
    );
    assert.equal(rangedList.status, 200, JSON.stringify(rangedList.body));
    assert.deepEqual(
      rangedList.body.data.map((item) => item.id),
      [futureCancelled.id, futureReschedule.id, futurePending.id],
    );

    const invalidTab = await apiRequest('GET', '/api/v1/doctor/appointments?tab=UNKNOWN', doctorOneToken);
    assert.equal(invalidTab.status, 400, JSON.stringify(invalidTab.body));
    const invalidFrom = await apiRequest('GET', '/api/v1/doctor/appointments?from=2026-02-31', doctorOneToken);
    assert.equal(invalidFrom.status, 400, JSON.stringify(invalidFrom.body));
    const invalidRange = await apiRequest(
      'GET',
      `/api/v1/doctor/appointments?from=${dateOffset(3)}&to=${dateOffset(1)}`,
      doctorOneToken,
    );
    assert.equal(invalidRange.status, 400, JSON.stringify(invalidRange.body));
    const doctorTwoAppointments = await apiRequest('GET', '/api/v1/doctor/appointments', doctorTwoToken);
    assert.equal(doctorTwoAppointments.status, 200, JSON.stringify(doctorTwoAppointments.body));
    assert.equal(doctorTwoAppointments.body.data.length, 0);

    const notesUpdated = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${futurePending.id}/notes`,
      doctorOneToken,
      { notes: '  Follow up in two weeks  ' },
    );
    assert.equal(notesUpdated.status, 200, JSON.stringify(notesUpdated.body));
    assert.equal(notesUpdated.body.data.notes, 'Follow up in two weeks');
    const storedNotes = await client.query('SELECT notes FROM appointments WHERE id = $1', [futurePending.id]);
    assert.equal(storedNotes.rows[0].notes, 'Follow up in two weeks');
    const emptyNotes = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${futurePending.id}/notes`,
      doctorOneToken,
      { notes: '   ' },
    );
    assert.equal(emptyNotes.status, 200, JSON.stringify(emptyNotes.body));
    assert.equal(emptyNotes.body.data.notes, '');
    const longNotes = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${futurePending.id}/notes`,
      doctorOneToken,
      { notes: 'x'.repeat(5001) },
    );
    assert.equal(longNotes.status, 400, JSON.stringify(longNotes.body));
    const crossNotes = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${futurePending.id}/notes`,
      doctorTwoToken,
      { notes: 'No access' },
    );
    assert.equal(crossNotes.status, 404, JSON.stringify(crossNotes.body));

    const patients = await apiRequest('GET', '/api/v1/doctor/patients', doctorOneToken);
    assert.equal(patients.status, 200, JSON.stringify(patients.body));
    assert.equal(patients.body.data.length, 2);
    const patientA = patients.body.data.find((item) => item.id === PATIENT_A);
    const patientB = patients.body.data.find((item) => item.id === PATIENT_B);
    assert.ok(patientA && patientB);
    assert.equal(patientA.authorized, true);
    assert.ok(patientA.email.length > 0);
    assert.ok(patientA.phone.length > 0);
    assert.ok(patientA.dosha);
    assert.equal(patientB.authorized, false);
    assert.equal(patientB.phone, '');
    assert.equal(patientB.email, '');
    assert.equal(patientB.dosha, undefined);
    assert.equal(patientB.bloodGroup, undefined);
    assert.deepEqual(patientB.allergies, []);
    assert.deepEqual(patientB.conditions, []);

    const authorizedOnly = await apiRequest('GET', '/api/v1/doctor/patients?accessFilter=AUTHORIZED', doctorOneToken);
    assert.equal(authorizedOnly.status, 200, JSON.stringify(authorizedOnly.body));
    assert.deepEqual(authorizedOnly.body.data.map((item) => item.id), [PATIENT_A]);
    const limitedOnly = await apiRequest('GET', '/api/v1/doctor/patients?accessFilter=limited', doctorOneToken);
    assert.equal(limitedOnly.status, 200, JSON.stringify(limitedOnly.body));
    assert.deepEqual(limitedOnly.body.data.map((item) => item.id), [PATIENT_B]);
    const invalidFilter = await apiRequest('GET', '/api/v1/doctor/patients?accessFilter=NOPE', doctorOneToken);
    assert.equal(invalidFilter.status, 400, JSON.stringify(invalidFilter.body));

    const onePatient = await apiRequest('GET', `/api/v1/doctor/patients/${PATIENT_A}`, doctorOneToken);
    assert.equal(onePatient.status, 200, JSON.stringify(onePatient.body));
    assert.equal(onePatient.body.data.id, PATIENT_A);
    assert.equal(onePatient.body.data.authorized, true);
    const crossPatient = await apiRequest('GET', `/api/v1/doctor/patients/${PATIENT_A}`, doctorTwoToken);
    assert.equal(crossPatient.status, 404, JSON.stringify(crossPatient.body));
    const doctorTwoPatientB = await apiRequest('GET', `/api/v1/doctor/patients/${PATIENT_B}`, doctorTwoToken);
    assert.equal(doctorTwoPatientB.status, 200, JSON.stringify(doctorTwoPatientB.body));
    assert.equal(doctorTwoPatientB.body.data.authorized, true);
    assert.ok(doctorTwoPatientB.body.data.email.length > 0);

    await client.query(
      `INSERT INTO doctor_patients (doctor_id, patient_user_id, authorization_status, authorization_note)
       VALUES ($1, $2, 'DENIED', 'Access revoked')
       ON CONFLICT (doctor_id, patient_user_id)
       DO UPDATE SET authorization_status = 'DENIED', authorization_note = 'Access revoked'`,
      [DOCTOR_ONE_PROFILE, PATIENT_C],
    );
    const afterDenied = await apiRequest('GET', '/api/v1/doctor/patients', doctorOneToken);
    assert.equal(afterDenied.status, 200, JSON.stringify(afterDenied.body));
    assert.ok(!afterDenied.body.data.some((item) => item.id === PATIENT_C));
    const deniedGet = await apiRequest('GET', `/api/v1/doctor/patients/${PATIENT_C}`, doctorOneToken);
    assert.equal(deniedGet.status, 404, JSON.stringify(deniedGet.body));
    const deniedNotes = await apiRequest('GET', `/api/v1/doctor/patients/${PATIENT_C}/notes`, doctorOneToken);
    assert.equal(deniedNotes.status, 403, JSON.stringify(deniedNotes.body));
    const deniedAddNote = await apiRequest(
      'POST',
      `/api/v1/doctor/patients/${PATIENT_C}/notes`,
      doctorOneToken,
      { text: 'Should fail' },
    );
    assert.equal(deniedAddNote.status, 403, JSON.stringify(deniedAddNote.body));
    const deniedReports = await apiRequest(
      'GET',
      `/api/v1/doctor/patient-reports?patientId=${PATIENT_C}`,
      doctorOneToken,
    );
    assert.equal(deniedReports.status, 403, JSON.stringify(deniedReports.body));
    const dashboardBeforeDeniedVisit = await apiRequest('GET', '/api/v1/doctor/dashboard', doctorOneToken);
    assert.equal(dashboardBeforeDeniedVisit.status, 200, JSON.stringify(dashboardBeforeDeniedVisit.body));
    await insertAppointmentRow(client, {
      userId: PATIENT_C,
      doctorId: DOCTOR_ONE_PROFILE,
      date: dateOffset(23),
      timeSlot: '11:00 AM',
      startTime: '11:00',
      status: 'PENDING',
    });
    const dashboardAfterDeniedVisit = await apiRequest('GET', '/api/v1/doctor/dashboard', doctorOneToken);
    assert.equal(dashboardAfterDeniedVisit.status, 200, JSON.stringify(dashboardAfterDeniedVisit.body));
    assert.equal(
      dashboardAfterDeniedVisit.body.data.totalPatients,
      dashboardBeforeDeniedVisit.body.data.totalPatients,
      'an appointment for a DENIED patient must not inflate dashboard totalPatients',
    );

    const doctorOneProfile = await client.query('SELECT full_name FROM doctor_profiles WHERE id = $1', [DOCTOR_ONE_PROFILE]);
    const doctorOneName = doctorOneProfile.rows[0].full_name;
    const noteAdded = await apiRequest(
      'POST',
      `/api/v1/doctor/patients/${PATIENT_A}/notes`,
      doctorOneToken,
      { text: '  Monitor digestion after meals  ' },
    );
    assert.equal(noteAdded.status, 201, JSON.stringify(noteAdded.body));
    assert.equal(noteAdded.body.data.patientId, PATIENT_A);
    assert.equal(noteAdded.body.data.text, 'Monitor digestion after meals');
    assert.equal(noteAdded.body.data.author, doctorOneName);
    assert.equal(noteAdded.body.data.date, today);
    const notesList = await apiRequest('GET', `/api/v1/doctor/patients/${PATIENT_A}/notes`, doctorOneToken);
    assert.equal(notesList.status, 200, JSON.stringify(notesList.body));
    assert.equal(notesList.body.data.length, 1);
    assert.equal(notesList.body.data[0].id, noteAdded.body.data.id);
    const noteAudit = await waitFor(
      () => received.audits.find((item) => item.action === 'PATIENT_NOTE_ADDED' && item.targetId === noteAdded.body.data.id),
      4000,
      'D16 note audit',
    );
    assert.equal(noteAudit.metadata.patientId, PATIENT_A);
    const crossNotesList = await apiRequest('GET', `/api/v1/doctor/patients/${PATIENT_A}/notes`, doctorTwoToken);
    assert.equal(crossNotesList.status, 403, JSON.stringify(crossNotesList.body));
    const crossAddNote = await apiRequest(
      'POST',
      `/api/v1/doctor/patients/${PATIENT_A}/notes`,
      doctorTwoToken,
      { text: 'Cross doctor note' },
    );
    assert.equal(crossAddNote.status, 403, JSON.stringify(crossAddNote.body));
    const emptyNote = await apiRequest('POST', `/api/v1/doctor/patients/${PATIENT_A}/notes`, doctorOneToken, { text: '  ' });
    assert.equal(emptyNote.status, 400, JSON.stringify(emptyNote.body));
    const longNote = await apiRequest(
      'POST',
      `/api/v1/doctor/patients/${PATIENT_A}/notes`,
      doctorOneToken,
      { text: 'y'.repeat(10001) },
    );
    assert.equal(longNote.status, 400, JSON.stringify(longNote.body));
    const doctorTwoNotesB = await apiRequest('GET', `/api/v1/doctor/patients/${PATIENT_B}/notes`, doctorTwoToken);
    assert.equal(doctorTwoNotesB.status, 200, JSON.stringify(doctorTwoNotesB.body));
    assert.deepEqual(doctorTwoNotesB.body.data, []);

    const reports = await apiRequest('GET', '/api/v1/doctor/patient-reports', doctorOneToken);
    assert.equal(reports.status, 200, JSON.stringify(reports.body));
    assert.deepEqual(
      reports.body.data.map((item) => item.id),
      ['rep-b-rx', 'rep-a-scan', 'rep-a-blood'],
    );
    assert.ok(reports.body.meta.total === 3);
    const reportBlood = reports.body.data.find((item) => item.id === 'rep-a-blood');
    const reportScan = reports.body.data.find((item) => item.id === 'rep-a-scan');
    const reportRx = reports.body.data.find((item) => item.id === 'rep-b-rx');
    assert.equal(reportBlood.category, 'Blood Test');
    assert.equal(reportBlood.accessStatus, 'GRANTED');
    assert.equal(reportBlood.patientId, PATIENT_A);
    assert.equal(reportBlood.patientName.length > 0, true);
    assert.ok(reportBlood.patientReference.startsWith('NV-PT-'));
    assert.equal(reportBlood.fileType, 'pdf');
    assert.equal(reportBlood.previewSnippet, 'Hb 13.5 g/dL');
    assert.equal(reportBlood.uploadedAt, '2026-04-03T10:00:00.000Z');
    assert.equal(reportBlood.reportDate, '2026-04-02');
    assert.equal(reportScan.category, 'Scan Report');
    assert.equal(reportScan.accessStatus, 'EXPIRED');
    assert.equal(reportScan.fileType, 'image');
    assert.equal(reportScan.previewSnippet, undefined);
    assert.equal(reportRx.category, 'Medical Prescription');
    assert.equal(reportRx.patientId, PATIENT_B);
    assert.equal(reportRx.previewSnippet, 'Take after meals');
    assert.ok(received.medicalRequests.some((item) => item.patientId === PATIENT_A && item.providerId === DOCTOR_ONE_PROFILE));
    assert.ok(received.medicalRequests.some((item) => item.patientId === PATIENT_B && item.providerType === 'DOCTOR'));
    assert.ok(!received.medicalRequests.some((item) => item.patientId === PATIENT_C));

    const bloodReports = await apiRequest(
      'GET',
      '/api/v1/doctor/patient-reports?category=blood%20test',
      doctorOneToken,
    );
    assert.equal(bloodReports.status, 200, JSON.stringify(bloodReports.body));
    assert.deepEqual(bloodReports.body.data.map((item) => item.id), ['rep-a-blood']);
    const allCategory = await apiRequest('GET', '/api/v1/doctor/patient-reports?category=all', doctorOneToken);
    assert.equal(allCategory.status, 200, JSON.stringify(allCategory.body));
    assert.equal(allCategory.body.data.length, 3);
    const reportsForA = await apiRequest(
      'GET',
      `/api/v1/doctor/patient-reports?patientId=${PATIENT_A}`,
      doctorOneToken,
    );
    assert.equal(reportsForA.status, 200, JSON.stringify(reportsForA.body));
    assert.deepEqual(reportsForA.body.data.map((item) => item.id), ['rep-a-scan', 'rep-a-blood']);
    const doctorTwoReports = await apiRequest('GET', '/api/v1/doctor/patient-reports', doctorTwoToken);
    assert.equal(doctorTwoReports.status, 200, JSON.stringify(doctorTwoReports.body));
    assert.deepEqual(doctorTwoReports.body.data.map((item) => item.id), ['rep-b-rx']);
    const doctorTwoRequests = received.medicalRequests.filter((item) => item.providerId === DOCTOR_TWO_PROFILE);
    assert.ok(doctorTwoRequests.length >= 1);
    assert.ok(doctorTwoRequests.every((item) => item.patientId === PATIENT_B));

    const confirmedFuture = await insertAppointmentRow(client, {
      date: dateOffset(10),
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'CONFIRMED',
      userId: PATIENT_A,
      mode: 'Video',
    });
    const confirmedByRef = await insertAppointmentRow(client, {
      date: dateOffset(11),
      timeSlot: '11:00 AM',
      startTime: '11:00',
      status: 'CONFIRMED',
      userId: PATIENT_B,
      mode: 'Video',
    });
    const crossDoctorConfirmed = await insertAppointmentRow(client, {
      doctorId: DOCTOR_TWO_PROFILE,
      date: dateOffset(12),
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'CONFIRMED',
      userId: PATIENT_A,
      mode: 'Video',
    });

    const missingSummary = await apiRequest('POST', '/api/v1/doctor/consultations', doctorOneToken, {
      appointmentId: confirmedFuture.id,
    });
    assert.equal(missingSummary.status, 400, JSON.stringify(missingSummary.body));
    const blankSummary = await apiRequest('POST', '/api/v1/doctor/consultations', doctorOneToken, {
      appointmentId: confirmedFuture.id,
      summary: '   ',
    });
    assert.equal(blankSummary.status, 400, JSON.stringify(blankSummary.body));
    const invalidConsultationDate = await apiRequest('POST', '/api/v1/doctor/consultations', doctorOneToken, {
      appointmentId: confirmedFuture.id,
      summary: 'Summary',
      date: '2026-02-31',
    });
    assert.equal(invalidConsultationDate.status, 400, JSON.stringify(invalidConsultationDate.body));
    const pendingConsultation = await apiRequest('POST', '/api/v1/doctor/consultations', doctorOneToken, {
      appointmentId: todayPending.id,
      summary: 'Pending appointment summary',
    });
    assert.equal(pendingConsultation.status, 409, JSON.stringify(pendingConsultation.body));
    const crossConsultation = await apiRequest('POST', '/api/v1/doctor/consultations', doctorOneToken, {
      appointmentId: crossDoctorConfirmed.id,
      summary: 'Cross doctor summary',
    });
    assert.equal(crossConsultation.status, 404, JSON.stringify(crossConsultation.body));
    const invalidAppointmentId = await apiRequest('POST', '/api/v1/doctor/consultations', doctorOneToken, {
      appointmentId: 'not-a-uuid',
      summary: 'Invalid id summary',
    });
    assert.equal(invalidAppointmentId.status, 400, JSON.stringify(invalidAppointmentId.body));

    const visitsBefore = (
      await client.query(
        'SELECT total_visits, last_visit_at FROM doctor_patients WHERE doctor_id = $1 AND patient_user_id = $2',
        [DOCTOR_ONE_PROFILE, PATIENT_A],
      )
    ).rows[0];
    const consultationCreated = await apiRequest('POST', '/api/v1/doctor/consultations', doctorOneToken, {
      appointmentId: confirmedFuture.id,
      summary: '  Reviewed reports and symptoms  ',
      notes: '  Continue current plan  ',
      followUp: '  Review in 4 weeks  ',
      prescriptionRef: '  RX-2026-001  ',
      date: today,
      mode: 'IN_PERSON',
    });
    assert.equal(consultationCreated.status, 201, JSON.stringify(consultationCreated.body));
    const consultation = consultationCreated.body.data;
    assert.equal(consultation.appointmentRef, confirmedFuture.reference);
    assert.equal(consultation.patientId, PATIENT_A);
    assert.ok(consultation.patientName.length > 0);
    assert.ok(consultation.patientReference.startsWith('NV-PT-'));
    assert.equal(consultation.summary, 'Reviewed reports and symptoms');
    assert.equal(consultation.notes, 'Continue current plan');
    assert.equal(consultation.followUp, 'Review in 4 weeks');
    assert.equal(consultation.prescriptionRef, 'RX-2026-001');
    assert.equal(consultation.date, today);
    assert.equal(consultation.mode, 'In-Clinic');
    assert.ok(consultation.id);
    assert.ok(consultation.reference);

    const completedRow = (
      await client.query('SELECT status, completed_at FROM appointments WHERE id = $1', [confirmedFuture.id])
    ).rows[0];
    assert.equal(completedRow.status, 'COMPLETED');
    assert.ok(completedRow.completed_at);
    const visitsAfter = (
      await client.query(
        `SELECT total_visits, last_visit_at::date::text AS last_visit
           FROM doctor_patients WHERE doctor_id = $1 AND patient_user_id = $2`,
        [DOCTOR_ONE_PROFILE, PATIENT_A],
      )
    ).rows[0];
    assert.equal(Number(visitsAfter.total_visits), Number(visitsBefore.total_visits) + 1);
    assert.equal(visitsAfter.last_visit, today);

    const consultationNotification = await waitFor(
      () =>
        received.notifications.find(
          (item) =>
            item.type === 'CONSULTATION_COMPLETED' &&
            item.metadata?.consultationId === consultation.id,
        ),
      4000,
      'D18 consultation notification',
    );
    assert.equal(consultationNotification.recipientType, 'USER');
    assert.equal(consultationNotification.recipientId, PATIENT_A);
    assert.equal(consultationNotification.metadata.appointmentId, confirmedFuture.id);
    const consultationAudit = await waitFor(
      () => received.audits.find((item) => item.action === 'CONSULTATION_CREATED' && item.targetId === consultation.id),
      4000,
      'D18 consultation audit',
    );
    assert.equal(consultationAudit.metadata.patientId, PATIENT_A);
    assert.equal(consultationAudit.metadata.appointmentId, confirmedFuture.id);
    assert.equal(consultationAudit.metadata.mode, 'In-Clinic');

    const duplicateConsultation = await apiRequest('POST', '/api/v1/doctor/consultations', doctorOneToken, {
      appointmentId: confirmedFuture.id,
      summary: 'Duplicate summary',
    });
    assert.equal(duplicateConsultation.status, 409, JSON.stringify(duplicateConsultation.body));
    const duplicateCount = await client.query('SELECT COUNT(*)::int AS total FROM consultations WHERE appointment_id = $1', [
      confirmedFuture.id,
    ]);
    assert.equal(duplicateCount.rows[0].total, 1);

    const consultationByRef = await apiRequest('POST', '/api/v1/doctor/consultations', doctorOneToken, {
      appointmentRef: confirmedByRef.reference,
      summary: 'Second consultation summary',
    });
    assert.equal(consultationByRef.status, 201, JSON.stringify(consultationByRef.body));
    assert.equal(consultationByRef.body.data.appointmentRef, confirmedByRef.reference);
    assert.equal(consultationByRef.body.data.patientId, PATIENT_B);
    assert.equal(consultationByRef.body.data.mode, 'Video');
    assert.equal(consultationByRef.body.data.date, today);

    const listedConsultations = await apiRequest('GET', '/api/v1/doctor/consultations', doctorOneToken);
    assert.equal(listedConsultations.status, 200, JSON.stringify(listedConsultations.body));
    assert.equal(listedConsultations.body.data.length, 2);
    assert.ok(listedConsultations.body.data.some((item) => item.id === consultation.id));
    assert.ok(listedConsultations.body.data.some((item) => item.id === consultationByRef.body.data.id));
    const listedForA = await apiRequest(
      'GET',
      `/api/v1/doctor/consultations?patientId=${PATIENT_A}`,
      doctorOneToken,
    );
    assert.equal(listedForA.status, 200, JSON.stringify(listedForA.body));
    assert.deepEqual(listedForA.body.data.map((item) => item.id), [consultation.id]);
    const doctorTwoConsultations = await apiRequest('GET', '/api/v1/doctor/consultations', doctorTwoToken);
    assert.equal(doctorTwoConsultations.status, 200, JSON.stringify(doctorTwoConsultations.body));
    assert.deepEqual(doctorTwoConsultations.body.data, []);

    const indexRow = await client.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname = $1 AND indexname = 'uniq_consultations_appointment'`,
      [schema],
    );
    assert.equal(indexRow.rowCount, 1);
  } finally {
    await stopService(service);
    if (mockServer) {
      if (typeof mockServer.closeAllConnections === 'function') mockServer.closeAllConnections();
      await new Promise((resolve) => mockServer.close(() => resolve()));
    }
    await client.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
