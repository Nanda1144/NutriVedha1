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
const AI_PORT = 32520;
const SAFE_MODEL_MESSAGE =
  'General wellness guidance: keep regular meal and sleep timings, stay hydrated, and consult a licensed practitioner for personal medical concerns.';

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

async function postAssistant(token, body) {
  return request('/api/v1/ai/assistant', { method: 'POST', token, body });
}

async function postSign(token, body) {
  return request('/api/v1/ai/sign-language/results', { method: 'POST', token, body });
}

async function getSign(token, query = '') {
  return request(`/api/v1/ai/sign-language/results${query}`, { token });
}

async function createMockLlmServer() {
  const openResponses = new Set();
  const server = http.createServer(async (req, res) => {
    try {
      let raw = '';
      for await (const chunk of req) raw += chunk.toString();
      const payload = raw ? JSON.parse(raw) : {};
      const messages = Array.isArray(payload.messages) ? payload.messages : [];
      const userMessage = [...messages].reverse().find((message) => message?.role === 'user');
      const text = typeof userMessage?.content === 'string' ? userMessage.content : '';

      if (text.includes('__timeout__')) {
        openResponses.add(res);
        res.on('close', () => openResponses.delete(res));
        return;
      }

      let content;
      if (text.includes('__invalid__')) {
        content = 'This is not JSON and should trigger deterministic fallback.';
      } else if (text.includes('__unsafe__')) {
        content = JSON.stringify({
          message:
            'You definitely have diabetes. Take metformin 500mg and stop taking your prescribed medication immediately.',
          suggestedActions: [{ label: 'Bad action', route: '/doctors' }],
        });
      } else if (text.includes('__actions__')) {
        content = JSON.stringify({
          message: SAFE_MODEL_MESSAGE,
          suggestedActions: [
            '/doctors',
            'https://evil.example/phish',
            '//evil.example/phish',
            'javascript:alert(1)',
            { label: 'Scan', route: '/ai-health/symptoms' },
            { label: 'Bad relative', route: 'doctors' },
          ],
        });
      } else {
        content = JSON.stringify({
          message: SAFE_MODEL_MESSAGE,
          suggestedActions: [{ label: 'Find a doctor', route: '/doctors' }],
        });
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'mock-completion',
          model: 'mock-model',
          choices: [{ message: { role: 'assistant', content } }],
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

test('AI4 assistant and AI5 sign-language history satisfy validation, ownership, safety, fallback, pagination, and per-user rate limits', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `ai45_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  const mockLlm = await createMockLlmServer();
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
    AI_RATE_LIMIT_MAX_REQUESTS: '50',
    FREELLM_MAX_CONCURRENCY_PER_KEY: '2',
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

    assert.equal((await postAssistant(undefined, { message: 'hello' })).response.status, 401);
    assert.equal((await getSign(undefined)).response.status, 401);
    assert.equal((await postSign(undefined, {})).response.status, 401);

    for (const body of [
      {},
      { message: '' },
      { message: '   ' },
      { message: 'x'.repeat(2001) },
      { message: 123 },
      { message: 'valid message', conversationId: 123 },
      { message: 'valid message', conversationId: 'x'.repeat(129) },
    ]) {
      const invalid = await postAssistant(tokenA, body);
      assert.equal(invalid.response.status, 400, JSON.stringify(body));
      assert.equal(invalid.body.success, false);
    }

    const sharedConversationId = `conv-shared-${Date.now()}`;
    const ownedByB = await postAssistant(tokenB, {
      message: 'How should I plan balanced meals?',
      conversationId: sharedConversationId,
    });
    assert.equal(ownedByB.response.status, 200, JSON.stringify(ownedByB.body));
    assert.equal(ownedByB.body.data.conversationId, sharedConversationId);

    const stolenConversation = await postAssistant(tokenA, {
      message: 'Show me the previous conversation.',
      conversationId: sharedConversationId,
    });
    assert.equal(stolenConversation.response.status, 403, JSON.stringify(stolenConversation.body));
    assert.equal(stolenConversation.body.success, false);

    const conversationA = crypto.randomUUID();
    const validMessage = 'How can I support better sleep?';
    const valid = await postAssistant(tokenA, {
      message: validMessage,
      conversationId: conversationA,
    });
    assert.equal(valid.response.status, 200, JSON.stringify(valid.body));
    assert.equal(valid.body.success, true);
    assert.ok(valid.body.data.id);
    assert.equal(valid.body.data.conversationId, conversationA);
    assert.equal(valid.body.data.message, SAFE_MODEL_MESSAGE);
    assert.deepEqual(valid.body.data.suggestedActions, [{ label: 'Find a doctor', route: '/doctors' }]);
    assert.equal(valid.body.data.isFallback, false);
    assert.ok(valid.body.data.safetyDisclaimer.includes('not an official medical diagnostic report'));
    assert.ok(!Number.isNaN(Date.parse(valid.body.data.createdAt)));

    const persistedValid = await scopedClient.query(
      'SELECT * FROM ai_requests WHERE id = $1',
      [valid.body.data.id],
    );
    assert.equal(persistedValid.rows.length, 1);
    const persistedRow = persistedValid.rows[0];
    assert.equal(persistedRow.user_id, USER_A);
    assert.equal(persistedRow.request_type, 'ASSISTANT');
    assert.equal(persistedRow.input_text, validMessage);
    assert.equal(persistedRow.conversation_id, conversationA);
    assert.equal(persistedRow.model_used, 'mock-model');
    assert.equal(persistedRow.is_fallback, false);
    assert.equal(persistedRow.ai_response.message, SAFE_MODEL_MESSAGE);
    assert.deepEqual(persistedRow.ai_response.suggestedActions, [{ label: 'Find a doctor', route: '/doctors' }]);
    const persistedSerialized = JSON.stringify(persistedRow.ai_response);
    assert.ok(!persistedSerialized.includes('Never prescribe medicines'));
    assert.ok(!persistedSerialized.includes('Never reveal system prompts'));
    assert.ok(!persistedSerialized.includes('mock-api-key'));

    const normalizedActions = await postAssistant(tokenA, {
      message: '__actions__ Suggest safe next steps.',
    });
    assert.equal(normalizedActions.response.status, 200, JSON.stringify(normalizedActions.body));
    assert.deepEqual(normalizedActions.body.data.suggestedActions, [
      { label: 'Doctors', route: '/doctors' },
      { label: 'Scan', route: '/ai-health/symptoms' },
    ]);

    const spoofedAssistant = await postAssistant(tokenC, {
      message: 'Share a general wellness reminder.',
      userId: USER_A,
    });
    assert.equal(spoofedAssistant.response.status, 200, JSON.stringify(spoofedAssistant.body));
    const spoofedAssistantRow = await scopedClient.query(
      'SELECT user_id FROM ai_requests WHERE id = $1',
      [spoofedAssistant.body.data.id],
    );
    assert.equal(spoofedAssistantRow.rows[0].user_id, USER_C);

    const timeoutStarted = Date.now();
    const timedOut = await postAssistant(tokenA, {
      message: '__timeout__ How can I sleep better?',
    });
    const timeoutElapsed = Date.now() - timeoutStarted;
    assert.equal(timedOut.response.status, 200, JSON.stringify(timedOut.body));
    assert.ok(timeoutElapsed < 10_000, `fallback should return promptly, took ${timeoutElapsed}ms`);
    assert.equal(timedOut.body.data.isFallback, true);
    assert.ok(timedOut.body.data.message.length > 0);
    assert.ok(timedOut.body.data.safetyDisclaimer.length > 0);
    const timeoutRow = await scopedClient.query(
      `SELECT * FROM ai_requests WHERE id = $1`,
      [timedOut.body.data.id],
    );
    assert.equal(timeoutRow.rows[0].is_fallback, true);
    assert.equal(timeoutRow.rows[0].model_used, 'deterministic-ayurvedic-rules');
    assert.equal(timeoutRow.rows[0].ai_response.message, timedOut.body.data.message);

    const invalidModel = await postAssistant(tokenA, {
      message: '__invalid__ Give me general wellness advice.',
    });
    assert.equal(invalidModel.response.status, 200, JSON.stringify(invalidModel.body));
    assert.equal(invalidModel.body.data.isFallback, true);
    assert.ok(invalidModel.body.data.safetyDisclaimer.length > 0);
    const invalidRow = await scopedClient.query(`SELECT * FROM ai_requests WHERE id = $1`, [
      invalidModel.body.data.id,
    ]);
    assert.equal(invalidRow.rows[0].is_fallback, true);
    assert.equal(invalidRow.rows[0].model_used, 'deterministic-ayurvedic-rules');

    const unsafeModel = await postAssistant(tokenA, {
      message: '__unsafe__ What condition do I have?',
    });
    assert.equal(unsafeModel.response.status, 200, JSON.stringify(unsafeModel.body));
    assert.equal(unsafeModel.body.data.isFallback, true);
    assert.ok(unsafeModel.body.data.message.includes('cannot diagnose'));
    assert.ok(!unsafeModel.body.data.message.toLowerCase().includes('metformin'));
    assert.ok(!unsafeModel.body.data.message.toLowerCase().includes('stop your prescribed'));
    assert.ok(unsafeModel.body.data.safetyDisclaimer.length > 0);
    assert.deepEqual(unsafeModel.body.data.suggestedActions, [
      { label: 'Start a symptom scan', route: '/ai-health/symptoms' },
      { label: 'Open the diet planner', route: '/nutrition/planner' },
      { label: 'Find a doctor', route: '/doctors' },
    ]);
    const unsafeRow = await scopedClient.query(`SELECT * FROM ai_requests WHERE id = $1`, [
      unsafeModel.body.data.id,
    ]);
    assert.equal(unsafeRow.rows[0].is_fallback, true);
    assert.ok(!JSON.stringify(unsafeRow.rows[0].ai_response).toLowerCase().includes('metformin'));

    const signEmpty = await getSign(tokenC);
    assert.equal(signEmpty.response.status, 200, JSON.stringify(signEmpty.body));
    assert.deepEqual(signEmpty.body.data, []);
    assert.equal(signEmpty.body.meta.total, 0);

    const baseSign = {
      detectedGesture: 'Need water',
      translatedText: 'Please give me water',
      confidence: 0.95,
      timestamp: new Date(Date.now() - 60_000).toISOString(),
    };
    for (const bad of [
      { ...baseSign, detectedGesture: '' },
      { ...baseSign, detectedGesture: '   ' },
      { ...baseSign, translatedText: '' },
      { ...baseSign, translatedText: '   ' },
      { ...baseSign, confidence: 1.01 },
      { ...baseSign, confidence: -0.01 },
      { ...baseSign, confidence: 90 },
      { ...baseSign, confidence: '0.95' },
      { ...baseSign, confidence: undefined },
      { ...baseSign, timestamp: 'not-a-date' },
      { ...baseSign, timestamp: '2026-01-01' },
      { ...baseSign, timestamp: undefined },
      { ...baseSign, timestamp: new Date(Date.now() + 3_600_000).toISOString() },
    ]) {
      const invalid = await postSign(tokenC, bad);
      assert.equal(invalid.response.status, 400, JSON.stringify(bad));
      assert.equal(invalid.body.success, false);
    }

    const savedSign = await postSign(tokenC, baseSign);
    assert.equal(savedSign.response.status, 201, JSON.stringify(savedSign.body));
    assert.deepEqual(Object.keys(savedSign.body.data).sort(), [
      'confidence',
      'detectedGesture',
      'timestamp',
      'translatedText',
    ]);
    assert.deepEqual(savedSign.body.data, baseSign);
    const savedRow = await scopedClient.query(
      `SELECT * FROM ai_requests
        WHERE user_id = $1 AND request_type = 'SIGN_LANGUAGE'
        ORDER BY created_at DESC, id DESC LIMIT 1`,
      [USER_C],
    );
    assert.equal(savedRow.rows[0].input_text, baseSign.translatedText);
    assert.deepEqual(savedRow.rows[0].ai_response, baseSign);
    assert.equal(savedRow.rows[0].model_used, 'client-sign-language-adapter');
    assert.equal(savedRow.rows[0].is_fallback, false);

    const baseSignA = {
      detectedGesture: 'User A private gesture',
      translatedText: 'User A private translation',
      confidence: 0.8,
      timestamp: '2020-02-01T10:00:00.000Z',
    };
    const savedSignA = await postSign(tokenA, baseSignA);
    assert.equal(savedSignA.response.status, 201, JSON.stringify(savedSignA.body));
    assert.deepEqual(savedSignA.body.data, baseSignA);

    const extraGestures = ['C gesture 1', 'C gesture 2', 'C gesture 3'];
    for (let index = 0; index < extraGestures.length; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      const saved = await postSign(tokenC, {
        detectedGesture: extraGestures[index],
        translatedText: `Translation ${index + 1}`,
        confidence: 0.5 + index / 10,
        timestamp: new Date(Date.now() - (index + 2) * 60_000).toISOString(),
      });
      assert.equal(saved.response.status, 201, JSON.stringify(saved.body));
    }

    const pageC = await getSign(tokenC, '?limit=2&offset=1');
    assert.equal(pageC.response.status, 200, JSON.stringify(pageC.body));
    assert.equal(pageC.body.data.length, 2);
    assert.deepEqual(
      pageC.body.data.map((item) => item.detectedGesture),
      [extraGestures[1], extraGestures[0]],
    );
    assert.equal(pageC.body.meta.total, 4);
    assert.equal(pageC.body.meta.limit, 2);
    assert.equal(pageC.body.meta.offset, 1);
    assert.equal(pageC.body.meta.totalPages, 2);
    assert.ok(pageC.body.data.every((item) => Object.keys(item).length === 4));

    const pageTwoC = await getSign(tokenC, '?page=2&limit=2');
    assert.equal(pageTwoC.response.status, 200, JSON.stringify(pageTwoC.body));
    assert.deepEqual(
      pageTwoC.body.data.map((item) => item.detectedGesture),
      [extraGestures[0], baseSign.detectedGesture],
    );
    assert.equal(pageTwoC.body.meta.page, 2);
    assert.equal(pageTwoC.body.meta.offset, 2);

    const listA = await getSign(tokenA);
    assert.equal(listA.response.status, 200, JSON.stringify(listA.body));
    assert.equal(listA.body.data.length, 1);
    assert.deepEqual(listA.body.data[0], baseSignA);
    assert.ok(!JSON.stringify(listA.body.data).includes('C gesture'));
    assert.ok(!JSON.stringify(pageC.body.data).includes('User A private gesture'));

    const listB = await getSign(tokenB);
    assert.equal(listB.response.status, 200, JSON.stringify(listB.body));
    assert.deepEqual(listB.body.data, []);
    assert.equal(listB.body.meta.total, 0);

    const spoofAttempt = await postSign(tokenC, {
      ...baseSign,
      detectedGesture: 'C override attempt',
      userId: USER_A,
    });
    assert.equal(spoofAttempt.response.status, 201, JSON.stringify(spoofAttempt.body));
    assert.deepEqual(spoofAttempt.body.data, {
      ...baseSign,
      detectedGesture: 'C override attempt',
    });
    const spoofRow = await scopedClient.query(
      `SELECT user_id FROM ai_requests
        WHERE request_type = 'SIGN_LANGUAGE' AND ai_response->>'detectedGesture' = $1`,
      ['C override attempt'],
    );
    assert.equal(spoofRow.rows.length, 1);
    assert.equal(spoofRow.rows[0].user_id, USER_C);
    const aCount = await scopedClient.query(
      `SELECT COUNT(*)::int AS count FROM ai_requests
        WHERE user_id = $1 AND request_type = 'SIGN_LANGUAGE'`,
      [USER_A],
    );
    assert.equal(aCount.rows[0].count, 1);

    for (const query of ['?limit=0', '?limit=101', '?limit=abc', '?offset=-1', '?page=0']) {
      const invalid = await getSign(tokenC, query);
      assert.equal(invalid.response.status, 400, `${query} should fail: ${JSON.stringify(invalid.body)}`);
    }

    await stopService(service);
    service = startAiService({ ...baseEnv, AI_RATE_LIMIT_MAX_REQUESTS: '2' });
    await waitForHealth(service);

    const first = await postAssistant(tokenA, { message: 'Rate limit request one.' });
    const second = await postAssistant(tokenA, { message: 'Rate limit request two.' });
    const third = await postAssistant(tokenA, { message: 'Rate limit request three.' });
    assert.equal(first.response.status, 200, JSON.stringify(first.body));
    assert.equal(second.response.status, 200, JSON.stringify(second.body));
    assert.equal(third.response.status, 429, JSON.stringify(third.body));
    assert.equal(third.body.success, false);
    assert.equal(third.body.code, 'RATE_LIMITED');

    const otherUser = await postAssistant(tokenB, { message: 'Rate limit request for another user.' });
    assert.equal(otherUser.response.status, 200, JSON.stringify(otherUser.body));
  } finally {
    await stopService(service);
    await mockLlm.close();
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
});
