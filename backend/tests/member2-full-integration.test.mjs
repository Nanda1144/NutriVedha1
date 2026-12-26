import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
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

const PATIENT_A = '44444444-4444-4444-4444-444444444401';
const PATIENT_C = '44444444-4444-4444-4444-444444444403';
const DOCTOR_USER_A = '88888888-8888-8888-8888-000000000001';
const DOCTOR_PROFILE_A = '77777777-7777-7777-7777-000000000001';
const NUTRITIONIST_USER_A = '88888888-8888-8888-8888-000000000004';
const NUTRITIONIST_PROFILE_A = '99999999-9999-9999-9999-000000000001';
const FOOD_AMLA = 'bbbbbbbb-bbbb-bbbb-bbbb-000000000001';
const AI_PLAN_PENDING = 'aaaaaaaa-aaaa-aaaa-aaaa-000000000002';

const PORTS = {
  ai: 32603,
  medical: 32605,
  telemedicine: 32606,
  notification: 32610,
  analytics: 32611,
  nutritionist: 32612,
  gateway: 32680,
};

const AI_BASE = `http://127.0.0.1:${PORTS.ai}`;
const MEDICAL_BASE = `http://127.0.0.1:${PORTS.medical}`;
const TELEMEDICINE_BASE = `http://127.0.0.1:${PORTS.telemedicine}`;
const NOTIFICATION_BASE = `http://127.0.0.1:${PORTS.notification}`;
const ANALYTICS_BASE = `http://127.0.0.1:${PORTS.analytics}`;
const NUTRITIONIST_BASE = `http://127.0.0.1:${PORTS.nutritionist}`;
const GATEWAY_BASE = `http://127.0.0.1:${PORTS.gateway}`;

const INTERNAL_TOKEN = 'm2-full-integration-internal-token';
const PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const PDF_BUFFER = Buffer.from('%PDF-1.4\nM2 integration blood test report\n%%EOF\n', 'utf8');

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

async function waitForHealth(service, requireDb = true, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let problem = 'no response';
  while (Date.now() < deadline) {
    if (service.child.exitCode !== null) {
      throw new Error(`${service.name} exited early with code ${service.child.exitCode}\n${service.getOutput()}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${service.port}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      const body = await response.json();
      const statusOk = response.status === 200 && body.status === 'UP';
      const dbOk = !requireDb || body.db === 'UP';
      if (statusOk && dbOk) return body;
      problem = `HTTP ${response.status} ${JSON.stringify(body)}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(
    `${service.name} did not become healthy: ${problem}\n${service.getOutput()}`,
  );
}

async function request(url, { method = 'GET', token, body, form, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(url, { method, headers: requestHeaders, body: payload });
  const text = await response.text();
  let parsed = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { response, status: response.status, body: parsed };
}

async function waitFor(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
      lastValue = value;
    } catch (error) {
      lastValue = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for ${label} (last=${JSON.stringify(lastValue)})`);
}

test('Member 2 full service integration: gateway, AI, Medical, Telemedicine, Nutritionist, Notification and Analytics', { timeout: 300_000 }, async (t) => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `m2_full_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nutrivedha-m2-full-'));
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  const privateFoodId = crypto.randomUUID();
  const privateRecipeId = crypto.randomUUID();
  const running = {};
  const matrix = [];
  let schemaCreated = false;

  const pass = (area, check, details = '') => {
    matrix.push({ area, check, result: 'PASS', details });
  };

  const startService = (name, relativeDir, port, portEnv, env) => {
    const child = spawn(process.execPath, ['dist/index.js'], {
      cwd: path.join(backendDir, relativeDir),
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(port),
        [portEnv]: String(port),
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    const collect = (chunk) => {
      output += chunk.toString();
      if (output.length > 30_000) output = output.slice(-15_000);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const handle = { name, child, port, getOutput: () => output };
    running[name] = handle;
    return handle;
  };

  try {
    await adminClient.connect();
    await ensureSharedExtensions(adminClient);
    await adminClient.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;

    await scopedClient.connect();
    await scopedClient.query(`SET search_path TO "${schema}", public`);

    const initialSql = await fs.readFile(path.join(repoRoot, 'database/schema/initial_schema.sql'), 'utf8');
    await scopedClient.query(initialSql);
    const migrated = runMigrations(scopedUrl);
    assert.equal(migrated.status, 0, `${migrated.stdout}\n${migrated.stderr}`);
    const seedSql = await fs.readFile(path.join(repoRoot, 'database/seed/seed.sql'), 'utf8');
    await scopedClient.query(seedSql);

    await scopedClient.query(
      `INSERT INTO foods (id, name, category, serving_size, calories, protein, carbs, fat, fibre, is_custom, created_by)
       VALUES ($1, 'Private Integration Food', 'Fruits', '100 g', 12, 0.5, 2.5, 0.1, 0.4, TRUE, $2)`,
      [privateFoodId, NUTRITIONIST_USER_A],
    );
    await scopedClient.query(
      `INSERT INTO recipes (id, name, category, created_by)
       VALUES ($1, 'Private Integration Recipe', 'Sattvic Main', $2)`,
      [privateRecipeId, NUTRITIONIST_USER_A],
    );
    pass('Database', 'Temporary schema created, schema + migrations + seed applied, private catalog rows inserted', `schema=${schema}`);

    const sharedEnv = {
      DATABASE_URL: scopedUrl,
      JWT_SECRET: jwtSecret,
      INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
      TRUST_GATEWAY_HEADERS: 'true',
      NOTIFICATION_SERVICE_URL: NOTIFICATION_BASE,
      ANALYTICS_SERVICE_URL: ANALYTICS_BASE,
      INTERNAL_CALL_TIMEOUT_MS: '5000',
      TMP: tempRoot,
      TEMP: tempRoot,
      TMPDIR: tempRoot,
    };

    const services = [
      startService('notification', 'services/notification', PORTS.notification, 'NOTIFICATION_SERVICE_PORT', {
        ...sharedEnv,
      }),
      startService('analytics', 'services/analytics', PORTS.analytics, 'ANALYTICS_SERVICE_PORT', {
        ...sharedEnv,
      }),
      startService('medical', 'services/medical', PORTS.medical, 'MEDICAL_SERVICE_PORT', {
        ...sharedEnv,
        MEDICAL_ENCRYPTION_KEY: encryptionKey,
        MEDICAL_ENCRYPTION_KEY_VERSION: '1',
        UPLOAD_MAX_FILE_SIZE_MB: '5',
      }),
      startService('telemedicine', 'services/telemedicine', PORTS.telemedicine, 'TELEMEDICINE_SERVICE_PORT', {
        ...sharedEnv,
        MEDICAL_SERVICE_URL: MEDICAL_BASE,
        TELEMEDICINE_MEETING_BASE_URL: 'https://meet.example.test/rooms/',
      }),
      startService('nutritionist', 'services/nutritionist', PORTS.nutritionist, 'NUTRITIONIST_SERVICE_PORT', {
        ...sharedEnv,
        AI_SERVICE_URL: AI_BASE,
      }),
      startService('ai', 'services/ai', PORTS.ai, 'AI_SERVICE_PORT', {
        ...sharedEnv,
        FREELLM_BASE_URL: 'http://127.0.0.1:1/v1',
        FREELLM_API_KEY_1: '',
        FREELLM_API_KEY_2: '',
        FREELLM_API_KEY_3: '',
        FREELLM_API_KEY_4: '',
        FREELLM_API_KEY_5: '',
        FREELLM_KEYS_MASTER_KEY: '',
        AI_LLM_TIMEOUT_MS: '1000',
        FREELLM_TIMEOUT_MS: '1000',
        NUTRITIONIST_SERVICE_URL: NUTRITIONIST_BASE,
        MEDICAL_SERVICE_URL: MEDICAL_BASE,
      }),
      startService('gateway', 'gateway', PORTS.gateway, 'GATEWAY_PORT', {
        JWT_SECRET: jwtSecret,
        INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
        AI_SERVICE_URL: AI_BASE,
        MEDICAL_SERVICE_URL: MEDICAL_BASE,
        TELEMEDICINE_SERVICE_URL: TELEMEDICINE_BASE,
        NUTRITIONIST_SERVICE_URL: NUTRITIONIST_BASE,
        NOTIFICATION_SERVICE_URL: NOTIFICATION_BASE,
        ANALYTICS_SERVICE_URL: ANALYTICS_BASE,
        GATEWAY_MAINTENANCE_CHECK: 'false',
        GATEWAY_RATE_LIMIT_GLOBAL: '10000',
        GATEWAY_RATE_LIMIT_AUTH: '10000',
        GATEWAY_RATE_LIMIT_AI_SCAN: '10000',
        GATEWAY_RATE_LIMIT_BROADCAST: '10000',
      }),
    ];

    const health = {};
    for (const service of services) {
      const body = await waitForHealth(service, service.name !== 'gateway');
      assert.equal(body.service, service.name);
      assert.equal(body.port, service.port);
      if (service.name !== 'gateway') {
        assert.equal(body.status, 'UP');
        assert.equal(body.db, 'UP');
      }
      health[service.name] = body;
    }
    pass('Health', 'All 7 processes started and healthy (services DB=UP, gateway UP)', Object.keys(health).join(', '));

    const patientAToken = signToken(PATIENT_A, 'USER', 'user@nutrivedha.local');
    const patientCToken = signToken(PATIENT_C, 'USER', 'patient3@nutrivedha.local');
    const doctorAToken = signToken(DOCTOR_USER_A, 'DOCTOR', 'doctor1@nutrivedha.local');
    const nutritionistAToken = signToken(NUTRITIONIST_USER_A, 'NUTRITIONIST', 'meera@nutrivedha.local');

    const gw = (pathname, options = {}) => request(`${GATEWAY_BASE}${pathname}`, options);
    const internalGet = (url) => request(url, { headers: { 'x-internal-service-token': INTERNAL_TOKEN } });

    // ---------------------------------------------------------------------
    // 1. Gateway authentication, authorization and internal-route blocking
    // ---------------------------------------------------------------------
    assert.equal((await gw('/api/v1/ai/foods')).status, 401);
    assert.equal((await gw('/api/v1/ai/foods', { token: 'not-a-real-jwt' })).status, 401);
    assert.equal(
      (
        await request(`${GATEWAY_BASE}/api/v1/ai/foods`, {
          headers: { 'x-user-id': PATIENT_A, 'x-user-role': 'ADMIN', 'x-permissions': '*' },
        })
      ).status,
      401,
      'spoofed gateway identity headers without a bearer token must be rejected',
    );
    assert.equal((await gw('/api/v1/nutritionist/ai-plans', { token: patientAToken })).status, 403);
    assert.equal((await gw('/api/v1/doctor/patient-reports', { token: nutritionistAToken })).status, 403);
    assert.equal((await gw('/api/v1/doctor/patient-reports', { token: patientAToken })).status, 403);
    assert.equal((await gw('/internal/nutritionist/foods', { token: patientAToken })).status, 404);
    pass('Gateway/Auth', 'No token 401, invalid token 401, header spoof without token 401, wrong roles 403, /internal not proxied 404');

    // ---------------------------------------------------------------------
    // 2. AI screening -> Medical vault and activity event
    // ---------------------------------------------------------------------
    const buildScanForm = (saveToVault) => {
      const form = new FormData();
      form.append('image', new Blob([PNG_BUFFER], { type: 'image/png' }), 'integration-forearm-scan.png');
      form.append('symptoms', 'Mild redness and heat on forearm');
      if (saveToVault) form.append('saveToVault', 'true');
      return form;
    };

    const scanNoConsent = await gw('/api/v1/ai/screenings', {
      method: 'POST',
      token: patientAToken,
      form: buildScanForm(false),
    });
    assert.equal(scanNoConsent.status, 201, JSON.stringify(scanNoConsent.body));
    assert.equal(scanNoConsent.body.data.savedToVault, false);
    assert.equal(scanNoConsent.body.data.isFallback, true);
    assert.equal(scanNoConsent.body.data.reportId, undefined);
    assert.equal(scanNoConsent.body.data.imageUrl, undefined);
    const medicalCountAfterNoConsent = await scopedClient.query(
      'SELECT COUNT(*)::int AS total FROM medical_reports WHERE user_id = $1',
      [PATIENT_A],
    );
    assert.equal(medicalCountAfterNoConsent.rows[0].total, 0);

    const scanSaved = await gw('/api/v1/ai/screenings', {
      method: 'POST',
      token: patientAToken,
      form: buildScanForm(true),
    });
    assert.equal(scanSaved.status, 201, JSON.stringify(scanSaved.body));
    const screening = scanSaved.body.data;
    assert.equal(screening.savedToVault, true);
    assert.equal(screening.isFallback, true);
    assert.match(screening.reportId, /^[0-9a-f-]{36}$/i);
    assert.equal(screening.reportReference, `vault://reports/${screening.reportId}`);
    assert.equal(screening.imageUrl, undefined);
    assert.ok(screening.conditionAssessment);

    const vaultRowResult = await scopedClient.query(
      `SELECT id, user_id, report_type, file_name, file_type, file_size_bytes,
              encrypted_data, encryption_algorithm, tags
         FROM medical_reports WHERE id = $1`,
      [screening.reportId],
    );
    assert.equal(vaultRowResult.rows.length, 1);
    const vaultRow = vaultRowResult.rows[0];
    assert.equal(vaultRow.user_id, PATIENT_A);
    assert.equal(vaultRow.report_type, 'AI_IMAGE_SCREENING');
    assert.equal(vaultRow.file_type, 'image/png');
    assert.equal(Number(vaultRow.file_size_bytes), PNG_BUFFER.length);
    assert.equal(vaultRow.encryption_algorithm, 'AES-256-GCM');
    assert.ok(vaultRow.tags.includes('AI Screening'));
    assert.ok(!Buffer.from(vaultRow.encrypted_data, 'base64').equals(PNG_BUFFER));

    const aiRequestRow = await scopedClient.query(
      'SELECT metadata FROM ai_requests WHERE id = $1',
      [screening.id],
    );
    assert.equal(aiRequestRow.rows[0].metadata.savedToVault, true);
    assert.equal(aiRequestRow.rows[0].metadata.reportId, screening.reportId);

    const downloadScreening = await fetch(`${GATEWAY_BASE}/api/v1/medical/reports/${screening.reportId}`, {
      headers: { Authorization: `Bearer ${patientAToken}` },
    });
    assert.equal(downloadScreening.status, 200);
    assert.deepEqual(Buffer.from(await downloadScreening.arrayBuffer()), PNG_BUFFER);

    const screeningActivity = await waitFor(async () => {
      const result = await scopedClient.query(
        `SELECT event_name, event_data FROM activity_events
          WHERE user_id = $1 AND event_name = 'AI_SCREENING_COMPLETED'
            AND event_data->>'requestId' = $2
          LIMIT 1`,
        [PATIENT_A, screening.id],
      );
      return result.rows[0] ?? null;
    }, 6000, 'AI_SCREENING_COMPLETED activity event');
    assert.equal(screeningActivity.event_data.savedToVault, true);
    pass(
      'AI->Medical',
      'Screening falls back deterministically, saves encrypted PNG to vault only with consent, owner download works, AI_SCREENING_COMPLETED activity persisted',
      `request=${screening.id} report=${screening.reportId}`,
    );

    // ---------------------------------------------------------------------
    // 3. AI -> Nutritionist catalog reads and internal auth
    // ---------------------------------------------------------------------
    const aiFoods = await gw('/api/v1/ai/foods?limit=50', { token: patientAToken });
    assert.equal(aiFoods.status, 200, JSON.stringify(aiFoods.body));
    assert.equal(aiFoods.body.data.length, 9);
    assert.equal(aiFoods.body.meta.total, 9);
    assert.ok(aiFoods.body.data.some((item) => item.id === FOOD_AMLA));
    assert.ok(!aiFoods.body.data.some((item) => item.name === 'Private Integration Food'));

    const aiFoodDetail = await gw(`/api/v1/ai/foods/${FOOD_AMLA}`, { token: patientAToken });
    assert.equal(aiFoodDetail.status, 200, JSON.stringify(aiFoodDetail.body));
    assert.match(aiFoodDetail.body.data.name, /Amla/);

    const aiRecipes = await gw('/api/v1/ai/recipes/recommend?limit=50', { token: patientCToken });
    assert.equal(aiRecipes.status, 200, JSON.stringify(aiRecipes.body));
    assert.equal(aiRecipes.body.data.length, 4);
    assert.ok(!aiRecipes.body.data.some((item) => item.title === 'Private Integration Recipe'));

    const aiRecipeMatch = await gw('/api/v1/ai/recipes/recommend', {
      method: 'POST',
      token: patientCToken,
      body: { ingredients: ['moong'] },
    });
    assert.equal(aiRecipeMatch.status, 200, JSON.stringify(aiRecipeMatch.body));
    assert.equal(aiRecipeMatch.body.data.length, 1);
    assert.equal(aiRecipeMatch.body.data[0].title, 'Sattvic Moong Dal Khichdi');

    assert.equal((await request(`${NUTRITIONIST_BASE}/internal/nutritionist/foods`)).status, 401);
    assert.equal(
      (
        await request(`${NUTRITIONIST_BASE}/internal/nutritionist/foods`, {
          headers: { 'x-internal-service-token': 'wrong-token' },
        })
      ).status,
      403,
    );
    assert.equal((await request(`${NUTRITIONIST_BASE}/internal/nutritionist/recipes`)).status, 401);
    assert.equal(
      (
        await request(`${NUTRITIONIST_BASE}/internal/nutritionist/recipes`, {
          headers: { 'x-internal-service-token': 'wrong-token' },
        })
      ).status,
      403,
    );
    const internalFoods = await internalGet(`${NUTRITIONIST_BASE}/internal/nutritionist/foods?limit=500`);
    assert.equal(internalFoods.status, 200, JSON.stringify(internalFoods.body));
    assert.equal(internalFoods.body.meta.total, 9);
    assert.equal(internalFoods.body.data.length, 9);
    assert.ok(!internalFoods.body.data.some((item) => item.name === 'Private Integration Food'));
    const internalRecipes = await internalGet(`${NUTRITIONIST_BASE}/internal/nutritionist/recipes?limit=500`);
    assert.equal(internalRecipes.status, 200, JSON.stringify(internalRecipes.body));
    assert.equal(internalRecipes.body.meta.total, 4);
    assert.equal(internalRecipes.body.data.length, 4);
    assert.ok(!internalRecipes.body.data.some((item) => item.name === 'Private Integration Recipe'));
    pass(
      'AI<->Nutritionist',
      'AI reads 9 public foods and 4 public recipes without leaking private rows; internal catalog enforces 401/403 and token-authenticated reads',
    );

    // ---------------------------------------------------------------------
    // 4. Nutritionist -> AI regeneration through gateway
    // ---------------------------------------------------------------------
    const regenerate = await gw(`/api/v1/nutritionist/ai-plans/${AI_PLAN_PENDING}/regenerate`, {
      method: 'POST',
      token: nutritionistAToken,
    });
    assert.equal(regenerate.status, 200, JSON.stringify(regenerate.body));
    const regenerated = regenerate.body.data;
    assert.equal(regenerated.id, AI_PLAN_PENDING);
    assert.equal(regenerated.status, 'AI Generated');
    assert.equal(regenerated.model, 'deterministic-nutrition-engine');
    assert.equal(regenerated.confidence, 92);
    assert.equal(regenerated.nutritionistComments, '');
    assert.match(regenerated.explanation, /Personalized Weight management and digestive strength plan/);
    assert.ok(Object.values(regenerated.meals).some((items) => Array.isArray(items) && items.length > 0));

    const regeneratedRow = await scopedClient.query(
      `SELECT status, model, confidence, comments, explanation, reviewed_at, reviewed_by
         FROM ai_generated_plan_reviews WHERE id = $1`,
      [AI_PLAN_PENDING],
    );
    assert.equal(regeneratedRow.rows[0].status, 'AI Generated');
    assert.equal(regeneratedRow.rows[0].model, 'deterministic-nutrition-engine');
    assert.equal(Number(regeneratedRow.rows[0].confidence), 92);
    assert.equal(regeneratedRow.rows[0].comments, '');
    assert.equal(regeneratedRow.rows[0].reviewed_at, null);
    assert.equal(regeneratedRow.rows[0].reviewed_by, null);

    const regenAudit = await waitFor(async () => {
      const result = await scopedClient.query(
        `SELECT action, actor_id, actor_role, target_id FROM audit_logs
          WHERE action = 'AI_PLAN_REGENERATED' AND actor_id = $1 AND target_id = $2
          LIMIT 1`,
        [NUTRITIONIST_USER_A, AI_PLAN_PENDING],
      );
      return result.rows[0] ?? null;
    }, 6000, 'AI_PLAN_REGENERATED audit log');
    assert.equal(regenAudit.actor_role, 'NUTRITIONIST');
    pass(
      'Nutritionist->AI',
      'Gateway rewrites nutritionist route, AI internal regeneration is called, plan row updated transactionally, audit persisted',
      `plan=${AI_PLAN_PENDING} confidence=${regenerated.confidence}`,
    );

    // ---------------------------------------------------------------------
    // 5. Upload medical report and verify consent-gated provider access
    // ---------------------------------------------------------------------
    const uploadForm = new FormData();
    uploadForm.append('file', new Blob([PDF_BUFFER], { type: 'application/pdf' }), 'integration-blood-report.pdf');
    uploadForm.append('reportTitle', 'Integration Blood Report');
    uploadForm.append('reportType', 'Blood Test');
    uploadForm.append('reportDate', '2026-04-01');
    const uploaded = await gw('/api/v1/medical/reports', {
      method: 'POST',
      token: patientAToken,
      form: uploadForm,
    });
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    const reportId = uploaded.body.data.id;
    assert.equal(uploaded.body.data.reportTitle, 'Integration Blood Report');
    assert.equal(uploaded.body.data.reportType, 'Blood Test');
    assert.equal(uploaded.body.data.fileName, 'integration-blood-report.pdf');
    assert.equal(uploaded.body.data.encryptionAlgorithm, 'AES-256-GCM');
    assert.equal(
      uploaded.body.data.previewSnippet,
      'Secure encrypted document stored with AES-256-GCM authenticated envelope encryption.',
    );

    const uploadAudit = await waitFor(async () => {
      const result = await scopedClient.query(
        `SELECT action, actor_id, actor_role, target_id FROM audit_logs
          WHERE action = 'MEDICAL_REPORT_UPLOAD' AND actor_id = $1 AND target_id = $2
          LIMIT 1`,
        [PATIENT_A, reportId],
      );
      return result.rows[0] ?? null;
    }, 6000, 'MEDICAL_REPORT_UPLOAD audit log');
    assert.equal(uploadAudit.actor_role, 'USER');

    const doctorReportsBefore = await gw(`/api/v1/doctor/patient-reports?patientId=${PATIENT_A}`, {
      token: doctorAToken,
    });
    assert.equal(doctorReportsBefore.status, 200, JSON.stringify(doctorReportsBefore.body));
    assert.equal(doctorReportsBefore.body.meta.total, doctorReportsBefore.body.data.length);
    const doctorBloodBefore = doctorReportsBefore.body.data.find((item) => item.id === reportId);
    assert.ok(doctorBloodBefore, 'assigned doctor must see report metadata');
    assert.equal(doctorBloodBefore.accessStatus, 'DENIED');
    assert.equal(doctorBloodBefore.previewSnippet, undefined);
    assert.equal(doctorBloodBefore.category, 'Blood Test');
    assert.equal(doctorBloodBefore.fileType, 'pdf');
    assert.equal(doctorBloodBefore.patientId, PATIENT_A);
    assert.ok(doctorBloodBefore.patientName.length > 0);
    assert.ok(doctorBloodBefore.patientReference.startsWith('NV-PT-'));
    assert.equal(doctorBloodBefore.reportDate, '2026-04-01');

    const doctorDownloadBefore = await fetch(
      `${GATEWAY_BASE}/api/v1/doctor/patient-reports/${reportId}/download`,
      { headers: { Authorization: `Bearer ${doctorAToken}` } },
    );
    assert.equal(doctorDownloadBefore.status, 403, 'doctor download without consent must be forbidden');
    assert.equal(
      (
        await fetch(`${GATEWAY_BASE}/api/v1/doctor/patient-reports/${reportId}/download`)
      ).status,
      401,
      'doctor download must require authentication',
    );

    const spoofedPatientQuery = await gw(`/api/v1/doctor/patient-reports?patientId=${PATIENT_C}`, {
      token: doctorAToken,
      headers: {
        'x-user-id': PATIENT_A,
        'x-user-role': 'USER',
        'x-user-email': 'spoof@example.test',
      },
    });
    assert.equal(spoofedPatientQuery.status, 403, 'gateway must replace spoofed identity headers with token identity');

    assert.equal(
      (
        await internalGet(
          `${MEDICAL_BASE}/internal/medical/reports?patientId=${PATIENT_C}&providerType=DOCTOR&providerId=${DOCTOR_PROFILE_A}`,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await internalGet(
          `${MEDICAL_BASE}/internal/medical/reports?patientId=${PATIENT_C}&providerType=NUTRITIONIST&providerId=${NUTRITIONIST_PROFILE_A}`,
        )
      ).status,
      403,
    );

    const nutritionistBefore = await internalGet(
      `${MEDICAL_BASE}/internal/medical/reports?patientId=${PATIENT_A}&providerType=NUTRITIONIST&providerId=${NUTRITIONIST_PROFILE_A}`,
    );
    assert.equal(nutritionistBefore.status, 200, JSON.stringify(nutritionistBefore.body));
    const nutritionistBloodBefore = nutritionistBefore.body.data.find((item) => item.id === reportId);
    assert.ok(nutritionistBloodBefore);
    assert.equal(nutritionistBloodBefore.accessStatus, 'DENIED');
    assert.equal(nutritionistBloodBefore.previewSnippet, undefined);

    assert.equal(
      (
        await internalGet(
          `${MEDICAL_BASE}/internal/medical/reports/${screening.reportId}?providerType=DOCTOR&providerId=${DOCTOR_PROFILE_A}`,
        )
      ).status,
      403,
    );
    const deniedLog = await waitFor(async () => {
      const result = await scopedClient.query(
        `SELECT action, grantee_type, actor_user_id FROM report_access_logs
          WHERE report_id = $1 AND action = 'DENIED' LIMIT 1`,
        [screening.reportId],
      );
      return result.rows[0] ?? null;
    }, 5000, 'DENIED access log for unconsented provider detail');
    assert.equal(deniedLog.grantee_type, 'DOCTOR');

    const doctorGrant = await gw(`/api/v1/medical/reports/${reportId}/grants`, {
      method: 'POST',
      token: patientAToken,
      body: {
        granteeType: 'DOCTOR',
        granteeId: DOCTOR_PROFILE_A,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        accessNote: 'Integration consent for doctor review',
      },
    });
    assert.equal(doctorGrant.status, 201, JSON.stringify(doctorGrant.body));
    assert.equal(doctorGrant.body.data.status, 'GRANTED');
    assert.equal(doctorGrant.body.data.granteeId, DOCTOR_PROFILE_A);
    const doctorGrantId = doctorGrant.body.data.id;

    const nutritionistGrant = await gw(`/api/v1/medical/reports/${reportId}/grants`, {
      method: 'POST',
      token: patientAToken,
      body: {
        granteeType: 'NUTRITIONIST',
        granteeId: NUTRITIONIST_PROFILE_A,
        accessNote: 'Integration consent for nutrition review',
      },
    });
    assert.equal(nutritionistGrant.status, 201, JSON.stringify(nutritionistGrant.body));
    assert.equal(nutritionistGrant.body.data.status, 'GRANTED');
    assert.equal(nutritionistGrant.body.data.granteeId, NUTRITIONIST_PROFILE_A);

    const doctorReportsGranted = await gw(`/api/v1/doctor/patient-reports?patientId=${PATIENT_A}`, {
      token: doctorAToken,
    });
    assert.equal(doctorReportsGranted.status, 200, JSON.stringify(doctorReportsGranted.body));
    const doctorBloodGranted = doctorReportsGranted.body.data.find((item) => item.id === reportId);
    assert.equal(doctorBloodGranted.accessStatus, 'GRANTED');
    assert.equal(doctorBloodGranted.accessNote, 'Integration consent for doctor review');
    assert.ok(doctorBloodGranted.previewSnippet && doctorBloodGranted.previewSnippet.length > 0);

    const nutritionistAfter = await internalGet(
      `${MEDICAL_BASE}/internal/medical/reports?patientId=${PATIENT_A}&providerType=NUTRITIONIST&providerId=${NUTRITIONIST_PROFILE_A}`,
    );
    assert.equal(nutritionistAfter.status, 200, JSON.stringify(nutritionistAfter.body));
    const nutritionistBloodAfter = nutritionistAfter.body.data.find((item) => item.id === reportId);
    assert.equal(nutritionistBloodAfter.accessStatus, 'GRANTED');
    assert.equal(nutritionistBloodAfter.accessNote, 'Integration consent for nutrition review');
    assert.ok(nutritionistBloodAfter.previewSnippet && nutritionistBloodAfter.previewSnippet.length > 0);

    const doctorDownloadGranted = await fetch(
      `${GATEWAY_BASE}/api/v1/doctor/patient-reports/${reportId}/download`,
      { headers: { Authorization: `Bearer ${doctorAToken}` } },
    );
    assert.equal(doctorDownloadGranted.status, 200, 'doctor service must proxy authorized retrieval');
    assert.ok((doctorDownloadGranted.headers.get('content-type') ?? '').startsWith('application/pdf'));
    assert.deepEqual(
      Buffer.from(await doctorDownloadGranted.arrayBuffer()),
      PDF_BUFFER,
      'doctor service download must return the decrypted report bytes',
    );

    const providerDetail = await fetch(
      `${MEDICAL_BASE}/internal/medical/reports/${reportId}?providerType=DOCTOR&providerId=${DOCTOR_PROFILE_A}`,
      { headers: { 'x-internal-service-token': INTERNAL_TOKEN } },
    );
    assert.equal(providerDetail.status, 200);
    assert.ok((providerDetail.headers.get('content-type') ?? '').startsWith('application/pdf'));
    assert.deepEqual(Buffer.from(await providerDetail.arrayBuffer()), PDF_BUFFER);

    const providerViewLog = await waitFor(async () => {
      const result = await scopedClient.query(
        `SELECT action, grantee_type, grantee_id, actor_user_id FROM report_access_logs
          WHERE report_id = $1 AND action = 'PROVIDER_VIEW' AND grantee_type = 'DOCTOR'
          ORDER BY created_at DESC LIMIT 1`,
        [reportId],
      );
      return result.rows[0] ?? null;
    }, 5000, 'PROVIDER_VIEW access log');
    assert.equal(providerViewLog.grantee_id, DOCTOR_PROFILE_A);

    const providerViewAudit = await waitFor(async () => {
      const result = await scopedClient.query(
        `SELECT action, actor_id, actor_role, target_id FROM audit_logs
          WHERE action = 'MEDICAL_REPORT_PROVIDER_VIEW' AND target_id = $1 AND actor_id = $2
          LIMIT 1`,
        [reportId, DOCTOR_USER_A],
      );
      return result.rows[0] ?? null;
    }, 6000, 'MEDICAL_REPORT_PROVIDER_VIEW audit log');
    assert.equal(providerViewAudit.actor_role, 'DOCTOR');

    const doctorNotification = await waitFor(async () => {
      const result = await scopedClient.query(
        `SELECT recipient_type, recipient_id, type, title, category, priority, metadata
           FROM notifications
          WHERE recipient_type = 'DOCTOR' AND recipient_id = $1
            AND type = 'MEDICAL_REPORT_CONSENT_GRANTED' AND metadata->>'reportId' = $2
          LIMIT 1`,
        [DOCTOR_USER_A, reportId],
      );
      return result.rows[0] ?? null;
    }, 6000, 'DOCTOR MEDICAL_REPORT_CONSENT_GRANTED notification');
    assert.equal(doctorNotification.title, 'Patient shared a medical report');
    assert.equal(doctorNotification.category, 'HEALTH');
    assert.equal(doctorNotification.priority, 'NORMAL');

    const nutritionistNotification = await waitFor(async () => {
      const result = await scopedClient.query(
        `SELECT recipient_type, recipient_id, type, title, category, priority, metadata
           FROM notifications
          WHERE recipient_type = 'NUTRITIONIST' AND recipient_id = $1
            AND type = 'MEDICAL_REPORT_CONSENT_GRANTED' AND metadata->>'reportId' = $2
          LIMIT 1`,
        [NUTRITIONIST_USER_A, reportId],
      );
      return result.rows[0] ?? null;
    }, 6000, 'NUTRITIONIST MEDICAL_REPORT_CONSENT_GRANTED notification');
    assert.equal(nutritionistNotification.title, 'Patient shared a medical report');
    assert.equal(nutritionistNotification.metadata.grantId, nutritionistGrant.body.data.id);

    const grantAuditCount = await waitFor(async () => {
      const result = await scopedClient.query(
        `SELECT COUNT(*)::int AS total FROM audit_logs
          WHERE action = 'MEDICAL_REPORT_GRANT' AND actor_id = $1 AND target_id = $2`,
        [PATIENT_A, reportId],
      );
      return result.rows[0].total >= 2 ? result.rows[0].total : null;
    }, 6000, 'MEDICAL_REPORT_GRANT audit logs');
    assert.ok(grantAuditCount >= 2);

    const revokeDoctorGrant = await gw(`/api/v1/medical/reports/${reportId}/grants/${doctorGrantId}`, {
      method: 'PATCH',
      token: patientAToken,
      body: { status: 'REVOKED' },
    });
    assert.equal(revokeDoctorGrant.status, 200, JSON.stringify(revokeDoctorGrant.body));
    assert.equal(revokeDoctorGrant.body.data.status, 'REVOKED');

    const doctorReportsAfterRevoke = await gw(`/api/v1/doctor/patient-reports?patientId=${PATIENT_A}`, {
      token: doctorAToken,
    });
    assert.equal(doctorReportsAfterRevoke.status, 200, JSON.stringify(doctorReportsAfterRevoke.body));
    const doctorBloodRevoked = doctorReportsAfterRevoke.body.data.find((item) => item.id === reportId);
    assert.equal(doctorBloodRevoked.accessStatus, 'DENIED');
    assert.equal(doctorBloodRevoked.previewSnippet, undefined);
    assert.equal(
      (
        await internalGet(
          `${MEDICAL_BASE}/internal/medical/reports/${reportId}?providerType=DOCTOR&providerId=${DOCTOR_PROFILE_A}`,
        )
      ).status,
      403,
      'revoked grant must block decrypted provider download',
    );
    const doctorDownloadRevoked = await fetch(
      `${GATEWAY_BASE}/api/v1/doctor/patient-reports/${reportId}/download`,
      { headers: { Authorization: `Bearer ${doctorAToken}` } },
    );
    assert.equal(doctorDownloadRevoked.status, 403, 'revoked consent must block doctor service download');

    pass(
      'Telemedicine->Medical',
      'Telemedicine lists metadata via medical internal API, proxies consented doctor download, denies unrelated patient, shows preview only after consent, revokes metadata/preview and download access; provider detail decrypts bytes and logs access',
      `report=${reportId} doctorGrant=${doctorGrantId}`,
    );
    pass(
      'Medical->Notification/Analytics',
      'Real notification rows created for DOCTOR and NUTRITIONIST recipients; upload, consent grant and provider-view audits persisted; denied access log persisted',
      `notifications=2 auditLogs=${grantAuditCount + 4}`,
    );

    t.diagnostic(`M2_FULL_INTEGRATION_MATRIX ${JSON.stringify(matrix)}`);
    t.diagnostic(`M2_FULL_INTEGRATION_RESULT ${JSON.stringify({ schema, ports: PORTS, checks: matrix.length })}`);
  } finally {
    for (const handle of Object.values(running).reverse()) {
      await stopService(handle);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    await scopedClient.end().catch(() => undefined);
    if (schemaCreated) {
      await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    }
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
