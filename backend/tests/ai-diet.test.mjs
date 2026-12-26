import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { encryptSecret } from '../services/ai/dist/utils/crypto.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(testDir, '..');
const repoRoot = path.resolve(backendDir, '..');
dotenv.config({ path: path.join(repoRoot, '.env'), override: false });

const baseDatabaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.JWT_SECRET;
const USER_A = '44444444-4444-4444-4444-444444444401';
const USER_B = '44444444-4444-4444-4444-444444444402';
const USER_C = '44444444-4444-4444-4444-444444444403';
const AI_PORT = 32521;
const SEED_PLAN_A = 'dddddddd-dddd-dddd-dddd-000000000101';

const MEAL_KEYS = [
  'calories',
  'description',
  'doshaSuitability',
  'herbsUsed',
  'id',
  'name',
  'prepTimeMinutes',
  'timeSlot',
];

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

function signToken(sub) {
  return jwt.sign(
    { sub, role: 'USER', email: `${sub}@nutrivedha.local`, permissions: [] },
    jwtSecret,
    { expiresIn: '10m' },
  );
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

function startAiService(overrides) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.join(backendDir, 'services/ai'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      AI_SERVICE_PORT: String(AI_PORT),
      PORT: String(AI_PORT),
      TRUST_GATEWAY_HEADERS: 'false',
      ...overrides,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let output = '';
  const collect = (chunk) => {
    output += chunk.toString();
    if (output.length > 20_000) output = output.slice(-10_000);
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  return { child, getOutput: () => output };
}

async function waitForHealth(running, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let problem = 'no response';
  while (Date.now() < deadline) {
    if (running.child.exitCode !== null) {
      throw new Error(`AI service exited early with code ${running.child.exitCode}\n${running.getOutput()}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${AI_PORT}/health`, { signal: AbortSignal.timeout(2000) });
      const body = await response.json();
      if (response.status === 200 && body.status === 'UP' && body.db === 'UP') return;
      problem = `HTTP ${response.status} ${JSON.stringify(body)}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`AI service did not become healthy: ${problem}\n${running.getOutput()}`);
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

async function request(pathname, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`http://127.0.0.1:${AI_PORT}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  return { response, body: payload };
}

async function postDiet(token, body) {
  return request('/api/v1/ai/diet/generate', { method: 'POST', token, body });
}

async function getCurrentDiet(token) {
  return request('/api/v1/ai/diet/current', { token });
}

function assertFrontendPlanShape(plan) {
  assert.equal(typeof plan.id, 'string');
  assert.equal(plan.weeklyPlan.length, 7);
  assert.deepEqual(
    plan.weeklyPlan.map((day) => day.dayName),
    ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  );
  for (const day of plan.weeklyPlan) {
    assert.equal(day.meals.length, 4);
    assert.deepEqual(
      day.meals.map((meal) => meal.timeSlot).sort(),
      ['Breakfast', 'Dinner', 'Lunch', 'Snacks'],
    );
    for (const meal of day.meals) {
      assert.deepEqual(Object.keys(meal).sort(), MEAL_KEYS);
      assert.ok(meal.name.length > 0);
      assert.ok(meal.description.includes('Ingredients:'));
      assert.ok(meal.description.includes('Approx. per serving:'));
      assert.ok(meal.calories > 0);
      assert.ok(Array.isArray(meal.herbsUsed));
      assert.ok(Array.isArray(meal.doshaSuitability) && meal.doshaSuitability.length > 0);
      assert.ok(Number.isInteger(meal.prepTimeMinutes) && meal.prepTimeMinutes >= 0);
    }
    assert.equal(day.totalCalories, day.meals.reduce((sum, meal) => sum + meal.calories, 0));
  }
  assert.ok(Array.isArray(plan.groceryList) && plan.groceryList.length > 0);
  assert.ok(plan.groceryList.every((item) => typeof item === 'string' && item.length > 0));
  assert.ok(plan.estimatedWeeklyCostINR > 0);
  assert.ok(plan.estimatedWeeklyCostINR <= plan.budgetWeeklyINR);
  assert.ok(plan.disclaimer.toLowerCase().includes('not a laboratory-verified'));
}

async function createInvalidLlmServer() {
  const openResponses = new Set();
  const server = http.createServer(async (req, res) => {
    try {
      for await (const _chunk of req) {
        // drain body
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'mock-completion',
          model: 'mock-model',
          choices: [{ message: { role: 'assistant', content: 'This is not valid JSON.' } }],
        }),
      );
    } catch {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'mock failure' } }));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    port,
    close: async () => {
      for (const response of openResponses) response.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

test('AI6 diet plan generation validates input, respects allergies, falls back safely, replaces active plan transactionally, and supports retrieval', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `ai6_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  const mockLlm = await createInvalidLlmServer();
  const masterKey = crypto.randomBytes(32).toString('hex');
  const encryptedApiKey = encryptSecret('mock-api-key', masterKey);
  let service;

  const baseEnv = {
    DATABASE_URL: scopedUrl,
    FREELLM_BASE_URL: `http://127.0.0.1:${mockLlm.port}/v1`,
    FREELLM_MODEL: 'mock-model',
    FREELLM_KEYS_MASTER_KEY: masterKey,
    FREELLM_API_KEY_1: encryptedApiKey,
    FREELLM_API_KEY_2: '',
    FREELLM_API_KEY_3: '',
    FREELLM_API_KEY_4: '',
    FREELLM_API_KEY_5: '',
    AI_LLM_TIMEOUT_MS: '1000',
    AI_RATE_LIMIT_MAX_REQUESTS: '200',
    AI_DIET_MAX_WEEKLY_BUDGET_INR: '100000',
  };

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

    service = startAiService(baseEnv);
    await waitForHealth(service);

    const tokenA = signToken(USER_A);
    const tokenB = signToken(USER_B);
    const tokenC = signToken(USER_C);

    assert.equal((await postDiet(undefined, { targetDosha: 'Vata', budgetWeeklyINR: 1500 })).response.status, 401);
    assert.equal((await getCurrentDiet(undefined)).response.status, 401);

    const noPlan = await getCurrentDiet(tokenC);
    assert.equal(noPlan.response.status, 404, JSON.stringify(noPlan.body));
    assert.equal(noPlan.body.success, false);
    assert.equal(noPlan.body.error.code, 'NOT_FOUND');

    const seededCurrent = await getCurrentDiet(tokenA);
    assert.equal(seededCurrent.response.status, 200, JSON.stringify(seededCurrent.body));
    assert.equal(seededCurrent.body.success, true);
    assert.equal(seededCurrent.body.data.id, SEED_PLAN_A);
    assert.equal(seededCurrent.body.data.userId, USER_A);
    assert.equal(seededCurrent.body.data.title, '7-Day Vata-Balancing Ayurvedic Diet Plan');
    assert.equal(seededCurrent.body.data.targetDosha, 'Vata');
    assert.equal(seededCurrent.body.data.budgetWeeklyINR, 1800);
    assert.equal(seededCurrent.body.data.doctorVerified, true);
    assert.equal(seededCurrent.body.data.weeklyPlan.length, 2);
    assert.equal(seededCurrent.body.data.groceryList.length, 8);
    assert.ok(!Number.isNaN(Date.parse(seededCurrent.body.data.createdAt)));
    for (const key of [
      'title',
      'targetDosha',
      'budgetWeeklyINR',
      'groceryList',
      'doctorVerified',
      'weeklyPlan',
      'createdAt',
    ]) {
      assert.ok(key in seededCurrent.body.data, `missing ${key}`);
    }
    const seededJson = JSON.stringify(seededCurrent.body);
    for (const forbidden of ['prompt', 'rawResponse', 'model_used', 'ai_response', 'provider']) {
      assert.ok(!seededJson.toLowerCase().includes(forbidden.toLowerCase()), `leaked ${forbidden}`);
    }

    for (const bad of [
      { targetDosha: 'Vata', budgetWeeklyINR: 0 },
      { targetDosha: 'Vata', budgetWeeklyINR: -100 },
      { targetDosha: 'Vata', budgetWeeklyINR: 1000001 },
      { targetDosha: 'Vata', budgetWeeklyINR: '1500' },
      { targetDosha: 'Vata', budgetWeeklyINR: null },
      { targetDosha: 'Vata' },
      { targetDosha: 'Unknown', budgetWeeklyINR: 1500 },
      { targetDosha: 'vata', budgetWeeklyINR: 1500 },
      { targetDosha: '', budgetWeeklyINR: 1500 },
      { budgetWeeklyINR: 1500 },
      { targetDosha: 'Vata', budgetWeeklyINR: 1500, allergies: [''] },
    ]) {
      const invalid = await postDiet(tokenA, bad);
      assert.equal(invalid.response.status, 400, JSON.stringify(bad));
      assert.equal(invalid.body.success, false);
    }

    const valid = await postDiet(tokenA, {
      targetDosha: 'Vata',
      budgetWeeklyINR: 1500,
      dietaryPreference: 'Vegetarian',
      userId: USER_B,
    });
    assert.equal(valid.response.status, 201, JSON.stringify(valid.body));
    const planA = valid.body.data;
    assert.equal(planA.userId, USER_A);
    assert.equal(planA.targetDosha, 'Vata');
    assert.equal(planA.budgetWeeklyINR, 1500);
    assert.equal(planA.doctorVerified, false);
    assert.equal(planA.isFallback, true);
    assertFrontendPlanShape(planA);

    const seededPlan = await scopedClient.query('SELECT is_active FROM diet_plans WHERE id = $1', [SEED_PLAN_A]);
    assert.equal(seededPlan.rows[0].is_active, false);
    const activeA = await scopedClient.query(
      `SELECT id, is_active, weekly_plan, grocery_list
         FROM diet_plans WHERE user_id = $1 AND is_active = TRUE`,
      [USER_A],
    );
    assert.equal(activeA.rows.length, 1);
    assert.equal(activeA.rows[0].id, planA.id);
    assert.deepEqual(activeA.rows[0].weekly_plan, planA.weeklyPlan);
    assert.deepEqual(activeA.rows[0].grocery_list, planA.groceryList);
    const requestRow = await scopedClient.query(
      `SELECT user_id, request_type, is_fallback, ai_response
         FROM ai_requests
        WHERE user_id = $1 AND request_type = 'DIET_PLAN_GENERATION'`,
      [USER_A],
    );
    assert.equal(requestRow.rows.length, 1);
    assert.equal(requestRow.rows[0].user_id, USER_A);
    assert.equal(requestRow.rows[0].is_fallback, true);
    assert.equal(requestRow.rows[0].ai_response.dietPlanId, planA.id);

    const ownedB = await getCurrentDiet(tokenB);
    assert.equal(ownedB.response.status, 200, JSON.stringify(ownedB.body));
    assert.notEqual(ownedB.body.data.id, planA.id);
    assert.ok(!JSON.stringify(ownedB.body.data).includes(planA.id));

    await scopedClient.query(
      `UPDATE dietary_profiles
          SET allergies = ARRAY['Dairy']::TEXT[]
        WHERE patient_user_id = $1`,
      [USER_C],
    );
    const allergyPlan = await postDiet(tokenC, {
      targetDosha: 'Pitta',
      budgetWeeklyINR: 1200,
    });
    assert.equal(allergyPlan.response.status, 201, JSON.stringify(allergyPlan.body));
    const allergyText = JSON.stringify({
      weeklyPlan: allergyPlan.body.data.weeklyPlan,
      groceryList: allergyPlan.body.data.groceryList,
    });
    assert.ok(
      !/\b(dairy|milk|ghee|butter|cheese|paneer|curd|yogurt|yoghurt|cream|lactose)\b/i.test(allergyText),
      allergyText,
    );
    assertFrontendPlanShape(allergyPlan.body.data);

    const secondPlan = await postDiet(tokenC, {
      targetDosha: 'Kapha',
      budgetWeeklyINR: 2000,
      allergies: ['Gluten'],
    });
    assert.equal(secondPlan.response.status, 201, JSON.stringify(secondPlan.body));
    assert.equal(secondPlan.body.data.targetDosha, 'Kapha');
    assert.ok(!/\b(gluten|wheat|barley|rye|bread|roti|semolina|pasta)\b/i.test(JSON.stringify(secondPlan.body.data)));
    assertFrontendPlanShape(secondPlan.body.data);

    const activeC = await scopedClient.query(
      `SELECT id, is_active FROM diet_plans WHERE user_id = $1 ORDER BY created_at ASC`,
      [USER_C],
    );
    assert.equal(activeC.rows.length, 2);
    assert.equal(activeC.rows.filter((row) => row.is_active).length, 1);
    assert.equal(activeC.rows[0].is_active, false);
    assert.equal(activeC.rows[1].id, secondPlan.body.data.id);

    const currentC = await getCurrentDiet(tokenC);
    assert.equal(currentC.response.status, 200, JSON.stringify(currentC.body));
    assert.equal(currentC.body.data.id, secondPlan.body.data.id);
    assert.deepEqual(currentC.body.data.weeklyPlan, secondPlan.body.data.weeklyPlan);
    assert.deepEqual(currentC.body.data.groceryList, secondPlan.body.data.groceryList);
    assert.equal(currentC.body.data.userId, USER_C);

    await scopedClient.query(`
      CREATE OR REPLACE FUNCTION fail_diet_insert() RETURNS trigger AS $$
      BEGIN
        IF NEW.budget_weekly_inr = 9999 THEN
          RAISE EXCEPTION 'forced diet plan insert failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_fail_diet_insert
        BEFORE INSERT ON diet_plans
        FOR EACH ROW EXECUTE FUNCTION fail_diet_insert();
    `);

    const countBefore = await scopedClient.query(
      `SELECT COUNT(*)::int AS count FROM diet_plans WHERE user_id = $1`,
      [USER_A],
    );
    const failed = await postDiet(tokenA, { targetDosha: 'Pitta', budgetWeeklyINR: 9999 });
    assert.equal(failed.response.status, 500, JSON.stringify(failed.body));

    const countAfter = await scopedClient.query(
      `SELECT COUNT(*)::int AS count FROM diet_plans WHERE user_id = $1`,
      [USER_A],
    );
    assert.equal(countAfter.rows[0].count, countBefore.rows[0].count);
    const stillActiveA = await scopedClient.query(
      `SELECT id FROM diet_plans WHERE user_id = $1 AND is_active = TRUE`,
      [USER_A],
    );
    assert.equal(stillActiveA.rows.length, 1);
    assert.equal(stillActiveA.rows[0].id, planA.id);

    await scopedClient.query('DROP TRIGGER trg_fail_diet_insert ON diet_plans');
    await scopedClient.query('DROP FUNCTION fail_diet_insert()');

    const savedGrocery = await scopedClient.query(
      'SELECT grocery_list FROM diet_plans WHERE id = $1',
      [planA.id],
    );
    await scopedClient.query(
      `UPDATE diet_plans SET grocery_list = '"corrupt"'::JSONB WHERE id = $1`,
      [planA.id],
    );
    const corruptA = await getCurrentDiet(tokenA);
    assert.equal(corruptA.response.status, 500, JSON.stringify(corruptA.body));
    assert.equal(corruptA.body.success, false);
    assert.equal(corruptA.body.error.code, 'INTERNAL_ERROR');
    await scopedClient.query(
      'UPDATE diet_plans SET grocery_list = $2::JSONB WHERE id = $1',
      [planA.id, JSON.stringify(savedGrocery.rows[0].grocery_list)],
    );

    await scopedClient.query(
      `UPDATE diet_plans SET target_dosha = 'Unknown' WHERE id = $1`,
      [planA.id],
    );
    const corruptDosha = await getCurrentDiet(tokenA);
    assert.equal(corruptDosha.response.status, 500, JSON.stringify(corruptDosha.body));
    await scopedClient.query(
      `UPDATE diet_plans SET target_dosha = 'Vata' WHERE id = $1`,
      [planA.id],
    );

    const restoredA = await getCurrentDiet(tokenA);
    assert.equal(restoredA.response.status, 200, JSON.stringify(restoredA.body));
    assert.equal(restoredA.body.data.id, planA.id);
  } finally {
    await stopService(service);
    await mockLlm.close();
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
