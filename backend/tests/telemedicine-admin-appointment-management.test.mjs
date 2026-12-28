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
const PORT = 32536;
const ADMIN_ID = '33333333-3333-3333-3333-333333333301';
const PATIENT_ONE = '44444444-4444-4444-4444-444444444401';
const PATIENT_TWO = '44444444-4444-4444-4444-444444444402';
const PATIENT_THREE = '44444444-4444-4444-4444-444444444403';
const UNKNOWN_ID = '99999999-9999-4999-8999-999999999998';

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

async function waitFor(predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return null;
}

function dateOffset(days) {
  const date = new Date();
  date.setUTCHours(12, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function nextWeekdayDate(weekdayName) {
  const targets = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const target = targets.indexOf(weekdayName);
  const date = new Date();
  date.setUTCHours(12, 0, 0, 0);
  do {
    date.setUTCDate(date.getUTCDate() + 1);
  } while (date.getUTCDay() !== target);
  return date.toISOString().slice(0, 10);
}

async function insertDoctor(client, overrides = {}) {
  const doctor = {
    name: 'Dr. Appointment Admin Test',
    fullName: 'Dr. Appointment Admin Test',
    userId: null,
    specialization: 'Kaya Chikitsa (General Medicine)',
    registrationNumber: `REG-ADM-${randomUUID().slice(0, 10).toUpperCase()}`,
    consultationFee: 700,
    experienceYears: 7,
    rating: 4.7,
    reviewCount: 15,
    status: 'APPROVED',
    available: true,
    ...overrides,
  };
  const result = await client.query(
    `INSERT INTO doctor_profiles
       (name, full_name, user_id, specialization, registration_number, consultation_fee, experience_years,
        rating, review_count, verification_status, is_available, qualifications, bio, clinic_address,
        city, state, languages)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
     RETURNING id, user_id`,
    [
      doctor.name,
      doctor.fullName,
      doctor.userId,
      doctor.specialization,
      doctor.registrationNumber,
      doctor.consultationFee,
      doctor.experienceYears,
      doctor.rating,
      doctor.reviewCount,
      doctor.status,
      doctor.available,
      'BAMS',
      'AD7 fixture doctor.',
      '12 Admin Avenue',
      'Bengaluru',
      'Karnataka',
      ['English', 'Hindi'],
    ],
  );
  return result.rows[0];
}

async function insertAvailability(client, doctorId, day, start = '09:00', end = '13:00', slotMinutes = 30) {
  await client.query(
    `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_minutes, is_active)
     VALUES ($1,$2,$3,$4,$5,TRUE)`,
    [doctorId, day, start, end, slotMinutes],
  );
}

let fixtureCounter = 0;
async function insertAppointment(client, overrides = {}) {
  fixtureCounter += 1;
  const id = overrides.id ?? randomUUID();
  const date = overrides.date ?? dateOffset(20 + fixtureCounter);
  const startTime = overrides.startTime ?? '09:00';
  const minute = (fixtureCounter * 7) % 60;
  const hour = 9 + Math.floor(fixtureCounter / 8);
  const fallbackTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const timeSlot = overrides.timeSlot ?? fallbackTime;
  const appointmentTime = overrides.appointmentTime ?? `${date}T${startTime}:00Z`;
  const result = await client.query(
    `INSERT INTO appointments
       (id, reference, user_id, doctor_id, appointment_date, time_slot, appointment_time, mode,
        consultation_type, reason, status, fee, payment_status, meeting_link, notes, requested_at,
        confirmed_at, completed_at, cancelled_at, cancellation_reason, proposed_date, proposed_time,
        reschedule_note, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5::date,$6,$7::timestamptz,$8,$8,$9,$10,$11,'PENDING',$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
     RETURNING id, reference`,
    [
      id,
      overrides.reference ?? `APT-ADM-${id.slice(0, 8).toUpperCase()}`,
      overrides.userId ?? PATIENT_ONE,
      overrides.doctorId,
      date,
      timeSlot,
      appointmentTime,
      overrides.mode ?? 'Video',
      overrides.reason ?? 'AD7 appointment fixture',
      overrides.status ?? 'PENDING',
      overrides.fee ?? 700,
      overrides.meetingLink ?? 'https://meet.example.test/ad7-room',
      overrides.privateNotes ?? 'Private clinical note',
      overrides.requestedAt ?? new Date().toISOString(),
      overrides.confirmedAt ?? null,
      overrides.completedAt ?? null,
      overrides.cancelledAt ?? null,
      overrides.cancellationReason ?? null,
      overrides.proposedDate ?? '2099-01-05',
      overrides.proposedTime ?? '11:00',
      overrides.rescheduleNote ?? 'Old reschedule note',
      overrides.createdAt ?? new Date().toISOString(),
      overrides.updatedAt ?? new Date().toISOString(),
    ],
  );
  return result.rows[0];
}

test('AD7 admin appointment status management and rescheduling', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `telemedicine_adm_appt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
  const notifications = [];
  const audits = [];
  let failNotifications = false;

  const notificationWaiter = (predicate, label = 'notification') =>
    waitFor(() => notifications.find(predicate), 4000, label);
  const auditWaiter = (predicate, label = 'audit event') =>
    waitFor(() => audits.find(predicate), 4000, label);

  try {
    await adminClient.connect();
    await ensureSharedExtensions(adminClient);
    await adminClient.query(`CREATE SCHEMA "${schema}"`);
    await client.connect();
    await client.query(`SET search_path TO "${schema}", public`);

    mockServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk.toString();
      });
      req.on('end', () => {
        let payload = {};
        try {
          payload = raw ? JSON.parse(raw) : {};
        } catch {
          payload = {};
        }
        if (req.url?.includes('/notifications')) {
          if (failNotifications) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ message: 'simulated notification outage' }));
            return;
          }
          notifications.push(payload);
        } else if (req.url?.includes('/audit-logs')) {
          audits.push(payload);
        }
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ queued: true }));
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;

    const initialSql = await fs.readFile(path.join(repoRoot, 'database/schema/initial_schema.sql'), 'utf8');
    await client.query(initialSql);
    const migrated = runMigrations(scopedUrl);
    assert.equal(migrated.status, 0, `${migrated.stdout}\n${migrated.stderr}`);
    const seedSql = await fs.readFile(path.join(repoRoot, 'database/seed/seed.sql'), 'utf8');
    await client.query(seedSql);

    service = startService(scopedUrl, mockPort);
    await waitForHealth(service);

    const adminToken = signToken(ADMIN_ID, 'ADMIN', ['appointments:manage']);
    const permissionAliasToken = signToken(ADMIN_ID, 'ADMIN', ['appointments:update']);
    const narrowAdminToken = signToken(ADMIN_ID, 'ADMIN', ['users:read']);
    const userToken = signToken(PATIENT_ONE, 'USER', []);
    const legacyAdminToken = signToken(ADMIN_ID, 'ADMIN', []);

    const doctor = await insertDoctor(client);
    const doctorId = doctor.id;
    const unavailableDoctor = await insertDoctor(client, { status: 'APPROVED', available: false });
    const pendingDoctor = await insertDoctor(client, { status: 'PENDING', available: true });
    const noScheduleDoctor = await insertDoctor(client, { status: 'APPROVED', available: true });
    for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) {
      await insertAvailability(client, doctorId, day, '09:00', '13:00', 30);
    }
    for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) {
      await insertAvailability(client, unavailableDoctor.id, day, '09:00', '12:00', 30);
      await insertAvailability(client, pendingDoctor.id, day, '09:00', '12:00', 30);
    }

    const monday = nextWeekdayDate('Monday');
    const tuesday = nextWeekdayDate('Tuesday');
    const wednesday = nextWeekdayDate('Wednesday');
    const thursday = nextWeekdayDate('Thursday');
    const friday = nextWeekdayDate('Friday');

    // ---------------- Auth & permission enforcement ----------------
    const authFixture = await insertAppointment(client, {
      doctorId,
      userId: PATIENT_ONE,
      status: 'PENDING',
      date: dateOffset(40),
      timeSlot: '08:00',
      startTime: '08:00',
    });

    const noAuth = await apiRequest('PATCH', `/api/v1/admin/appointments/${authFixture.id}/status`, null, {
      status: 'CONFIRMED',
    });
    assert.equal(noAuth.status, 401, JSON.stringify(noAuth.body));

    const userDenied = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${authFixture.id}/status`,
      userToken,
      { status: 'CONFIRMED' },
    );
    assert.equal(userDenied.status, 403, JSON.stringify(userDenied.body));

    const narrowDenied = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${authFixture.id}/status`,
      narrowAdminToken,
      { status: 'CONFIRMED' },
    );
    assert.equal(narrowDenied.status, 403, JSON.stringify(narrowDenied.body));

    const rescheduleDenied = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${authFixture.id}/reschedule`,
      userToken,
      { date: tuesday, time: '10:00' },
    );
    assert.equal(rescheduleDenied.status, 403, JSON.stringify(rescheduleDenied.body));

    // ---------------- Missing / malformed IDs ----------------
    for (const token of [adminToken, legacyAdminToken]) {
      const malformedStatus = await apiRequest('PATCH', '/api/v1/admin/appointments/not-a-uuid/status', token, {
        status: 'CONFIRMED',
      });
      assert.equal(malformedStatus.status, 404, JSON.stringify(malformedStatus.body));

      const unknownStatus = await apiRequest(
        'PATCH',
        `/api/v1/admin/appointments/${UNKNOWN_ID}/status`,
        token,
        { status: 'CONFIRMED' },
      );
      assert.equal(unknownStatus.status, 404, JSON.stringify(unknownStatus.body));

      const malformedReschedule = await apiRequest(
        'PATCH',
        '/api/v1/admin/appointments/not-a-uuid/reschedule',
        token,
        { date: tuesday, time: '10:00' },
      );
      assert.equal(malformedReschedule.status, 404, JSON.stringify(malformedReschedule.body));

      const unknownReschedule = await apiRequest(
        'PATCH',
        `/api/v1/admin/appointments/${UNKNOWN_ID}/reschedule`,
        token,
        { date: tuesday, time: '10:00' },
      );
      assert.equal(unknownReschedule.status, 404, JSON.stringify(unknownReschedule.body));
    }

    // ---------------- Allowed status transitions ----------------
    const pendingToConfirmed = await insertAppointment(client, {
      doctorId,
      userId: PATIENT_ONE,
      status: 'PENDING',
    });
    const confirmedResponse = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${pendingToConfirmed.id}/status`,
      permissionAliasToken,
      { status: 'confirmed' },
    );
    assert.equal(confirmedResponse.status, 200, JSON.stringify(confirmedResponse.body));
    assert.equal(confirmedResponse.body.success, undefined, 'admin response must be raw');
    assert.equal(confirmedResponse.body.id, pendingToConfirmed.id);
    assert.equal(confirmedResponse.body.status, 'CONFIRMED');
    const confirmedRow = await client.query('SELECT * FROM appointments WHERE id = $1', [pendingToConfirmed.id]);
    assert.equal(confirmedRow.rows[0].status, 'CONFIRMED');
    assert.ok(confirmedRow.rows[0].confirmed_at, 'confirmed_at must be set');
    assert.ok(confirmedRow.rows[0].updated_at, 'updated_at must be set');

    const pendingToCompleted = await insertAppointment(client, {
      doctorId,
      userId: PATIENT_THREE,
      status: 'PENDING',
    });
    const completedFromPending = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${pendingToCompleted.id}/status`,
      adminToken,
      { status: 'COMPLETED' },
    );
    assert.equal(completedFromPending.status, 200, JSON.stringify(completedFromPending.body));
    assert.equal(completedFromPending.body.status, 'COMPLETED');
    const completedRow = await client.query('SELECT * FROM appointments WHERE id = $1', [pendingToCompleted.id]);
    assert.equal(completedRow.rows[0].status, 'COMPLETED');
    assert.ok(completedRow.rows[0].completed_at, 'completed_at must be set');
    assert.ok(completedRow.rows[0].confirmed_at, 'confirmed_at must be set on completion');
    const careRow = await client.query(
      'SELECT * FROM doctor_patients WHERE doctor_id = $1 AND patient_user_id = $2',
      [doctorId, PATIENT_THREE],
    );
    assert.equal(careRow.rows.length, 1, 'completion must upsert doctor_patients');

    const pendingToCancelled = await insertAppointment(client, {
      doctorId,
      userId: PATIENT_TWO,
      status: 'PENDING',
    });
    const cancelledFromPending = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${pendingToCancelled.id}/status`,
      adminToken,
      { status: 'CANCELLED', reason: '  Patient requested cancellation  ' },
    );
    assert.equal(cancelledFromPending.status, 200, JSON.stringify(cancelledFromPending.body));
    assert.equal(cancelledFromPending.body.status, 'CANCELLED');
    assert.equal(cancelledFromPending.body.cancellationReason, 'Patient requested cancellation');
    const cancelledRow = await client.query('SELECT * FROM appointments WHERE id = $1', [pendingToCancelled.id]);
    assert.equal(cancelledRow.rows[0].status, 'CANCELLED');
    assert.equal(cancelledRow.rows[0].cancellation_reason, 'Patient requested cancellation');
    assert.ok(cancelledRow.rows[0].cancelled_at, 'cancelled_at must be set');

    const userNotification = await notificationWaiter(
      (item) =>
        item.recipientType === 'USER' &&
        item.metadata?.appointmentId === pendingToCancelled.id &&
        item.type === 'APPOINTMENT_UPDATE',
      'user status notification',
    );
    assert.ok(userNotification, 'patient notification must be sent');
    assert.equal(userNotification.recipientId, PATIENT_TWO);
    assert.equal(userNotification.metadata.status, 'CANCELLED');
    assert.equal(userNotification.metadata.reason, 'Patient requested cancellation');
    assert.equal(userNotification.metadata.reference, pendingToCancelled.reference);

    const doctorNotification = await notificationWaiter(
      (item) =>
        item.recipientType === 'DOCTOR' &&
        item.metadata?.appointmentId === pendingToCancelled.id &&
        item.type === 'APPOINTMENT_UPDATE',
      'doctor status notification',
    );
    assert.ok(doctorNotification, 'doctor notification must be sent');
    assert.equal(doctorNotification.recipientId, doctorId);
    assert.equal(doctorNotification.metadata.status, 'CANCELLED');
    assert.equal(doctorNotification.metadata.reason, 'Patient requested cancellation');

    const cancelAudit = await auditWaiter(
      (item) => item.action === 'ADMIN_APPOINTMENT_CANCELLED' && item.targetId === pendingToCancelled.id,
      'status cancel audit',
    );
    assert.ok(cancelAudit, 'status transition audit must be emitted');
    assert.equal(cancelAudit.actorId, ADMIN_ID);
    assert.equal(cancelAudit.targetType, 'appointment');
    assert.equal(cancelAudit.metadata.previousStatus, 'PENDING');
    assert.equal(cancelAudit.metadata.newStatus, 'CANCELLED');

    const confirmedToCompleted = await insertAppointment(client, {
      doctorId,
      status: 'CONFIRMED',
    });
    const completedFromConfirmed = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${confirmedToCompleted.id}/status`,
      adminToken,
      { status: 'COMPLETED' },
    );
    assert.equal(completedFromConfirmed.status, 200, JSON.stringify(completedFromConfirmed.body));
    assert.equal(completedFromConfirmed.body.status, 'COMPLETED');

    const confirmedToCancelled = await insertAppointment(client, {
      doctorId,
      status: 'CONFIRMED',
    });
    const cancelledFromConfirmed = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${confirmedToCancelled.id}/status`,
      adminToken,
      { status: 'CANCELLED', reason: 'Doctor unavailable' },
    );
    assert.equal(cancelledFromConfirmed.status, 200, JSON.stringify(cancelledFromConfirmed.body));
    assert.equal(cancelledFromConfirmed.body.status, 'CANCELLED');

    const confirmedToNoShow = await insertAppointment(client, {
      doctorId,
      status: 'CONFIRMED',
    });
    const noShowResponse = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${confirmedToNoShow.id}/status`,
      adminToken,
      { status: 'NO_SHOW' },
    );
    assert.equal(noShowResponse.status, 200, JSON.stringify(noShowResponse.body));
    assert.equal(noShowResponse.body.status, 'NO_SHOW');

    // ---------------- Forbidden transitions & validation ----------------
    const forbiddenCases = [
      { status: 'PENDING', target: 'NO_SHOW' },
      { status: 'PENDING', target: 'PENDING' },
      { status: 'CONFIRMED', target: 'PENDING' },
      { status: 'CONFIRMED', target: 'CONFIRMED' },
      { status: 'COMPLETED', target: 'CANCELLED' },
      { status: 'CANCELLED', target: 'CONFIRMED' },
      { status: 'NO_SHOW', target: 'COMPLETED' },
      { status: 'REJECTED', target: 'CONFIRMED' },
    ];
    for (const entry of forbiddenCases) {
      const fixture = await insertAppointment(client, { doctorId, status: entry.status });
      const result = await apiRequest(
        'PATCH',
        `/api/v1/admin/appointments/${fixture.id}/status`,
        adminToken,
        { status: entry.target, reason: 'Forbidden transition test' },
      );
      assert.equal(result.status, 409, `${entry.status} -> ${entry.target}: ${JSON.stringify(result.body)}`);
      const persisted = await client.query('SELECT status FROM appointments WHERE id = $1', [fixture.id]);
      assert.equal(persisted.rows[0].status, entry.status, 'forbidden transition must not mutate status');
    }

    const unsupportedStatus = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${pendingToConfirmed.id}/status`,
      adminToken,
      { status: 'ARCHIVED' },
    );
    assert.equal(unsupportedStatus.status, 400, JSON.stringify(unsupportedStatus.body));

    const missingStatus = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${pendingToConfirmed.id}/status`,
      adminToken,
      {},
    );
    assert.equal(missingStatus.status, 400, JSON.stringify(missingStatus.body));

    const cancellationWithoutReasonFixture = await insertAppointment(client, {
      doctorId,
      status: 'PENDING',
    });
    for (const reason of [undefined, '', '   ']) {
      const result = await apiRequest(
        'PATCH',
        `/api/v1/admin/appointments/${cancellationWithoutReasonFixture.id}/status`,
        adminToken,
        { status: 'CANCELLED', ...(reason === undefined ? {} : { reason }) },
      );
      assert.equal(result.status, 400, JSON.stringify(result.body));
    }
    const unchangedRow = await client.query('SELECT status FROM appointments WHERE id = $1', [
      cancellationWithoutReasonFixture.id,
    ]);
    assert.equal(unchangedRow.rows[0].status, 'PENDING');

    // ---------------- Reschedule validation ----------------
    const rescheduleInvalidDate = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${authFixture.id}/reschedule`,
      adminToken,
      { date: '2030-02-30', time: '10:00' },
    );
    assert.equal(rescheduleInvalidDate.status, 400, JSON.stringify(rescheduleInvalidDate.body));

    const rescheduleMissingDate = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${authFixture.id}/reschedule`,
      adminToken,
      { time: '10:00' },
    );
    assert.equal(rescheduleMissingDate.status, 400, JSON.stringify(rescheduleMissingDate.body));

    const rescheduleBadTime = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${authFixture.id}/reschedule`,
      adminToken,
      { date: tuesday, time: '25:99' },
    );
    assert.equal(rescheduleBadTime.status, 400, JSON.stringify(rescheduleBadTime.body));

    const reschedulePastDate = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${authFixture.id}/reschedule`,
      adminToken,
      { date: dateOffset(-3), time: '10:00', reason: 'Past date attempt' },
    );
    assert.equal(reschedulePastDate.status, 400, JSON.stringify(reschedulePastDate.body));

    const rescheduleBadScheduledAt = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${authFixture.id}/reschedule`,
      adminToken,
      { scheduledAt: 'not-a-date' },
    );
    assert.equal(rescheduleBadScheduledAt.status, 400, JSON.stringify(rescheduleBadScheduledAt.body));

    // Misaligned slot -> 400.
    const rescheduleMisaligned = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${authFixture.id}/reschedule`,
      adminToken,
      { date: monday, time: '10:10', reason: 'Misaligned slot' },
    );
    assert.equal(rescheduleMisaligned.status, 400, JSON.stringify(rescheduleMisaligned.body));

    // No availability on Sunday -> 400.
    const rescheduleNoAvailability = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${authFixture.id}/reschedule`,
      adminToken,
      { date: nextWeekdayDate('Sunday'), time: '10:00' },
    );
    assert.equal(rescheduleNoAvailability.status, 400, JSON.stringify(rescheduleNoAvailability.body));

    const unavailableFixture = await insertAppointment(client, {
      doctorId: unavailableDoctor.id,
      status: 'CONFIRMED',
    });
    const rescheduleUnavailableDoctor = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${unavailableFixture.id}/reschedule`,
      adminToken,
      { date: tuesday, time: '10:00' },
    );
    assert.equal(rescheduleUnavailableDoctor.status, 400, JSON.stringify(rescheduleUnavailableDoctor.body));

    const pendingDoctorFixture = await insertAppointment(client, {
      doctorId: pendingDoctor.id,
      status: 'CONFIRMED',
    });
    const reschedulePendingDoctor = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${pendingDoctorFixture.id}/reschedule`,
      adminToken,
      { date: tuesday, time: '10:00' },
    );
    assert.equal(reschedulePendingDoctor.status, 400, JSON.stringify(reschedulePendingDoctor.body));

    const noScheduleFixture = await insertAppointment(client, {
      doctorId: noScheduleDoctor.id,
      status: 'CONFIRMED',
    });
    const rescheduleNoSchedule = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${noScheduleFixture.id}/reschedule`,
      adminToken,
      { date: tuesday, time: '10:00' },
    );
    assert.equal(rescheduleNoSchedule.status, 400, JSON.stringify(rescheduleNoSchedule.body));

    // Doctor leave conflict -> 409.
    const leaveFixture = await insertAppointment(client, {
      doctorId,
      status: 'CONFIRMED',
    });
    await client.query('INSERT INTO doctor_leaves (doctor_id, leave_date, reason) VALUES ($1,$2,$3)', [
      doctorId,
      thursday,
      'Conference leave',
    ]);
    const rescheduleLeave = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${leaveFixture.id}/reschedule`,
      adminToken,
      { date: thursday, time: '10:00', reason: 'Leave conflict test' },
    );
    assert.equal(rescheduleLeave.status, 409, JSON.stringify(rescheduleLeave.body));

    // Booking overlap conflict -> 409; cancelling the existing appointment frees the slot.
    const conflictFixture = await insertAppointment(client, {
      doctorId,
      status: 'CONFIRMED',
      date: monday,
      timeSlot: '09:00',
      startTime: '09:00',
      meetingLink: 'https://meet.example.test/original',
    });
    const blockingFixture = await insertAppointment(client, {
      doctorId,
      userId: PATIENT_TWO,
      status: 'CONFIRMED',
      date: monday,
      timeSlot: '10:00',
      startTime: '10:00',
    });
    const rescheduleConflict = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${conflictFixture.id}/reschedule`,
      adminToken,
      { date: monday, time: '10:00', reason: 'Overlap attempt' },
    );
    assert.equal(rescheduleConflict.status, 409, JSON.stringify(rescheduleConflict.body));
    const stillOriginal = await client.query('SELECT * FROM appointments WHERE id = $1', [conflictFixture.id]);
    assert.equal(stillOriginal.rows[0].time_slot, '09:00', 'conflict must not change appointment');
    assert.equal(stillOriginal.rows[0].status, 'CONFIRMED');

    // ---------------- Valid reschedule ----------------
    const validRescheduleFixture = await insertAppointment(client, {
      doctorId,
      userId: PATIENT_ONE,
      status: 'PENDING',
      date: monday,
      timeSlot: '09:30',
      startTime: '09:30',
      proposedDate: '2099-01-05',
      proposedTime: '11:00',
      rescheduleNote: 'Old reschedule note',
    });
    const rescheduleResponse = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${validRescheduleFixture.id}/reschedule`,
      adminToken,
      { date: wednesday, time: '10:30', reason: '  Doctor requested change  ' },
    );
    assert.equal(rescheduleResponse.status, 200, JSON.stringify(rescheduleResponse.body));
    assert.equal(rescheduleResponse.body.success, undefined, 'admin response must be raw');
    assert.equal(rescheduleResponse.body.id, validRescheduleFixture.id);
    assert.equal(rescheduleResponse.body.status, 'CONFIRMED');
    assert.equal(rescheduleResponse.body.date, wednesday);
    assert.equal(rescheduleResponse.body.timeSlot, '10:30');
    assert.equal(rescheduleResponse.body.scheduledAt, `${wednesday}T10:30:00.000Z`);

    const rescheduledRow = await client.query('SELECT * FROM appointments WHERE id = $1', [
      validRescheduleFixture.id,
    ]);
    assert.equal(rescheduledRow.rows[0].status, 'CONFIRMED');
    assert.equal(rescheduledRow.rows[0].time_slot, '10:30');
    assert.ok(rescheduledRow.rows[0].confirmed_at, 'reschedule must set confirmed_at');
    assert.equal(rescheduledRow.rows[0].proposed_date, null);
    assert.equal(rescheduledRow.rows[0].proposed_time, null);
    assert.equal(rescheduledRow.rows[0].reschedule_note, null);

    const rescheduleUserNotification = await notificationWaiter(
      (item) =>
        item.recipientType === 'USER' &&
        item.metadata?.appointmentId === validRescheduleFixture.id &&
        item.type === 'APPOINTMENT_CONFIRMATION',
      'user reschedule notification',
    );
    assert.ok(rescheduleUserNotification, 'patient reschedule notification must be sent');
    assert.equal(rescheduleUserNotification.recipientId, PATIENT_ONE);
    assert.equal(rescheduleUserNotification.metadata.status, 'CONFIRMED');
    assert.equal(rescheduleUserNotification.metadata.date, wednesday);
    assert.equal(rescheduleUserNotification.metadata.time, '10:30');
    assert.equal(rescheduleUserNotification.metadata.reason, 'Doctor requested change');
    assert.equal(rescheduleUserNotification.metadata.reference, validRescheduleFixture.reference);

    const rescheduleDoctorNotification = await notificationWaiter(
      (item) =>
        item.recipientType === 'DOCTOR' &&
        item.metadata?.appointmentId === validRescheduleFixture.id &&
        item.type === 'APPOINTMENT_CONFIRMATION',
      'doctor reschedule notification',
    );
    assert.ok(rescheduleDoctorNotification, 'doctor reschedule notification must be sent');
    assert.equal(rescheduleDoctorNotification.recipientId, doctorId);
    assert.equal(rescheduleDoctorNotification.metadata.date, wednesday);
    assert.equal(rescheduleDoctorNotification.metadata.time, '10:30');

    const rescheduleAudit = await auditWaiter(
      (item) =>
        item.action === 'ADMIN_APPOINTMENT_RESCHEDULED' && item.targetId === validRescheduleFixture.id,
      'reschedule audit',
    );
    assert.ok(rescheduleAudit, 'reschedule audit must be emitted');
    assert.equal(rescheduleAudit.actorId, ADMIN_ID);
    assert.equal(rescheduleAudit.metadata.date, wednesday);
    assert.equal(rescheduleAudit.metadata.time, '10:30');
    assert.equal(rescheduleAudit.metadata.previousStatus, 'PENDING');
    assert.equal(rescheduleAudit.metadata.status, 'CONFIRMED');
    assert.equal(rescheduleAudit.metadata.reason, 'Doctor requested change');

    // scheduledAt alias works and rescheduling back into the freed slot now succeeds.
    const scheduledAtResponse = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${conflictFixture.id}/reschedule`,
      adminToken,
      { scheduledAt: `${monday}T11:00:00.000Z`, reason: 'Admin moved appointment' },
    );
    assert.equal(scheduledAtResponse.status, 200, JSON.stringify(scheduledAtResponse.body));
    assert.equal(scheduledAtResponse.body.date, monday);
    assert.equal(scheduledAtResponse.body.timeSlot, '11:00');

    // Overlap after reschedule must still be detected against the moved appointment.
    const overlapAfterMove = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${blockingFixture.id}/reschedule`,
      adminToken,
      { date: monday, time: '11:00', reason: 'Overlap against moved appointment' },
    );
    assert.equal(overlapAfterMove.status, 409, JSON.stringify(overlapAfterMove.body));

    // ---------------- Notification outage resilience ----------------
    failNotifications = true;
    const outageFixture = await insertAppointment(client, {
      doctorId,
      status: 'PENDING',
    });
    const outageResponse = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${outageFixture.id}/status`,
      adminToken,
      { status: 'CONFIRMED' },
    );
    assert.equal(outageResponse.status, 200, JSON.stringify(outageResponse.body));
    assert.equal(outageResponse.body.status, 'CONFIRMED');
    const outageRow = await client.query('SELECT status FROM appointments WHERE id = $1', [outageFixture.id]);
    assert.equal(outageRow.rows[0].status, 'CONFIRMED', 'DB update must persist during notification outage');
    const outageAudit = await auditWaiter(
      (item) => item.action === 'ADMIN_APPOINTMENT_CONFIRMED' && item.targetId === outageFixture.id,
      'outage audit',
    );
    assert.ok(outageAudit, 'audit must still be emitted when notifications fail');
    failNotifications = false;

    // Reschedule during notification outage also succeeds.
    failNotifications = true;
    const outageRescheduleFixture = await insertAppointment(client, {
      doctorId,
      status: 'CONFIRMED',
      date: monday,
      timeSlot: '12:00',
      startTime: '12:00',
    });
    const outageReschedule = await apiRequest(
      'PATCH',
      `/api/v1/admin/appointments/${outageRescheduleFixture.id}/reschedule`,
      adminToken,
      { date: friday, time: '09:00', reason: 'Outage reschedule' },
    );
    assert.equal(outageReschedule.status, 200, JSON.stringify(outageReschedule.body));
    assert.equal(outageReschedule.body.status, 'CONFIRMED');
    assert.equal(outageReschedule.body.date, friday);
    assert.equal(outageReschedule.body.timeSlot, '09:00');
  } finally {
    await stopService(service);
    if (mockServer) {
      await new Promise((resolve) => mockServer.close(resolve));
    }
    try {
      await client.end();
    } catch {}
    try {
      await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await adminClient.end();
    } catch {}
  }
});
