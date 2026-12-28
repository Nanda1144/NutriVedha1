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
const PORT = 32538;
const NUTRITIONIST_USER_A = '88888888-8888-8888-8888-000000000004';
const NUTRITIONIST_USER_B = '88888888-8888-8888-8888-000000000005';
const NUTRITIONIST_PROFILE_A = '99999999-9999-9999-9999-000000000001';
const NUTRITIONIST_PROFILE_B = '99999999-9999-9999-9999-000000000002';
const PATIENT_A = '44444444-4444-4444-4444-444444444401';
const PATIENT_B = '44444444-4444-4444-4444-444444444402';
const PATIENT_C = '44444444-4444-4444-4444-444444444403';
const ASSIGNMENT_A = '99999999-9999-9999-9999-0000000000a1';
const ASSIGNMENT_B = '99999999-9999-9999-9999-0000000000a2';
const ASSIGNMENT_B_LIMITED = '99999999-9999-9999-9999-0000000000a3';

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

function signToken(sub, role = 'USER', email = `${role.toLowerCase()}@nutrivedha.local`) {
  return jwt.sign({ sub, role, email, permissions: [] }, jwtSecret, { expiresIn: '15m' });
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

test('N2/N3 assigned patient snapshots and dietary profiles', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `nutritionist_n2n3_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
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

    mockServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk.toString();
      });
      req.on('end', () => {
        if (req.url === '/internal/analytics/audit-logs') {
          try {
            audits.push(JSON.parse(raw));
          } catch {
            audits.push({ raw });
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { id: randomUUID() } }));
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;
    service = startService(scopedUrl, mockPort);
    await waitForHealth(service);

    const tokenA = signToken(NUTRITIONIST_USER_A, 'NUTRITIONIST', 'meera@nutrivedha.local');
    const tokenB = signToken(NUTRITIONIST_USER_B, 'NUTRITIONIST', 'arjun.nutri@nutrivedha.local');
    const userToken = signToken(PATIENT_A, 'USER', 'user@nutrivedha.local');

    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/patients', null)).status, 401);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/patients', userToken)).status, 403);

    const listA = await apiRequest('GET', '/api/v1/nutritionist/patients', tokenA);
    assert.equal(listA.status, 200, JSON.stringify(listA.body));
    assert.equal(listA.body.meta.total, 2);
    assert.deepEqual(listA.body.data.map((patient) => patient.id).sort(), [PATIENT_A, PATIENT_B].sort());
    const snapshot = listA.body.data.find((patient) => patient.id === PATIENT_A);
    assert.equal(snapshot.referenceId, 'NV-PT-DEMO0001');
    assert.equal(snapshot.name, 'Demo User');
    assert.equal(snapshot.initials, 'DU');
    assert.equal(typeof snapshot.age, 'number');
    assert.equal(snapshot.gender, 'Female');
    assert.equal(snapshot.dietaryPreference, 'Vegetarian');
    assert.equal(snapshot.nutritionGoal, 'Metabolic balance and sustained energy');
    assert.deepEqual(snapshot.restrictions, []);
    assert.match(snapshot.assignedDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(snapshot.planStatus, 'Active');
    assert.equal(snapshot.progressStatus, 'On Track');
    assert.equal(snapshot.accessLevel, 'Full access');
    assert.deepEqual(snapshot.authorizedFields, ['profile', 'dietary_profile', 'diet_plans', 'nutrition_logs', 'progress', 'consultations']);
    assert.equal(snapshot.phone, '+919000000001');
    assert.equal(snapshot.email, 'user@nutrivedha.local');
    assert.ok(snapshot.nextConsultation);

    const listB = await apiRequest('GET', '/api/v1/nutritionist/patients', tokenB);
    assert.equal(listB.status, 200, JSON.stringify(listB.body));
    assert.deepEqual(listB.body.data.map((patient) => patient.id).sort(), [PATIENT_B, PATIENT_C].sort());
    assert.equal(listB.body.data.find((patient) => patient.id === PATIENT_B).accessLevel, 'Limited access');

    const filtered = await apiRequest(
      'GET',
      `/api/v1/nutritionist/patients?goal=${encodeURIComponent('Metabolic balance and sustained energy')}&progress=on%20track&access=FULL%20ACCESS`,
      tokenA,
    );
    assert.equal(filtered.status, 200, JSON.stringify(filtered.body));
    assert.equal(filtered.body.meta.total, 1);
    assert.equal(filtered.body.data[0].id, PATIENT_A);

    const emptyFiltered = await apiRequest('GET', '/api/v1/nutritionist/patients?preference=Vegan', tokenA);
    assert.equal(emptyFiltered.status, 200);
    assert.equal(emptyFiltered.body.meta.total, 0);
    assert.deepEqual(emptyFiltered.body.data, []);

    const allFiltered = await apiRequest('GET', '/api/v1/nutritionist/patients?preference=all&goal=All&progress=all&access=all', tokenA);
    assert.equal(allFiltered.body.meta.total, 2);

    const searched = await apiRequest('GET', '/api/v1/nutritionist/patients?search=NV-PT-DEMO0002', tokenA);
    assert.equal(searched.body.meta.total, 1);
    assert.equal(searched.body.data[0].id, PATIENT_B);

    await client.query(`UPDATE nutritionist_patients SET assigned_date = CURRENT_DATE - 5 WHERE id = $1`, [ASSIGNMENT_A]);
    await client.query(`UPDATE nutritionist_patients SET assigned_date = CURRENT_DATE WHERE id = $1`, [ASSIGNMENT_B]);
    const sortedByAssigned = await apiRequest('GET', '/api/v1/nutritionist/patients?sort=assigned', tokenA);
    assert.deepEqual(sortedByAssigned.body.data.map((patient) => patient.id), [PATIENT_B, PATIENT_A]);
    const sortedByName = await apiRequest('GET', '/api/v1/nutritionist/patients?sort=name', tokenA);
    assert.deepEqual(sortedByName.body.data.map((patient) => patient.name), ['Aarav Patel', 'Demo User']);

    await client.query(`UPDATE nutritionist_patients SET progress_status = 'At Risk' WHERE id = $1`, [ASSIGNMENT_A]);
    await client.query(`UPDATE nutritionist_patients SET progress_status = 'Excellent' WHERE id = $1`, [ASSIGNMENT_B]);
    const sortedByProgress = await apiRequest('GET', '/api/v1/nutritionist/patients?sort=progress', tokenA);
    assert.deepEqual(sortedByProgress.body.data.map((patient) => patient.id), [PATIENT_B, PATIENT_A]);
    await client.query(`UPDATE nutritionist_patients SET progress_status = 'On Track' WHERE id IN ($1, $2)`, [ASSIGNMENT_A, ASSIGNMENT_B]);

    const page1 = await apiRequest('GET', '/api/v1/nutritionist/patients?page=1&limit=1&sort=name', tokenA);
    assert.equal(page1.status, 200);
    assert.equal(page1.body.data.length, 1);
    assert.equal(page1.body.data[0].id, PATIENT_B);
    assert.equal(page1.body.meta.total, 2);
    assert.equal(page1.body.meta.page, 1);
    assert.equal(page1.body.meta.pageSize, 1);
    const page2 = await apiRequest('GET', '/api/v1/nutritionist/patients?page=2&limit=1&sort=name', tokenA);
    assert.equal(page2.body.data.length, 1);
    assert.equal(page2.body.data[0].id, PATIENT_A);

    const detail = await apiRequest('GET', `/api/v1/nutritionist/patients/${ASSIGNMENT_A}`, tokenA);
    assert.equal(detail.status, 200, JSON.stringify(detail.body));
    assert.deepEqual(detail.body.data, { ...snapshot, assignedDate: detail.body.data.assignedDate, restrictions: detail.body.data.restrictions });
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_C}`, tokenA)).status, 404);
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_A}`, tokenB)).status, 404);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/patients/not-a-uuid', tokenA)).status, 404);

    const profileA = await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_A}/dietary-profile`, tokenA);
    assert.equal(profileA.status, 200, JSON.stringify(profileA.body));
    const profile = profileA.body.data;
    assert.equal(profile.patientId, PATIENT_A);
    assert.equal(profile.heightCm, 165);
    assert.equal(profile.weightKg, 62.5);
    assert.equal(profile.activityLevel, 'Moderately active');
    assert.deepEqual(profile.allergies, []);
    assert.deepEqual(profile.intolerances, ['Lactose intolerance']);
    assert.deepEqual(profile.dislikes, []);
    assert.deepEqual(profile.restrictions, []);
    assert.deepEqual(profile.preferredCuisines, ['South Indian', 'Indian']);
    assert.deepEqual(profile.mealTimings, { breakfast: '08:00', lunch: '13:00', dinner: '19:30' });
    assert.equal(profile.waterIntakeLitres, 2.5);
    assert.deepEqual(profile.goals, ['Improve digestion', 'Maintain healthy weight']);
    assert.deepEqual(profile.healthConditions, []);
    assert.deepEqual(profile.clinicianRestrictions, []);
    assert.equal(profile.notes, 'Prefers warm, freshly cooked vegetarian meals.');
    assert.equal(profile.bmi, 23);

    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_C}/dietary-profile`, tokenB)).status, 200);
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_C}/dietary-profile`, tokenA)).status, 404);

    await client.query(`UPDATE nutritionist_patients SET authorized_fields = ARRAY[]::TEXT[] WHERE id = $1`, [ASSIGNMENT_B_LIMITED]);
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_B}/dietary-profile`, tokenB)).status, 403);
    await client.query(`UPDATE nutritionist_patients SET authorized_fields = ARRAY['profile']::TEXT[] WHERE id = $1`, [ASSIGNMENT_B_LIMITED]);
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_B}/dietary-profile`, tokenB)).status, 403);
    await client.query(`UPDATE nutritionist_patients SET authorized_fields = ARRAY['dietary_profile']::TEXT[] WHERE id = $1`, [ASSIGNMENT_B_LIMITED]);
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_B}/dietary-profile`, tokenB)).status, 200);
    await client.query(`UPDATE nutritionist_patients SET access_level = 'Consent pending' WHERE id = $1`, [ASSIGNMENT_B_LIMITED]);
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_B}/dietary-profile`, tokenB)).status, 403);
    assert.equal((await apiRequest('PUT', `/api/v1/nutritionist/patients/${PATIENT_B}/dietary-profile`, tokenB, { notes: 'blocked' })).status, 403);
    await client.query(`UPDATE nutritionist_patients SET access_level = 'Limited access', authorized_fields = ARRAY['profile','dietary_profile','diet_plans','nutrition_logs','progress','consultations']::TEXT[] WHERE id = $1`, [ASSIGNMENT_B_LIMITED]);

    const auditCountBefore = audits.length;
    const updateBody = {
      heightCm: 170,
      weightKg: 65,
      activityLevel: 'Very active',
      allergies: ['Peanuts', 'Dairy'],
      intolerances: ['Lactose'],
      dislikes: ['Mushroom'],
      restrictions: ['Low sodium', 'Nut-free'],
      preferredCuisines: ['South Indian', 'Mediterranean'],
      mealTimings: { breakfast: '7:15', lunch: '13:30', dinner: '20:00' },
      waterIntakeLitres: 3.2,
      goals: ['Weight Loss', 'Balanced Nutrition'],
      healthConditions: ['Hypertension'],
      clinicianRestrictions: ['Low sodium'],
      notes: 'Updated dietary notes.',
    };
    const updated = await apiRequest('PUT', `/api/v1/nutritionist/patients/${PATIENT_A}/dietary-profile`, tokenA, updateBody);
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    const updatedProfile = updated.body.data;
    assert.equal(updatedProfile.heightCm, 170);
    assert.equal(updatedProfile.weightKg, 65);
    assert.equal(updatedProfile.activityLevel, 'Very active');
    assert.deepEqual(updatedProfile.allergies, ['Peanuts', 'Dairy']);
    assert.deepEqual(updatedProfile.restrictions, ['Low sodium', 'Nut-free']);
    assert.deepEqual(updatedProfile.mealTimings, { breakfast: '07:15', lunch: '13:30', dinner: '20:00' });
    assert.equal(updatedProfile.waterIntakeLitres, 3.2);
    assert.equal(updatedProfile.bmi, 22.5);
    assert.equal(updatedProfile.notes, 'Updated dietary notes.');
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.ok(audits.slice(auditCountBefore).some((event) => event.action === 'DIETARY_RESTRICTIONS_UPDATED'));

    const stored = (await client.query(`SELECT * FROM dietary_profiles WHERE patient_user_id = $1`, [PATIENT_A])).rows[0];
    assert.equal(stored.nutritionist_id, NUTRITIONIST_PROFILE_A);
    assert.equal(Number(stored.height_cm), 170);
    assert.equal(Number(stored.weight_kg), 65);
    assert.equal(stored.activity_level, 'Very active');
    assert.deepEqual(stored.allergies, ['Peanuts', 'Dairy']);
    assert.deepEqual(stored.restrictions, ['Low sodium', 'Nut-free']);
    assert.deepEqual(stored.meal_timings, { breakfast: '07:15', lunch: '13:30', dinner: '20:00' });
    const assignment = (await client.query(`SELECT restrictions FROM nutritionist_patients WHERE id = $1`, [ASSIGNMENT_A])).rows[0];
    assert.deepEqual(assignment.restrictions, ['Low sodium', 'Nut-free']);

    const refreshedList = await apiRequest('GET', '/api/v1/nutritionist/patients?sort=name', tokenA);
    assert.deepEqual(refreshedList.body.data.find((patient) => patient.id === PATIENT_A).restrictions, ['Low sodium', 'Nut-free']);

    const auditsBeforeSameRestrictions = audits.filter((event) => event.action === 'DIETARY_RESTRICTIONS_UPDATED').length;
    const reordered = await apiRequest('PUT', `/api/v1/nutritionist/patients/${PATIENT_A}/dietary-profile`, tokenA, {
      restrictions: ['Nut-free', 'Low sodium'],
    });
    assert.equal(reordered.status, 200, JSON.stringify(reordered.body));
    await new Promise((resolve) => setTimeout(resolve, 150));
    const auditsAfterSameRestrictions = audits.filter((event) => event.action === 'DIETARY_RESTRICTIONS_UPDATED').length;
    assert.equal(auditsAfterSameRestrictions, auditsBeforeSameRestrictions);

    const partial = await apiRequest('PUT', `/api/v1/nutritionist/patients/${PATIENT_A}/dietary-profile`, tokenA, { notes: 'Only notes changed.' });
    assert.equal(partial.status, 200, JSON.stringify(partial.body));
    assert.equal(partial.body.data.heightCm, 170);
    assert.equal(partial.body.data.weightKg, 65);
    assert.deepEqual(partial.body.data.restrictions, ['Nut-free', 'Low sodium']);
    assert.equal(partial.body.data.notes, 'Only notes changed.');

    const aliased = await apiRequest('PUT', `/api/v1/nutritionist/patients/${PATIENT_A}/dietary-profile`, tokenA, {
      height: 180,
      weight: 80,
      waterIntake: 2.8,
      activity_level: 'lightly active',
      meal_timings: { dinner: '19:45' },
      cuisines: ['Indian'],
    });
    assert.equal(aliased.status, 200, JSON.stringify(aliased.body));
    assert.equal(aliased.body.data.heightCm, 180);
    assert.equal(aliased.body.data.weightKg, 80);
    assert.equal(aliased.body.data.activityLevel, 'Lightly active');
    assert.equal(aliased.body.data.waterIntakeLitres, 2.8);
    assert.deepEqual(aliased.body.data.mealTimings, { breakfast: '07:15', lunch: '13:30', dinner: '19:45' });
    assert.deepEqual(aliased.body.data.preferredCuisines, ['Indian']);
    assert.equal(aliased.body.data.bmi, 24.7);

    for (const patch of [
      { heightCm: 0 },
      { heightCm: 30 },
      { heightCm: 300 },
      { weightKg: 0 },
      { weightKg: 1 },
      { weightKg: 900 },
      { waterIntakeLitres: -1 },
      { waterIntakeLitres: 25 },
      { activityLevel: 'Super active' },
      { mealTimings: { breakfast: '25:00' } },
      { mealTimings: { lunch: 'noon' } },
      { mealTimings: '08:00' },
      { notes: 'x'.repeat(5001) },
      { allergies: ['x'.repeat(201)] },
      { restrictions: [''] },
    ]) {
      const invalid = await apiRequest('PUT', `/api/v1/nutritionist/patients/${PATIENT_A}/dietary-profile`, tokenA, patch);
      assert.equal(invalid.status, 400, `${JSON.stringify(patch)} must be rejected`);
    }

    const afterInvalid = await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_A}/dietary-profile`, tokenA);
    assert.equal(afterInvalid.body.data.heightCm, 180);
    assert.equal(afterInvalid.body.data.weightKg, 80);
    assert.equal(afterInvalid.body.data.notes, 'Only notes changed.');

    await client.query(`DELETE FROM dietary_profiles WHERE patient_user_id = $1`, [PATIENT_C]);
    const missingProfile = await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_C}/dietary-profile`, tokenB);
    assert.equal(missingProfile.status, 200, JSON.stringify(missingProfile.body));
    assert.equal(missingProfile.body.data.patientId, PATIENT_C);
    assert.equal(missingProfile.body.data.heightCm, 0);
    assert.equal(missingProfile.body.data.bmi, 0);
    assert.deepEqual(missingProfile.body.data.mealTimings, { breakfast: '08:00', lunch: '13:00', dinner: '19:30' });
    const createdProfile = await apiRequest('PUT', `/api/v1/nutritionist/patients/${PATIENT_C}/dietary-profile`, tokenB, {
      heightCm: 160,
      weightKg: 55,
      activityLevel: 'Moderately active',
      allergies: 'Shellfish, Peanuts',
      restrictions: ['Shellfish-free'],
      goals: ['Healthy Eating'],
    });
    assert.equal(createdProfile.status, 200, JSON.stringify(createdProfile.body));
    assert.equal(createdProfile.body.data.patientId, PATIENT_C);
    assert.equal(createdProfile.body.data.bmi, 21.5);
    assert.deepEqual(createdProfile.body.data.allergies, ['Shellfish', 'Peanuts']);
    assert.deepEqual(createdProfile.body.data.restrictions, ['Shellfish-free']);

    await client.query(`UPDATE nutritionist_patients SET access_level = 'Consent pending' WHERE id = $1`, [ASSIGNMENT_A]);
    const pendingList = await apiRequest('GET', '/api/v1/nutritionist/patients?sort=name', tokenA);
    const pendingSnapshot = pendingList.body.data.find((patient) => patient.id === PATIENT_A);
    assert.equal(pendingSnapshot.accessLevel, 'Consent pending');
    assert.equal(pendingSnapshot.phone, '');
    assert.equal(pendingSnapshot.email, '');
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/patients/${PATIENT_A}`, tokenA)).status, 403);
  } finally {
    await stopService(service);
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    await client.end().catch(() => {});
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {});
    await adminClient.end().catch(() => {});
  }
});
