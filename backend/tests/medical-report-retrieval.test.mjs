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
const USER_A = '44444444-4444-4444-4444-444444444403';
const USER_B = '44444444-4444-4444-4444-444444444402';
const DOCTOR_USER_A = '88888888-8888-8888-8888-000000000001';
const DOCTOR_USER_B = '88888888-8888-8888-8888-000000000002';
const DOCTOR_PROFILE_A = '77777777-7777-7777-7777-000000000001';
const NUTRITIONIST_USER_A = '88888888-8888-8888-8888-000000000004';
const NUTRITIONIST_PROFILE_A = '99999999-9999-9999-9999-000000000001';
const MEDICAL_PORT = 32527;
const INTERNAL_TOKEN = 'medical-m3-internal-token';
const PDF_SECRET_MARKER = 'M3_SECRET_PDF_CONTENT_5d7c2a';
const PDF_BUFFER = Buffer.from(
  `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Marker (${PDF_SECRET_MARKER}) >>\nendobj\ntrailer\n<<>>\n%%EOF\n`,
  'utf8',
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

async function uploadReport(token, fields = {}) {
  const form = new FormData();
  form.append('file', new Blob([PDF_BUFFER], { type: 'application/pdf' }), '../../evil<script>.pdf');
  form.append('reportTitle', fields.reportTitle ?? 'M3 Secure Report');
  form.append('reportType', fields.reportType ?? 'Blood Test');
  form.append('reportDate', fields.reportDate ?? '2026-03-12');
  form.append('tags', fields.tags ?? 'M3, Secure');
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function createGrant(token, reportId, body) {
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports/${reportId}/grants`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);
  return { response, body: json };
}

async function updateGrant(token, reportId, grantId, status) {
  const response = await fetch(
    `http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports/${reportId}/grants/${grantId}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status }),
    },
  );
  const json = await response.json().catch(() => null);
  return { response, body: json };
}

async function downloadReport(reportId, { token, headers = {} } = {}) {
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports/${reportId}`, {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get('content-type') ?? '';
  let body = null;
  if (contentType.includes('application/json')) {
    try {
      body = JSON.parse(buffer.toString('utf8'));
    } catch {
      body = null;
    }
  }
  return { response, buffer, body, headers: response.headers };
}

test('M3 retrieves and decrypts owner and provider reports with active consent, tamper detection, and audit logs', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `medical_m3_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'medical-m3-temp-'));
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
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

    service = startMedicalService({
      DATABASE_URL: scopedUrl,
      MEDICAL_ENCRYPTION_KEY: encryptionKey,
      MEDICAL_ENCRYPTION_KEY_VERSION: '1',
      UPLOAD_MAX_FILE_SIZE_MB: '5',
      TMP: tempRoot,
      TEMP: tempRoot,
      TMPDIR: tempRoot,
    });
    await waitForHealth(service);

    const ownerToken = signToken(USER_A, 'USER');
    const otherOwnerToken = signToken(USER_B, 'USER');
    const doctorToken = signToken(DOCTOR_USER_A, 'DOCTOR');
    const otherDoctorToken = signToken(DOCTOR_USER_B, 'DOCTOR');
    const nutritionistToken = signToken(NUTRITIONIST_USER_A, 'NUTRITIONIST');

    const unauth = await downloadReport('00000000-0000-0000-0000-000000000001');
    assert.equal(unauth.response.status, 401, JSON.stringify(unauth.body));

    const uploaded = await uploadReport(ownerToken);
    assert.equal(uploaded.response.status, 201, JSON.stringify(uploaded.body));
    const reportId = uploaded.body.data.id;

    const ownerDownload = await downloadReport(reportId, { token: ownerToken });
    assert.equal(ownerDownload.response.status, 200, JSON.stringify(ownerDownload.body));
    assert.equal(ownerDownload.headers.get('content-type'), 'application/pdf');
    assert.equal(ownerDownload.headers.get('cache-control'), 'no-store');
    assert.equal(ownerDownload.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(ownerDownload.headers.get('content-length'), String(PDF_BUFFER.length));
    assert.match(ownerDownload.headers.get('content-disposition') ?? '', /^inline; filename="evil_script_\.pdf"$/);
    assert.deepEqual(ownerDownload.buffer, PDF_BUFFER);
    assert.ok(!ownerDownload.buffer.toString('utf8').includes('encrypted_data'));
    assert.ok(!ownerDownload.buffer.toString('utf8').includes('wrapped_data_key'));

    const crossOwner = await downloadReport(reportId, { token: otherOwnerToken });
    assert.equal(crossOwner.response.status, 403, JSON.stringify(crossOwner.body));
    assert.equal(crossOwner.body.success, false);

    const doctorGrant = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      accessNote: 'M3 active doctor consent',
    });
    assert.equal(doctorGrant.response.status, 201, JSON.stringify(doctorGrant.body));

    const doctorDownload = await downloadReport(reportId, { token: doctorToken });
    assert.equal(doctorDownload.response.status, 200, JSON.stringify(doctorDownload.body));
    assert.deepEqual(doctorDownload.buffer, PDF_BUFFER);
    assert.equal(doctorDownload.headers.get('content-type'), 'application/pdf');

    const gatewayDoctorDownload = await downloadReport(reportId, {
      headers: { 'x-user-id': DOCTOR_USER_A, 'x-user-role': 'DOCTOR' },
    });
    assert.equal(gatewayDoctorDownload.response.status, 200, JSON.stringify(gatewayDoctorDownload.body));
    assert.deepEqual(gatewayDoctorDownload.buffer, PDF_BUFFER);

    const internalDoctorDownload = await downloadReport(reportId, {
      headers: {
        'x-internal-service-token': INTERNAL_TOKEN,
        'x-provider-id': DOCTOR_PROFILE_A,
        'x-provider-role': 'DOCTOR',
      },
    });
    assert.equal(internalDoctorDownload.response.status, 200, JSON.stringify(internalDoctorDownload.body));
    assert.deepEqual(internalDoctorDownload.buffer, PDF_BUFFER);

    const nutritionistGrant = await createGrant(ownerToken, reportId, {
      granteeType: 'NUTRITIONIST',
      granteeId: NUTRITIONIST_PROFILE_A,
      accessNote: 'M3 active nutritionist consent',
    });
    assert.equal(nutritionistGrant.response.status, 201, JSON.stringify(nutritionistGrant.body));

    const nutritionistDownload = await downloadReport(reportId, { token: nutritionistToken });
    assert.equal(nutritionistDownload.response.status, 200, JSON.stringify(nutritionistDownload.body));
    assert.deepEqual(nutritionistDownload.buffer, PDF_BUFFER);

    const noGrant = await downloadReport(reportId, { token: otherDoctorToken });
    assert.equal(noGrant.response.status, 403, JSON.stringify(noGrant.body));
    assert.match(noGrant.body.error.message, /consent|grant|own/i);

    const invalidProvider = await downloadReport(reportId, { token: signToken(USER_A, 'DOCTOR') });
    assert.equal(invalidProvider.response.status, 403, JSON.stringify(invalidProvider.body));

    const expiredGrant = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      expiresAt: new Date(Date.now() - 86_400_000).toISOString(),
    });
    assert.equal(expiredGrant.response.status, 201, JSON.stringify(expiredGrant.body));
    const expiredDownload = await downloadReport(reportId, { token: doctorToken });
    assert.equal(expiredDownload.response.status, 403, JSON.stringify(expiredDownload.body));
    assert.match(expiredDownload.body.error.message, /expired/i);

    const revocableGrant = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
    });
    assert.equal(revocableGrant.response.status, 201, JSON.stringify(revocableGrant.body));
    const revoked = await updateGrant(ownerToken, reportId, revocableGrant.body.data.id, 'REVOKED');
    assert.equal(revoked.response.status, 200, JSON.stringify(revoked.body));
    const revokedDownload = await downloadReport(reportId, { token: doctorToken });
    assert.equal(revokedDownload.response.status, 403, JSON.stringify(revokedDownload.body));

    const originalRow = (
      await scopedClient.query(
        'SELECT encrypted_data, iv, auth_tag, key_version, file_name, file_type FROM medical_reports WHERE id = $1',
        [reportId],
      )
    ).rows[0];
    assert.ok(originalRow);

    const tamperedTag = `${originalRow.auth_tag[0] === '0' ? '1' : '0'}${originalRow.auth_tag.slice(1)}`;
    await scopedClient.query('UPDATE medical_reports SET auth_tag = $2 WHERE id = $1', [reportId, tamperedTag]);
    const tamperedDownload = await downloadReport(reportId, { token: ownerToken });
    assert.equal(tamperedDownload.response.status, 409, JSON.stringify(tamperedDownload.body));
    assert.equal(tamperedDownload.body.success, false);
    assert.ok(!tamperedDownload.buffer.toString('utf8').includes(PDF_SECRET_MARKER));
    await scopedClient.query('UPDATE medical_reports SET auth_tag = $2 WHERE id = $1', [
      reportId,
      originalRow.auth_tag,
    ]);

    await scopedClient.query('UPDATE medical_reports SET key_version = 99 WHERE id = $1', [reportId]);
    const wrongKeyDownload = await downloadReport(reportId, { token: ownerToken });
    assert.equal(wrongKeyDownload.response.status, 409, JSON.stringify(wrongKeyDownload.body));
    assert.equal(wrongKeyDownload.body.success, false);
    await scopedClient.query('UPDATE medical_reports SET key_version = $2 WHERE id = $1', [
      reportId,
      originalRow.key_version,
    ]);

    const activeDoctorGrant = await createGrant(ownerToken, reportId, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
    });
    assert.equal(activeDoctorGrant.response.status, 201, JSON.stringify(activeDoctorGrant.body));
    await scopedClient.query('UPDATE medical_reports SET auth_tag = $2 WHERE id = $1', [reportId, tamperedTag]);
    const providerTampered = await downloadReport(reportId, { token: doctorToken });
    assert.equal(providerTampered.response.status, 409, JSON.stringify(providerTampered.body));
    await scopedClient.query('UPDATE medical_reports SET auth_tag = $2 WHERE id = $1', [
      reportId,
      originalRow.auth_tag,
    ]);

    await scopedClient.query(
      `UPDATE medical_reports
          SET file_name = $2, file_type = $3
        WHERE id = $1`,
      [reportId, '../../etc/passwd\r\nX-Injected: yes.pdf', 'text/html; charset=utf-8'],
    );
    const unsafeHeaders = await downloadReport(reportId, { token: ownerToken });
    assert.equal(unsafeHeaders.response.status, 200, JSON.stringify(unsafeHeaders.body));
    const disposition = unsafeHeaders.headers.get('content-disposition') ?? '';
    assert.equal(unsafeHeaders.headers.get('content-type'), 'application/octet-stream');
    assert.ok(!disposition.includes('..'));
    assert.ok(!disposition.includes('/'));
    assert.ok(!disposition.includes('\\'));
    assert.ok(!disposition.includes('\r'));
    assert.ok(!disposition.includes('\n'));
    assert.match(disposition, /^inline; filename="[a-zA-Z0-9._-]+"$/);
    await scopedClient.query('UPDATE medical_reports SET file_name = $2, file_type = $3 WHERE id = $1', [
      reportId,
      originalRow.file_name,
      originalRow.file_type,
    ]);

    const deletedUpload = await uploadReport(ownerToken, { reportTitle: 'M3 Deleted Report' });
    assert.equal(deletedUpload.response.status, 201, JSON.stringify(deletedUpload.body));
    const deletedReportId = deletedUpload.body.data.id;
    await scopedClient.query('DELETE FROM medical_reports WHERE id = $1', [deletedReportId]);
    const deletedDownload = await downloadReport(deletedReportId, { token: ownerToken });
    assert.equal(deletedDownload.response.status, 404, JSON.stringify(deletedDownload.body));
    assert.equal(deletedDownload.body.success, false);

    const logs = await scopedClient.query(
      `SELECT action, grantee_type, grantee_id, actor_user_id
         FROM report_access_logs
        WHERE report_id = $1`,
      [reportId],
    );
    const actions = logs.rows.map((row) => row.action);
    assert.ok(actions.includes('UPLOAD'));
    assert.ok(actions.includes('VIEW'));
    assert.ok(actions.includes('PROVIDER_VIEW'));
    assert.ok(actions.includes('DENIED'));
    assert.ok(actions.includes('DECRYPT_FAILED'));
    assert.ok(
      logs.rows.some(
        (row) =>
          row.action === 'DENIED' &&
          row.grantee_type === 'DOCTOR' &&
          row.grantee_id === DOCTOR_PROFILE_A,
      ),
    );
    assert.ok(
      logs.rows.some(
        (row) =>
          row.action === 'PROVIDER_VIEW' &&
          row.grantee_type === 'DOCTOR' &&
          row.grantee_id === DOCTOR_PROFILE_A &&
          row.actor_user_id === DOCTOR_USER_A,
      ),
    );
    assert.ok(
      logs.rows.some(
        (row) =>
          row.action === 'PROVIDER_VIEW' &&
          row.grantee_type === 'NUTRITIONIST' &&
          row.grantee_id === NUTRITIONIST_PROFILE_A &&
          row.actor_user_id === NUTRITIONIST_USER_A,
      ),
    );

    const serviceLogs = service.getOutput();
    assert.ok(!serviceLogs.includes(PDF_SECRET_MARKER), 'plaintext must not be logged');
    assert.ok(!serviceLogs.includes(encryptionKey), 'master key must not be logged');
  } finally {
    await stopService(service);
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
