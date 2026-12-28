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
const PORT = 32540;
const INTERNAL_TOKEN = 'test-internal-token';
const NUTRITIONIST_USER_A = '88888888-8888-8888-8888-000000000004';
const NUTRITIONIST_USER_B = '88888888-8888-8888-8888-000000000005';
const NUTRITIONIST_PROFILE_A = '99999999-9999-9999-9999-000000000001';
const PATIENT_A = '44444444-4444-4444-4444-444444444401';
const PATIENT_B = '44444444-4444-4444-4444-444444444402';
const PATIENT_C = '44444444-4444-4444-4444-444444444403';
const PLAN_1 = 'eeeeeeee-eeee-eeee-eeee-000000000001';
const PLAN_2 = 'eeeeeeee-eeee-eeee-eeee-000000000002';
const PLAN_3 = 'eeeeeeee-eeee-eeee-eeee-000000000003';
const FOOD_SEED = 'bbbbbbbb-bbbb-bbbb-bbbb-000000000001';
const RECIPE_KHICHDI = 'cccccccc-cccc-cccc-cccc-000000000001';
const RECIPE_AMLA = 'cccccccc-cccc-cccc-cccc-000000000002';
const RECIPE_GOLDEN_MILK = 'cccccccc-cccc-cccc-cccc-000000000003';
const RECIPE_SPINACH = 'cccccccc-cccc-cccc-cccc-000000000004';
const LOG_SEED = 'dddddddd-dddd-dddd-dddd-000000000201';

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
      INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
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

async function apiRequest(method, urlPath, token, body, extraHeaders = {}) {
  const headers = { ...extraHeaders };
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

const intake = (calories, protein = 0, carbs = 0, fat = 0, fibre = 0) => ({ calories, protein, carbs, fat, fibre });

test('N6/N7/N8 foods, recipes and nutrition logs workflows', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `nutritionist_n6n8_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
  const audits = [];
  const notifications = [];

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
        let parsed = null;
        try {
          parsed = raw ? JSON.parse(raw) : null;
        } catch {
          parsed = { raw };
        }
        if (req.url === '/internal/analytics/audit-logs') audits.push(parsed);
        if (req.url === '/internal/notifications') notifications.push(parsed);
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

    // Auth enforcement on the public catalog and logs routes.
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/foods', null)).status, 401);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/foods', userToken)).status, 403);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/recipes', null)).status, 401);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/nutrition-logs', userToken)).status, 403);

    // N6: list, filters, sorting and pagination.
    const allFoods = await apiRequest('GET', '/api/v1/nutritionist/foods', tokenA);
    assert.equal(allFoods.status, 200, JSON.stringify(allFoods.body));
    assert.equal(allFoods.body.data.length, 9);
    assert.equal(allFoods.body.meta.total, 9);
    assert.equal(allFoods.body.meta.page, 1);
    assert.equal(allFoods.body.meta.pageSize, 200);
    assert.equal(allFoods.body.meta.totalPages, 1);
    const amla = allFoods.body.data.find((food) => food.id === FOOD_SEED);
    assert.equal(amla.name, 'Amla (Indian Gooseberry)');
    assert.equal(amla.category, 'Fruits');
    assert.equal(amla.calories, 58);
    assert.equal(amla.custom, false);

    const searchFoods = await apiRequest('GET', '/api/v1/nutritionist/foods?query=amla', tokenA);
    assert.equal(searchFoods.status, 200, JSON.stringify(searchFoods.body));
    assert.equal(searchFoods.body.meta.total, 1);
    assert.equal(searchFoods.body.data[0].id, FOOD_SEED);
    const fruitFoods = await apiRequest('GET', '/api/v1/nutritionist/foods?category=Fruits', tokenA);
    assert.equal(fruitFoods.body.meta.total, 1);
    const herbSpiceFoods = await apiRequest('GET', '/api/v1/nutritionist/foods?category=Herbs%20%26%20Spices', tokenA);
    assert.equal(herbSpiceFoods.status, 200, JSON.stringify(herbSpiceFoods.body));
    assert.equal(herbSpiceFoods.body.meta.total, 2);
    const legumeFoods = await apiRequest('GET', '/api/v1/nutritionist/foods?category=Pulses%20%26%20Legumes', tokenA);
    assert.equal(legumeFoods.body.meta.total, 1);
    const lowCalorieFoods = await apiRequest('GET', '/api/v1/nutritionist/foods?maxCalories=50', tokenA);
    assert.equal(lowCalorieFoods.body.meta.total, 3);
    const highProteinFoods = await apiRequest('GET', '/api/v1/nutritionist/foods?minProtein=10', tokenA);
    assert.equal(highProteinFoods.body.meta.total, 1);
    assert.equal(highProteinFoods.body.data[0].name, 'Moong Dal (Green Gram)');
    const sortedFoods = await apiRequest('GET', '/api/v1/nutritionist/foods?sort=protein_desc', tokenA);
    assert.equal(sortedFoods.body.data[0].protein, 23.9);
    const lowCalSorted = await apiRequest('GET', '/api/v1/nutritionist/foods?sort=calories_asc', tokenA);
    assert.equal(lowCalSorted.body.data[0].calories, 8);

    const foodPage = await apiRequest('GET', '/api/v1/nutritionist/foods?page=2&limit=3', tokenA);
    assert.equal(foodPage.status, 200, JSON.stringify(foodPage.body));
    assert.equal(foodPage.body.data.length, 3);
    assert.equal(foodPage.body.meta.total, 9);
    assert.equal(foodPage.body.meta.page, 2);
    assert.equal(foodPage.body.meta.pageSize, 3);
    assert.equal(foodPage.body.meta.totalPages, 3);
    const foodLastPage = await apiRequest('GET', '/api/v1/nutritionist/foods?page=3&limit=3', tokenA);
    assert.equal(foodLastPage.body.data.length, 3);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/foods?limit=abc', tokenA)).status, 400);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/foods?limit=0', tokenA)).status, 400);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/foods?page=-1', tokenA)).status, 400);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/foods?maxCalories=-1', tokenA)).status, 400);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/foods?minProtein=abc', tokenA)).status, 400);

    // N6: detail, create, ownership and shared clone behavior.
    const foodDetail = await apiRequest('GET', `/api/v1/nutritionist/foods/${FOOD_SEED}`, tokenA);
    assert.equal(foodDetail.status, 200, JSON.stringify(foodDetail.body));
    assert.equal(foodDetail.body.data.sanskritName, 'Amalaki');
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/foods/not-a-uuid', tokenA)).status, 404);
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/foods/${randomUUID()}`, tokenA)).status, 404);

    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/foods', tokenA, { category: 'Fruits' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/foods', tokenA, { name: 'Bad', calories: -1 })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/foods', tokenA, { name: 'Bad', calories: 10001 })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/foods', tokenA, { name: 'Bad', calories: 'abc' })).status, 400);
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/foods', tokenA, { name: 'Bad', protein: null })).status, 400);

    const createFoodRes = await apiRequest('POST', '/api/v1/nutritionist/foods', tokenA, {
      name: 'Test Sprouted Moong',
      category: 'Legumes',
      servingSize: '1 cup',
      calories: 125,
      protein: 9,
      carbs: 19,
      fat: 0.8,
      fibre: 6,
      vitamins: 'Vitamin C',
      minerals: 'Iron',
      therapeuticUses: ['Light protein'],
    });
    assert.equal(createFoodRes.status, 201, JSON.stringify(createFoodRes.body));
    const customFoodId = createFoodRes.body.data.id;
    assert.equal(createFoodRes.body.data.name, 'Test Sprouted Moong');
    assert.equal(createFoodRes.body.data.custom, true);
    assert.equal(createFoodRes.body.data.therapeuticUses[0], 'Light protein');

    const updateOwnFood = await apiRequest('PUT', `/api/v1/nutritionist/foods/${customFoodId}`, tokenA, { calories: 130 });
    assert.equal(updateOwnFood.status, 200, JSON.stringify(updateOwnFood.body));
    assert.equal(updateOwnFood.body.data.id, customFoodId);
    assert.equal(updateOwnFood.body.data.calories, 130);
    assert.equal(updateOwnFood.body.data.name, 'Test Sprouted Moong');
    assert.equal((await apiRequest('PUT', `/api/v1/nutritionist/foods/${customFoodId}`, tokenB, { calories: 999 })).status, 403);

    const cloneRes = await apiRequest('PUT', `/api/v1/nutritionist/foods/${FOOD_SEED}`, tokenA, { calories: 60 });
    assert.equal(cloneRes.status, 200, JSON.stringify(cloneRes.body));
    assert.notEqual(cloneRes.body.data.id, FOOD_SEED);
    assert.equal(cloneRes.body.data.custom, true);
    assert.equal(cloneRes.body.data.calories, 60);
    const seedAfterClone = await apiRequest('GET', `/api/v1/nutritionist/foods/${FOOD_SEED}`, tokenA);
    assert.equal(seedAfterClone.body.data.calories, 58);
    assert.equal(seedAfterClone.body.data.custom, false);

    // N7: recipe list filters, public ingredient strings and internal object shape.
    const allRecipes = await apiRequest('GET', '/api/v1/nutritionist/recipes', tokenA);
    assert.equal(allRecipes.status, 200, JSON.stringify(allRecipes.body));
    assert.equal(allRecipes.body.data.length, 4);
    assert.equal(allRecipes.body.meta.total, 4);
    const khichdi = allRecipes.body.data.find((recipe) => recipe.id === RECIPE_KHICHDI);
    assert.ok(Array.isArray(khichdi.ingredients));
    assert.ok(khichdi.ingredients.every((ingredient) => typeof ingredient === 'string'));
    assert.ok(khichdi.ingredients.includes('0.5 cup Moong dal'));
    assert.deepEqual(khichdi.dietaryPreference, ['Vegetarian', 'Gluten-Free']);

    const beverageRecipes = await apiRequest('GET', '/api/v1/nutritionist/recipes?category=Beverages', tokenA);
    assert.equal(beverageRecipes.body.meta.total, 1);
    assert.equal(beverageRecipes.body.data[0].id, RECIPE_GOLDEN_MILK);
    const immunityRecipes = await apiRequest('GET', '/api/v1/nutritionist/recipes?tag=Immunity', tokenA);
    assert.equal(immunityRecipes.status, 200, JSON.stringify(immunityRecipes.body));
    assert.equal(immunityRecipes.body.meta.total, 1);
    assert.equal(immunityRecipes.body.data[0].id, RECIPE_AMLA);
    const veganRecipes = await apiRequest('GET', '/api/v1/nutritionist/recipes?dietaryPreference=Vegan', tokenA);
    assert.equal(veganRecipes.body.meta.total, 2);
    assert.deepEqual(veganRecipes.body.data.map((recipe) => recipe.id).sort(), [RECIPE_AMLA, RECIPE_SPINACH].sort());
    const spinachSearch = await apiRequest('GET', '/api/v1/nutritionist/recipes?query=spinach', tokenA);
    assert.equal(spinachSearch.body.meta.total, 1);
    assert.equal(spinachSearch.body.data[0].id, RECIPE_SPINACH);
    const recipePage = await apiRequest('GET', '/api/v1/nutritionist/recipes?limit=2&page=2', tokenA);
    assert.equal(recipePage.status, 200, JSON.stringify(recipePage.body));
    assert.equal(recipePage.body.data.length, 2);
    assert.equal(recipePage.body.meta.total, 4);
    assert.equal(recipePage.body.meta.totalPages, 2);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/recipes?limit=nope', tokenA)).status, 400);

    const recipeDetail = await apiRequest('GET', `/api/v1/nutritionist/recipes/${RECIPE_KHICHDI}`, tokenA);
    assert.equal(recipeDetail.status, 200, JSON.stringify(recipeDetail.body));
    assert.equal(recipeDetail.body.data.name, 'Sattvic Moong Dal Khichdi');
    assert.ok(recipeDetail.body.data.ingredients.every((ingredient) => typeof ingredient === 'string'));
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/recipes/${randomUUID()}`, tokenA)).status, 404);

    assert.equal((await apiRequest('GET', '/internal/nutritionist/recipes', null)).status, 401);
    const internalRecipes = await apiRequest('GET', '/internal/nutritionist/recipes?limit=2', null, undefined, {
      'x-internal-service-token': INTERNAL_TOKEN,
    });
    assert.equal(internalRecipes.status, 200, JSON.stringify(internalRecipes.body));
    assert.equal(internalRecipes.body.data.length, 2);
    assert.equal(internalRecipes.body.meta.total, 4);
    const internalKhichdi = await apiRequest('GET', `/internal/nutritionist/recipes/${RECIPE_KHICHDI}`, null, undefined, {
      'x-internal-service-token': INTERNAL_TOKEN,
    });
    assert.equal(internalKhichdi.status, 200, JSON.stringify(internalKhichdi.body));
    assert.equal(internalKhichdi.body.data.ingredients[0].name, 'Moong dal');
    assert.equal(internalKhichdi.body.data.ingredients[0].qty, 0.5);
    assert.equal(internalKhichdi.body.data.ingredients[0].unit, 'cup');

    const internalFoods = await apiRequest('GET', '/internal/nutritionist/foods?category=Herbs%20%26%20Spices', null, undefined, {
      'x-internal-service-token': INTERNAL_TOKEN,
    });
    assert.equal(internalFoods.status, 200, JSON.stringify(internalFoods.body));
    assert.equal(internalFoods.body.meta.total, 2);

    // N7: recommendation validation, allergy checks, notifications and optional plan add.
    const notificationsBefore = notifications.length;
    const recommendAmla = await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_AMLA}/recommend`, tokenA, { patientId: PATIENT_A });
    assert.equal(recommendAmla.status, 200, JSON.stringify(recommendAmla.body));
    assert.equal(recommendAmla.body.data.recommended, true);
    assert.equal(recommendAmla.body.data.recipeId, RECIPE_AMLA);
    assert.equal(recommendAmla.body.data.patientId, PATIENT_A);
    assert.equal(recommendAmla.body.data.recipeName, 'Amla Ginger Immunity Chutney');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(notifications.length >= notificationsBefore + 2);
    assert.ok(notifications.some((item) => item?.type === 'RECIPE_RECOMMENDED' && item?.recipientType === 'USER'));
    assert.ok(notifications.some((item) => item?.type === 'RECIPE_RECOMMENDED' && item?.recipientType === 'NUTRITIONIST'));

    const conflictRec = await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_KHICHDI}/recommend`, tokenA, { patientId: PATIENT_A });
    assert.equal(conflictRec.status, 409, JSON.stringify(conflictRec.body));
    assert.ok(Array.isArray(conflictRec.body.error.details.conflicts));

    const recommendForB = await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_KHICHDI}/recommend`, tokenA, { patientId: PATIENT_B });
    assert.equal(recommendForB.status, 200, JSON.stringify(recommendForB.body));

    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_AMLA}/recommend`, tokenA, {})).status, 400);
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_AMLA}/recommend`, tokenA, { patientId: PATIENT_C })).status, 404);
    assert.equal((await apiRequest('POST', `/api/v1/nutritionist/recipes/${randomUUID()}/recommend`, tokenA, { patientId: PATIENT_A })).status, 404);

    const planAdd = await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_AMLA}/recommend`, tokenA, {
      patientId: PATIENT_B,
      planId: PLAN_2,
      mealSlot: 'eveningSnack',
    });
    assert.equal(planAdd.status, 200, JSON.stringify(planAdd.body));
    assert.equal(planAdd.body.data.addedToPlan, true);
    assert.equal(planAdd.body.data.planId, PLAN_2);
    assert.equal(planAdd.body.data.mealSlot, 'eveningSnack');
    const addedMeal = (await client.query(`SELECT * FROM nutritionist_diet_plan_meals WHERE id = $1`, [planAdd.body.data.mealId])).rows[0];
    assert.equal(addedMeal.food_name, 'Amla Ginger Immunity Chutney');
    assert.equal(addedMeal.calories, '45.00');
    assert.equal(addedMeal.meal_slot, 'eveningSnack');
    await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_AMLA}/recommend`, tokenA, {
      patientId: PATIENT_B,
      planId: PLAN_2,
      mealSlot: 'eveningSnack',
    });
    const planMeals = (await client.query(`SELECT * FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1 AND meal_slot = 'eveningSnack' ORDER BY display_order`, [PLAN_2])).rows;
    assert.equal(planMeals.length, 2);
    assert.equal(planMeals[1].display_order, 2);
    assert.ok(planMeals.every((meal) => meal.food_name === 'Amla Ginger Immunity Chutney'));

    assert.equal(
      (await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_AMLA}/recommend`, tokenA, {
        patientId: PATIENT_B,
        planId: PLAN_2,
        mealSlot: 'midnight',
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_AMLA}/recommend`, tokenA, {
        patientId: PATIENT_B,
        planId: PLAN_1,
        mealSlot: 'lunch',
      })).status,
      404,
    );
    assert.equal(
      (await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_AMLA}/recommend`, tokenA, {
        patientId: PATIENT_B,
        addToPlan: true,
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('POST', `/api/v1/nutritionist/recipes/${RECIPE_AMLA}/recommend`, tokenA, {
        patientId: PATIENT_B,
        planId: PLAN_3,
        mealSlot: 'lunch',
      })).status,
      404,
    );

    // N8: list and filter validation.
    const seedLogRow = (await client.query(`SELECT *, to_char(log_date, 'YYYY-MM-DD') AS seed_date FROM nutrition_logs WHERE id = $1`, [LOG_SEED])).rows[0];
    const seedDate = String(seedLogRow.seed_date);
    const allLogs = await apiRequest('GET', '/api/v1/nutritionist/nutrition-logs', tokenA);
    assert.equal(allLogs.status, 200, JSON.stringify(allLogs.body));
    assert.equal(allLogs.body.meta.total, 1);
    assert.equal(allLogs.body.data[0].id, LOG_SEED);
    assert.equal(allLogs.body.data[0].date, seedDate);
    assert.deepEqual(allLogs.body.data[0].meals.breakfast, intake(350, 11, 52, 12, 7));
    const filteredLogs = await apiRequest('GET', `/api/v1/nutritionist/nutrition-logs?patientId=${PATIENT_A}&from=${seedDate}&to=${seedDate}`, tokenA);
    assert.equal(filteredLogs.status, 200, JSON.stringify(filteredLogs.body));
    assert.equal(filteredLogs.body.meta.total, 1);
    const futureLogs = await apiRequest('GET', '/api/v1/nutritionist/nutrition-logs?from=2099-01-01', tokenA);
    assert.equal(futureLogs.status, 200, JSON.stringify(futureLogs.body));
    assert.equal(futureLogs.body.meta.total, 0);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/nutrition-logs?from=abc', tokenA)).status, 400);
    assert.equal((await apiRequest('GET', '/api/v1/nutritionist/nutrition-logs?from=2026-02-31', tokenA)).status, 400);
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/nutrition-logs?from=${seedDate}&to=2020-01-01`, tokenA)).status, 400);
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/nutrition-logs?patientId=${PATIENT_C}`, tokenA)).status, 404);

    // N8: create validation and upsert by patient/date.
    assert.equal((await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, { date: '2020-01-01' })).status, 400);
    assert.equal(
      (await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
        patientId: PATIENT_A,
        date: '2020-01-01',
        meals: { breakfast: intake(-1) },
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
        patientId: PATIENT_A,
        date: '2020-01-01',
        meals: { brunch: intake(100) },
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
        patientId: PATIENT_A,
        date: '2020-01-01',
        meals: { breakfast: { calories: 100, sugar: 10 } },
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
        patientId: PATIENT_A,
        date: '2020-01-01',
        meals: 'invalid',
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
        patientId: PATIENT_A,
        date: '2020-01-01',
        meals: { breakfast: { calories: null } },
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
        patientId: PATIENT_A,
        date: '2020-02-30',
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
        patientId: PATIENT_A,
        date: '2020-01-01',
        waterLitres: -1,
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
        patientId: PATIENT_A,
        date: '2020-01-01',
        waterLitres: 21,
      })).status,
      400,
    );
    assert.equal(
      (await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
        patientId: PATIENT_C,
        date: '2020-01-01',
      })).status,
      404,
    );

    const createLog = await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
      patientId: PATIENT_A,
      date: '2020-01-01',
      meals: {
        breakfast: intake(300, 9, 45, 8, 5),
        lunch: intake(500, 20, 70, 12, 9),
      },
      waterLitres: 2.1,
      vitamins: ['Vitamin C'],
      minerals: ['Iron'],
    });
    assert.equal(createLog.status, 201, JSON.stringify(createLog.body));
    const createdLogId = createLog.body.data.id;
    assert.equal(createLog.body.data.date, '2020-01-01');
    assert.deepEqual(createLog.body.data.meals.breakfast, intake(300, 9, 45, 8, 5));
    assert.deepEqual(createLog.body.data.meals.dinner, intake(0, 0, 0, 0, 0));
    assert.equal(createLog.body.data.waterLitres, 2.1);

    const upsertLog = await apiRequest('POST', '/api/v1/nutritionist/nutrition-logs', tokenA, {
      patientId: PATIENT_A,
      date: '2020-01-01',
      meals: { dinner: intake(400, 15, 50, 12, 6) },
      waterLitres: 2.4,
    });
    assert.equal(upsertLog.status, 201, JSON.stringify(upsertLog.body));
    assert.equal(upsertLog.body.data.id, createdLogId);
    assert.equal(upsertLog.body.data.waterLitres, 2.4);
    assert.deepEqual(upsertLog.body.data.meals.breakfast, intake(0, 0, 0, 0, 0));
    assert.deepEqual(upsertLog.body.data.meals.dinner, intake(400, 15, 50, 12, 6));
    assert.deepEqual(upsertLog.body.data.vitamins, []);
    const logCount = Number((await client.query(`SELECT COUNT(*)::int AS count FROM nutrition_logs WHERE patient_id = $1 AND log_date = '2020-01-01'`, [PATIENT_A])).rows[0].count);
    assert.equal(logCount, 1);

    // N8: partial update merges meals and enforces ownership/access/date rules.
    const updateLog = await apiRequest('PUT', `/api/v1/nutritionist/nutrition-logs/${createdLogId}`, tokenA, {
      meals: { breakfast: { calories: 350 } },
      date: '2020-01-02',
    });
    assert.equal(updateLog.status, 200, JSON.stringify(updateLog.body));
    assert.equal(updateLog.body.data.date, '2020-01-02');
    assert.deepEqual(updateLog.body.data.meals.breakfast, intake(350, 0, 0, 0, 0));
    assert.deepEqual(updateLog.body.data.meals.dinner, intake(400, 15, 50, 12, 6));
    assert.equal(updateLog.body.data.waterLitres, 2.4);
    assert.deepEqual(updateLog.body.data.vitamins, []);

    assert.equal((await apiRequest('PUT', `/api/v1/nutritionist/nutrition-logs/${createdLogId}`, tokenA, { date: 'not-a-date' })).status, 400);
    assert.equal((await apiRequest('PUT', `/api/v1/nutritionist/nutrition-logs/${createdLogId}`, tokenA, { date: seedDate })).status, 409);
    assert.equal((await apiRequest('PUT', `/api/v1/nutritionist/nutrition-logs/${createdLogId}`, tokenA, { patientId: PATIENT_B })).status, 400);
    assert.equal((await apiRequest('PUT', `/api/v1/nutritionist/nutrition-logs/${createdLogId}`, tokenB, { waterLitres: 1 })).status, 404);
    assert.equal((await apiRequest('PUT', `/api/v1/nutritionist/nutrition-logs/${randomUUID()}`, tokenA, { waterLitres: 1 })).status, 404);

    // N8: unfiltered listing hides restricted patients; authorized access is required for explicit patient queries.
    await client.query(
      `INSERT INTO nutrition_logs (id, patient_id, log_date, meals, water_litres, created_by)
       VALUES ($1, $2, '2020-03-01', '{}'::jsonb, 1.5, $3)`,
      [randomUUID(), PATIENT_B, NUTRITIONIST_USER_A],
    );
    await client.query(
      `UPDATE nutritionist_patients SET access_level = 'Limited access', authorized_fields = ARRAY['dietary_profile']::TEXT[]
        WHERE nutritionist_id = $1 AND patient_user_id = $2`,
      [NUTRITIONIST_PROFILE_A, PATIENT_B],
    );
    const hiddenLimitedLogs = await apiRequest('GET', '/api/v1/nutritionist/nutrition-logs', tokenA);
    assert.equal(hiddenLimitedLogs.status, 200, JSON.stringify(hiddenLimitedLogs.body));
    assert.ok(hiddenLimitedLogs.body.data.every((log) => log.patientId !== PATIENT_B));
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/nutrition-logs?patientId=${PATIENT_B}`, tokenA)).status, 403);

    await client.query(
      `UPDATE nutritionist_patients SET authorized_fields = ARRAY['nutritionLogs']::TEXT[]
        WHERE nutritionist_id = $1 AND patient_user_id = $2`,
      [NUTRITIONIST_PROFILE_A, PATIENT_B],
    );
    const visibleLimitedLogs = await apiRequest('GET', '/api/v1/nutritionist/nutrition-logs', tokenA);
    assert.equal(visibleLimitedLogs.status, 200, JSON.stringify(visibleLimitedLogs.body));
    assert.ok(visibleLimitedLogs.body.data.some((log) => log.patientId === PATIENT_B));
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/nutrition-logs?patientId=${PATIENT_B}`, tokenA)).status, 200);

    await client.query(
      `UPDATE nutritionist_patients SET access_level = 'Consent pending'
        WHERE nutritionist_id = $1 AND patient_user_id = $2`,
      [NUTRITIONIST_PROFILE_A, PATIENT_B],
    );
    const consentPendingLogs = await apiRequest('GET', '/api/v1/nutritionist/nutrition-logs', tokenA);
    assert.equal(consentPendingLogs.status, 200, JSON.stringify(consentPendingLogs.body));
    assert.ok(consentPendingLogs.body.data.every((log) => log.patientId !== PATIENT_B));
    assert.equal((await apiRequest('GET', `/api/v1/nutritionist/nutrition-logs?patientId=${PATIENT_B}`, tokenA)).status, 403);

    assert.ok(audits.some((item) => item?.action === 'FOOD_CREATED'));
    assert.ok(audits.some((item) => item?.action === 'FOOD_CLONED'));
    assert.ok(audits.some((item) => item?.action === 'RECIPE_RECOMMENDED'));
    assert.ok(audits.some((item) => item?.action === 'NUTRITION_LOG_SAVED'));
    assert.ok(audits.some((item) => item?.action === 'NUTRITION_LOG_UPDATED'));
  } finally {
    if (service) await stopService(service);
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    await client.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
