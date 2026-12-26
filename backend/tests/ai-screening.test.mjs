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
const PATIENT_ID = '44444444-4444-4444-4444-444444444401';
const PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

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

function signToken(sub, role = 'USER', email = 'user@nutrivedha.local') {
  return jwt.sign({ sub, role, email, permissions: [] }, jwtSecret, { expiresIn: '10m' });
}

function startService(name, dir, port, env) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.join(repoRoot, dir),
    env: {
      ...process.env,
      ...env,
      NODE_ENV: 'test',
      TRUST_GATEWAY_HEADERS: 'false',
      PORT: String(port),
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
  return { name, child, getOutput: () => output };
}

async function waitForHealth(port, running, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let problem = 'no response';
  while (Date.now() < deadline) {
    if (running.child.exitCode !== null) {
      throw new Error(`${running.name} exited early with code ${running.child.exitCode}\n${running.getOutput()}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
      const body = await response.json();
      if (response.status === 200 && body.status === 'UP' && body.db === 'UP') return;
      problem = `HTTP ${response.status} ${JSON.stringify(body)}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${running.name} did not become healthy: ${problem}\n${running.getOutput()}`);
}

async function request(url, options) {
  const response = await fetch(url, options);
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

async function filesIn(dir) {
  try {
    return await fs.readdir(dir);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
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

test('AI2 image screening enforces upload rules, consent, secure references, vault encryption, and temp cleanup', { timeout: 120_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `ai2_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nutrivedha-ai2-test-'));
  const aiTempDir = path.join(tempRoot, 'nutrivedha-ai-screenings');
  const aiPort = 32503;
  const medicalPort = 32505;
  const aiBase = `http://127.0.0.1:${aiPort}`;
  const medicalBase = `http://127.0.0.1:${medicalPort}`;
  let medicalService;
  let aiService;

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

    const sharedEnv = { DATABASE_URL: scopedUrl };
    medicalService = startService('medical', 'backend/services/medical', medicalPort, {
      ...sharedEnv,
      MEDICAL_SERVICE_PORT: String(medicalPort),
    });
    await waitForHealth(medicalPort, medicalService);

    aiService = startService('ai', 'backend/services/ai', aiPort, {
      ...sharedEnv,
      AI_SERVICE_PORT: String(aiPort),
      MEDICAL_SERVICE_URL: medicalBase,
      FREELLM_BASE_URL: 'http://127.0.0.1:1/v1',
      TEMP: tempRoot,
      TMP: tempRoot,
      TMPDIR: tempRoot,
    });
    await waitForHealth(aiPort, aiService);

    const token = signToken(PATIENT_ID);
    const authHeaders = { Authorization: `Bearer ${token}` };

    const unauthorized = await request(`${aiBase}/api/v1/ai/screenings`, {
      method: 'POST',
      body: new FormData(),
    });
    assert.equal(unauthorized.response.status, 401);

    const invalidMimeForm = new FormData();
    invalidMimeForm.append('image', new Blob(['plain text'], { type: 'text/plain' }), 'notes.txt');
    const invalidMime = await request(`${aiBase}/api/v1/ai/screenings`, {
      method: 'POST',
      headers: authHeaders,
      body: invalidMimeForm,
    });
    assert.equal(invalidMime.response.status, 400, JSON.stringify(invalidMime.body));

    const fakePngForm = new FormData();
    fakePngForm.append('image', new Blob(['not really a png'], { type: 'image/png' }), '../../evil.png');
    const fakePng = await request(`${aiBase}/api/v1/ai/screenings`, {
      method: 'POST',
      headers: authHeaders,
      body: fakePngForm,
    });
    assert.equal(fakePng.response.status, 400, JSON.stringify(fakePng.body));
    assert.deepEqual(await filesIn(aiTempDir), [], 'failed validation must not leave temp files');

    const oversizeBuffer = Buffer.alloc(5 * 1024 * 1024 + 16);
    Buffer.from(PNG_BUFFER).copy(oversizeBuffer);
    const oversizeForm = new FormData();
    oversizeForm.append('image', new Blob([oversizeBuffer], { type: 'image/png' }), 'huge.png');
    const oversize = await request(`${aiBase}/api/v1/ai/screenings`, {
      method: 'POST',
      headers: authHeaders,
      body: oversizeForm,
    });
    assert.equal(oversize.response.status, 400, JSON.stringify(oversize.body));
    assert.deepEqual(await filesIn(aiTempDir), [], 'oversized upload must not leave temp files');

    const noConsentForm = new FormData();
    noConsentForm.append('image', new Blob([PNG_BUFFER], { type: 'image/png' }), '../../Forearm Rash.png');
    noConsentForm.append('symptoms', 'Mild redness and heat on forearm');
    const noConsent = await request(`${aiBase}/api/v1/ai/screenings`, {
      method: 'POST',
      headers: authHeaders,
      body: noConsentForm,
    });
    assert.equal(noConsent.response.status, 201, JSON.stringify(noConsent.body));
    assert.equal(noConsent.body.data.savedToVault, false);
    assert.equal(noConsent.body.data.isFallback, true);
    assert.equal(noConsent.body.data.imageUrl, undefined);
    assert.equal(noConsent.body.data.reportId, undefined);
    assert.ok(noConsent.body.data.conditionAssessment);
    assert.ok(noConsent.body.data.doshaImbalance?.primary);
    assert.ok(noConsent.body.data.recommendations?.herbs?.length);

    const requestCount = await scopedClient.query(
      'SELECT COUNT(*)::int AS total FROM ai_requests WHERE user_id = $1',
      [PATIENT_ID],
    );
    assert.equal(requestCount.rows[0].total, 1);

    const persisted = await scopedClient.query(
      `SELECT request_type, image_url, image_file_name, image_file_type, image_file_size,
              ai_response, metadata, is_fallback, model_used
         FROM ai_requests WHERE id = $1`,
      [noConsent.body.data.id],
    );
    const row = persisted.rows[0];
    assert.equal(row.request_type, 'IMAGE_SCREENING');
    assert.equal(row.image_url, null);
    assert.ok(row.image_file_name.endsWith('.png'));
    assert.ok(!row.image_file_name.includes('..'));
    assert.ok(!row.image_file_name.includes('/'));
    assert.equal(row.image_file_type, 'image/png');
    assert.equal(row.image_file_size, PNG_BUFFER.length);
    assert.equal(row.is_fallback, true);
    assert.equal(row.metadata.saveToVault, false);
    assert.match(row.metadata.imageSha256, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(row.ai_response).includes(PNG_BUFFER.toString('base64')));
    assert.ok(!JSON.stringify(row.metadata).includes(tempRoot));
    assert.deepEqual(await filesIn(aiTempDir), [], 'temp file must be cleaned after success');

    const medicalCountBefore = await scopedClient.query(
      'SELECT COUNT(*)::int AS total FROM medical_reports WHERE user_id = $1',
      [PATIENT_ID],
    );
    assert.equal(medicalCountBefore.rows[0].total, 0, 'no vault record without consent');

    const disagreeForm = new FormData();
    disagreeForm.append('image', new Blob([PNG_BUFFER], { type: 'image/png' }), 'rash.png');
    disagreeForm.append('saveToVault', 'true');
    disagreeForm.append('consentToSave', 'false');
    const disagree = await request(`${aiBase}/api/v1/ai/screenings`, {
      method: 'POST',
      headers: authHeaders,
      body: disagreeForm,
    });
    assert.equal(disagree.response.status, 400, JSON.stringify(disagree.body));

    const consentForm = new FormData();
    consentForm.append('image', new Blob([PNG_BUFFER], { type: 'image/png' }), '../../Forearm Rash.png');
    consentForm.append('symptoms', 'Mild redness and heat on forearm');
    consentForm.append('saveToVault', 'true');
    const consent = await request(`${aiBase}/api/v1/ai/screenings`, {
      method: 'POST',
      headers: authHeaders,
      body: consentForm,
    });
    assert.equal(consent.response.status, 201, JSON.stringify(consent.body));
    const saved = consent.body.data;
    assert.equal(saved.savedToVault, true);
    assert.match(saved.reportId, /^[0-9a-f-]{36}$/i);
    assert.equal(saved.reportReference, `vault://reports/${saved.reportId}`);
    assert.equal(saved.imageUrl, undefined);
    assert.deepEqual(await filesIn(aiTempDir), [], 'temp file must be cleaned after vault save');

    const savedRequestRow = await scopedClient.query(
      'SELECT metadata, image_url FROM ai_requests WHERE id = $1',
      [saved.id],
    );
    assert.equal(savedRequestRow.rows[0].image_url, null);
    assert.equal(savedRequestRow.rows[0].metadata.savedToVault, true);
    assert.equal(savedRequestRow.rows[0].metadata.reportId, saved.reportId);
    assert.equal(savedRequestRow.rows[0].metadata.reportReference, saved.reportReference);

    const savedReport = await scopedClient.query(
      `SELECT id, user_id, report_title, report_type, file_name, file_type, file_size_bytes,
              encrypted_data, iv, auth_tag, encryption_algorithm, tags
         FROM medical_reports WHERE id = $1`,
      [saved.reportId],
    );
    assert.equal(savedReport.rows.length, 1);
    const reportRow = savedReport.rows[0];
    assert.equal(reportRow.user_id, PATIENT_ID);
    assert.equal(reportRow.report_type, 'AI_IMAGE_SCREENING');
    assert.equal(reportRow.file_type, 'image/png');
    assert.equal(reportRow.file_size_bytes, String(PNG_BUFFER.length));
    assert.equal(reportRow.encryption_algorithm, 'AES-256-GCM');
    assert.ok(reportRow.encrypted_data.length > 20);
    assert.ok(!Buffer.from(reportRow.encrypted_data, 'base64').equals(PNG_BUFFER));
    assert.ok(reportRow.iv && reportRow.auth_tag);
    assert.ok(reportRow.tags.includes('AI Screening'));

    const decrypted = await fetch(`${medicalBase}/api/v1/medical/reports/${saved.reportId}`, {
      headers: authHeaders,
    });
    assert.equal(decrypted.status, 200);
    assert.deepEqual(Buffer.from(await decrypted.arrayBuffer()), PNG_BUFFER);

    const uploadForm = new FormData();
    uploadForm.append('file', new Blob([PNG_BUFFER], { type: 'image/png' }), 'secure-scan.png');
    uploadForm.append('reportTitle', 'Secure Uploaded Scan');
    uploadForm.append('reportType', 'Dermatology');
    const uploaded = await request(`${medicalBase}/api/v1/medical/reports`, {
      method: 'POST',
      headers: authHeaders,
      body: uploadForm,
    });
    assert.equal(uploaded.response.status, 201, JSON.stringify(uploaded.body));

    const refResponse = await request(`${aiBase}/api/v1/ai/screenings`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageRef: `vault://reports/${uploaded.body.data.id}`,
        symptoms: 'Mild redness and heat on forearm',
      }),
    });
    assert.equal(refResponse.response.status, 201, JSON.stringify(refResponse.body));
    assert.equal(refResponse.body.data.savedToVault, false);
    const refRow = await scopedClient.query('SELECT metadata FROM ai_requests WHERE id = $1', [refResponse.body.data.id]);
    assert.equal(refRow.rows[0].metadata.source, 'secure_upload_reference');
    assert.equal(refRow.rows[0].metadata.secureReference, `vault://reports/${uploaded.body.data.id}`);

    const publicUrlResponse = await request(`${aiBase}/api/v1/ai/screenings`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageUrl: 'https://example.com/private-scan.png', symptoms: 'redness' }),
    });
    assert.equal(publicUrlResponse.response.status, 400, JSON.stringify(publicUrlResponse.body));

    const missingImage = await request(`${aiBase}/api/v1/ai/screenings`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ symptoms: 'redness' }),
    });
    assert.equal(missingImage.response.status, 400, JSON.stringify(missingImage.body));
  } finally {
    await stop(aiService?.child);
    await stop(medicalService?.child);
    await scopedClient.end().catch(() => undefined);
    if (adminClient._connected) {
      await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    }
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
