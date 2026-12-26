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
const PORT = 32534;
const PATIENT_A = '44444444-4444-4444-4444-444444444401';
const PATIENT_B = '44444444-4444-4444-4444-444444444402';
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

test('D5-D8 doctor leaves, appointment requests, accept and reject workflows', { timeout: 240_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `telemedicine_d5d8_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'telemedicine-d5d8-'));
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
  const received = { notifications: [], audits: [] };
  let notificationsDown = false;

  const notificationWaiter = (predicate, label = 'notification') =>
    waitFor(() => received.notifications.find(predicate), 4000, label);
  const auditWaiter = (predicate, label = 'audit event') =>
    waitFor(() => received.audits.find(predicate), 4000, label);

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
          if (notificationsDown) {
            req.socket.destroy();
            return;
          }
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
    const doctorThreeToken = signToken(DOCTOR_THREE_USER, 'DOCTOR');
    const patientAToken = signToken(PATIENT_A, 'USER');
    const patientBToken = signToken(PATIENT_B, 'USER');

    const leaveDate = futureWeekdayDate('Monday');
    const affectedDate = futureWeekdayDate('Thursday');
    const requestsDate = futureWeekdayDate('Tuesday', 2);
    const providerDate = futureWeekdayDate('Wednesday', 2);

    // ---------------- D5 leaves ----------------
    const initialLeaves = await apiRequest('GET', '/api/v1/doctor/leaves', doctorOneToken);
    assert.equal(initialLeaves.status, 200, JSON.stringify(initialLeaves.body));
    assert.deepEqual(initialLeaves.body.data, []);

    const leaveCreated = await apiRequest('POST', '/api/v1/doctor/leaves', doctorOneToken, {
      leaveDate,
      reason: '  Personal leave  ',
    });
    assert.equal(leaveCreated.status, 201, JSON.stringify(leaveCreated.body));
    assert.equal(leaveCreated.body.data.date, leaveDate);
    assert.equal(leaveCreated.body.data.reason, 'Personal leave');
    assert.deepEqual(leaveCreated.body.data.affectedAppointments, []);
    assert.deepEqual(leaveCreated.body.data.affectedAppointmentIds, []);
    const leaveId = leaveCreated.body.data.id;
    assert.ok(leaveId);

    const duplicateLeave = await apiRequest('POST', '/api/v1/doctor/leaves', doctorOneToken, {
      date: leaveDate,
      reason: 'Duplicate leave',
    });
    assert.equal(duplicateLeave.status, 409, JSON.stringify(duplicateLeave.body));
    const invalidPastLeave = await apiRequest('POST', '/api/v1/doctor/leaves', doctorOneToken, {
      leaveDate: dateOffset(-1),
    });
    assert.equal(invalidPastLeave.status, 400, JSON.stringify(invalidPastLeave.body));
    const invalidCalendarLeave = await apiRequest('POST', '/api/v1/doctor/leaves', doctorOneToken, {
      leaveDate: '2099-02-30',
    });
    assert.equal(invalidCalendarLeave.status, 400, JSON.stringify(invalidCalendarLeave.body));

    const listedLeaves = await apiRequest('GET', '/api/v1/doctor/leaves', doctorOneToken);
    assert.equal(listedLeaves.status, 200, JSON.stringify(listedLeaves.body));
    assert.equal(listedLeaves.body.data.length, 1);
    assert.equal(listedLeaves.body.data[0].id, leaveId);
    assert.equal(listedLeaves.body.data[0].date, leaveDate);
    assert.equal(listedLeaves.body.data[0].reason, 'Personal leave');

    const blockedBooking = await apiRequest('POST', '/api/v1/telemedicine/appointments', patientAToken, {
      doctorId: DOCTOR_ONE_PROFILE,
      date: leaveDate,
      timeSlot: '10:00 AM - 10:30 AM',
      consultationMode: 'VIDEO',
    });
    assert.equal(blockedBooking.status, 409, JSON.stringify(blockedBooking.body));

    const crossDoctorDeleteLeave = await apiRequest('DELETE', `/api/v1/doctor/leaves/${leaveId}`, doctorTwoToken);
    assert.equal(crossDoctorDeleteLeave.status, 404, JSON.stringify(crossDoctorDeleteLeave.body));
    const leaveStillThere = await client.query('SELECT id FROM doctor_leaves WHERE id = $1', [leaveId]);
    assert.equal(leaveStillThere.rows.length, 1);

    const deleteLeave = await apiRequest('DELETE', `/api/v1/doctor/leaves/${leaveId}`, doctorOneToken);
    assert.equal(deleteLeave.status, 200, JSON.stringify(deleteLeave.body));
    assert.equal(deleteLeave.body.data.deleted, true);
    const leavesAfterDelete = await apiRequest('GET', '/api/v1/doctor/leaves', doctorOneToken);
    assert.equal(leavesAfterDelete.status, 200, JSON.stringify(leavesAfterDelete.body));
    assert.deepEqual(leavesAfterDelete.body.data, []);

    const bookingAfterDelete = await apiRequest('POST', '/api/v1/telemedicine/appointments', patientAToken, {
      doctorId: DOCTOR_ONE_PROFILE,
      date: leaveDate,
      timeSlot: '10:00 AM - 10:30 AM',
      consultationMode: 'VIDEO',
      notes: 'Pending video request',
    });
    assert.equal(bookingAfterDelete.status, 201, JSON.stringify(bookingAfterDelete.body));
    const pendingVideoId = bookingAfterDelete.body.data.id;

    const affectedConfirmed = await insertAppointmentRow(client, {
      date: affectedDate,
      timeSlot: '11:00 AM',
      startTime: '11:00',
      status: 'CONFIRMED',
      mode: 'Video',
      userId: PATIENT_A,
    });
    await insertAppointmentRow(client, {
      date: affectedDate,
      timeSlot: '11:00 AM',
      startTime: '11:00',
      status: 'CONFIRMED',
      mode: 'Video',
      userId: PATIENT_B,
      doctorId: DOCTOR_TWO_PROFILE,
    });

    const affectedLeave = await apiRequest('POST', '/api/v1/doctor/leaves', doctorOneToken, {
      leaveDate: affectedDate,
      reason: 'Medical conference',
    });
    assert.equal(affectedLeave.status, 201, JSON.stringify(affectedLeave.body));
    assert.equal(affectedLeave.body.data.affectedAppointments.length, 1);
    assert.equal(affectedLeave.body.data.affectedAppointments[0].id, affectedConfirmed.id);
    assert.equal(affectedLeave.body.data.affectedAppointments[0].status, 'CONFIRMED');
    assert.deepEqual(affectedLeave.body.data.affectedAppointmentIds, [affectedConfirmed.id]);
    assert.equal(affectedLeave.body.data.requiresRescheduling, true);

    const stillConfirmed = await client.query('SELECT status FROM appointments WHERE id = $1', [affectedConfirmed.id]);
    assert.equal(stillConfirmed.rows[0].status, 'CONFIRMED', 'leave creation must not silently cancel confirmed appointments');
    const patientRescheduleNotice = await notificationWaiter(
      (item) => item.type === 'APPOINTMENT_RESCHEDULE_REQUIRED' && item.metadata?.appointmentId === affectedConfirmed.id,
      'D5 affected patient notification',
    );
    assert.equal(patientRescheduleNotice.recipientType, 'USER');
    assert.equal(patientRescheduleNotice.recipientId, PATIENT_A);
    assert.equal(patientRescheduleNotice.metadata.leaveId, affectedLeave.body.data.id);
    const leaveAudit = await auditWaiter(
      (item) => item.action === 'DOCTOR_LEAVE_ADDED' && item.targetId === affectedLeave.body.data.id,
      'D5 leave audit',
    );
    assert.deepEqual(leaveAudit.metadata.affectedAppointmentIds, [affectedConfirmed.id]);

    // ---------------- D6 appointment requests ----------------
    const now = Date.now();
    const atMinutesAgo = (minutes) => new Date(now - minutes * 60_000).toISOString();
    await client.query('UPDATE appointments SET requested_at = $2 WHERE id = $1', [pendingVideoId, atMinutesAgo(50)]);

    const pendingA = await insertAppointmentRow(client, {
      date: requestsDate,
      timeSlot: '09:00 AM',
      startTime: '09:00',
      status: 'PENDING',
      requestedAt: atMinutesAgo(30),
    });
    const pendingB = await insertAppointmentRow(client, {
      date: requestsDate,
      timeSlot: '09:30 AM',
      startTime: '09:30',
      status: 'PENDING',
      requestedAt: atMinutesAgo(20),
    });
    const rescheduleA = await insertAppointmentRow(client, {
      date: requestsDate,
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'RESCHEDULE_REQUESTED',
      requestedAt: atMinutesAgo(10),
    });
    const rescheduleB = await insertAppointmentRow(client, {
      date: requestsDate,
      timeSlot: '10:30 AM',
      startTime: '10:30',
      status: 'RESCHEDULE_REQUESTED',
      requestedAt: atMinutesAgo(5),
    });
    await insertAppointmentRow(client, {
      date: requestsDate,
      timeSlot: '11:00 AM',
      startTime: '11:00',
      status: 'CONFIRMED',
      requestedAt: atMinutesAgo(1),
    });
    const doctorTwoPending = await insertAppointmentRow(client, {
      date: requestsDate,
      timeSlot: '11:00 AM',
      startTime: '11:00',
      status: 'PENDING',
      userId: PATIENT_B,
      doctorId: DOCTOR_TWO_PROFILE,
      requestedAt: atMinutesAgo(3),
    });

    const allRequests = await apiRequest('GET', '/api/v1/doctor/appointment-requests?tab=ALL', doctorOneToken);
    assert.equal(allRequests.status, 200, JSON.stringify(allRequests.body));
    assert.deepEqual(
      allRequests.body.data.map((item) => item.id),
      [rescheduleB.id, rescheduleA.id, pendingB.id, pendingA.id, pendingVideoId],
    );
    assert.equal(allRequests.body.meta.total, 5);
    const requestItem = allRequests.body.data.find((item) => item.id === pendingA.id);
    assert.equal(requestItem.patientId, PATIENT_A);
    assert.equal(requestItem.patientName, 'Demo User');
    assert.ok(requestItem.patientReference);
    assert.equal(requestItem.reference, pendingA.reference);
    assert.equal(requestItem.date, requestsDate);
    assert.equal(requestItem.timeSlot, '09:00 AM');
    assert.equal(requestItem.mode, 'Video');
    assert.equal(requestItem.reason, 'Test consultation');
    assert.equal(requestItem.status, 'PENDING');
    assert.equal(requestItem.fee, 799);
    assert.ok(!Number.isNaN(new Date(requestItem.requestedAt).getTime()));
    assert.ok(!('patientEmail' in requestItem));
    assert.ok(!('patientPhone' in requestItem));

    const pendingRequests = await apiRequest('GET', '/api/v1/doctor/appointment-requests?tab=PENDING', doctorOneToken);
    assert.equal(pendingRequests.status, 200, JSON.stringify(pendingRequests.body));
    assert.deepEqual(
      pendingRequests.body.data.map((item) => item.id),
      [pendingB.id, pendingA.id, pendingVideoId],
    );
    const rescheduleRequests = await apiRequest(
      'GET',
      '/api/v1/doctor/appointment-requests?tab=RESCHEDULE_REQUESTED',
      doctorOneToken,
    );
    assert.equal(rescheduleRequests.status, 200, JSON.stringify(rescheduleRequests.body));
    assert.deepEqual(
      rescheduleRequests.body.data.map((item) => item.id),
      [rescheduleB.id, rescheduleA.id],
    );
    const doctorTwoRequests = await apiRequest('GET', '/api/v1/doctor/appointment-requests?tab=ALL', doctorTwoToken);
    assert.equal(doctorTwoRequests.status, 200, JSON.stringify(doctorTwoRequests.body));
    assert.deepEqual(doctorTwoRequests.body.data.map((item) => item.id), [doctorTwoPending.id]);
    const emptyRequests = await apiRequest('GET', '/api/v1/doctor/appointment-requests?tab=ALL', doctorThreeToken);
    assert.equal(emptyRequests.status, 200, JSON.stringify(emptyRequests.body));
    assert.deepEqual(emptyRequests.body.data, []);
    assert.equal(emptyRequests.body.meta.total, 0);
    const invalidTab = await apiRequest('GET', '/api/v1/doctor/appointment-requests?tab=BOGUS', doctorOneToken);
    assert.equal(invalidTab.status, 400, JSON.stringify(invalidTab.body));
    const patientRequests = await apiRequest('GET', '/api/v1/doctor/appointment-requests?tab=ALL', patientAToken);
    assert.equal(patientRequests.status, 403, JSON.stringify(patientRequests.body));

    // ---------------- D7 accept appointment ----------------
    const accepted = await apiRequest('PATCH', `/api/v1/doctor/appointments/${pendingVideoId}/accept`, doctorOneToken);
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    assert.equal(accepted.body.data.status, 'CONFIRMED');
    assert.ok(accepted.body.data.meetingLink.startsWith(MEETING_BASE_URL));
    assert.ok(accepted.body.data.confirmedAt);
    assert.ok(accepted.body.data.updatedAt);
    const acceptedRow = (
      await client.query('SELECT status, confirmed_at, meeting_link FROM appointments WHERE id = $1', [pendingVideoId])
    ).rows[0];
    assert.equal(acceptedRow.status, 'CONFIRMED');
    assert.ok(acceptedRow.confirmed_at);
    assert.ok(acceptedRow.meeting_link.startsWith(MEETING_BASE_URL));
    const acceptNotification = await notificationWaiter(
      (item) => item.type === 'APPOINTMENT_CONFIRMATION' && item.metadata?.appointmentId === pendingVideoId,
      'D7 accept notification',
    );
    assert.equal(acceptNotification.recipientType, 'USER');
    assert.equal(acceptNotification.recipientId, PATIENT_A);
    const acceptAudit = await auditWaiter(
      (item) => item.action === 'APPOINTMENT_ACCEPTED' && item.targetId === pendingVideoId,
      'D7 accept audit',
    );
    assert.equal(acceptAudit.actorId, DOCTOR_ONE_USER);

    const repeatAccept = await apiRequest('PATCH', `/api/v1/doctor/appointments/${pendingVideoId}/accept`, doctorOneToken);
    assert.equal(repeatAccept.status, 409, JSON.stringify(repeatAccept.body));
    const rescheduleAccept = await apiRequest('PATCH', `/api/v1/doctor/appointments/${rescheduleA.id}/accept`, doctorOneToken);
    assert.equal(rescheduleAccept.status, 409, JSON.stringify(rescheduleAccept.body));
    const wrongDoctorAccept = await apiRequest('PATCH', `/api/v1/doctor/appointments/${pendingA.id}/accept`, doctorTwoToken);
    assert.equal(wrongDoctorAccept.status, 404, JSON.stringify(wrongDoctorAccept.body));

    const cancelledRow = await insertAppointmentRow(client, {
      date: requestsDate,
      timeSlot: '11:30 AM',
      startTime: '11:30',
      status: 'CANCELLED',
      cancelledAt: new Date().toISOString(),
    });
    const cancelledAccept = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${cancelledRow.id}/accept`,
      doctorOneToken,
    );
    assert.equal(cancelledAccept.status, 409, JSON.stringify(cancelledAccept.body));

    const conflictPending = await insertAppointmentRow(client, {
      date: leaveDate,
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'PENDING',
    });
    const conflictAccept = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${conflictPending.id}/accept`,
      doctorOneToken,
    );
    assert.equal(conflictAccept.status, 409, JSON.stringify(conflictAccept.body));
    const conflictRow = (
      await client.query('SELECT status, confirmed_at, meeting_link FROM appointments WHERE id = $1', [conflictPending.id])
    ).rows[0];
    assert.equal(conflictRow.status, 'PENDING');
    assert.equal(conflictRow.confirmed_at, null);
    assert.equal(conflictRow.meeting_link, null);

    const outagePending = await insertAppointmentRow(client, {
      date: providerDate,
      timeSlot: '11:00 AM',
      startTime: '11:00',
      status: 'PENDING',
      mode: 'In-Clinic',
    });
    notificationsDown = true;
    const outageAccept = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${outagePending.id}/accept`,
      doctorOneToken,
    );
    notificationsDown = false;
    assert.equal(outageAccept.status, 200, JSON.stringify(outageAccept.body));
    assert.equal(outageAccept.body.data.status, 'CONFIRMED');
    const outageRow = await client.query('SELECT status, confirmed_at FROM appointments WHERE id = $1', [outagePending.id]);
    assert.equal(outageRow.rows[0].status, 'CONFIRMED');
    assert.ok(outageRow.rows[0].confirmed_at);

    // ---------------- D8 reject appointment ----------------
    const missingReason = await apiRequest('PATCH', `/api/v1/doctor/appointments/${pendingB.id}/reject`, doctorOneToken, {});
    assert.equal(missingReason.status, 400, JSON.stringify(missingReason.body));
    const whitespaceReason = await apiRequest('PATCH', `/api/v1/doctor/appointments/${pendingB.id}/reject`, doctorOneToken, {
      reason: '   ',
    });
    assert.equal(whitespaceReason.status, 400, JSON.stringify(whitespaceReason.body));
    const wrongDoctorReject = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${pendingB.id}/reject`,
      doctorTwoToken,
      { reason: 'Not mine' },
    );
    assert.equal(wrongDoctorReject.status, 404, JSON.stringify(wrongDoctorReject.body));
    const pendingBStillPending = await client.query(
      'SELECT status, rejection_reason FROM appointments WHERE id = $1',
      [pendingB.id],
    );
    assert.equal(pendingBStillPending.rows[0].status, 'PENDING');
    assert.equal(pendingBStillPending.rows[0].rejection_reason, null);

    const rejected = await apiRequest('PATCH', `/api/v1/doctor/appointments/${pendingA.id}/reject`, doctorOneToken, {
      reason: '  Not available for this slot  ',
    });
    assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
    assert.equal(rejected.body.data.status, 'REJECTED');
    assert.equal(rejected.body.data.rejectionReason, 'Not available for this slot');
    assert.ok(rejected.body.data.rejectedAt);
    assert.ok(rejected.body.data.updatedAt);
    const rejectedRow = (
      await client.query(
        'SELECT status, rejection_reason, rejected_at, updated_at FROM appointments WHERE id = $1',
        [pendingA.id],
      )
    ).rows[0];
    assert.equal(rejectedRow.status, 'REJECTED');
    assert.equal(rejectedRow.rejection_reason, 'Not available for this slot');
    assert.ok(rejectedRow.rejected_at);
    assert.ok(rejectedRow.updated_at);
    const rejectNotification = await notificationWaiter(
      (item) => item.type === 'APPOINTMENT_CANCELLATION' && item.metadata?.appointmentId === pendingA.id,
      'D8 reject notification',
    );
    assert.equal(rejectNotification.recipientType, 'USER');
    assert.equal(rejectNotification.recipientId, PATIENT_A);
    assert.equal(rejectNotification.metadata.reason, 'Not available for this slot');
    const rejectAudit = await auditWaiter(
      (item) => item.action === 'APPOINTMENT_REJECTED' && item.targetId === pendingA.id,
      'D8 reject audit',
    );
    assert.equal(rejectAudit.metadata.reason, 'Not available for this slot');

    const repeatReject = await apiRequest('PATCH', `/api/v1/doctor/appointments/${pendingA.id}/reject`, doctorOneToken, {
      reason: 'Second rejection',
    });
    assert.equal(repeatReject.status, 409, JSON.stringify(repeatReject.body));
    const confirmedReject = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${pendingVideoId}/reject`,
      doctorOneToken,
      { reason: 'Too late' },
    );
    assert.equal(confirmedReject.status, 409, JSON.stringify(confirmedReject.body));
    const rescheduleReject = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${rescheduleA.id}/reject`,
      doctorOneToken,
      { reason: 'Not a pending request' },
    );
    assert.equal(rescheduleReject.status, 409, JSON.stringify(rescheduleReject.body));
    const rejectedAgainRow = await client.query(
      'SELECT status, rejection_reason FROM appointments WHERE id = $1',
      [pendingA.id],
    );
    assert.equal(rejectedAgainRow.rows[0].status, 'REJECTED');
    assert.equal(rejectedAgainRow.rows[0].rejection_reason, 'Not available for this slot');

    // ---------------- D7 video provider unavailable ----------------
    const providerPending = await insertAppointmentRow(client, {
      date: providerDate,
      timeSlot: '10:00 AM',
      startTime: '10:00',
      status: 'PENDING',
      mode: 'Video',
    });
    const inClinicPending = await insertAppointmentRow(client, {
      date: providerDate,
      timeSlot: '12:00 PM',
      startTime: '12:00',
      status: 'PENDING',
      mode: 'In-Clinic',
    });

    await stopService(service);
    service = startService(scopedUrl, mockPort, '');
    await waitForHealth(service);

    const providerUnavailable = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${providerPending.id}/accept`,
      doctorOneToken,
    );
    assert.equal(providerUnavailable.status, 503, JSON.stringify(providerUnavailable.body));
    assert.equal(providerUnavailable.body.error.code, 'VIDEO_PROVIDER_UNAVAILABLE');
    const providerPendingRow = (
      await client.query('SELECT status, confirmed_at, meeting_link FROM appointments WHERE id = $1', [providerPending.id])
    ).rows[0];
    assert.equal(providerPendingRow.status, 'PENDING');
    assert.equal(providerPendingRow.confirmed_at, null);
    assert.equal(providerPendingRow.meeting_link, null);

    const inClinicAccept = await apiRequest(
      'PATCH',
      `/api/v1/doctor/appointments/${inClinicPending.id}/accept`,
      doctorOneToken,
    );
    assert.equal(inClinicAccept.status, 200, JSON.stringify(inClinicAccept.body));
    assert.equal(inClinicAccept.body.data.status, 'CONFIRMED');
    assert.equal(inClinicAccept.body.data.meetingLink, undefined);
    const inClinicRow = (
      await client.query('SELECT status, confirmed_at, meeting_link FROM appointments WHERE id = $1', [inClinicPending.id])
    ).rows[0];
    assert.equal(inClinicRow.status, 'CONFIRMED');
    assert.ok(inClinicRow.confirmed_at);
    assert.equal(inClinicRow.meeting_link, null);

    const patientLeaves = await apiRequest('GET', '/api/v1/doctor/leaves', patientBToken);
    assert.equal(patientLeaves.status, 403, JSON.stringify(patientLeaves.body));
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
