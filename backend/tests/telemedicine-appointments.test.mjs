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
const PORT = 32532;
const USER_A = '44444444-4444-4444-4444-444444444401';
const USER_B = '44444444-4444-4444-4444-444444444402';
const USER_C = '44444444-4444-4444-4444-444444444403';
const DOCTOR_USER = '88888888-8888-8888-8888-000000000001';
const ADMIN_ID = '33333333-3333-3333-3333-333333333301';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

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

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function dateOffset(days) {
  const date = new Date(`${todayIso()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function nextWeekdayDate(day) {
  const today = new Date(`${todayIso()}T00:00:00Z`);
  for (let offset = 0; offset < 7; offset += 1) {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() + offset);
    if (WEEKDAYS[date.getUTCDay()] === day) return date.toISOString().slice(0, 10);
  }
  throw new Error(`Unable to find ${day}`);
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

async function insertDoctor(client, overrides = {}) {
  const doctor = {
    name: 'Dr. Appointment Test',
    fullName: 'Dr. Appointment Test',
    specialization: 'Kaya Chikitsa (General Medicine)',
    registrationNumber: `REG-T3-${randomUUID().slice(0, 12).toUpperCase()}`,
    consultationFee: 850,
    experienceYears: 6,
    rating: 4.6,
    reviewCount: 12,
    status: 'APPROVED',
    available: true,
    avatarUrl: 'https://cdn.example.test/doctor-avatar.png',
    userId: null,
    ...overrides,
  };
  const result = await client.query(
    `INSERT INTO doctor_profiles
       (name, full_name, user_id, specialization, registration_number, consultation_fee, experience_years,
        rating, review_count, verification_status, is_available, qualifications, bio, clinic_address,
        city, state, languages, avatar_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     RETURNING id`,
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
      'Appointment test doctor',
      '1 Test Street',
      'Bengaluru',
      'Karnataka',
      ['English'],
      doctor.avatarUrl,
    ],
  );
  return result.rows[0].id;
}

async function insertAvailability(client, doctorId, day, start = '09:00', end = '13:00', slotMinutes = 30, active = true) {
  await client.query(
    `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_minutes, is_active)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [doctorId, day, start, end, slotMinutes, active],
  );
}

async function insertAppointmentRow(client, values) {
  const row = {
    userId: USER_A,
    doctorId: null,
    date: dateOffset(5),
    timeSlot: '03:00 PM',
    startTime: '15:00',
    mode: 'Video',
    status: 'CONFIRMED',
    fee: 900,
    meetingLink: null,
    notes: null,
    requestedAt: new Date().toISOString(),
    confirmedAt: null,
    completedAt: null,
    cancelledAt: null,
    cancellationReason: null,
    ...values,
  };
  const reference = `APT-T3TEST-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
  const result = await client.query(
    `INSERT INTO appointments
       (reference, user_id, doctor_id, appointment_date, time_slot, appointment_time, mode, consultation_type,
        reason, status, fee, payment_status, meeting_link, notes, requested_at,
        confirmed_at, completed_at, cancelled_at, cancellation_reason)
     VALUES ($1,$2,$3,$4::date,$5,$6::timestamptz,$7,$7,$8,$9,$10,'PENDING',$11,$12,$13,$14,$15,$16,$17)
     RETURNING id, reference`,
    [
      reference,
      row.userId,
      row.doctorId,
      row.date,
      row.timeSlot,
      `${row.date}T${row.startTime}:00Z`,
      row.mode,
      row.notes,
      row.status,
      row.fee,
      row.meetingLink,
      row.notes,
      row.requestedAt,
      row.confirmedAt,
      row.completedAt,
      row.cancelledAt,
      row.cancellationReason,
    ],
  );
  return result.rows[0];
}

test('T3/T4/T5 appointments: booking, my-appointments, cancellation, concurrency, isolation and failures', { timeout: 240_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `telemedicine_appointments_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'telemedicine-t345-'));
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

    const monday = nextWeekdayDate('Monday');
    const tuesday = nextWeekdayDate('Tuesday');
    const thursday = nextWeekdayDate('Thursday');
    const sunday = nextWeekdayDate('Sunday');

    const bookingDoctorId = await insertDoctor(client, { name: 'Dr. Booking Test', fullName: 'Dr. Booking Test', avatarUrl: 'https://cdn.example.test/booking.png' });
    await insertAvailability(client, bookingDoctorId, 'Monday', '09:00', '13:00', 30);
    await insertAvailability(client, bookingDoctorId, 'Tuesday', '09:00', '13:00', 30);

    const pendingDoctorId = await insertDoctor(client, { name: 'Dr. Pending Test', fullName: 'Dr. Pending Test', status: 'PENDING' });
    await insertAvailability(client, pendingDoctorId, 'Monday', '09:00', '10:00', 30);

    const unavailableDoctorId = await insertDoctor(client, { name: 'Dr. Unavailable Test', fullName: 'Dr. Unavailable Test', available: false });
    await insertAvailability(client, unavailableDoctorId, 'Monday', '09:00', '10:00', 30);

    const concurrencyDoctorId = await insertDoctor(client, { name: 'Dr. Concurrency Test', fullName: 'Dr. Concurrency Test', consultationFee: 600 });
    await insertAvailability(client, concurrencyDoctorId, 'Thursday', '11:00', '12:00', 30);

    const userAToken = signToken(USER_A, 'USER');
    const userBToken = signToken(USER_B, 'USER');
    const userCToken = signToken(USER_C, 'USER');
    const doctorToken = signToken(DOCTOR_USER, 'DOCTOR');
    const adminToken = signToken(ADMIN_ID, 'ADMIN');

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

    service = startService(scopedUrl, mockPort);
    await waitForHealth(service);

    // ---------------- T3 booking ----------------
    const bookingBody = {
      doctorId: bookingDoctorId,
      date: monday,
      timeSlot: '10:00 AM - 10:30 AM',
      consultationMode: 'VIDEO',
      notes: 'First visit',
      userId: USER_B,
    };

    const noAuth = await apiRequest('POST', '/api/v1/telemedicine/appointments', null, bookingBody);
    assert.equal(noAuth.status, 401, JSON.stringify(noAuth.body));
    const wrongRoleDoctor = await apiRequest('POST', '/api/v1/telemedicine/appointments', doctorToken, bookingBody);
    assert.equal(wrongRoleDoctor.status, 403, JSON.stringify(wrongRoleDoctor.body));
    const wrongRoleAdmin = await apiRequest('POST', '/api/v1/telemedicine/appointments', adminToken, bookingBody);
    assert.equal(wrongRoleAdmin.status, 403, JSON.stringify(wrongRoleAdmin.body));

    const valid = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, bookingBody);
    assert.equal(valid.status, 201, JSON.stringify(valid.body));
    assert.equal(valid.body.success, true);
    const booked = valid.body.data;
    assert.equal(booked.userId, USER_A, 'patient identity must come from token, not body');
    assert.equal(booked.doctorId, bookingDoctorId);
    assert.equal(booked.doctorName, 'Dr. Booking Test');
    assert.equal(booked.doctorSpecialization, 'Kaya Chikitsa (General Medicine)');
    assert.equal(booked.doctorAvatarUrl, 'https://cdn.example.test/booking.png');
    assert.equal(booked.date, monday);
    assert.equal(booked.timeSlot, '10:00 AM - 10:30 AM');
    assert.equal(booked.consultationMode, 'Video Consultation');
    assert.equal(booked.status, 'Pending');
    assert.equal(booked.feePaidINR, 850);
    assert.equal(booked.notes, 'First visit');
    assert.equal(typeof booked.reference, 'string');
    assert.match(booked.reference, /^APT-[A-Z0-9]+$/);
    assert.ok(!Number.isNaN(new Date(booked.createdAt).getTime()));
    assert.ok(!('meetingLink' in booked), 'pending appointments must not expose meetingLink');
    for (const key of ['id', 'userId', 'doctorId', 'doctorName', 'doctorSpecialization', 'doctorAvatarUrl', 'date', 'timeSlot', 'consultationMode', 'status', 'feePaidINR', 'createdAt']) {
      assert.ok(key in booked, `missing Appointment field ${key}`);
    }

    const bookingRow = (await client.query('SELECT appointment_date::text AS appointment_date_text, * FROM appointments WHERE id = $1', [booked.id])).rows[0];
    assert.equal(bookingRow.status, 'PENDING');
    assert.equal(bookingRow.user_id, USER_A);
    assert.equal(bookingRow.reference, booked.reference);
    assert.equal(Number(bookingRow.fee), 850);
    assert.equal(bookingRow.mode, 'Video');
    assert.equal(bookingRow.appointment_date_text, monday);

    const bookingNotification = await notificationWaiter(
      (item) => item.type === 'APPOINTMENT_REQUEST' && item.metadata?.appointmentId === booked.id,
      'T3 doctor notification',
    );
    assert.equal(bookingNotification.recipientType, 'DOCTOR');
    assert.equal(bookingNotification.recipientId, bookingDoctorId);
    const bookingAudit = await auditWaiter(
      (item) => item.action === 'APPOINTMENT_BOOKED' && item.targetId === booked.id,
      'T3 audit event',
    );
    assert.equal(bookingAudit.actorId, USER_A);

    // Fee snapshot survives later doctor fee changes.
    await client.query('UPDATE doctor_profiles SET consultation_fee = 999 WHERE id = $1', [bookingDoctorId]);
    const snapshotList = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?limit=100', userAToken);
    assert.equal(snapshotList.status, 200, JSON.stringify(snapshotList.body));
    const snapshotItem = snapshotList.body.data.find((item) => item.id === booked.id);
    assert.equal(snapshotItem.feePaidINR, 850, 'fee must be snapshotted at booking time');
    const bookingRowAfterFeeChange = (await client.query('SELECT fee FROM appointments WHERE id = $1', [booked.id])).rows[0];
    assert.equal(Number(bookingRowAfterFeeChange.fee), 850);

    const invalidMode = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
      doctorId: bookingDoctorId,
      date: monday,
      timeSlot: '11:00 AM - 11:30 AM',
      consultationMode: 'TELEPATHY',
    });
    assert.equal(invalidMode.status, 400, JSON.stringify(invalidMode.body));

    const pendingDoctorBook = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
      doctorId: pendingDoctorId,
      date: monday,
      timeSlot: '09:00 AM - 09:30 AM',
      consultationMode: 'VIDEO',
    });
    assert.equal(pendingDoctorBook.status, 400, JSON.stringify(pendingDoctorBook.body));

    const unavailableBook = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
      doctorId: unavailableDoctorId,
      date: monday,
      timeSlot: '09:00 AM - 09:30 AM',
      consultationMode: 'VIDEO',
    });
    assert.equal(unavailableBook.status, 400, JSON.stringify(unavailableBook.body));

    const misaligned = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
      doctorId: bookingDoctorId,
      date: monday,
      timeSlot: '09:15 AM - 09:45 AM',
      consultationMode: 'VIDEO',
    });
    assert.equal(misaligned.status, 400, JSON.stringify(misaligned.body));

    const wrongDuration = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
      doctorId: bookingDoctorId,
      date: monday,
      timeSlot: '09:00 AM - 09:45 AM',
      consultationMode: 'VIDEO',
    });
    assert.equal(wrongDuration.status, 400, JSON.stringify(wrongDuration.body));

    const noAvailabilityDay = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
      doctorId: bookingDoctorId,
      date: sunday,
      timeSlot: '09:00 AM - 09:30 AM',
      consultationMode: 'VIDEO',
    });
    assert.equal(noAvailabilityDay.status, 400, JSON.stringify(noAvailabilityDay.body));

    const leaveResult = await client.query(
      `INSERT INTO doctor_leaves (doctor_id, leave_date, reason) VALUES ($1,$2,$3) RETURNING id`,
      [bookingDoctorId, tuesday, 'T3 leave test'],
    );
    const leaveBook = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
      doctorId: bookingDoctorId,
      date: tuesday,
      timeSlot: '09:00 AM - 09:30 AM',
      consultationMode: 'VIDEO',
    });
    assert.equal(leaveBook.status, 409, JSON.stringify(leaveBook.body));
    await client.query('DELETE FROM doctor_leaves WHERE id = $1', [leaveResult.rows[0].id]);

    const duplicate = await apiRequest('POST', '/api/v1/telemedicine/appointments', userBToken, {
      doctorId: bookingDoctorId,
      date: monday,
      timeSlot: '10:00 AM - 10:30 AM',
      consultationMode: 'VIDEO',
    });
    assert.equal(duplicate.status, 409, JSON.stringify(duplicate.body));
    const activeSlotCount = await client.query(
      `SELECT COUNT(*)::int AS count FROM appointments
        WHERE doctor_id = $1 AND appointment_date = $2::date AND time_slot = $3
          AND status NOT IN ('CANCELLED','REJECTED','NO_SHOW')`,
      [bookingDoctorId, monday, '10:00 AM - 10:30 AM'],
    );
    assert.equal(activeSlotCount.rows[0].count, 1);

    const inPerson = await apiRequest('POST', '/api/v1/telemedicine/appointments', userBToken, {
      doctorId: bookingDoctorId,
      date: monday,
      timeSlot: '11:00 AM - 11:30 AM',
      consultationMode: 'IN_PERSON',
    });
    assert.equal(inPerson.status, 201, JSON.stringify(inPerson.body));
    assert.equal(inPerson.body.data.consultationMode, 'In-Clinic Visit');
    const inPersonRow = (await client.query('SELECT mode FROM appointments WHERE id = $1', [inPerson.body.data.id])).rows[0];
    assert.equal(inPersonRow.mode, 'In-Clinic');

    // Notification failure must not prevent booking.
    notificationsDown = true;
    const bookingDuringOutage = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
      doctorId: bookingDoctorId,
      date: monday,
      timeSlot: '11:30 AM',
      consultationMode: 'VIDEO',
      notes: 'Notification outage booking',
    });
    assert.equal(bookingDuringOutage.status, 201, JSON.stringify(bookingDuringOutage.body));
    notificationsDown = false;
    const outageRow = (await client.query('SELECT status FROM appointments WHERE id = $1', [bookingDuringOutage.body.data.id])).rows[0];
    assert.equal(outageRow.status, 'PENDING');

    // Concurrent double booking must yield exactly one success.
    const [concurrentA, concurrentB] = await Promise.all([
      apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
        doctorId: concurrencyDoctorId,
        date: thursday,
        timeSlot: '11:00 AM - 11:30 AM',
        consultationMode: 'VIDEO',
      }),
      apiRequest('POST', '/api/v1/telemedicine/appointments', userBToken, {
        doctorId: concurrencyDoctorId,
        date: thursday,
        timeSlot: '11:00 AM - 11:30 AM',
        consultationMode: 'VIDEO',
      }),
    ]);
    assert.deepEqual([concurrentA.status, concurrentB.status].sort((a, b) => a - b), [201, 409], `${JSON.stringify(concurrentA.body)} ${JSON.stringify(concurrentB.body)}`);
    const concurrentRows = await client.query(
      `SELECT user_id FROM appointments
        WHERE doctor_id = $1 AND appointment_date = $2::date
          AND status NOT IN ('CANCELLED','REJECTED','NO_SHOW')`,
      [concurrencyDoctorId, thursday],
    );
    assert.equal(concurrentRows.rows.length, 1, 'only one concurrent booking may persist');
    assert.equal(concurrentRows.rows[0].user_id, concurrentA.status === 201 ? USER_A : USER_B);

    // ---------------- T4 my appointments ----------------
    const direct = {
      confirmedValid: await insertAppointmentRow(client, {
        userId: USER_A,
        doctorId: bookingDoctorId,
        date: dateOffset(10),
        timeSlot: '03:00 PM - 03:30 PM',
        startTime: '15:00',
        status: 'CONFIRMED',
        fee: 777,
        meetingLink: 'https://meet.example.test/room/valid-123',
        notes: 'Video follow-up',
        confirmedAt: new Date().toISOString(),
        requestedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      }),
      confirmedInvalid: await insertAppointmentRow(client, {
        userId: USER_A,
        doctorId: bookingDoctorId,
        date: dateOffset(11),
        timeSlot: '04:00 PM - 04:30 PM',
        startTime: '16:00',
        status: 'CONFIRMED',
        fee: 778,
        meetingLink: 'javascript:alert(1)',
        requestedAt: new Date(Date.now() - 4 * 60_000).toISOString(),
      }),
      pendingWithLink: await insertAppointmentRow(client, {
        userId: USER_A,
        doctorId: bookingDoctorId,
        date: dateOffset(12),
        timeSlot: '05:00 PM - 05:30 PM',
        startTime: '17:00',
        status: 'PENDING',
        fee: 779,
        meetingLink: 'https://meet.example.test/room/pending',
        notes: 'Pending no link',
        requestedAt: new Date(Date.now() - 3 * 60_000).toISOString(),
      }),
      completed: await insertAppointmentRow(client, {
        userId: USER_A,
        doctorId: bookingDoctorId,
        date: dateOffset(-10),
        timeSlot: '09:00 AM - 09:30 AM',
        startTime: '09:00',
        status: 'COMPLETED',
        fee: 700,
        meetingLink: 'https://meet.example.test/room/completed',
        completedAt: new Date().toISOString(),
        requestedAt: new Date(Date.now() - 20 * 60_000).toISOString(),
      }),
      cancelled: await insertAppointmentRow(client, {
        userId: USER_A,
        doctorId: bookingDoctorId,
        date: dateOffset(-11),
        timeSlot: '09:30 AM - 10:00 AM',
        startTime: '09:30',
        status: 'CANCELLED',
        fee: 701,
        meetingLink: 'https://meet.example.test/room/cancelled',
        cancelledAt: new Date().toISOString(),
        cancellationReason: 'Earlier cancellation',
        requestedAt: new Date(Date.now() - 21 * 60_000).toISOString(),
      }),
      otherUser: await insertAppointmentRow(client, {
        userId: USER_B,
        doctorId: concurrencyDoctorId,
        date: dateOffset(13),
        timeSlot: '10:00 AM - 10:30 AM',
        startTime: '10:00',
        status: 'CONFIRMED',
        fee: 601,
        meetingLink: 'https://meet.example.test/room/user-b',
        requestedAt: new Date(Date.now() - 2 * 60_000).toISOString(),
      }),
    };

    const myList = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?limit=100', userAToken);
    assert.equal(myList.status, 200, JSON.stringify(myList.body));
    const myItems = myList.body.data;
    assert.ok(Array.isArray(myItems));
    assert.equal(myList.body.meta.total, myItems.length);
    const expectedInitialUserACount = 7 + (concurrentA.status === 201 ? 1 : 0);
    assert.equal(myItems.length, expectedInitialUserACount);
    assert.ok(!myItems.some((item) => item.id === direct.otherUser.id), 'must not expose another patient appointment');
    assert.ok(myItems.every((item) => item.userId === USER_A));
    for (const item of myItems) {
      assert.equal(typeof item.id, 'string');
      assert.equal(typeof item.reference, 'string');
      assert.equal(typeof item.doctorName, 'string');
      assert.equal(typeof item.doctorSpecialization, 'string');
      assert.equal(typeof item.doctorAvatarUrl, 'string');
      assert.equal(typeof item.date, 'string');
      assert.equal(typeof item.timeSlot, 'string');
      assert.ok(['Video Consultation', 'In-Clinic Visit', 'Audio/Chat'].includes(item.consultationMode));
      assert.ok(['Confirmed', 'Pending', 'Completed', 'Cancelled'].includes(item.status));
      assert.equal(typeof item.feePaidINR, 'number');
      assert.equal(typeof item.createdAt, 'string');
      assert.ok(!('patient_email' in item));
      assert.ok(!('doctor_email' in item));
    }
    const byId = new Map(myItems.map((item) => [item.id, item]));
    assert.equal(byId.get(direct.confirmedValid.id).status, 'Confirmed');
    assert.equal(byId.get(direct.confirmedValid.id).meetingLink, 'https://meet.example.test/room/valid-123');
    assert.equal(byId.get(direct.confirmedInvalid.id).status, 'Confirmed');
    assert.ok(!('meetingLink' in byId.get(direct.confirmedInvalid.id)), 'invalid meetingLink must be hidden');
    assert.equal(byId.get(direct.pendingWithLink.id).status, 'Pending');
    assert.ok(!('meetingLink' in byId.get(direct.pendingWithLink.id)), 'pending appointment must hide meetingLink');
    assert.equal(byId.get(direct.completed.id).status, 'Completed');
    assert.ok(!('meetingLink' in byId.get(direct.completed.id)), 'completed appointment must hide meetingLink');
    assert.equal(byId.get(direct.cancelled.id).status, 'Cancelled');
    assert.equal(byId.get(direct.cancelled.id).cancellationReason, 'Earlier cancellation');
    assert.ok(byId.get(direct.cancelled.id).cancelledAt);

    const dbStatuses = await client.query('SELECT id, status FROM appointments WHERE id = ANY($1::uuid[])', [[direct.confirmedValid.id, direct.completed.id, direct.cancelled.id]]);
    const statusMap = new Map(dbStatuses.rows.map((row) => [row.id, row.status]));
    assert.equal(statusMap.get(direct.confirmedValid.id), 'CONFIRMED');
    assert.equal(statusMap.get(direct.completed.id), 'COMPLETED');
    assert.equal(statusMap.get(direct.cancelled.id), 'CANCELLED');

    const confirmedFilter = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?status=CONFIRMED&limit=100', userAToken);
    assert.equal(confirmedFilter.status, 200, JSON.stringify(confirmedFilter.body));
    assert.ok(confirmedFilter.body.data.length >= 2);
    assert.ok(confirmedFilter.body.data.every((item) => item.status === 'Confirmed'));
    assert.ok(confirmedFilter.body.data.some((item) => item.id === direct.confirmedValid.id));
    assert.ok(!confirmedFilter.body.data.some((item) => item.id === direct.pendingWithLink.id));

    const frontendStatusFilter = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?status=Confirmed&limit=100', userAToken);
    assert.equal(frontendStatusFilter.status, 200, JSON.stringify(frontendStatusFilter.body));
    assert.deepEqual(
      frontendStatusFilter.body.data.map((item) => item.id).sort(),
      confirmedFilter.body.data.map((item) => item.id).sort(),
    );

    const upcomingFilter = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?tab=upcoming&limit=100', userAToken);
    assert.equal(upcomingFilter.status, 200, JSON.stringify(upcomingFilter.body));
    assert.ok(upcomingFilter.body.data.length >= 3);
    assert.ok(upcomingFilter.body.data.every((item) => ['Pending', 'Confirmed'].includes(item.status)));
    assert.ok(upcomingFilter.body.data.some((item) => item.id === booked.id));
    assert.ok(!upcomingFilter.body.data.some((item) => item.id === direct.completed.id));

    const completedFilter = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?status=completed&limit=100', userAToken);
    assert.equal(completedFilter.status, 200, JSON.stringify(completedFilter.body));
    assert.deepEqual(completedFilter.body.data.map((item) => item.id), [direct.completed.id]);

    const cancelledFilter = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?filter=cancelled&limit=100', userAToken);
    assert.equal(cancelledFilter.status, 200, JSON.stringify(cancelledFilter.body));
    assert.ok(cancelledFilter.body.data.some((item) => item.id === direct.cancelled.id));
    assert.ok(cancelledFilter.body.data.every((item) => item.status === 'Cancelled'));

    const pastFilter = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?tab=past&limit=100', userAToken);
    assert.equal(pastFilter.status, 200, JSON.stringify(pastFilter.body));
    assert.ok(pastFilter.body.data.some((item) => item.id === direct.completed.id));
    assert.ok(pastFilter.body.data.some((item) => item.id === direct.cancelled.id));
    assert.ok(!pastFilter.body.data.some((item) => item.id === direct.confirmedValid.id));

    const pageOne = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?page=1&limit=2', userAToken);
    assert.equal(pageOne.status, 200, JSON.stringify(pageOne.body));
    assert.equal(pageOne.body.data.length, 2);
    assert.equal(pageOne.body.meta.page, 1);
    assert.equal(pageOne.body.meta.pageSize, 2);
    assert.equal(pageOne.body.meta.total, myItems.length);
    const pageTwo = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?page=2&limit=2', userAToken);
    assert.equal(pageTwo.status, 200, JSON.stringify(pageTwo.body));
    assert.equal(pageTwo.body.data.length, 2);
    assert.equal(pageTwo.body.meta.page, 2);
    const pageOneIds = new Set(pageOne.body.data.map((item) => item.id));
    assert.ok(pageTwo.body.data.every((item) => !pageOneIds.has(item.id)));
    const outOfRange = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?page=99&limit=2', userAToken);
    assert.equal(outOfRange.status, 200, JSON.stringify(outOfRange.body));
    assert.deepEqual(outOfRange.body.data, []);
    assert.equal(outOfRange.body.meta.total, myItems.length);

    const newestSorted = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?sort=newest&limit=100', userAToken);
    assert.equal(newestSorted.status, 200, JSON.stringify(newestSorted.body));
    for (let index = 1; index < newestSorted.body.data.length; index += 1) {
      const previous = new Date(newestSorted.body.data[index - 1].createdAt).getTime();
      const current = new Date(newestSorted.body.data[index].createdAt).getTime();
      assert.ok(previous >= current, 'sort=newest must order by descending createdAt');
    }

    const userBList = await apiRequest('GET', '/api/v1/telemedicine/appointments/my?limit=100', userBToken);
    assert.equal(userBList.status, 200, JSON.stringify(userBList.body));
    assert.ok(userBList.body.data.length >= 1);
    assert.ok(userBList.body.data.every((item) => item.userId === USER_B));
    assert.ok(userBList.body.data.some((item) => item.id === direct.otherUser.id));
    assert.ok(!userBList.body.data.some((item) => item.id === booked.id));

    const emptyList = await apiRequest('GET', '/api/v1/telemedicine/appointments/my', userCToken);
    assert.equal(emptyList.status, 200, JSON.stringify(emptyList.body));
    assert.deepEqual(emptyList.body.data, []);
    assert.equal(emptyList.body.meta.total, 0);

    const myNoAuth = await apiRequest('GET', '/api/v1/telemedicine/appointments/my', null);
    assert.equal(myNoAuth.status, 401);
    const myWrongRole = await apiRequest('GET', '/api/v1/telemedicine/appointments/my', doctorToken);
    assert.equal(myWrongRole.status, 403);

    // ---------------- T5 cancel appointment ----------------
    const cancelPending = await apiRequest('POST', `/api/v1/telemedicine/appointments/${booked.id}/cancel`, userAToken, {
      reason: 'Doctor unavailable',
    });
    assert.equal(cancelPending.status, 200, JSON.stringify(cancelPending.body));
    assert.equal(cancelPending.body.success, true);
    assert.equal(cancelPending.body.data.id, booked.id);
    assert.equal(cancelPending.body.data.status, 'Cancelled');
    assert.equal(cancelPending.body.data.cancellationReason, 'Doctor unavailable');
    assert.ok(cancelPending.body.data.cancelledAt);
    assert.ok(!('meetingLink' in cancelPending.body.data));
    const cancelledRow = (await client.query('SELECT status, cancellation_reason, cancelled_at, meeting_link FROM appointments WHERE id = $1', [booked.id])).rows[0];
    assert.equal(cancelledRow.status, 'CANCELLED');
    assert.equal(cancelledRow.cancellation_reason, 'Doctor unavailable');
    assert.ok(cancelledRow.cancelled_at);
    assert.equal(cancelledRow.meeting_link, null);
    const cancelNotification = await notificationWaiter(
      (item) => item.type === 'APPOINTMENT_CANCELLATION' && item.metadata?.appointmentId === booked.id,
      'T5 cancellation notification',
    );
    assert.equal(cancelNotification.recipientType, 'DOCTOR');
    assert.equal(cancelNotification.recipientId, bookingDoctorId);
    const cancelAudit = await auditWaiter(
      (item) => item.action === 'APPOINTMENT_CANCELLED' && item.targetId === booked.id,
      'T5 cancellation audit',
    );
    assert.equal(cancelAudit.actorId, USER_A);

    const repeatCancel = await apiRequest('POST', `/api/v1/telemedicine/appointments/${booked.id}/cancel`, userAToken, {
      reason: 'Second attempt',
    });
    assert.equal(repeatCancel.status, 409, JSON.stringify(repeatCancel.body));
    const repeatRow = (await client.query('SELECT status, cancellation_reason FROM appointments WHERE id = $1', [booked.id])).rows[0];
    assert.equal(repeatRow.status, 'CANCELLED');
    assert.equal(repeatRow.cancellation_reason, 'Doctor unavailable');

    const cancelConfirmed = await apiRequest('POST', `/api/v1/telemedicine/appointments/${direct.confirmedValid.id}/cancel`, userAToken, {
      reason: 'Feeling better',
    });
    assert.equal(cancelConfirmed.status, 200, JSON.stringify(cancelConfirmed.body));
    assert.equal(cancelConfirmed.body.data.status, 'Cancelled');
    assert.equal(cancelConfirmed.body.data.cancellationReason, 'Feeling better');
    assert.ok(!('meetingLink' in cancelConfirmed.body.data));
    const confirmedCancelledRow = (await client.query('SELECT status, cancelled_at, cancellation_reason FROM appointments WHERE id = $1', [direct.confirmedValid.id])).rows[0];
    assert.equal(confirmedCancelledRow.status, 'CANCELLED');
    assert.ok(confirmedCancelledRow.cancelled_at);
    assert.equal(confirmedCancelledRow.cancellation_reason, 'Feeling better');

    const cancelCompleted = await apiRequest('POST', `/api/v1/telemedicine/appointments/${direct.completed.id}/cancel`, userAToken, {
      reason: 'Too late',
    });
    assert.equal(cancelCompleted.status, 409, JSON.stringify(cancelCompleted.body));
    const completedRow = (await client.query('SELECT status, cancelled_at FROM appointments WHERE id = $1', [direct.completed.id])).rows[0];
    assert.equal(completedRow.status, 'COMPLETED');
    assert.equal(completedRow.cancelled_at, null);

    const cancelOtherUsers = await apiRequest('POST', `/api/v1/telemedicine/appointments/${direct.pendingWithLink.id}/cancel`, userBToken, {
      reason: 'Not mine',
    });
    assert.equal(cancelOtherUsers.status, 404, JSON.stringify(cancelOtherUsers.body));
    const otherStillPending = (await client.query('SELECT status FROM appointments WHERE id = $1', [direct.pendingWithLink.id])).rows[0];
    assert.equal(otherStillPending.status, 'PENDING');

    const cancelNoAuth = await apiRequest('POST', `/api/v1/telemedicine/appointments/${direct.pendingWithLink.id}/cancel`, null, {});
    assert.equal(cancelNoAuth.status, 401);
    const cancelWrongRole = await apiRequest('POST', `/api/v1/telemedicine/appointments/${direct.pendingWithLink.id}/cancel`, doctorToken, {});
    assert.equal(cancelWrongRole.status, 403);

    // Notification failure must not prevent cancellation.
    notificationsDown = true;
    const outageBooking = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
      doctorId: bookingDoctorId,
      date: tuesday,
      timeSlot: '10:00 AM - 10:30 AM',
      consultationMode: 'VIDEO',
    });
    assert.equal(outageBooking.status, 201, JSON.stringify(outageBooking.body));
    const outageCancel = await apiRequest('POST', `/api/v1/telemedicine/appointments/${outageBooking.body.data.id}/cancel`, userAToken, {
      reason: 'Outage cancellation',
    });
    assert.equal(outageCancel.status, 200, JSON.stringify(outageCancel.body));
    assert.equal(outageCancel.body.data.status, 'Cancelled');
    notificationsDown = false;
    const outageCancelledRow = (await client.query('SELECT status, cancellation_reason FROM appointments WHERE id = $1', [outageBooking.body.data.id])).rows[0];
    assert.equal(outageCancelledRow.status, 'CANCELLED');
    assert.equal(outageCancelledRow.cancellation_reason, 'Outage cancellation');

    // Race-safe cancellation: two concurrent cancels yield one success and one conflict.
    const raceBooking = await apiRequest('POST', '/api/v1/telemedicine/appointments', userAToken, {
      doctorId: bookingDoctorId,
      date: monday,
      timeSlot: '12:00 PM - 12:30 PM',
      consultationMode: 'VIDEO',
    });
    assert.equal(raceBooking.status, 201, JSON.stringify(raceBooking.body));
    const raceId = raceBooking.body.data.id;
    const [raceA, raceB] = await Promise.all([
      apiRequest('POST', `/api/v1/telemedicine/appointments/${raceId}/cancel`, userAToken, { reason: 'Race A' }),
      apiRequest('POST', `/api/v1/telemedicine/appointments/${raceId}/cancel`, userAToken, { reason: 'Race B' }),
    ]);
    assert.deepEqual([raceA.status, raceB.status].sort((a, b) => a - b), [200, 409], `${JSON.stringify(raceA.body)} ${JSON.stringify(raceB.body)}`);
    const raceRow = (await client.query('SELECT status, cancelled_at FROM appointments WHERE id = $1', [raceId])).rows[0];
    assert.equal(raceRow.status, 'CANCELLED');
    assert.ok(raceRow.cancelled_at);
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
