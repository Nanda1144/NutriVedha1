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
const USER_A = '44444444-4444-4444-4444-444444444401';
const USER_B = '44444444-4444-4444-4444-444444444402';
const USER_C = '44444444-4444-4444-4444-444444444403';
const PORT = 32507;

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

async function waitForHealth(running, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let problem = 'no response';
  const output = () => (typeof running.output === 'function' ? running.output() : running.output);
  while (Date.now() < deadline) {
    if (running.child.exitCode !== null) {
      throw new Error(`AI service exited early with code ${running.child.exitCode}\n${output()}`);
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
  throw new Error(`AI service did not become healthy: ${problem}\n${output()}`);
}

async function requestHistory(query = '', token) {
  const url = `http://127.0.0.1:${PORT}/api/v1/ai/history${query}`;
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

test('AI3 history isolates users, paginates, sorts newest first, validates query, and returns the frontend envelope', { timeout: 120_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `ai3_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  let service;
  let output = '';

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

    const rows = [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
        userId: USER_A,
        type: 'SYMPTOM_SCAN',
        createdAt: '2026-01-01T08:00:00.000Z',
        fallback: false,
        response: {
          conditionAssessment: 'Oldest scan',
          doshaImbalance: { primary: 'Vata', severity: 'Mild', description: 'Vata description' },
          recommendations: { herbs: ['Ashwagandha'], lifestyleTips: [], dietAdjustments: [] },
          urgencyLevel: 'Home Care / Routine',
        },
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002',
        userId: USER_A,
        type: 'IMAGE_SCREENING',
        createdAt: '2026-01-02T08:00:00.000Z',
        fallback: true,
        response: {
          conditionAssessment: 'Second scan',
          doshaImbalance: { primary: 'Pitta', severity: 'Moderate', description: 'Pitta description' },
          recommendations: { herbs: ['Amalaki'], lifestyleTips: [], dietAdjustments: [] },
          urgencyLevel: 'Consultation Recommended',
        },
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003',
        userId: USER_A,
        type: 'SYMPTOM_SCAN',
        createdAt: '2026-01-03T08:00:00.000Z',
        fallback: false,
        response: {
          conditionAssessment: 'Third scan',
          summary: 'Explicit result summary',
          doshaImbalance: { primary: 'Kapha', severity: 'Mild', description: 'Kapha description' },
          recommendations: { herbs: ['Tulsi'], lifestyleTips: [], dietAdjustments: [] },
          urgencyLevel: 'Home Care / Routine',
        },
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000004',
        userId: USER_A,
        type: 'IMAGE_SCREENING',
        createdAt: '2026-01-04T08:00:00.000Z',
        fallback: false,
        response: {
          conditionAssessment: 'Fourth scan',
          doshaImbalance: { primary: 'Pitta', severity: 'Noticeable', description: 'Pitta description' },
          recommendations: { herbs: ['Guduchi'], lifestyleTips: [], dietAdjustments: [] },
          urgencyLevel: 'Urgent Medical Attention',
        },
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000005',
        userId: USER_A,
        type: 'SYMPTOM_SCAN',
        createdAt: '2026-01-05T08:00:00.000Z',
        fallback: false,
        response: {
          conditionAssessment: 'Newest scan',
          doshaImbalance: { primary: 'Vata', severity: 'Mild', description: 'Vata description' },
          recommendations: { herbs: ['Bala'], lifestyleTips: [], dietAdjustments: [] },
          urgencyLevel: 'Home Care / Routine',
        },
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000006',
        userId: USER_A,
        type: 'ASSISTANT',
        createdAt: '2026-01-06T08:00:00.000Z',
        fallback: false,
        response: { message: 'Assistant reply', suggestedActions: [] },
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000007',
        userId: USER_A,
        type: 'SIGN_LANGUAGE',
        createdAt: '2026-01-07T08:00:00.000Z',
        fallback: false,
        response: { detectedGesture: 'Hello', translatedText: 'Hello' },
      },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001',
        userId: USER_B,
        type: 'SYMPTOM_SCAN',
        createdAt: '2026-02-01T08:00:00.000Z',
        fallback: false,
        response: {
          conditionAssessment: 'User B private scan',
          doshaImbalance: { primary: 'Kapha', severity: 'Mild', description: 'Private' },
          recommendations: { herbs: ['Trikatu'], lifestyleTips: [], dietAdjustments: [] },
          urgencyLevel: 'Home Care / Routine',
        },
      },
    ];

    for (const row of rows) {
      await scopedClient.query(
        `INSERT INTO ai_requests
           (id, user_id, request_type, input_symptoms, ai_response, model_used, is_fallback, created_at, metadata)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          row.id,
          row.userId,
          row.type,
          row.type === 'ASSISTANT' ? 'Private assistant prompt' : 'Test symptoms',
          JSON.stringify(row.response),
          'test-model',
          row.fallback,
          row.createdAt,
          JSON.stringify({ secret: 'must-not-be-returned' }),
        ],
      );
    }

    service = spawn(process.execPath, ['dist/index.js'], {
      cwd: path.join(backendDir, 'services/ai'),
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: scopedUrl,
        AI_SERVICE_PORT: String(PORT),
        PORT: String(PORT),
        TRUST_GATEWAY_HEADERS: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const collect = (chunk) => {
      output += chunk.toString();
      if (output.length > 20_000) output = output.slice(-10_000);
    };
    service.stdout.on('data', collect);
    service.stderr.on('data', collect);
    await waitForHealth({ child: service, output: () => output });

    const tokenA = signToken(USER_A);
    const tokenB = signToken(USER_B);
    const tokenC = signToken(USER_C);

    const unauthorized = await requestHistory('');
    assert.equal(unauthorized.response.status, 401);

    const all = await requestHistory('', tokenA);
    assert.equal(all.response.status, 200, JSON.stringify(all.body));
    assert.equal(all.body.success, true);
    assert.ok(Array.isArray(all.body.data));
    assert.equal(all.body.data.length, 5);
    assert.equal(all.body.meta.total, 5);
    assert.equal(all.body.meta.page, 1);
    assert.equal(all.body.meta.limit, 20);
    assert.equal(all.body.meta.offset, 0);
    assert.equal(all.body.meta.totalPages, 1);
    assert.deepEqual(
      all.body.data.map((item) => item.id),
      [
        'aaaaaaaa-aaaa-4aaa-8aaa-000000000005',
        'aaaaaaaa-aaaa-4aaa-8aaa-000000000004',
        'aaaaaaaa-aaaa-4aaa-8aaa-000000000003',
        'aaaaaaaa-aaaa-4aaa-8aaa-000000000002',
        'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
      ],
    );

    const newest = all.body.data[0];
    assert.deepEqual(
      Object.keys(newest).sort(),
      ['condition', 'createdAt', 'date', 'dosha', 'id', 'isFallback', 'severity', 'summary', 'urgencyLevel'].sort(),
    );
    assert.equal(newest.condition, 'Newest scan');
    assert.equal(newest.date, '2026-01-05');
    assert.equal(newest.createdAt, '2026-01-05T08:00:00.000Z');
    assert.equal(newest.dosha, 'Vata');
    assert.equal(newest.severity, 'Mild');
    assert.equal(newest.summary, 'Bala');
    assert.equal(newest.urgencyLevel, 'Home Care / Routine');
    assert.equal(newest.isFallback, false);
    assert.equal(all.body.data[2].summary, 'Explicit result summary');
    assert.equal(all.body.data[3].isFallback, true);
    assert.equal(all.body.data[3].urgencyLevel, 'Consultation Recommended');

    const serialized = JSON.stringify(all.body);
    assert.ok(!serialized.includes('must-not-be-returned'));
    assert.ok(!serialized.includes('Private assistant prompt'));
    assert.ok(!serialized.includes('test-model'));
    assert.ok(!serialized.includes('ai_response'));
    assert.ok(!serialized.includes('input_symptoms'));
    assert.ok(!serialized.includes('image_url'));

    const pageTwo = await requestHistory('?limit=2&offset=2', tokenA);
    assert.equal(pageTwo.response.status, 200, JSON.stringify(pageTwo.body));
    assert.equal(pageTwo.body.data.length, 2);
    assert.deepEqual(
      pageTwo.body.data.map((item) => item.id),
      ['aaaaaaaa-aaaa-4aaa-8aaa-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002'],
    );
    assert.equal(pageTwo.body.meta.total, 5);
    assert.equal(pageTwo.body.meta.page, 2);
    assert.equal(pageTwo.body.meta.limit, 2);
    assert.equal(pageTwo.body.meta.offset, 2);
    assert.equal(pageTwo.body.meta.totalPages, 3);

    const standardPage = await requestHistory('?page=3&limit=2', tokenA);
    assert.equal(standardPage.response.status, 200, JSON.stringify(standardPage.body));
    assert.equal(standardPage.body.data.length, 1);
    assert.equal(standardPage.body.data[0].id, 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001');
    assert.equal(standardPage.body.meta.page, 3);
    assert.equal(standardPage.body.meta.offset, 4);

    const userB = await requestHistory('', tokenB);
    assert.equal(userB.response.status, 200, JSON.stringify(userB.body));
    assert.equal(userB.body.data.length, 1);
    assert.equal(userB.body.data[0].condition, 'User B private scan');
    assert.equal(userB.body.meta.total, 1);

    const empty = await requestHistory('', tokenC);
    assert.equal(empty.response.status, 200, JSON.stringify(empty.body));
    assert.deepEqual(empty.body.data, []);
    assert.equal(empty.body.meta.total, 0);
    assert.equal(empty.body.meta.totalPages, 0);

    for (const query of ['?limit=abc', '?limit=0', '?limit=101', '?offset=-1', '?page=0', '?pageSize=101', '?limit=1.5']) {
      const invalid = await requestHistory(query, tokenA);
      assert.equal(invalid.response.status, 400, `${query} should be rejected: ${JSON.stringify(invalid.body)}`);
      assert.equal(invalid.body.success, false);
    }
  } finally {
    await stop(service);
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
