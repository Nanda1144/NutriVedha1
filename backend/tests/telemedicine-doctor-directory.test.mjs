import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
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
const PATIENT_ID = '44444444-4444-4444-4444-444444444401';
const DOCTOR_ONE = '77777777-7777-7777-7777-000000000001';
const DOCTOR_TWO = '77777777-7777-7777-7777-000000000002';
const DOCTOR_THREE = '77777777-7777-7777-7777-000000000003';
const PORT = 32531;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DOCTOR_KEYS = [
  'about',
  'availableDays',
  'availableSlots',
  'avatarUrl',
  'clinicAddress',
  'consultationFeeINR',
  'experienceYears',
  'id',
  'languages',
  'name',
  'rating',
  'registrationNumber',
  'reviewCount',
  'specialization',
  'title',
].sort();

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
    { expiresIn: '10m' },
  );
}

function nextWeekdayDate(day) {
  const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  for (let offset = 0; offset < 7; offset += 1) {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() + offset);
    if (WEEKDAYS[date.getUTCDay()] === day) return date.toISOString().slice(0, 10);
  }
  throw new Error(`Unable to find ${day} in the next 7 days`);
}

function startService(databaseUrl) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.join(backendDir, 'services/telemedicine'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: databaseUrl,
      PORT: String(PORT),
      TELEMEDICINE_SERVICE_PORT: String(PORT),
      TRUST_GATEWAY_HEADERS: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let output = '';
  const collect = (chunk) => {
    output += chunk.toString();
    if (output.length > 40_000) output = output.slice(-20_000);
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
      throw new Error(`telemedicine service exited early (${service.child.exitCode})\n${service.getOutput()}`);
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
  throw new Error(`telemedicine service did not become healthy: ${problem}\n${service.getOutput()}`);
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

async function listDoctors(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const response = await fetch(`http://127.0.0.1:${PORT}/api/v1/telemedicine/doctors?${search.toString()}`);
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function insertDoctor(client, overrides = {}) {
  const doctor = {
    name: 'Dr. Test Candidate',
    fullName: 'Dr. Test Candidate',
    specialization: 'Kaya Chikitsa (General Medicine)',
    registrationNumber: `REG-T1-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    consultationFee: 500,
    experienceYears: 5,
    rating: 4.5,
    reviewCount: 10,
    status: 'APPROVED',
    available: true,
    ...overrides,
  };
  const result = await client.query(
    `INSERT INTO doctor_profiles
       (name, full_name, specialization, registration_number, consultation_fee, experience_years,
        rating, review_count, verification_status, is_available, qualifications, bio, clinic_address, city, state, languages)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     RETURNING id`,
    [
      doctor.name,
      doctor.fullName,
      doctor.specialization,
      doctor.registrationNumber,
      doctor.consultationFee,
      doctor.experienceYears,
      doctor.rating,
      doctor.reviewCount,
      doctor.status,
      doctor.available,
      'BAMS',
      'Directory test doctor',
      '1 Test Street',
      'Bengaluru',
      'Karnataka',
      ['English'],
    ],
  );
  return result.rows[0].id;
}

async function insertAvailability(client, doctorId, day, start = '09:00', end = '10:00', slotMinutes = 30, active = true) {
  await client.query(
    `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_minutes, is_active)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [doctorId, day, start, end, slotMinutes, active],
  );
}

test('T1 public approved doctor directory filters, sorts, paginates and computes bookable availability', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `telemedicine_t1_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'telemedicine-t1-temp-'));
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  let service;

  try {
    await adminClient.connect();
    await ensureSharedExtensions(adminClient);
    await adminClient.query(`CREATE SCHEMA "${schema}"`);
    await scopedClient.connect();
    await scopedClient.query(`SET search_path TO "${schema}", public`);

    const initialSql = await fs.readFile(path.join(repoRoot, 'database/schema/initial_schema.sql'), 'utf8');
    await scopedClient.query(initialSql);
    const migrated = runMigrations(scopedUrl);
    assert.equal(migrated.status, 0, `${migrated.stdout}\n${migrated.stderr}`);
    const seedSql = await fs.readFile(path.join(repoRoot, 'database/seed/seed.sql'), 'utf8');
    await scopedClient.query(seedSql);

    const targetDay = 'Wednesday';
    const targetDate = nextWeekdayDate(targetDay);
    const mondayDate = nextWeekdayDate('Monday');
    const soloDoctorId = await insertDoctor(scopedClient, {
      name: 'Dr. Solo Slot',
      fullName: 'Dr. Solo Slot',
      registrationNumber: 'REG-T1-SOLO-001',
      consultationFee: 100,
      experienceYears: 2,
      rating: 4.0,
      reviewCount: 3,
      specialization: 'Ayurvedic Dietetics',
    });
    await insertAvailability(scopedClient, soloDoctorId, targetDay, '09:00', '09:30', 30);

    const pendingDoctorId = await insertDoctor(scopedClient, {
      name: 'Dr. Pending Approval',
      fullName: 'Dr. Pending Approval',
      registrationNumber: 'REG-T1-PENDING-001',
      status: 'PENDING',
    });
    await insertAvailability(scopedClient, pendingDoctorId, targetDay, '11:00', '12:00', 30);
    const unavailableDoctorId = await insertDoctor(scopedClient, {
      name: 'Dr. Unavailable',
      fullName: 'Dr. Unavailable',
      registrationNumber: 'REG-T1-UNAVAILABLE-001',
      available: false,
    });
    await insertAvailability(scopedClient, unavailableDoctorId, targetDay, '11:00', '12:00', 30);
    const noAvailabilityDoctorId = await insertDoctor(scopedClient, {
      name: 'Dr. No Schedule',
      fullName: 'Dr. No Schedule',
      registrationNumber: 'REG-T1-NOSCHEDULE-001',
    });
    const inactiveOnlyDoctorId = await insertDoctor(scopedClient, {
      name: 'Dr. Inactive Schedule',
      fullName: 'Dr. Inactive Schedule',
      registrationNumber: 'REG-T1-INACTIVE-001',
    });
    await insertAvailability(scopedClient, inactiveOnlyDoctorId, targetDay, '11:00', '12:00', 30, false);

    service = startService(scopedUrl);
    await waitForHealth(service);

    const all = await listDoctors();
    assert.equal(all.response.status, 200, `${JSON.stringify(all.body)}\n${service.getOutput()}`);
    assert.equal(all.body.success, true);
    const allIds = all.body.data.map((doctor) => doctor.id);
    assert.equal(all.body.meta.total, 4, JSON.stringify(allIds));
    assert.equal(allIds.length, 4);
    assert.ok(allIds.includes(DOCTOR_ONE));
    assert.ok(allIds.includes(DOCTOR_TWO));
    assert.ok(allIds.includes(DOCTOR_THREE));
    assert.ok(allIds.includes(soloDoctorId));
    for (const excluded of [pendingDoctorId, unavailableDoctorId, noAvailabilityDoctorId, inactiveOnlyDoctorId]) {
      assert.ok(!allIds.includes(excluded), `doctor ${excluded} must not appear in the public directory`);
    }

    const doctorOne = all.body.data.find((doctor) => doctor.id === DOCTOR_ONE);
    assert.deepEqual(Object.keys(doctorOne).sort(), DOCTOR_KEYS);
    assert.equal(doctorOne.name, 'Dr. Ananya Sharma');
    assert.equal(doctorOne.consultationFeeINR, 799);
    assert.equal(doctorOne.rating, 4.9);
    assert.equal(doctorOne.reviewCount, 128);
    assert.equal(doctorOne.avatarUrl, '');
    assert.ok(Array.isArray(doctorOne.availableDays));
    assert.ok(Array.isArray(doctorOne.availableSlots));
    assert.ok(doctorOne.availableDays.includes('Monday'));
    assert.ok(doctorOne.availableSlots.includes('09:00 AM'));
    assert.ok(doctorOne.availableSlots.includes('04:30 PM'));
    for (const hidden of ['verification_status', 'verification_remarks', 'admin_notes', 'email', 'mobile', 'is_available']) {
      assert.ok(!(hidden in doctorOne), `${hidden} must not be exposed`);
    }

    const byName = await listDoctors({ query: 'Ananya' });
    assert.equal(byName.response.status, 200, JSON.stringify(byName.body));
    assert.deepEqual(byName.body.data.map((doctor) => doctor.id), [DOCTOR_ONE]);
    assert.equal(byName.body.meta.total, 1);

    const bySpecializationSearch = await listDoctors({ query: 'Panchakarma' });
    assert.deepEqual(bySpecializationSearch.body.data.map((doctor) => doctor.id), [DOCTOR_TWO]);

    const filtered = await listDoctors({ specialization: 'Ayurvedic Nutrition & Dietetics' });
    assert.equal(filtered.response.status, 200, JSON.stringify(filtered.body));
    assert.deepEqual(filtered.body.data.map((doctor) => doctor.id), [DOCTOR_THREE]);

    const allSpecializations = await listDoctors({ specialization: 'All Specializations' });
    assert.equal(allSpecializations.body.meta.total, 4);

    const feeAscending = await listDoctors({ sort: 'fee-low' });
    assert.equal(feeAscending.response.status, 200, JSON.stringify(feeAscending.body));
    assert.deepEqual(
      feeAscending.body.data.map((doctor) => doctor.consultationFeeINR),
      [100, 599, 649, 799],
    );
    const experienceDescending = await listDoctors({ sort: 'experience' });
    assert.deepEqual(
      experienceDescending.body.data.map((doctor) => doctor.experienceYears),
      [12, 9, 7, 2],
    );
    const ratingDescending = await listDoctors({ sort: 'rating' });
    assert.deepEqual(
      ratingDescending.body.data.map((doctor) => doctor.id),
      [DOCTOR_ONE, DOCTOR_THREE, DOCTOR_TWO, soloDoctorId],
    );

    const firstPage = await listDoctors({ page: 1, limit: 2, sort: 'fee-low' });
    assert.equal(firstPage.response.status, 200, JSON.stringify(firstPage.body));
    assert.equal(firstPage.body.data.length, 2);
    assert.equal(firstPage.body.meta.total, 4);
    assert.equal(firstPage.body.meta.page, 1);
    assert.equal(firstPage.body.meta.pageSize, 2);
    const expectedPages = Math.ceil(firstPage.body.meta.total / 2);
    assert.equal(expectedPages, 2);
    const secondPage = await listDoctors({ page: 2, limit: 2, sort: 'fee-low' });
    assert.equal(secondPage.body.data.length, 2);
    assert.equal(secondPage.body.meta.page, 2);
    assert.deepEqual(
      [...firstPage.body.data, ...secondPage.body.data].map((doctor) => doctor.id),
      feeAscending.body.data.map((doctor) => doctor.id),
    );

    const empty = await listDoctors({ query: 'no-such-doctor-zzzz' });
    assert.equal(empty.response.status, 200, JSON.stringify(empty.body));
    assert.deepEqual(empty.body.data, []);
    assert.equal(empty.body.meta.total, 0);

    const solo = await listDoctors({ query: 'Solo' });
    assert.equal(solo.response.status, 200, JSON.stringify(solo.body));
    assert.equal(solo.body.meta.total, 1);
    assert.deepEqual(solo.body.data[0].availableDays, [targetDay]);
    assert.deepEqual(solo.body.data[0].availableSlots, ['09:00 AM']);

    const leaveResult = await scopedClient.query(
      `INSERT INTO doctor_leaves (doctor_id, leave_date, reason) VALUES ($1,$2,$3) RETURNING id`,
      [soloDoctorId, targetDate, 'T1 directory leave test'],
    );
    const onLeave = await listDoctors({ query: 'Solo' });
    assert.equal(onLeave.body.meta.total, 0, 'doctor on leave for the only bookable day must be excluded');
    await scopedClient.query('DELETE FROM doctor_leaves WHERE id = $1', [leaveResult.rows[0].id]);
    const afterLeave = await listDoctors({ query: 'Solo' });
    assert.equal(afterLeave.body.meta.total, 1);

    const patientToken = signToken(PATIENT_ID, 'USER');
    const booking = await fetch(`http://127.0.0.1:${PORT}/api/v1/telemedicine/appointments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${patientToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ doctorId: soloDoctorId, date: targetDate, timeSlot: '09:00 AM', consultationMode: 'Video' }),
    });
    const bookingBody = await booking.json().catch(() => null);
    assert.equal(booking.status, 201, JSON.stringify(bookingBody));
    const booked = await listDoctors({ query: 'Solo' });
    assert.equal(booked.body.meta.total, 0, 'doctor with all slots booked must be excluded');

    const cancel = await fetch(
      `http://127.0.0.1:${PORT}/api/v1/telemedicine/appointments/${bookingBody.data.id}/cancel`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${patientToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'T1 directory test' }),
      },
    );
    assert.equal(cancel.status, 200, await cancel.text());
    const afterCancel = await listDoctors({ query: 'Solo' });
    assert.equal(afterCancel.body.meta.total, 1, 'cancelled appointments must not block availability');

    const mondayLeave = await scopedClient.query(
      `INSERT INTO doctor_leaves (doctor_id, leave_date, reason) VALUES ($1,$2,$3) RETURNING id`,
      [DOCTOR_ONE, mondayDate, 'T1 leave for seeded doctor'],
    );
    const seededOnLeave = await listDoctors({ query: 'Ananya' });
    assert.equal(seededOnLeave.response.status, 200, JSON.stringify(seededOnLeave.body));
    assert.ok(!seededOnLeave.body.data[0].availableDays.includes('Monday'));
    assert.ok(seededOnLeave.body.data[0].availableSlots.includes('09:00 AM'));
    await scopedClient.query('DELETE FROM doctor_leaves WHERE id = $1', [mondayLeave.rows[0].id]);

    const detail = await fetch(`http://127.0.0.1:${PORT}/api/v1/telemedicine/doctors/${DOCTOR_ONE}`);
    const detailBody = await detail.json();
    assert.equal(detail.status, 200, JSON.stringify(detailBody));
    assert.deepEqual(Object.keys(detailBody.data).sort(), DOCTOR_KEYS);
    assert.equal(detailBody.data.id, DOCTOR_ONE);

    const missingDetail = await fetch(`http://127.0.0.1:${PORT}/api/v1/telemedicine/doctors/${pendingDoctorId}`);
    const missingBody = await missingDetail.json();
    assert.equal(missingDetail.status, 404, JSON.stringify(missingBody));

    const invalidDetail = await fetch(`http://127.0.0.1:${PORT}/api/v1/telemedicine/doctors/not-a-uuid`);
    assert.equal(invalidDetail.status, 400);

    const logs = service.getOutput();
    assert.ok(!logs.includes('verification_remarks'), 'internal verification remarks must not be logged or returned');
  } finally {
    await stopService(service);
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
