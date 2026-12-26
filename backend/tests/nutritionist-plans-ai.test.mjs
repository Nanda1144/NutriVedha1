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
const PORT = 32539;
const NUTRITIONIST_USER_A = '88888888-8888-8888-8888-000000000004';
const NUTRITIONIST_USER_B = '88888888-8888-8888-8888-000000000005';
const NUTRITIONIST_PROFILE_A = '99999999-9999-9999-9999-000000000001';
const PATIENT_A = '44444444-4444-4444-4444-444444444401';
const PATIENT_B = '44444444-4444-4444-4444-444444444402';
const PATIENT_C = '44444444-4444-4444-4444-444444444403';
const PLAN_1 = 'eeeeeeee-eeee-eeee-eeee-000000000001';
const PLAN_2 = 'eeeeeeee-eeee-eeee-eeee-000000000002';
const PLAN_3 = 'eeeeeeee-eeee-eeee-eeee-000000000003';
const AI_SEED_SHARED = 'aaaaaaaa-aaaa-aaaa-aaaa-000000000001';
const AI_SEED_PENDING = 'aaaaaaaa-aaaa-aaaa-aaaa-000000000002';
const AI_SEED_GENERATED = 'aaaaaaaa-aaaa-aaaa-aaaa-000000000003';
const AI_TEST_REGEN = 'bbbbbbbb-bbbb-bbbb-bbbb-000000000001';
const AI_TEST_REVIEW = 'bbbbbbbb-bbbb-bbbb-bbbb-000000000002';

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
      AI_SERVICE_URL: `http://127.0.0.1:${mockPort}`,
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

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const item = (foodName, calories, protein = 0, carbs = 0, fat = 0, fibre = 0) => ({
  foodName,
  quantity: '1 serving',
  servingSize: '1 bowl',
  calories,
  protein,
  carbs,
  fat,
  fibre,
});

test('N4/N5 diet plans and AI plan review workflows', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `nutritionist_n4n5_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
  const audits = [];
  const notifications = [];
  const aiRequests = [];
  let aiFailure = false;
  let aiResponse = {
    explanation: 'Regenerated explanation',
    recommendations: ['Hydrate well', 'Add protein'],
    dailyTargets: { calories: 1850, protein: 95, carbs: 210, fat: 52, fibre: 31, waterLitres: 2.7 },
    meals: {
      breakfast: [{ name: 'Regenerated oats bowl', calories: 310, protein: 14, carbs: 48, fat: 8, fibre: 7 }],
      lunch: [{ name: 'Regenerated dal plate', calories: 480, protein: 24, carbs: 62, fat: 12, fibre: 10 }],
      dinner: [{ name: 'Regenerated soup', calories: 390, protein: 18, carbs: 50, fat: 10, fibre: 9 }],
    },
    confidence: 91.5,
    model: 'test-ai-model',
  };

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

    await client.query(
      `INSERT INTO ai_generated_plan_reviews
         (id, code, patient_id, nutritionist_id, goal, status, model, confidence, explanation, recommendations,
          daily_targets, meals, comments)
       VALUES
         ($1, 'AI-TEST-REGEN', $3, $4, 'Regeneration test goal', 'Pending Review', 'seed-model', 84,
          'Initial explanation', '["Initial recommendation"]'::jsonb,
          '{"calories":1800,"protein":80,"carbs":210,"fat":50,"fibre":28,"waterLitres":2.5}'::jsonb,
          '{"breakfast":[{"name":"Initial oats","calories":300}],"lunch":[{"name":"Initial dal","calories":400}],"dinner":[{"name":"Initial soup","calories":350}]}'::jsonb,
          'Legacy comment'),
         ($2, 'AI-TEST-REVIEW', $3, $4, 'Review workflow goal', 'Pending Review', 'seed-model', 86,
          'Review explanation', '["Review recommendation"]'::jsonb,
          '{"calories":1900,"protein":90,"carbs":230,"fat":55,"fibre":30,"waterLitres":2.6}'::jsonb,
          '{"breakfast":[{"name":"Review oats","calories":320}],"lunch":[{"name":"Review lunch","calories":420}],"dinner":[{"name":"Review dinner","calories":380}]}'::jsonb,
          '')`,
      [AI_TEST_REGEN, AI_TEST_REVIEW, PATIENT_A, NUTRITIONIST_PROFILE_A],
    );

    mockServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk.toString();
      });
      req.on('end', () => {
        let parsed = null;
        try {
          parsed = raw ? JSON.parse(raw) : null;
        } catch {
          parsed = { raw };
        }
        if (req.url === '/internal/analytics/audit-logs') audits.push(parsed);
        if (req.url === '/internal/notifications') notifications.push(parsed);
        if (req.url === '/internal/ai/nutritionist-plan/regenerate') {
          aiRequests.push({ method: req.method, token: req.headers['x-internal-service-token'], body: parsed });
          if (aiFailure) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: { code: 'AI_DOWN', message: 'AI unavailable' } }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: aiResponse }));
          return;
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

    // Authentication and role checks.
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/diet-plans', null)).status, 401);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/diet-plans', userToken)).status, 403);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/ai-plans', null)).status, 401);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/ai-plans', userToken)).status, 403);

    // N4: list and totals.
    const listA = await apiRequest('GET', '/api/v1/nutritionist/diet-plans', tokenA);
    assert.equal(listA.status, 200, JSON.stringify(listA.body));
    assert.equal(listA.body.meta.total, 2);
    assert.deepEqual(listA.body.data.map((plan) => plan.id).sort(), [PLAN_1, PLAN_2].sort());
    const plan1 = listA.body.data.find((plan) => plan.id === PLAN_1);
    assert.equal(plan1.patientId, PATIENT_A);
    assert.equal(plan1.patientName, 'Demo User');
    assert.equal(plan1.goal, 'Metabolic balance and gut health');
    assert.equal(plan1.status, 'Active');
    assert.deepEqual(plan1.preferences, ['Vegetarian']);
    assert.equal(plan1.meals.breakfast[0].foodName, 'Warm spiced oats with ghee and dates');
    assert.equal(plan1.meals.breakfast[0].quantity, '1 bowl');
    assert.deepEqual(plan1.targets, { calories: 1900, protein: 70, carbs: 260, fat: 55, fibre: 32, waterLitres: 2.5 });
    assert.deepEqual(plan1.mealTimings, { breakfast: '08:00', midMorning: '11:00', lunch: '13:00', eveningSnack: '17:00', dinner: '19:30' });
    assert.deepEqual(plan1.totals, { calories: 1610, protein: 54, carbs: 231, fat: 50, fibre: 32 });
    const listB = await apiRequest('GET', '/api/v1/nutritionist/diet-plans', tokenB);
    assert.equal(listB.status, 200, JSON.stringify(listB.body));
    assert.deepEqual(listB.body.data.map((plan) => plan.id), [PLAN_3]);

    const activeFilter = await apiRequest('GET', '/api/v1/nutritionist/diet-plans?status=Active', tokenA);
    assert.equal(activeFilter.status, 200, JSON.stringify(activeFilter.body));
    assert.equal(activeFilter.body.meta.total, 2);
    const draftFilter = await apiRequest('GET', '/api/v1/nutritionist/diet-plans?status=Draft', tokenA);
    assert.equal(draftFilter.status, 200, JSON.stringify(draftFilter.body));
    assert.equal(draftFilter.body.meta.total, 0);
    const patientFilter = await apiRequest('GET', `/api/v1/nutritionist/diet-plans?patientId=${PATIENT_A}`, tokenA);
    assert.equal(patientFilter.status, 200, JSON.stringify(patientFilter.body));
    assert.equal(patientFilter.body.meta.total, 1);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/diet-plans?status=Bogus', tokenA)).status, 400);

    // N4: validation and transaction safety.
    const beforeInvalidCount = Number((await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_diet_plans`)).rows[0].count);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenA, {})).status, 400);
    assert.equal(
      (
        await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenA, {
          patientId: PATIENT_A,
          meals: { breakfast: [{ calories: 100 }] },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenA, {
          patientId: PATIENT_A,
          targets: { calories: -10 },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenA, {
          patientId: PATIENT_A,
          meals: { breakfast: [{ foodName: 'Oats', calories: -1 }] },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenA, {
          patientId: PATIENT_A,
          mealTimings: { breakfast: '25:00' },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenA, {
          patientId: PATIENT_A,
          status: 'Completed',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenA, {
          patientId: PATIENT_C,
          goal: 'Unassigned patient plan',
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenB, {
          patientId: PATIENT_A,
          goal: 'Other nutritionist patient',
        })
      ).status,
      404,
    );
    const afterInvalidCount = Number((await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_diet_plans`)).rows[0].count);
    assert.equal(afterInvalidCount, beforeInvalidCount);

    // N4: create a Draft plan.
    const createRes = await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenA, {
      patientId: PATIENT_A,
      goal: 'Weight Loss',
      status: 'Draft',
      preferences: ['Vegetarian', 'Vegan'],
      targets: { calories: 1800, protein: 90, carbs: 220, fat: 55, fibre: 30, waterLitres: 2.8 },
      mealTimings: { breakfast: '7:30', midMorning: '11:00', lunch: '13:30', eveningSnack: '17:00', dinner: '20:00' },
      meals: {
        breakfast: [item('Oats bowl', 320, 12, 52, 8, 6)],
        lunch: [item('Dal bowl', 520, 22, 70, 14, 9)],
        dinner: [item('Soup bowl', 420, 16, 58, 12, 8)],
      },
      notes: 'Test plan',
    });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
    const newPlanId = createRes.body.data.id;
    assert.match(newPlanId, /^[0-9a-f-]{36}$/i);
    assert.equal(createRes.body.data.status, 'Draft');
    assert.equal(createRes.body.data.patientId, PATIENT_A);
    assert.equal(createRes.body.data.goal, 'Weight Loss');
    assert.deepEqual(createRes.body.data.preferences, ['Vegetarian', 'Vegan']);
    assert.equal(createRes.body.data.mealTimings.breakfast, '07:30');
    assert.equal(createRes.body.data.meals.breakfast.length, 1);
    assert.deepEqual(createRes.body.data.totals, { calories: 1260, protein: 50, carbs: 180, fat: 34, fibre: 23 });
    const createdHeader = (await client.query(`SELECT * FROM nutritionist_diet_plans WHERE id = $1`, [newPlanId])).rows[0];
    assert.equal(createdHeader.status, 'Draft');
    assert.equal(createdHeader.goal, 'Weight Loss');
    assert.equal(createdHeader.notes, 'Test plan');
    const createdMeals = (await client.query(`SELECT * FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1 ORDER BY meal_slot, display_order`, [newPlanId])).rows;
    assert.equal(createdMeals.length, 3);
    assert.deepEqual(createdMeals.map((meal) => meal.meal_slot).sort(), ['breakfast', 'dinner', 'lunch']);
    const assignmentAfterDraft = (await client.query(`SELECT plan_status FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`, [NUTRITIONIST_PROFILE_A, PATIENT_A])).rows[0];
    assert.equal(assignmentAfterDraft.plan_status, 'Active');

    // N4: ownership on write routes.
    assert.equal((await apiRequest('PUT', `/api/v1/nutritionist/diet-plans/${newPlanId}`, tokenB, { goal: 'Hijack' })).status, 404);
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${newPlanId}/status`, tokenB, { status: 'Active' })).status, 404);
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/diet-plans/${newPlanId}/duplicate`, tokenB)).status, 404);
    assert.equal((await apiRequest('DELETE', `/api/v1/nutritionist/diet-plans/${newPlanId}`, tokenB)).status, 404);

    // N4: update, transition to Active, and replace meals transactionally.
    const updateRes = await apiRequest('PUT', `/api/v1/nutritionist/diet-plans/${newPlanId}`, tokenA, {
      status: 'Active',
      targets: { calories: 1700, protein: 95, carbs: 200, fat: 50, fibre: 32, waterLitres: 3 },
      meals: {
        breakfast: [item('Updated oats', 300, 14, 45, 7, 8)],
        midMorning: [item('Fruit bowl', 110, 2, 26, 1, 4)],
        lunch: [item('Updated dal', 500, 24, 65, 12, 10)],
        dinner: [item('Updated soup', 400, 18, 52, 10, 9)],
      },
    });
    assert.equal(updateRes.status, 200, JSON.stringify(updateRes.body));
    assert.equal(updateRes.body.data.status, 'Active');
    assert.equal(updateRes.body.data.goal, 'Weight Loss');
    assert.equal(updateRes.body.data.targets.calories, 1700);
    assert.deepEqual(updateRes.body.data.totals, { calories: 1310, protein: 58, carbs: 188, fat: 30, fibre: 31 });
    assert.equal(updateRes.body.data.meals.breakfast[0].foodName, 'Updated oats');
    assert.equal(updateRes.body.data.meals.midMorning[0].foodName, 'Fruit bowl');
    assert.equal((await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1`, [newPlanId])).rows[0].count, 4);
    assert.equal(
      (await client.query(`SELECT status FROM nutritionist_diet_plans WHERE id = $1`, [PLAN_1])).rows[0].status,
      'Archived',
    );
    const assignmentAfterActivation = (await client.query(`SELECT plan_status FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`, [NUTRITIONIST_PROFILE_A, PATIENT_A])).rows[0];
    assert.equal(assignmentAfterActivation.plan_status, 'Active');

    await delay(250);
    const planReadyNotification = notifications.find((entry) => entry.type === 'DIET_PLAN_READY' && entry.recipientId === PATIENT_A);
    assert.ok(planReadyNotification, 'expected DIET_PLAN_READY notification for patient A');
    assert.equal(planReadyNotification.recipientType, 'USER');

    // N4: status transitions.
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${newPlanId}/status`, tokenA, { status: 'Bogus' })).status, 400);
    assert.equal((await apiRequest('PUT', `/api/v1/nutritionist/diet-plans/${newPlanId}`, tokenA, { status: 'Draft' })).status, 409);
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${newPlanId}/status`, tokenA, { status: 'Draft' })).status, 409);
    const completed = await apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${newPlanId}/status`, tokenA, { status: 'Completed' });
    assert.equal(completed.status, 200, JSON.stringify(completed.body));
    assert.equal(completed.body.data.status, 'Completed');
    assert.equal(
      (await client.query(`SELECT plan_status FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`, [NUTRITIONIST_PROFILE_A, PATIENT_A])).rows[0].plan_status,
      'Completed',
    );
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${newPlanId}/status`, tokenA, { status: 'Draft' })).status, 409);
    const archived = await apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${newPlanId}/status`, tokenA, { status: 'Archived' });
    assert.equal(archived.status, 200, JSON.stringify(archived.body));
    assert.equal(archived.body.data.status, 'Archived');
    const reactivated = await apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${newPlanId}/status`, tokenA, { status: 'Active' });
    assert.equal(reactivated.status, 200, JSON.stringify(reactivated.body));
    assert.equal(reactivated.body.data.status, 'Active');
    await delay(250);
    const readyCountAfterReactivate = notifications.filter((entry) => entry.type === 'DIET_PLAN_READY' && entry.recipientId === PATIENT_A).length;
    assert.ok(readyCountAfterReactivate >= 2);
    const countBeforeSameStatus = notifications.length;
    const sameStatus = await apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${newPlanId}/status`, tokenA, { status: 'Active' });
    assert.equal(sameStatus.status, 200, JSON.stringify(sameStatus.body));
    await delay(200);
    assert.equal(notifications.length, countBeforeSameStatus);

    // N4: duplicate creates a Draft with copied meals.
    const duplicateRes = await apiRequest('POST', `/api/v1/nutritionist/diet-plans/${newPlanId}/duplicate`, tokenA);
    assert.equal(duplicateRes.status, 201, JSON.stringify(duplicateRes.body));
    const duplicateId = duplicateRes.body.data.id;
    assert.notEqual(duplicateId, newPlanId);
    assert.equal(duplicateRes.body.data.status, 'Draft');
    assert.equal(duplicateRes.body.data.goal, 'Weight Loss');
    assert.deepEqual(duplicateRes.body.data.totals, updateRes.body.data.totals);
    const duplicateMeals = (await client.query(`SELECT * FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1`, [duplicateId])).rows;
    assert.equal(duplicateMeals.length, 4);
    const originalMeals = (await client.query(`SELECT * FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1`, [newPlanId])).rows;
    assert.equal(originalMeals.length, 4);
    assert.equal(
      (await client.query(`SELECT status FROM nutritionist_diet_plans WHERE id = $1`, [newPlanId])).rows[0].status,
      'Active',
    );

    // N4: active delete restricted, non-active delete succeeds and cascades meals.
    assert.equal((await apiRequest('DELETE', `/api/v1/nutritionist/diet-plans/${newPlanId}`, tokenA)).status, 409);
    const deleteDraft = await apiRequest('DELETE', `/api/v1/nutritionist/diet-plans/${duplicateId}`, tokenA);
    assert.equal(deleteDraft.status, 200, JSON.stringify(deleteDraft.body));
    assert.equal(deleteDraft.body.data.deleted, true);
    assert.equal((await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_diet_plans WHERE id = $1`, [duplicateId])).rows[0].count, 0);
    assert.equal((await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1`, [duplicateId])).rows[0].count, 0);

    const archivePlan = await apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${newPlanId}/status`, tokenA, { status: 'Archived' });
    assert.equal(archivePlan.status, 200, JSON.stringify(archivePlan.body));
    const deleteArchived = await apiRequest('DELETE', `/api/v1/nutritionist/diet-plans/${newPlanId}`, tokenA);
    assert.equal(deleteArchived.status, 200, JSON.stringify(deleteArchived.body));
    assert.equal(deleteArchived.body.data.deleted, true);
    assert.equal((await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_diet_plans WHERE id = $1`, [newPlanId])).rows[0].count, 0);
    assert.equal((await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1`, [newPlanId])).rows[0].count, 0);
    const assignmentAfterDelete = (await client.query(`SELECT plan_status FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`, [NUTRITIONIST_PROFILE_A, PATIENT_A])).rows[0];
    assert.equal(assignmentAfterDelete.plan_status, 'Archived');

    // N5: list AI plans with lenient legacy meal mapping.
    const aiListA = await apiRequest('GET', '/api/v1/nutritionist/ai-plans', tokenA);
    assert.equal(aiListA.status, 200, JSON.stringify(aiListA.body));
    assert.equal(aiListA.body.meta.total, 4);
    const seedPending = aiListA.body.data.find((plan) => plan.id === AI_SEED_PENDING);
    assert.equal(seedPending.patientId, PATIENT_B);
    assert.equal(seedPending.status, 'Pending Review');
    assert.equal(seedPending.goal, 'Weight management and digestive strength');
    assert.equal(seedPending.confidence, 84);
    assert.equal(seedPending.meals.breakfast[0].foodName, 'Millet porridge with cinnamon');
    assert.equal(seedPending.meals.lunch[0].foodName, 'Quinoa vegetable soup with moong dal');
    assert.equal(seedPending.meals.dinner[0].foodName, 'Light lentil soup with leafy greens');
    assert.deepEqual(seedPending.totals, { calories: 1150, protein: 0, carbs: 0, fat: 0, fibre: 0 });
    assert.equal(seedPending.nutritionistComments, '');
    const seedShared = aiListA.body.data.find((plan) => plan.id === AI_SEED_SHARED);
    assert.equal(seedShared.status, 'Shared with Patient');
    assert.equal(seedShared.meals.breakfast[0].foodName, 'Warm spiced oats with ghee and dates');
    const aiListB = await apiRequest('GET', '/api/v1/nutritionist/ai-plans', tokenB);
    assert.equal(aiListB.status, 200, JSON.stringify(aiListB.body));
    assert.deepEqual(aiListB.body.data.map((plan) => plan.id), [AI_SEED_GENERATED]);
    const pendingAi = await apiRequest('GET', `/api/v1/nutritionist/ai-plans?status=${encodeURIComponent('Pending Review')}`, tokenA);
    assert.equal(pendingAi.status, 200, JSON.stringify(pendingAi.body));
    assert.equal(pendingAi.body.meta.total, 3);
    const sharedAi = await apiRequest('GET', `/api/v1/nutritionist/ai-plans?status=${encodeURIComponent('Shared with Patient')}`, tokenA);
    assert.equal(sharedAi.status, 200, JSON.stringify(sharedAi.body));
    assert.equal(sharedAi.body.meta.total, 1);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/ai-plans?status=Bogus', tokenA)).status, 400);

    // N5: ownership.
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REVIEW}/review`, tokenB, { status: 'Approved' })).status, 404);
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_TEST_REGEN}/regenerate`, tokenB)).status, 404);
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_SEED_GENERATED}/review`, tokenA, { status: 'Approved' })).status, 404);
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_SEED_GENERATED}/convert-to-diet-plan`, tokenA)).status, 404);
    assert.equal(aiRequests.length, 0);

    // N5: review workflow.
    const notificationsBeforeReview = notifications.length;
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REVIEW}/review`, tokenA, { status: 'Bogus' })).status, 400);
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REVIEW}/review`, tokenA, { status: 'Shared with Patient' })).status, 409);
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REVIEW}/review`, tokenA, { status: 'Rejected' })).status, 400);
    const rejected = await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REVIEW}/review`, tokenA, {
      status: 'Rejected',
      comments: 'Not suitable for the patient.',
    });
    assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
    assert.equal(rejected.body.data.status, 'Rejected');
    assert.equal(rejected.body.data.nutritionistComments, 'Not suitable for the patient.');
    assert.ok(rejected.body.data.reviewedAt);
    const rejectedRow = (await client.query(`SELECT status, comments, reviewed_at, reviewed_by FROM ai_generated_plan_reviews WHERE id = $1`, [AI_TEST_REVIEW])).rows[0];
    assert.equal(rejectedRow.status, 'Rejected');
    assert.equal(rejectedRow.reviewed_by, NUTRITIONIST_USER_A);
    assert.ok(rejectedRow.reviewed_at);
    await delay(250);
    assert.equal(notifications.length, notificationsBeforeReview);

    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REVIEW}/review`, tokenA, { status: 'Approved' })).status, 409);
    const changesRequired = await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REVIEW}/review`, tokenA, {
      status: 'Changes Required',
      comments: 'Please add more protein.',
    });
    assert.equal(changesRequired.status, 200, JSON.stringify(changesRequired.body));
    assert.equal(changesRequired.body.data.status, 'Changes Required');
    assert.equal(changesRequired.body.data.nutritionistComments, 'Please add more protein.');
    assert.equal(changesRequired.body.data.reviewedAt, undefined);
    const changesRow = (await client.query(`SELECT status, comments, reviewed_at, reviewed_by FROM ai_generated_plan_reviews WHERE id = $1`, [AI_TEST_REVIEW])).rows[0];
    assert.equal(changesRow.status, 'Changes Required');
    assert.equal(changesRow.reviewed_at, null);
    assert.equal(changesRow.reviewed_by, null);
    await delay(200);
    assert.equal(notifications.length, notificationsBeforeReview);

    const approved = await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REVIEW}/review`, tokenA, {
      status: 'Approved',
      comments: 'Looks good now.',
    });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.data.status, 'Approved');
    assert.equal(approved.body.data.nutritionistComments, 'Looks good now.');
    assert.ok(approved.body.data.reviewedAt);
    await delay(250);
    assert.equal(notifications.length, notificationsBeforeReview);

    const shared = await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REVIEW}/review`, tokenA, {
      status: 'Shared with Patient',
      comments: 'Shared with patient.',
    });
    assert.equal(shared.status, 200, JSON.stringify(shared.body));
    assert.equal(shared.body.data.status, 'Shared with Patient');
    assert.ok(shared.body.data.reviewedAt);
    await delay(250);
    assert.equal(notifications.length, notificationsBeforeReview + 1);
    const sharedNotification = notifications[notifications.length - 1];
    assert.equal(sharedNotification.recipientType, 'USER');
    assert.equal(sharedNotification.recipientId, PATIENT_A);
    assert.equal(sharedNotification.type, 'AI_PLAN_REVIEWED');
    assert.equal(sharedNotification.title, 'Personalized plan shared');
    assert.equal((await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REVIEW}/review`, tokenA, { status: 'Approved' })).status, 409);

    // N5: regeneration through the internal AI service.
    await client.query(
      `UPDATE ai_generated_plan_reviews
          SET status = 'Changes Required', comments = 'Old comment', reviewed_by = $2, reviewed_at = NOW(), confidence = 84
        WHERE id = $1`,
      [AI_TEST_REGEN, NUTRITIONIST_USER_A],
    );
    const regenerated = await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_TEST_REGEN}/regenerate`, tokenA);
    assert.equal(regenerated.status, 200, JSON.stringify(regenerated.body));
    assert.equal(regenerated.body.data.status, 'AI Generated');
    assert.equal(regenerated.body.data.explanation, 'Regenerated explanation');
    assert.deepEqual(regenerated.body.data.recommendations, ['Hydrate well', 'Add protein']);
    assert.deepEqual(regenerated.body.data.targets, { calories: 1850, protein: 95, carbs: 210, fat: 52, fibre: 31, waterLitres: 2.7 });
    assert.equal(regenerated.body.data.meals.breakfast[0].foodName, 'Regenerated oats bowl');
    assert.equal(regenerated.body.data.meals.lunch[0].foodName, 'Regenerated dal plate');
    assert.equal(regenerated.body.data.meals.dinner[0].foodName, 'Regenerated soup');
    assert.deepEqual(regenerated.body.data.totals, { calories: 1180, protein: 56, carbs: 160, fat: 30, fibre: 26 });
    assert.equal(regenerated.body.data.model, 'test-ai-model');
    assert.equal(regenerated.body.data.confidence, 95.5);
    assert.equal(regenerated.body.data.nutritionistComments, '');
    assert.equal(regenerated.body.data.reviewedAt, undefined);
    assert.equal(aiRequests.length, 1);
    assert.equal(aiRequests[0].method, 'POST');
    assert.equal(aiRequests[0].token, 'test-internal-token');
    assert.equal(aiRequests[0].body.patientId, PATIENT_A);
    assert.equal(aiRequests[0].body.goal, 'Regeneration test goal');
    assert.equal(aiRequests[0].body.dietaryPreference, 'Vegetarian');
    assert.ok(Array.isArray(aiRequests[0].body.allergies));
    assert.equal(aiRequests[0].body.currentPlan.explanation, 'Initial explanation');
    const regeneratedRow = (await client.query(`SELECT * FROM ai_generated_plan_reviews WHERE id = $1`, [AI_TEST_REGEN])).rows[0];
    assert.equal(regeneratedRow.status, 'AI Generated');
    assert.equal(regeneratedRow.comments, '');
    assert.equal(regeneratedRow.reviewed_at, null);
    assert.equal(regeneratedRow.reviewed_by, null);
    assert.equal(Number(regeneratedRow.confidence), 95.5);
    assert.equal(regeneratedRow.model, 'test-ai-model');

    aiResponse = { ...aiResponse, confidence: 96 };
    const capped = await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_TEST_REGEN}/regenerate`, tokenA);
    assert.equal(capped.status, 200, JSON.stringify(capped.body));
    assert.equal(capped.body.data.confidence, 96);
    assert.equal(aiRequests.length, 2);

    await client.query(`UPDATE ai_generated_plan_reviews SET confidence = 90 WHERE id = $1`, [AI_TEST_REGEN]);
    aiFailure = true;
    const failedRegenerate = await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_TEST_REGEN}/regenerate`, tokenA);
    assert.equal(failedRegenerate.status, 502, JSON.stringify(failedRegenerate.body));
    assert.equal(failedRegenerate.body.error.code, 'AI_SERVICE_UNAVAILABLE');
    assert.equal(aiRequests.length, 3);
    aiFailure = false;
    const unchangedRow = (await client.query(`SELECT status, confidence, model FROM ai_generated_plan_reviews WHERE id = $1`, [AI_TEST_REGEN])).rows[0];
    assert.equal(unchangedRow.status, 'AI Generated');
    assert.equal(Number(unchangedRow.confidence), 90);
    assert.equal(unchangedRow.model, 'test-ai-model');

    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_SEED_SHARED}/regenerate`, tokenA)).status, 409);
    assert.equal(aiRequests.length, 3);

    // N5: conversion requires approval and uses legacy-name meals.
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_TEST_REGEN}/convert-to-diet-plan`, tokenA, {})).status, 409);
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_SEED_SHARED}/convert-to-diet-plan`, tokenA, {})).status, 409);
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_SEED_PENDING}/convert-to-diet-plan`, tokenA, {})).status, 409);

    const approveForConvert = await apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_SEED_PENDING}/review`, tokenA, {
      status: 'Approved',
      comments: 'Approved for sharing.',
    });
    assert.equal(approveForConvert.status, 200, JSON.stringify(approveForConvert.body));
    assert.equal(approveForConvert.body.data.status, 'Approved');
    assert.equal(approveForConvert.body.data.nutritionistComments, 'Approved for sharing.');
    assert.ok(approveForConvert.body.data.reviewedAt);

    const notificationsBeforeConvert = notifications.length;
    const converted = await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_SEED_PENDING}/convert-to-diet-plan`, tokenA, {
      mealTimings: { breakfast: '07:00' },
    });
    assert.equal(converted.status, 201, JSON.stringify(converted.body));
    const convertedId = converted.body.data.id;
    assert.match(convertedId, /^[0-9a-f-]{36}$/i);
    assert.equal(converted.body.data.patientId, PATIENT_B);
    assert.equal(converted.body.data.goal, 'Weight management and digestive strength');
    assert.equal(converted.body.data.status, 'Active');
    assert.deepEqual(converted.body.data.preferences, ['Vegetarian']);
    assert.deepEqual(converted.body.data.targets, { calories: 1750, protein: 85, carbs: 220, fat: 48, fibre: 30, waterLitres: 3 });
    assert.equal(converted.body.data.mealTimings.breakfast, '07:00');
    assert.equal(converted.body.data.mealTimings.lunch, '13:00');
    assert.equal(converted.body.data.meals.breakfast[0].foodName, 'Millet porridge with cinnamon');
    assert.equal(converted.body.data.meals.lunch[0].foodName, 'Quinoa vegetable soup with moong dal');
    assert.equal(converted.body.data.meals.dinner[0].foodName, 'Light lentil soup with leafy greens');
    assert.deepEqual(converted.body.data.totals, { calories: 1150, protein: 0, carbs: 0, fat: 0, fibre: 0 });
    assert.match(converted.body.data.notes, /Kapha-reducing plan/);
    assert.match(converted.body.data.notes, /Nutritionist comments: Approved for sharing\./);
    assert.match(converted.body.data.notes, /Converted from AI plan AI-PLAN-DEMO-0002\./);
    const convertedHeader = (await client.query(`SELECT * FROM nutritionist_diet_plans WHERE id = $1`, [convertedId])).rows[0];
    assert.equal(convertedHeader.nutritionist_id, NUTRITIONIST_PROFILE_A);
    assert.equal(convertedHeader.patient_id, PATIENT_B);
    assert.equal(convertedHeader.status, 'Active');
    const convertedMeals = (await client.query(`SELECT * FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1`, [convertedId])).rows;
    assert.equal(convertedMeals.length, 3);
    assert.equal((await client.query(`SELECT status FROM nutritionist_diet_plans WHERE id = $1`, [PLAN_2])).rows[0].status, 'Archived');
    const convertedAiRow = (await client.query(`SELECT status, reviewed_by, reviewed_at FROM ai_generated_plan_reviews WHERE id = $1`, [AI_SEED_PENDING])).rows[0];
    assert.equal(convertedAiRow.status, 'Shared with Patient');
    assert.equal(convertedAiRow.reviewed_by, NUTRITIONIST_USER_A);
    assert.ok(convertedAiRow.reviewed_at);
    assert.equal(
      (await client.query(`SELECT plan_status FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2`, [NUTRITIONIST_PROFILE_A, PATIENT_B])).rows[0].plan_status,
      'Active',
    );
    await delay(300);
    const convertNotification = notifications.slice(notificationsBeforeConvert).find((entry) => entry.type === 'AI_PLAN_SHARED');
    assert.ok(convertNotification, 'expected AI_PLAN_SHARED notification for patient B');
    assert.equal(convertNotification.recipientId, PATIENT_B);
    assert.equal(convertNotification.recipientType, 'USER');
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_SEED_PENDING}/convert-to-diet-plan`, tokenA, {})).status, 409);

    await delay(300);
    const concurrentPlansBefore = (await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_diet_plans`)).rows[0].count;
    await client.query(
      `UPDATE ai_generated_plan_reviews SET status = 'Approved', comments = 'Approved for concurrent conversion.' WHERE id = $1`,
      [AI_SEED_PENDING],
    );
    const convertBlocker = new pg.Client({ connectionString: scopedUrl });
    await convertBlocker.connect();
    let convertOne;
    let convertTwo;
    try {
      await convertBlocker.query('BEGIN');
      await convertBlocker.query(`SELECT id FROM ai_generated_plan_reviews WHERE id = $1 FOR UPDATE`, [AI_SEED_PENDING]);
      convertOne = apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_SEED_PENDING}/convert-to-diet-plan`, tokenA, {});
      convertTwo = apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_SEED_PENDING}/convert-to-diet-plan`, tokenA, {});
      await delay(250);
      await convertBlocker.query('COMMIT');
    } finally {
      await convertBlocker.end().catch(() => undefined);
    }
    const convertResults = await Promise.all([convertOne, convertTwo]);
    assert.deepEqual(
      convertResults.map((result) => result.status).sort((a, b) => a - b),
      [201, 409],
      JSON.stringify(convertResults.map((result) => result.body)),
    );
    const concurrentPlansAfter = (await client.query(`SELECT COUNT(*)::int AS count FROM nutritionist_diet_plans`)).rows[0].count;
    assert.equal(concurrentPlansAfter, concurrentPlansBefore + 1, 'concurrent conversion must create exactly one diet plan');
    assert.equal(
      (await client.query(`SELECT status FROM ai_generated_plan_reviews WHERE id = $1`, [AI_SEED_PENDING])).rows[0].status,
      'Shared with Patient',
    );

    await client.query(
      `UPDATE ai_generated_plan_reviews SET status = 'Approved', comments = 'Approved before concurrent share.' WHERE id = $1`,
      [AI_TEST_REGEN],
    );
    const shareBlocker = new pg.Client({ connectionString: scopedUrl });
    await shareBlocker.connect();
    let shareReview;
    let racingRegenerate;
    try {
      await shareBlocker.query('BEGIN');
      await shareBlocker.query(`SELECT id FROM ai_generated_plan_reviews WHERE id = $1 FOR UPDATE`, [AI_TEST_REGEN]);
      shareReview = apiRequest('PATCH', `/api/v1/nutritionist/ai-plans/${AI_TEST_REGEN}/review`, tokenA, {
        status: 'Shared with Patient',
        comments: 'Sharing while regeneration races.',
      });
      await delay(200);
      racingRegenerate = apiRequest('POST', `/api/v1/nutritionist/ai-plans/${AI_TEST_REGEN}/regenerate`, tokenA);
      await delay(200);
      await shareBlocker.query('COMMIT');
    } finally {
      await shareBlocker.end().catch(() => undefined);
    }
    const [reviewResult, regenerateResult] = await Promise.all([shareReview, racingRegenerate]);
    assert.equal(reviewResult.status, 200, JSON.stringify(reviewResult.body));
    assert.equal(reviewResult.body.data.status, 'Shared with Patient');
    assert.equal(regenerateResult.status, 409, JSON.stringify(regenerateResult.body));
    const finalRacedRow = (
      await client.query(`SELECT status, comments, explanation FROM ai_generated_plan_reviews WHERE id = $1`, [AI_TEST_REGEN])
    ).rows[0];
    assert.equal(finalRacedRow.status, 'Shared with Patient');
    assert.equal(finalRacedRow.comments, 'Sharing while regeneration races.');
    assert.equal(finalRacedRow.explanation, 'Regenerated explanation');

    const raceDraftOne = await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenA, {
      patientId: PATIENT_A,
      goal: 'Concurrent activation plan one',
    });
    const raceDraftTwo = await apiRequest('POST', '/api/v1/nutritionist/diet-plans', tokenA, {
      patientId: PATIENT_A,
      goal: 'Concurrent activation plan two',
    });
    assert.equal(raceDraftOne.status, 201, JSON.stringify(raceDraftOne.body));
    assert.equal(raceDraftTwo.status, 201, JSON.stringify(raceDraftTwo.body));
    const raceDraftIds = [raceDraftOne.body.data.id, raceDraftTwo.body.data.id];
    const activationBlocker = new pg.Client({ connectionString: scopedUrl });
    await activationBlocker.connect();
    let activateOne;
    let activateTwo;
    try {
      await activationBlocker.query('BEGIN');
      await activationBlocker.query(
        `SELECT id FROM nutritionist_patients WHERE nutritionist_id = $1 AND patient_user_id = $2 FOR UPDATE`,
        [NUTRITIONIST_PROFILE_A, PATIENT_A],
      );
      activateOne = apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${raceDraftIds[0]}/status`, tokenA, { status: 'Active' });
      activateTwo = apiRequest('PATCH', `/api/v1/nutritionist/diet-plans/${raceDraftIds[1]}/status`, tokenA, { status: 'Active' });
      await delay(250);
      await activationBlocker.query('COMMIT');
    } finally {
      await activationBlocker.end().catch(() => undefined);
    }
    const activationResults = await Promise.all([activateOne, activateTwo]);
    assert.deepEqual(activationResults.map((result) => result.status), [200, 200], JSON.stringify(activationResults.map((result) => result.body)));
    const activeRacePlans = await client.query(
      `SELECT COUNT(*)::int AS count FROM nutritionist_diet_plans WHERE id = ANY($1::uuid[]) AND status = 'Active'`,
      [raceDraftIds],
    );
    assert.equal(activeRacePlans.rows[0].count, 1, 'concurrent activations must leave exactly one active plan');

    const auditActions = new Set(audits.map((entry) => entry.action));
    for (const action of [
      'DIET_PLAN_CREATED',
      'DIET_PLAN_UPDATED',
      'DIET_PLAN_STATUS_CHANGED',
      'DIET_PLAN_DUPLICATED',
      'DIET_PLAN_DELETED',
      'AI_PLAN_REVIEWED',
      'AI_PLAN_REGENERATED',
      'AI_PLAN_CONVERTED',
    ]) {
      assert.ok(auditActions.has(action), `expected audit action ${action}`);
    }
  } finally {
    await stopService(service);
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    await client.end().catch(() => {});
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {});
    await adminClient.end().catch(() => {});
  }
});
