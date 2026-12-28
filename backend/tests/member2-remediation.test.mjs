import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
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

function signToken(sub, role, email) {
  return jwt.sign({ sub, role, email, permissions: [] }, jwtSecret, { expiresIn: '10m' });
}

function nextWeekdayDate(targetDay) {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const target = days.indexOf(targetDay);
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + 1);
  while (date.getUTCDay() !== target) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

async function waitForHealth(port, getOutput, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let problem = 'no response';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
      const body = await response.json();
      if (response.status === 200 && body.status === 'UP' && body.db === 'UP') return body;
      problem = `HTTP ${response.status} ${JSON.stringify(body)}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`telemedicine service did not become healthy: ${problem}\n${getOutput()}`);
}

async function jsonRequest(url, options) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => null);
  return { response, body };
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

test('canonical migrations and seed are idempotent and telemedicine enforces strict slot and body contracts', { timeout: 120_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required for migration integration test');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required for API integration test');

  const schema = `member2_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  const port = 32416;
  const nutritionistPort = 32417;
  let service;
  let nutritionistService;
  let serviceOutput = '';
  let nutritionistOutput = '';

  try {
    await adminClient.connect();
    await ensureSharedExtensions(adminClient);
    await adminClient.query(`CREATE SCHEMA "${schema}"`);
    await scopedClient.connect();
    await scopedClient.query(`SET search_path TO "${schema}", public`);

    const initialSql = await fs.readFile(path.join(repoRoot, 'database/schema/initial_schema.sql'), 'utf8');
    await scopedClient.query(initialSql);

    const firstApply = runMigrations(scopedUrl);
    assert.equal(firstApply.status, 0, `first migration run failed: ${firstApply.stdout}\n${firstApply.stderr}`);
    assert.match(firstApply.stdout, /Applied 002_clinical_and_nutrition\.sql/);
    assert.match(firstApply.stdout, /Applied 004_platform_ops\.sql/);

    const secondApply = runMigrations(scopedUrl);
    assert.equal(secondApply.status, 0, `second migration run failed: ${secondApply.stdout}\n${secondApply.stderr}`);
    assert.match(secondApply.stdout, /Skipping 002_clinical_and_nutrition\.sql/);
    assert.match(secondApply.stdout, /Skipping 004_platform_ops\.sql/);

    const tableCount = await scopedClient.query(
      `SELECT COUNT(*)::int AS total FROM information_schema.tables WHERE table_schema = current_schema()`,
    );
    assert.equal(tableCount.rows[0].total, 60, 'initial schema + migrations + migration tracking table should create 60 tables');

    const seedSql = await fs.readFile(path.join(repoRoot, 'database/seed/seed.sql'), 'utf8');
    await scopedClient.query(seedSql);
    await scopedClient.query(seedSql);

    const seeded = await scopedClient.query(`
      SELECT
        (SELECT COUNT(*)::int FROM doctor_profiles WHERE verification_status = 'APPROVED') AS doctors,
        (SELECT COUNT(*)::int FROM doctor_availability) AS availability,
        (SELECT COUNT(*)::int FROM nutritionist_profiles WHERE verification_status = 'APPROVED') AS nutritionists,
        (SELECT COUNT(*)::int FROM foods) AS foods,
        (SELECT COUNT(*)::int FROM recipes) AS recipes,
        (SELECT COUNT(*)::int FROM users WHERE email IN ('patient2@nutrivedha.local', 'patient3@nutrivedha.local')) AS demo_patients,
        (SELECT COUNT(*)::int FROM doctor_patients) AS doctor_patients,
        (SELECT COUNT(*)::int FROM nutritionist_patients) AS nutritionist_patients,
        (SELECT COUNT(*)::int FROM diet_plans) AS diet_plans,
        (SELECT COUNT(*)::int FROM nutritionist_diet_plans) AS nutritionist_diet_plans,
        (SELECT COUNT(*)::int FROM nutritionist_diet_plan_meals) AS plan_meals,
        (SELECT COUNT(*)::int FROM ai_generated_plan_reviews) AS plan_reviews,
        (SELECT COUNT(*)::int FROM saved_recipes) AS saved_recipes,
        (SELECT COUNT(*)::int FROM nutrition_logs) AS nutrition_logs,
        (SELECT COUNT(*)::int FROM progress_records) AS progress_records
    `);
    assert.deepEqual(seeded.rows[0], {
      doctors: 3,
      availability: 15,
      nutritionists: 2,
      foods: 9,
      recipes: 4,
      demo_patients: 2,
      doctor_patients: 4,
      nutritionist_patients: 4,
      diet_plans: 2,
      nutritionist_diet_plans: 3,
      plan_meals: 10,
      plan_reviews: 3,
      saved_recipes: 1,
      nutrition_logs: 1,
      progress_records: 1,
    });

    const member2Schema = await scopedClient.query(`
      SELECT
        (SELECT data_type FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'nutritionist_profiles' AND column_name = 'availability') AS availability_type,
        (SELECT COUNT(*)::int FROM pg_constraint
          WHERE conrelid = 'consultations'::regclass AND conname = 'fk_consultations_prescription') AS consultation_fk,
        (SELECT COUNT(*)::int FROM pg_constraint
          WHERE conrelid = 'saved_recipes'::regclass AND conname = 'fk_saved_recipes_recipe') AS saved_recipe_fk,
        (SELECT COUNT(*)::int FROM pg_indexes
          WHERE schemaname = current_schema() AND indexname = 'uniq_active_appointment_slot') AS active_slot_index
    `);
    assert.deepEqual(member2Schema.rows[0], {
      availability_type: 'jsonb',
      consultation_fk: 1,
      saved_recipe_fk: 1,
      active_slot_index: 1,
    });

    service = spawn(process.execPath, ['dist/index.js'], {
      cwd: path.join(backendDir, 'services/telemedicine'),
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: scopedUrl,
        PORT: String(port),
        TELEMEDICINE_SERVICE_PORT: String(port),
        TRUST_GATEWAY_HEADERS: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    service.stdout.on('data', (chunk) => {
      serviceOutput += chunk.toString();
      if (serviceOutput.length > 20_000) serviceOutput = serviceOutput.slice(-10_000);
    });
    service.stderr.on('data', (chunk) => {
      serviceOutput += chunk.toString();
      if (serviceOutput.length > 20_000) serviceOutput = serviceOutput.slice(-10_000);
    });
    await waitForHealth(port, () => serviceOutput);

    const baseUrl = `http://127.0.0.1:${port}`;
    const patientId = '44444444-4444-4444-4444-444444444401';
    const adminId = '33333333-3333-3333-3333-333333333301';
    const doctorOneId = '77777777-7777-7777-7777-000000000001';
    const doctorTwoId = '77777777-7777-7777-7777-000000000002';
    const patientToken = signToken(patientId, 'USER', 'member2.patient@nutrivedha.local');
    const adminToken = signToken(adminId, 'ADMIN', 'member2.admin@nutrivedha.local');
    const date = nextWeekdayDate('Monday');

    const bookOne = await jsonRequest(`${baseUrl}/api/v1/telemedicine/appointments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${patientToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ doctorId: doctorOneId, date, timeSlot: '09:00', consultationMode: 'Video' }),
    });
    assert.equal(bookOne.response.status, 201, JSON.stringify(bookOne.body));

    const misaligned = await jsonRequest(`${baseUrl}/api/v1/telemedicine/appointments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${patientToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ doctorId: doctorOneId, date, timeSlot: '09:15', consultationMode: 'Video' }),
    });
    assert.equal(misaligned.response.status, 400, 'misaligned slot should be rejected');

    const duplicate = await jsonRequest(`${baseUrl}/api/v1/telemedicine/appointments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${patientToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ doctorId: doctorOneId, date, timeSlot: '09:00', consultationMode: 'Video' }),
    });
    assert.equal(duplicate.response.status, 409, 'overlapping active appointment should conflict');

    const bookTwo = await jsonRequest(`${baseUrl}/api/v1/telemedicine/appointments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${patientToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ doctorId: doctorTwoId, date, timeSlot: '10:00', consultationMode: 'Video' }),
    });
    assert.equal(bookTwo.response.status, 201, JSON.stringify(bookTwo.body));

    const adminAppointment = await jsonRequest(`${baseUrl}/api/v1/admin/appointments/${bookTwo.body.data.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminAppointment.response.status, 200, JSON.stringify(adminAppointment.body));
    assert.equal(adminAppointment.body.durationMinutes, 45, 'admin duration should use the availability slot_minutes');

    const invalidAdminReschedule = await jsonRequest(`${baseUrl}/api/v1/admin/appointments/${bookTwo.body.data.id}/reschedule`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, time: '10:30' }),
    });
    assert.equal(invalidAdminReschedule.response.status, 400, 'admin reschedule must enforce slot alignment');

    const validAdminReschedule = await jsonRequest(`${baseUrl}/api/v1/admin/appointments/${bookTwo.body.data.id}/reschedule`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, time: '10:45', reason: 'Patient request' }),
    });
    assert.equal(validAdminReschedule.response.status, 200, JSON.stringify(validAdminReschedule.body));

    const invalidProfile = await jsonRequest(`${baseUrl}/api/v1/doctor/profile`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${signToken('88888888-8888-8888-8888-000000000001', 'DOCTOR', 'doctor1@nutrivedha.local')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fullName: 'Dr Test', experienceYears: 'not-a-number' }),
    });
    assert.equal(invalidProfile.response.status, 400, 'invalid profile payload must be rejected with 400');

    nutritionistService = spawn(process.execPath, ['dist/index.js'], {
      cwd: path.join(backendDir, 'services/nutritionist'),
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: scopedUrl,
        PORT: String(nutritionistPort),
        NUTRITIONIST_SERVICE_PORT: String(nutritionistPort),
        TRUST_GATEWAY_HEADERS: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    nutritionistService.stdout.on('data', (chunk) => {
      nutritionistOutput += chunk.toString();
      if (nutritionistOutput.length > 20_000) nutritionistOutput = nutritionistOutput.slice(-10_000);
    });
    nutritionistService.stderr.on('data', (chunk) => {
      nutritionistOutput += chunk.toString();
      if (nutritionistOutput.length > 20_000) nutritionistOutput = nutritionistOutput.slice(-10_000);
    });
    await waitForHealth(nutritionistPort, () => nutritionistOutput);

    const nutritionistBaseUrl = `http://127.0.0.1:${nutritionistPort}`;
    const adminNutritionists = await jsonRequest(`${nutritionistBaseUrl}/api/v1/admin/nutritionists`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminNutritionists.response.status, 200, JSON.stringify(adminNutritionists.body));
    assert.ok(adminNutritionists.body.total >= 2, 'seeded nutritionists should be visible to admin');

    const invalidNutritionistProfile = await jsonRequest(`${nutritionistBaseUrl}/api/v1/nutritionist/me`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${signToken('99999999-9999-9999-9999-999999999901', 'NUTRITIONIST', 'nutritionist1@nutrivedha.local')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fullName: 'Test Nutritionist', experienceYears: 'not-a-number' }),
    });
    assert.equal(invalidNutritionistProfile.response.status, 400, 'invalid nutritionist profile payload must be rejected with 400');

    const invalidNutritionistNotes = await jsonRequest(`${nutritionistBaseUrl}/api/v1/admin/nutritionists/${adminNutritionists.body.data[0].id}/notes`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: { unexpected: true } }),
    });
    assert.equal(invalidNutritionistNotes.response.status, 400, 'admin nutritionist notes must enforce string schema');
  } finally {
    for (const child of [service, nutritionistService]) {
      if (!child || child.exitCode !== null) continue;
      child.kill('SIGTERM');
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 5000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
