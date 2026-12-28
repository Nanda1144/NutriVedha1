import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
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
const USER_A = '44444444-4444-4444-4444-444444444403';
const USER_B = '44444444-4444-4444-4444-444444444402';
const DOCTOR_USER_A = '88888888-8888-8888-8888-000000000001';
const DOCTOR_PROFILE_A = '77777777-7777-7777-7777-000000000001';
const NUTRITIONIST_PROFILE_A = '99999999-9999-9999-9999-000000000001';
const MEDICAL_PORT = 32529;
const INTERNAL_TOKEN = 'medical-m5-internal-token';
const PDF_BUFFER = Buffer.from('%PDF-1.4\nM5 consent test report\n%%EOF\n', 'utf8');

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

function signToken(sub, role = 'USER') {
  return jwt.sign(
    { sub, role, email: `${role.toLowerCase()}@nutrivedha.local`, permissions: [] },
    jwtSecret,
    { expiresIn: '10m' },
  );
}

function startMedicalService(env) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.join(backendDir, 'services/medical'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      TRUST_GATEWAY_HEADERS: 'true',
      MEDICAL_SERVICE_PORT: String(MEDICAL_PORT),
      PORT: String(MEDICAL_PORT),
      INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let output = '';
  const collect = (chunk) => {
    output += chunk.toString();
    if (output.length > 40_000) output = output.slice(-20_000);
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
      throw new Error(`medical service exited early (${service.child.exitCode})\n${service.getOutput()}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/health`, {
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
  throw new Error(`medical service did not become healthy: ${problem}\n${service.getOutput()}`);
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

async function uploadReport(token) {
  const form = new FormData();
  form.append('file', new Blob([PDF_BUFFER], { type: 'application/pdf' }), 'm5-report.pdf');
  form.append('reportTitle', 'M5 Consent Report');
  form.append('reportType', 'Blood Test');
  form.append('reportDate', '2026-04-01');
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function createGrant(token, reportId, payload) {
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports/${reportId}/grants`, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload ?? {}),
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function listGrants(token, reportId) {
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports/${reportId}/grants`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function updateGrant(token, reportId, grantId, status) {
  const response = await fetch(
    `http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports/${reportId}/grants/${grantId}`,
    {
      method: 'PATCH',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status }),
    },
  );
  const body = await response.json().catch(() => null);
  return { response, body };
}

test('M5/M6 manages consent grants with approved providers, validation, upsert, audit and notifications', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `medical_m5_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'medical-m5-temp-'));
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  const notificationRequests = [];
  const notificationServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      let body = null;
      try {
        body = raw ? JSON.parse(raw) : null;
        if (!body) body = null;
      } catch {
        body = null;
      }
      notificationRequests.push({ url: req.url, method: req.method, headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
    });
  });
  let service;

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

    const pendingDoctorId = (
      await scopedClient.query(
        `INSERT INTO doctor_profiles (name, full_name, specialization, registration_number, consultation_fee, verification_status)
         VALUES ('Pending Doctor', 'Pending Doctor', 'General Medicine', 'M5-PENDING-DOC', 0, 'PENDING') RETURNING id`,
      )
    ).rows[0].id;
    const rejectedNutritionistId = (
      await scopedClient.query(
        `INSERT INTO nutritionist_profiles (full_name, specialization, registration_number, verification_status)
         VALUES ('Rejected Nutritionist', 'Clinical Nutrition', 'M5-REJECTED-NUT', 'REJECTED') RETURNING id`,
      )
    ).rows[0].id;

    await new Promise((resolve) => notificationServer.listen(0, '127.0.0.1', resolve));
    const notificationPort = notificationServer.address().port;

    service = startMedicalService({
      DATABASE_URL: scopedUrl,
      MEDICAL_ENCRYPTION_KEY: encryptionKey,
      MEDICAL_ENCRYPTION_KEY_VERSION: '1',
      UPLOAD_MAX_FILE_SIZE_MB: '5',
      NOTIFICATION_SERVICE_URL: `http://127.0.0.1:${notificationPort}`,
      ANALYTICS_SERVICE_URL: `http://127.0.0.1:${notificationPort}`,
      TMP: tempRoot,
      TEMP: tempRoot,
      TMPDIR: tempRoot,
    });
    await waitForHealth(service);

    const ownerToken = signToken(USER_A, 'USER');
    const otherOwnerToken = signToken(USER_B, 'USER');
    const uploaded = await uploadReport(ownerToken);
    assert.equal(uploaded.response.status, 201, JSON.stringify(uploaded.body));
    const reportId = uploaded.body.data.id;

    const unauth = await createGrant(null, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
    });
    assert.equal(unauth.response.status, 401, JSON.stringify(unauth.body));

    const otherReport = await createGrant(otherOwnerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
    });
    assert.equal(otherReport.response.status, 403, JSON.stringify(otherReport.body));

    const unknownReport = await createGrant(ownerToken, '00000000-0000-0000-0000-0000000005aa', {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
    });
    assert.equal(unknownReport.response.status, 404, JSON.stringify(unknownReport.body));

    const missingGrantee = await createGrant(ownerToken, reportId, { granteeType: 'DOCTOR' });
    assert.equal(missingGrantee.response.status, 400, JSON.stringify(missingGrantee.body));

    const invalidType = await createGrant(ownerToken, reportId, {
      granteeType: 'ADMIN',
      granteeId: DOCTOR_PROFILE_A,
    });
    assert.equal(invalidType.response.status, 400, JSON.stringify(invalidType.body));

    const unknownProvider = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: '00000000-0000-0000-0000-0000000005bb',
    });
    assert.equal(unknownProvider.response.status, 404, JSON.stringify(unknownProvider.body));

    const pendingProvider = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: pendingDoctorId,
    });
    assert.equal(pendingProvider.response.status, 404, JSON.stringify(pendingProvider.body));

    const rejectedProvider = await createGrant(ownerToken, reportId, {
      granteeType: 'NUTRITIONIST',
      granteeId: rejectedNutritionistId,
    });
    assert.equal(rejectedProvider.response.status, 404, JSON.stringify(rejectedProvider.body));

    const invalidExpiry = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      expiresAt: 'not-a-date',
    });
    assert.equal(invalidExpiry.response.status, 400, JSON.stringify(invalidExpiry.body));

    const impossibleExpiry = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      expiresAt: '2026-02-30T10:00:00Z',
    });
    assert.equal(impossibleExpiry.response.status, 400, JSON.stringify(impossibleExpiry.body));

    const longNote = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      accessNote: 'x'.repeat(501),
    });
    assert.equal(longNote.response.status, 400, JSON.stringify(longNote.body));

    const firstExpiry = new Date(Date.now() + 3_600_000).toISOString();
    const firstGrant = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      expiresAt: firstExpiry,
      accessNote: '  <b>Cardiology</b>\n review  ',
    });
    assert.equal(firstGrant.response.status, 201, JSON.stringify(firstGrant.body));
    const firstId = firstGrant.body.data.id;
    assert.equal(firstGrant.body.data.granteeType, 'DOCTOR');
    assert.equal(firstGrant.body.data.granteeId, DOCTOR_PROFILE_A);
    assert.equal(firstGrant.body.data.status, 'GRANTED');
    assert.equal(firstGrant.body.data.accessNote, 'bCardiology/b review');
    assert.equal(firstGrant.body.data.expiresAt, firstExpiry);
    assert.equal(firstGrant.body.data.revokedAt, undefined);

    const secondExpiry = new Date(Date.now() + 7_200_000).toISOString();
    const updatedGrant = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_USER_A,
      expiresAt: secondExpiry,
      accessNote: 'Updated consent note',
    });
    assert.equal(updatedGrant.response.status, 201, JSON.stringify(updatedGrant.body));
    assert.equal(updatedGrant.body.data.id, firstId, 'active provider grant must be upserted');
    assert.equal(updatedGrant.body.data.granteeId, DOCTOR_PROFILE_A, 'provider user id must resolve to profile id');
    assert.equal(updatedGrant.body.data.accessNote, 'Updated consent note');
    assert.equal(updatedGrant.body.data.expiresAt, secondExpiry);
    assert.ok(
      new Date(updatedGrant.body.data.grantedAt).getTime() >= new Date(firstGrant.body.data.grantedAt).getTime(),
      'upsert must refresh grantedAt',
    );
    const doctorRows = await scopedClient.query(
      `SELECT * FROM report_access_grants
        WHERE report_id = $1 AND grantee_type = 'DOCTOR' AND status = 'GRANTED'`,
      [reportId],
    );
    assert.equal(doctorRows.rows.length, 1, 'only one active grant per report and provider is allowed');
    assert.equal(doctorRows.rows[0].access_note, 'Updated consent note');

    const nutritionistGrant = await createGrant(ownerToken, reportId, {
      granteeType: 'NUTRITIONIST',
      granteeId: NUTRITIONIST_PROFILE_A,
    });
    assert.equal(nutritionistGrant.response.status, 201, JSON.stringify(nutritionistGrant.body));
    assert.equal(nutritionistGrant.body.data.status, 'GRANTED');

    const missingStatus = await updateGrant(ownerToken, reportId, firstId, '');
    assert.equal(missingStatus.response.status, 400, JSON.stringify(missingStatus.body));

    const invalidStatus = await updateGrant(ownerToken, reportId, firstId, 'GRANTED');
    assert.equal(invalidStatus.response.status, 400, JSON.stringify(invalidStatus.body));

    const unknownGrant = await updateGrant(
      ownerToken,
      reportId,
      '00000000-0000-0000-0000-0000000005cc',
      'REVOKED',
    );
    assert.equal(unknownGrant.response.status, 404, JSON.stringify(unknownGrant.body));

    const otherUpdate = await updateGrant(otherOwnerToken, reportId, firstId, 'REVOKED');
    assert.equal(otherUpdate.response.status, 403, JSON.stringify(otherUpdate.body));

    const beforeUpdate = (
      await scopedClient.query('SELECT updated_at FROM report_access_grants WHERE id = $1', [firstId])
    ).rows[0].updated_at;
    await new Promise((resolve) => setTimeout(resolve, 25));
    const denied = await updateGrant(ownerToken, reportId, firstId, 'denied');
    assert.equal(denied.response.status, 200, JSON.stringify(denied.body));
    assert.equal(denied.body.data.status, 'DENIED');
    assert.ok(denied.body.data.revokedAt, 'denied grant must record revokedAt');
    const afterUpdate = (
      await scopedClient.query(
        'SELECT status, updated_at, revoked_at FROM report_access_grants WHERE id = $1',
        [firstId],
      )
    ).rows[0];
    assert.equal(afterUpdate.status, 'DENIED');
    assert.ok(new Date(afterUpdate.updated_at).getTime() > new Date(beforeUpdate).getTime());
    assert.ok(afterUpdate.revoked_at);

    const recreated = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      accessNote: 'New active grant after denial',
    });
    assert.equal(recreated.response.status, 201, JSON.stringify(recreated.body));
    assert.notEqual(recreated.body.data.id, firstId, 'denied history must be preserved and a new active grant created');
    assert.equal(recreated.body.data.status, 'GRANTED');

    const expiredGrant = await updateGrant(ownerToken, reportId, recreated.body.data.id, 'EXPIRED');
    assert.equal(expiredGrant.response.status, 200, JSON.stringify(expiredGrant.body));
    assert.equal(expiredGrant.body.data.status, 'EXPIRED');
    assert.ok(expiredGrant.body.data.revokedAt);

    const listed = await listGrants(ownerToken, reportId);
    assert.equal(listed.response.status, 200, JSON.stringify(listed.body));
    assert.equal(listed.body.data.length, 3);
    assert.equal(listed.body.meta.total, 3);
    assert.ok(listed.body.data.some((grant) => grant.id === firstId && grant.status === 'DENIED'));
    assert.ok(listed.body.data.some((grant) => grant.id === recreated.body.data.id && grant.status === 'EXPIRED'));
    assert.ok(listed.body.data.some((grant) => grant.id === nutritionistGrant.body.data.id && grant.status === 'GRANTED'));

    const otherList = await listGrants(otherOwnerToken, reportId);
    assert.equal(otherList.response.status, 403, JSON.stringify(otherList.body));

    const deadline = Date.now() + 3000;
    let grantNotifications = [];
    while (Date.now() < deadline) {
      grantNotifications = notificationRequests.filter(
        (entry) =>
          entry.url === '/internal/notifications' &&
          entry.body?.type === 'MEDICAL_REPORT_CONSENT_GRANTED' &&
          entry.body?.metadata?.reportId === reportId,
      );
      if (grantNotifications.length >= 4) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(grantNotifications.length >= 4, 'each grant creation must notify the provider');
    assert.equal(grantNotifications[0].method, 'POST');
    assert.equal(grantNotifications[0].headers['x-internal-service-token'], INTERNAL_TOKEN);
    assert.equal(grantNotifications[0].body.recipientType, 'DOCTOR');
    assert.equal(grantNotifications[0].body.recipientId, DOCTOR_USER_A);
    assert.ok(grantNotifications.some((entry) => entry.body.recipientType === 'NUTRITIONIST'));
    assert.ok(!JSON.stringify(grantNotifications).includes('Updated consent note'));

    const auditDeadline = Date.now() + 3000;
    let grantAudit = null;
    let updateAudit = null;
    while (Date.now() < auditDeadline) {
      grantAudit = notificationRequests.find(
        (entry) =>
          entry.url === '/internal/analytics/audit-logs' &&
          entry.body?.action === 'MEDICAL_REPORT_GRANT' &&
          entry.body?.targetId === reportId,
      );
      updateAudit = notificationRequests.find(
        (entry) =>
          entry.url === '/internal/analytics/audit-logs' &&
          entry.body?.action === 'MEDICAL_REPORT_GRANT_UPDATE' &&
          entry.body?.targetId === reportId,
      );
      if (grantAudit && updateAudit) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(grantAudit, 'grant creation must emit an audit event');
    assert.equal(grantAudit.method, 'POST');
    assert.equal(grantAudit.headers['x-internal-service-token'], INTERNAL_TOKEN);
    assert.equal(grantAudit.body.actorId, USER_A);
    assert.equal(grantAudit.body.actorRole, 'USER');
    assert.equal(grantAudit.body.targetType, 'medical_report');
    assert.ok(updateAudit, 'grant update must emit an audit event');
    assert.equal(updateAudit.body.actorId, USER_A);

    const logs = service.getOutput();
    assert.ok(!logs.includes(encryptionKey), 'encryption key must not be logged');
    assert.ok(!logs.includes(PDF_BUFFER.toString('base64')), 'ciphertext must not be logged');
  } finally {
    await stopService(service);
    await new Promise((resolve) => notificationServer.close(resolve));
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
