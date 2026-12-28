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
const RECIPE_KHICHDI = 'cccccccc-cccc-cccc-cccc-000000000001';
const FOOD_AMLA = 'bbbbbbbb-bbbb-bbbb-bbbb-000000000001';
const AI_PORT = 32522;
const INTERNAL_TOKEN = 'ai8-ai9-test-internal-token';

const RECIPE_KEYS = [
  'ayurvedicBenefits',
  'caloriesPerServing',
  'category',
  'cookTimeMinutes',
  'description',
  'doshaAffinity',
  'id',
  'imageUrl',
  'ingredients',
  'instructions',
  'prepTimeMinutes',
  'servings',
  'title',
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
      const response = await fetch(`http://127.0.0.1:${AI_PORT}/health`, {
        signal: AbortSignal.timeout(2000),
      });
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

function toNutritionistFood(row) {
  return {
    id: row.id,
    name: row.name,
    sanskritName: row.sanskrit_name ?? undefined,
    image: row.image_url ?? '',
    imageUrl: row.image_url ?? undefined,
    category: row.category,
    servingSize: row.serving_size ?? '100g',
    calories: Number(row.calories ?? 0),
    protein: Number(row.protein ?? 0),
    carbs: Number(row.carbs ?? 0),
    fat: Number(row.fat ?? 0),
    fibre: Number(row.fibre ?? 0),
    vitamins: row.vitamins ?? '',
    minerals: row.minerals ?? '',
    ayurvedicProperties: row.ayurvedic_properties ?? undefined,
    nutritionalFacts: row.nutritional_facts ?? undefined,
    therapeuticUses: Array.isArray(row.therapeutic_uses) ? row.therapeutic_uses : [],
    relatedRecipes: Array.isArray(row.related_recipes) ? row.related_recipes : [],
  };
}

function toNutritionistRecipe(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    image: row.image_url ?? '',
    imageUrl: row.image_url ?? undefined,
    category: row.category,
    dietaryPreference: Array.isArray(row.dietary_preferences) ? row.dietary_preferences : [],
    dietaryPreferences: Array.isArray(row.dietary_preferences) ? row.dietary_preferences : [],
    calories: Number(row.calories ?? 0),
    protein: Number(row.protein ?? 0),
    carbs: Number(row.carbs ?? 0),
    fat: Number(row.fat ?? 0),
    fibre: Number(row.fibre ?? 0),
    prepTimeMinutes: Number(row.prep_time_minutes ?? 0),
    cookTimeMinutes: Number(row.cook_time_minutes ?? 0),
    servings: Number(row.servings ?? 1),
    ingredients: Array.isArray(row.ingredients) ? row.ingredients : [],
    steps: Array.isArray(row.steps) ? row.steps : [],
    tags: Array.isArray(row.tags) ? row.tags : [],
    doshaAffinity: Array.isArray(row.dosha_affinity) ? row.dosha_affinity : [],
    ayurvedicBenefits: Array.isArray(row.ayurvedic_benefits) ? row.ayurvedic_benefits : [],
  };
}

async function createMockNutritionist(foods, recipes) {
  const state = { mode: 'ok', lastToken: '' };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    state.lastToken = String(req.headers['x-internal-service-token'] ?? '');
    const send = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    };
    if (state.mode === 'unauthorized') {
      send(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid token.' } });
      return;
    }
    if (state.mode === 'error') {
      send(500, { success: false, error: { code: 'INTERNAL_ERROR', message: 'Down.' } });
      return;
    }
    if (state.lastToken !== INTERNAL_TOKEN) {
      send(403, { success: false, error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      return;
    }
    if (url.pathname === '/internal/nutritionist/recipes') {
      send(200, { success: true, data: recipes });
      return;
    }
    if (url.pathname === '/internal/nutritionist/foods') {
      send(200, { success: true, data: foods });
      return;
    }
    const prefix = '/internal/nutritionist/foods/';
    if (url.pathname.startsWith(prefix)) {
      const id = decodeURIComponent(url.pathname.slice(prefix.length));
      const food = foods.find((item) => item.id === id);
      if (!food) {
        send(404, { success: false, error: { code: 'NOT_FOUND', message: 'Food not found.' } });
        return;
      }
      send(200, { success: true, data: food });
      return;
    }
    send(404, { success: false, error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    port,
    state,
    close: async () => new Promise((resolve) => server.close(resolve)),
  };
}

test('AI8 recipe recommendations/bookmarks and AI9 food intelligence use Nutritionist internal reads safely', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `ai89_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  const masterKey = crypto.randomBytes(32).toString('hex');
  const encryptedApiKey = encryptSecret('mock-api-key', masterKey);
  let service;
  let mockNutritionist;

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

    const foodRows = (await scopedClient.query('SELECT * FROM foods ORDER BY name ASC')).rows;
    const recipeRows = (await scopedClient.query('SELECT * FROM recipes ORDER BY name ASC')).rows;
    assert.equal(foodRows.length, 9);
    assert.equal(recipeRows.length, 4);
    mockNutritionist = await createMockNutritionist(
      foodRows.map(toNutritionistFood),
      recipeRows.map(toNutritionistRecipe),
    );

    service = startAiService({
      DATABASE_URL: scopedUrl,
      NUTRITIONIST_SERVICE_URL: `http://127.0.0.1:${mockNutritionist.port}`,
      INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
      INTERNAL_CALL_TIMEOUT_MS: '1500',
      FREELLM_KEYS_MASTER_KEY: masterKey,
      FREELLM_API_KEY_1: encryptedApiKey,
      FREELLM_API_KEY_2: '',
      FREELLM_API_KEY_3: '',
      FREELLM_API_KEY_4: '',
      FREELLM_API_KEY_5: '',
      AI_RATE_LIMIT_MAX_REQUESTS: '500',
    });
    await waitForHealth(service);

    const tokenA = signToken(USER_A);
    const tokenB = signToken(USER_B);
    const tokenC = signToken(USER_C);

    for (const unauthenticated of [
      await request('/api/v1/ai/recipes/recommend', { method: 'POST', body: { ingredients: ['moong'] } }),
      await request('/api/v1/ai/recipes/recommend'),
      await request('/api/v1/ai/recipes/saved'),
      await request('/api/v1/ai/recipes/saved', { method: 'POST', body: { title: 'Test' } }),
      await request('/api/v1/ai/foods'),
      await request(`/api/v1/ai/foods/${FOOD_AMLA}`),
    ]) {
      assert.equal(unauthenticated.response.status, 401, JSON.stringify(unauthenticated.body));
    }

    const matched = await request('/api/v1/ai/recipes/recommend', {
      method: 'POST',
      token: tokenC,
      body: { ingredients: ['moong', 'rice'], userId: USER_A },
    });
    assert.equal(matched.response.status, 200, JSON.stringify(matched.body));
    assert.equal(matched.body.success, true);
    assert.equal(matched.body.data.length, 1);
    assert.equal(matched.body.data[0].title, 'Sattvic Moong Dal Khichdi');
    assert.deepEqual(Object.keys(matched.body.data[0]).sort(), RECIPE_KEYS);
    assert.deepEqual(matched.body.data[0].ingredients[0], { name: 'Moong dal', amount: '0.5 cup' });
    assert.ok(matched.body.data[0].instructions.length >= 1);
    assert.equal(mockNutritionist.state.lastToken, INTERNAL_TOKEN);

    const matchedQuery = await request(
      '/api/v1/ai/recipes/recommend?ingredients=moong&dosha=Kapha',
      { token: tokenC },
    );
    assert.equal(matchedQuery.response.status, 200, JSON.stringify(matchedQuery.body));
    assert.equal(matchedQuery.body.data.length, 1);
    assert.equal(matchedQuery.body.data[0].title, 'Sattvic Moong Dal Khichdi');

    const noMatch = await request('/api/v1/ai/recipes/recommend', {
      method: 'POST',
      token: tokenC,
      body: { ingredients: ['dragonfruit'] },
    });
    assert.equal(noMatch.response.status, 200, JSON.stringify(noMatch.body));
    assert.deepEqual(noMatch.body.data, []);
    assert.equal(noMatch.body.meta.total, 0);

    const doshaFiltered = await request('/api/v1/ai/recipes/recommend?dosha=Pitta', { token: tokenC });
    assert.equal(doshaFiltered.response.status, 200, JSON.stringify(doshaFiltered.body));
    assert.equal(doshaFiltered.body.data.length, 3);
    assert.ok(doshaFiltered.body.data.every((recipe) => recipe.doshaAffinity.includes('Pitta')));

    const allergyFiltered = await request('/api/v1/ai/recipes/recommend', {
      method: 'POST',
      token: tokenC,
      body: { allergies: ['Milk'] },
    });
    assert.equal(allergyFiltered.response.status, 200, JSON.stringify(allergyFiltered.body));
    const allergyTitles = allergyFiltered.body.data.map((recipe) => recipe.title);
    assert.deepEqual(allergyTitles, ['Amla Ginger Immunity Chutney']);

    const veganFiltered = await request('/api/v1/ai/recipes/recommend', {
      method: 'POST',
      token: tokenC,
      body: { dietaryPreference: 'Vegan' },
    });
    assert.equal(veganFiltered.response.status, 200, JSON.stringify(veganFiltered.body));
    assert.deepEqual(
      veganFiltered.body.data.map((recipe) => recipe.title).sort(),
      ['Amla Ginger Immunity Chutney', 'Warm Spiced Spinach Soup'],
    );

    await scopedClient.query(
      `UPDATE dietary_profiles SET allergies = ARRAY['Dairy']::TEXT[] WHERE patient_user_id = $1`,
      [USER_C],
    );
    const storedAllergy = await request('/api/v1/ai/recipes/recommend', { token: tokenC });
    assert.equal(storedAllergy.response.status, 200, JSON.stringify(storedAllergy.body));
    const storedAllergyTitles = storedAllergy.body.data.map((recipe) => recipe.title);
    assert.ok(!storedAllergyTitles.includes('Golden Turmeric Milk'));
    assert.ok(!storedAllergyTitles.includes('Sattvic Moong Dal Khichdi'));
    await scopedClient.query(
      `UPDATE dietary_profiles SET allergies = ARRAY[]::TEXT[] WHERE patient_user_id = $1`,
      [USER_C],
    );

    for (const bad of [
      { ingredients: 'moong', limit: 0 },
      { ingredients: 'moong', limit: 'abc' },
      { ingredients: 42 },
      { ingredients: ['moong'], dosha: 'Unknown' },
      { ingredients: ['moong'], dosha: 'Vata', targetDosha: 'Pitta' },
    ]) {
      const invalid = await request('/api/v1/ai/recipes/recommend', {
        method: 'POST',
        token: tokenC,
        body: bad,
      });
      assert.equal(invalid.response.status, 400, JSON.stringify(bad));
      assert.equal(invalid.body.success, false);
    }

    const foods = await request('/api/v1/ai/foods', { token: tokenC });
    assert.equal(foods.response.status, 200, JSON.stringify(foods.body));
    assert.equal(foods.body.data.length, 9);
    assert.equal(foods.body.meta.total, 9);
    const amla = foods.body.data.find((food) => food.id === FOOD_AMLA);
    assert.ok(amla);
    assert.equal(amla.name, 'Amla (Indian Gooseberry)');
    assert.equal(amla.sanskritName, 'Amalaki');
    assert.equal(amla.image, '');
    assert.equal(amla.servingSize, '100 g');
    assert.equal(amla.calories, 58);
    assert.equal(amla.protein, 0.9);
    assert.equal(amla.carbs, 13.8);
    assert.equal(amla.fat, 0.2);
    assert.equal(amla.fibre, 4.6);
    assert.equal(amla.vitamins, 'Vitamin C, Vitamin A');
    assert.equal(amla.minerals, 'Calcium, Iron, Potassium');
    assert.equal(amla.ayurvedicProperties.virya, 'Cooling');
    assert.equal(amla.ayurvedicProperties.doshaEffect, 'Pacifies Pitta and Kapha');
    assert.equal(amla.nutritionalFacts.servingSize, '100 g');
    assert.equal(amla.nutritionalFacts.proteinGrams, 0.9);
    assert.deepEqual(amla.nutritionalFacts.keyVitamins, ['Vitamin C', 'Vitamin A']);
    assert.deepEqual(amla.therapeuticUses, ['Rasayana', 'Digestive tonic', 'Immune support']);
    assert.deepEqual(amla.relatedRecipes, ['Amla Ginger Immunity Chutney']);
    const ghee = foods.body.data.find((food) => food.name === 'A2 Cow Ghee');
    assert.equal(ghee.ayurvedicProperties.virya, 'Heating');

    const foodSearch = await request('/api/v1/ai/foods?query=turmeric', { token: tokenC });
    assert.equal(foodSearch.response.status, 200, JSON.stringify(foodSearch.body));
    assert.equal(foodSearch.body.data.length, 1);
    assert.equal(foodSearch.body.data[0].name, 'Lakadong Turmeric');

    const foodNoMatch = await request('/api/v1/ai/foods?query=dragonfruit', { token: tokenC });
    assert.equal(foodNoMatch.response.status, 200, JSON.stringify(foodNoMatch.body));
    assert.deepEqual(foodNoMatch.body.data, []);
    assert.equal(foodNoMatch.body.meta.total, 0);

    const fruitCategory = await request('/api/v1/ai/foods?category=Fruits', { token: tokenC });
    assert.equal(fruitCategory.response.status, 200, JSON.stringify(fruitCategory.body));
    assert.equal(fruitCategory.body.data.length, 1);
    assert.equal(fruitCategory.body.data[0].name, 'Amla (Indian Gooseberry)');

    const canonicalCategory = await request(
      '/api/v1/ai/foods?category=Herbs%20%26%20Spices',
      { token: tokenC },
    );
    assert.equal(canonicalCategory.response.status, 200, JSON.stringify(canonicalCategory.body));
    assert.equal(canonicalCategory.body.data.length, 2);
    assert.deepEqual(
      canonicalCategory.body.data.map((food) => food.name).sort(),
      ['Ashwagandha Root', 'Lakadong Turmeric'],
    );

    const paged = await request('/api/v1/ai/foods?limit=2&page=2', { token: tokenC });
    assert.equal(paged.response.status, 200, JSON.stringify(paged.body));
    assert.equal(paged.body.data.length, 2);
    assert.equal(paged.body.meta.total, 9);
    assert.equal(paged.body.meta.page, 2);
    assert.equal(paged.body.meta.pageSize, 2);
    assert.equal(paged.body.meta.totalPages, 5);

    const foodDetail = await request(`/api/v1/ai/foods/${FOOD_AMLA}`, { token: tokenC });
    assert.equal(foodDetail.response.status, 200, JSON.stringify(foodDetail.body));
    assert.equal(foodDetail.body.data.id, FOOD_AMLA);
    assert.equal(foodDetail.body.data.ayurvedicProperties.virya, 'Cooling');

    const missingFood = await request(
      '/api/v1/ai/foods/bbbbbbbb-bbbb-bbbb-bbbb-000000000099',
      { token: tokenC },
    );
    assert.equal(missingFood.response.status, 404, JSON.stringify(missingFood.body));
    assert.equal(missingFood.body.error.code, 'NOT_FOUND');

    const invalidId = await request('/api/v1/ai/foods/not-a-uuid', { token: tokenC });
    assert.equal(invalidId.response.status, 404, JSON.stringify(invalidId.body));

    for (const badFoodQuery of ['limit=0', 'limit=abc', 'page=0', 'offset=-1']) {
      const invalid = await request(`/api/v1/ai/foods?${badFoodQuery}`, { token: tokenC });
      assert.equal(invalid.response.status, 400, badFoodQuery);
    }

    const seededSaved = await request('/api/v1/ai/recipes/saved', { token: tokenA });
    assert.equal(seededSaved.response.status, 200, JSON.stringify(seededSaved.body));
    assert.equal(seededSaved.body.data.length, 1);
    assert.equal(seededSaved.body.data[0].title, 'Sattvic Moong Dal Khichdi');
    assert.deepEqual(seededSaved.body.data[0].ingredients[0], {
      name: 'Moong dal',
      amount: '0.5 cup',
    });

    const recipeSnapshot = {
      recipeId: RECIPE_KHICHDI,
      title: 'Kitchen Bookmark Khichdi',
      description: 'Saved snapshot for testing.',
      prepTimeMinutes: 10,
      cookTimeMinutes: 25,
      servings: 2,
      caloriesPerServing: 340,
      doshaAffinity: ['Vata', 'Pitta', 'Kapha'],
      category: 'Sattvic Main',
      ingredients: [
        { name: 'Moong dal', amount: '0.5 cup' },
        { name: 'Red matta rice', amount: '0.5 cup' },
      ],
      instructions: ['Rinse dal and rice.', 'Simmer until soft.'],
      ayurvedicBenefits: ['Tridoshic', 'Easy to digest'],
      imageUrl: '',
      userId: USER_A,
    };
    const saved = await request('/api/v1/ai/recipes/saved', {
      method: 'POST',
      token: tokenB,
      body: recipeSnapshot,
    });
    assert.equal(saved.response.status, 201, JSON.stringify(saved.body));
    assert.equal(saved.body.success, true);
    assert.equal(saved.body.data.title, recipeSnapshot.title);
    assert.equal(saved.body.data.recipeId, RECIPE_KHICHDI);
    assert.equal(saved.body.data.isFavorite, true);
    assert.ok(!Number.isNaN(Date.parse(saved.body.data.savedAt)));
    assert.deepEqual(saved.body.data.ingredients, recipeSnapshot.ingredients);
    assert.deepEqual(saved.body.data.doshaAffinity, ['Vata', 'Pitta', 'Kapha']);

    const savedRow = await scopedClient.query(
      'SELECT user_id FROM saved_recipes WHERE id = $1',
      [saved.body.data.id],
    );
    assert.equal(savedRow.rows[0].user_id, USER_B);

    const duplicate = await request('/api/v1/ai/recipes/saved', {
      method: 'POST',
      token: tokenB,
      body: recipeSnapshot,
    });
    assert.equal(duplicate.response.status, 409, JSON.stringify(duplicate.body));
    assert.equal(duplicate.body.success, false);
    assert.equal(duplicate.body.error.code, 'CONFLICT');

    const savedForB = await request('/api/v1/ai/recipes/saved', { token: tokenB });
    assert.equal(savedForB.response.status, 200, JSON.stringify(savedForB.body));
    assert.equal(savedForB.body.data.length, 1);
    assert.equal(savedForB.body.data[0].title, recipeSnapshot.title);

    const savedForC = await request('/api/v1/ai/recipes/saved', { token: tokenC });
    assert.equal(savedForC.response.status, 200, JSON.stringify(savedForC.body));
    assert.deepEqual(savedForC.body.data, []);

    const savedForA = await request('/api/v1/ai/recipes/saved', { token: tokenA });
    assert.equal(savedForA.response.status, 200, JSON.stringify(savedForA.body));
    assert.equal(savedForA.body.data.length, 1);
    assert.equal(savedForA.body.data[0].title, 'Sattvic Moong Dal Khichdi');

    const mockIdSnapshot = await request('/api/v1/ai/recipes/saved', {
      method: 'POST',
      token: tokenC,
      body: {
        recipeId: 'mock-recipe-1',
        title: 'Mock ID Recipe',
        ingredients: ['Water', { name: 'Cumin', qty: 1, unit: 'tsp' }],
        instructions: 'Boil and serve.',
        doshaAffinity: 'Vata, Pitta',
      },
    });
    assert.equal(mockIdSnapshot.response.status, 201, JSON.stringify(mockIdSnapshot.body));
    assert.equal(mockIdSnapshot.body.data.recipeId, undefined);
    assert.deepEqual(mockIdSnapshot.body.data.ingredients, [
      { name: 'Water', amount: '' },
      { name: 'Cumin', amount: '1 tsp' },
    ]);
    assert.deepEqual(mockIdSnapshot.body.data.instructions, ['Boil and serve.']);
    assert.deepEqual(mockIdSnapshot.body.data.doshaAffinity, ['Vata', 'Pitta']);

    const missingTitle = await request('/api/v1/ai/recipes/saved', {
      method: 'POST',
      token: tokenC,
      body: { description: 'No title and no usable source id.' },
    });
    assert.equal(missingTitle.response.status, 400, JSON.stringify(missingTitle.body));

    await scopedClient.query('DELETE FROM recipes WHERE id = $1', [RECIPE_KHICHDI]);
    const afterSourceDelete = await request('/api/v1/ai/recipes/saved', { token: tokenB });
    assert.equal(afterSourceDelete.response.status, 200, JSON.stringify(afterSourceDelete.body));
    assert.equal(afterSourceDelete.body.data.length, 1);
    assert.equal(afterSourceDelete.body.data[0].title, recipeSnapshot.title);
    assert.equal(afterSourceDelete.body.data[0].recipeId, undefined);
    assert.deepEqual(afterSourceDelete.body.data[0].ingredients, recipeSnapshot.ingredients);

    mockNutritionist.state.mode = 'unauthorized';
    const unauthorizedFoods = await request('/api/v1/ai/foods', { token: tokenC });
    assert.equal(unauthorizedFoods.response.status, 503, JSON.stringify(unauthorizedFoods.body));
    assert.equal(unauthorizedFoods.body.success, false);
    assert.equal(unauthorizedFoods.body.error.code, 'NUTRITIONIST_SERVICE_UNAVAILABLE');

    const unauthorizedFoodDetail = await request(`/api/v1/ai/foods/${FOOD_AMLA}`, { token: tokenC });
    assert.equal(unauthorizedFoodDetail.response.status, 503, JSON.stringify(unauthorizedFoodDetail.body));
    assert.equal(unauthorizedFoodDetail.body.error.code, 'NUTRITIONIST_SERVICE_UNAVAILABLE');

    const unauthorizedRecipes = await request('/api/v1/ai/recipes/recommend', {
      method: 'POST',
      token: tokenC,
      body: { ingredients: ['amla'] },
    });
    assert.equal(unauthorizedRecipes.response.status, 503, JSON.stringify(unauthorizedRecipes.body));
    assert.equal(unauthorizedRecipes.body.error.code, 'NUTRITIONIST_SERVICE_UNAVAILABLE');

    mockNutritionist.state.mode = 'error';
    const failedFoods = await request('/api/v1/ai/foods?query=amla', { token: tokenC });
    assert.equal(failedFoods.response.status, 503, JSON.stringify(failedFoods.body));

    mockNutritionist.state.mode = 'ok';
    const restoredFoods = await request('/api/v1/ai/foods', { token: tokenC });
    assert.equal(restoredFoods.response.status, 200, JSON.stringify(restoredFoods.body));
  } finally {
    await stopService(service);
    if (mockNutritionist) await mockNutritionist.close().catch(() => undefined);
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
