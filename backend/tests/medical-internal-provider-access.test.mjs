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
const DOCTOR_USER_B = '88888888-8888-8888-8888-000000000002';
const DOCTOR_PROFILE_A = '77777777-7777-7777-7777-000000000001';
const NUTRITIONIST_USER_A = '88888888-8888-8888-8888-000000000004';
const NUTRITIONIST_PROFILE_A = '99999999-9999-9999-9999-000000000001';
const MEDICAL_PORT = 32530;
const INTERNAL_TOKEN = 'medical-m7-internal-token';
const PDF_SECRET_A = 'M7_SECRET_REPORT_A_93c1';
const PDF_SECRET_B = 'M7_SECRET_REPORT_B_47ac';
const PDF_A = Buffer.from(`%PDF-1.4\n${PDF_SECRET_A}\n%%EOF\n`, 'utf8');
const PDF_B = Buffer.from(`%PDF-1.4\n${PDF_SECRET_B}\n%%EOF\n`, 'utf8');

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

async function uploadReport(token, title, buffer) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'application/pdf' }), `${title}.pdf`);
  form.append('reportTitle', title);
  form.append('reportType', 'Blood Test');
  form.append('reportDate', '2026-05-02');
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
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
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
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status }),
    },
  );
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function internalList(query, token = INTERNAL_TOKEN) {
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/internal/medical/reports${query}`, {
    headers: token ? { 'x-internal-service-token': token } : {},
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function internalGet(reportId, query, token = INTERNAL_TOKEN) {
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/internal/medical/reports/${reportId}${query}`, {
    headers: token ? { 'x-internal-service-token': token } : {},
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

test('M7/M8 internal provider APIs enforce authorization, consent, streaming and audit trails', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `medical_m7_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'medical-m7-temp-'));
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  const internalRequests = [];
  const internalServer = http.createServer((req, res) => {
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
      internalRequests.push({ url: req.url, method: req.method, headers: req.headers, body });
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
         VALUES ('Pending Doctor', 'Pending Doctor', 'General Medicine', 'M7-PENDING-DOC', 0, 'PENDING') RETURNING id`,
      )
    ).rows[0].id;

    await new Promise((resolve) => internalServer.listen(0, '127.0.0.1', resolve));
    const stubPort = internalServer.address().port;

    service = startMedicalService({
      DATABASE_URL: scopedUrl,
      MEDICAL_ENCRYPTION_KEY: encryptionKey,
      MEDICAL_ENCRYPTION_KEY_VERSION: '1',
      UPLOAD_MAX_FILE_SIZE_MB: '5',
      NOTIFICATION_SERVICE_URL: `http://127.0.0.1:${stubPort}`,
      ANALYTICS_SERVICE_URL: `http://127.0.0.1:${stubPort}`,
      TMP: tempRoot,
      TEMP: tempRoot,
      TMPDIR: tempRoot,
    });
    await waitForHealth(service);

    const ownerToken = signToken(USER_A, 'USER');
    const otherOwnerToken = signToken(USER_B, 'USER');
    const uploaded = await uploadReport(ownerToken, 'M7 Report A', PDF_A);
    assert.equal(uploaded.response.status, 201, JSON.stringify(uploaded.body));
    const reportA = uploaded.body.data.id;
    const uploadedOther = await uploadReport(ownerToken, 'M7 Report A2', PDF_A);
    assert.equal(uploadedOther.response.status, 201, JSON.stringify(uploadedOther.body));
    const reportA2 = uploadedOther.body.data.id;
    const uploadedB = await uploadReport(otherOwnerToken, 'M7 Report B', PDF_B);
    assert.equal(uploadedB.response.status, 201, JSON.stringify(uploadedB.body));
    const reportB = uploadedB.body.data.id;
    await scopedClient.query(
      `UPDATE medical_reports
          SET preview_snippet = '<b>M7 preview</b> marker', file_name = 'm7-report-b.pdf'
        WHERE id = $1`,
      [reportB],
    );

    const doctorQuery = `?providerType=DOCTOR&providerId=${DOCTOR_PROFILE_A}`;
    const listQueryA = `${doctorQuery}&patientId=${USER_A}`;
    const listQueryB = `${doctorQuery}&patientId=${USER_B}`;

    const noToken = await internalList(listQueryB, null);
    assert.equal(noToken.response.status, 401, JSON.stringify(noToken.body));
    const badToken = await internalList(listQueryB, 'wrong-token');
    assert.equal(badToken.response.status, 403, JSON.stringify(badToken.body));

    const missingParams = await internalList(`?patientId=${USER_A}`);
    assert.equal(missingParams.response.status, 400, JSON.stringify(missingParams.body));
    const invalidType = await internalList(
      `?patientId=${USER_A}&providerType=ADMIN&providerId=${DOCTOR_PROFILE_A}`,
    );
    assert.equal(invalidType.response.status, 400, JSON.stringify(invalidType.body));
    const invalidPatient = await internalList(
      `?patientId=not-a-uuid&providerType=DOCTOR&providerId=${DOCTOR_PROFILE_A}`,
    );
    assert.equal(invalidPatient.response.status, 400, JSON.stringify(invalidPatient.body));
    const unknownPatient = await internalList(
      `?patientId=00000000-0000-0000-0000-0000000007aa&providerType=DOCTOR&providerId=${DOCTOR_PROFILE_A}`,
    );
    assert.equal(unknownPatient.response.status, 404, JSON.stringify(unknownPatient.body));
    const unapprovedList = await internalList(
      `?patientId=${USER_B}&providerType=DOCTOR&providerId=${pendingDoctorId}`,
    );
    assert.equal(unapprovedList.response.status, 403, JSON.stringify(unapprovedList.body));
    const invalidProviderList = await internalList(
      `?patientId=${USER_B}&providerType=DOCTOR&providerId=${DOCTOR_USER_A}-bad`,
    );
    assert.equal(invalidProviderList.response.status, 403, JSON.stringify(invalidProviderList.body));

    const unauthorizedList = await internalList(listQueryA);
    assert.equal(unauthorizedList.response.status, 403, JSON.stringify(unauthorizedList.body));
    const otherDoctorList = await internalList(
      `?patientId=${USER_A}&providerType=DOCTOR&providerId=${DOCTOR_USER_B}`,
    );
    assert.equal(otherDoctorList.response.status, 403, JSON.stringify(otherDoctorList.body));

    const relatedList = await internalList(listQueryB);
    assert.equal(relatedList.response.status, 200, JSON.stringify(relatedList.body));
    assert.equal(relatedList.body.meta.total, 1);
    const deniedItem = relatedList.body.data[0];
    assert.equal(deniedItem.id, reportB);
    assert.equal(deniedItem.patientId, USER_B);
    assert.equal(deniedItem.accessStatus, 'DENIED');
    assert.equal(deniedItem.previewSnippet, undefined);
    assert.equal(deniedItem.reportTitle, 'M7 Report B');
    assert.equal(deniedItem.fileType, 'application/pdf');
    assert.ok(!JSON.stringify(relatedList.body).includes('encrypted_data'));
    assert.ok(!JSON.stringify(relatedList.body).includes('wrapped_data_key'));
    assert.ok(!JSON.stringify(relatedList.body).includes(PDF_B.toString('base64')));

    const bGrant = await createGrant(otherOwnerToken, reportB, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      accessNote: 'M7 consent for B',
    });
    assert.equal(bGrant.response.status, 201, JSON.stringify(bGrant.body));

    const grantedList = await internalList(listQueryB);
    assert.equal(grantedList.response.status, 200, JSON.stringify(grantedList.body));
    const grantedItem = grantedList.body.data[0];
    assert.equal(grantedItem.accessStatus, 'GRANTED');
    assert.equal(grantedItem.accessNote, 'M7 consent for B');
    assert.equal(grantedItem.previewSnippet, 'bM7 preview/b marker');

    const expiredBGrant = await createGrant(otherOwnerToken, reportB, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    assert.equal(expiredBGrant.response.status, 201, JSON.stringify(expiredBGrant.body));
    const expiredList = await internalList(listQueryB);
    assert.equal(expiredList.response.status, 200, JSON.stringify(expiredList.body));
    assert.equal(expiredList.body.data[0].accessStatus, 'EXPIRED');
    assert.equal(expiredList.body.data[0].previewSnippet, undefined);

    const reactivatedBGrant = await createGrant(otherOwnerToken, reportB, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
    });
    assert.equal(reactivatedBGrant.response.status, 201, JSON.stringify(reactivatedBGrant.body));
    const revokedBGrant = await updateGrant(
      otherOwnerToken,
      reportB,
      reactivatedBGrant.body.data.id,
      'REVOKED',
    );
    assert.equal(revokedBGrant.response.status, 200, JSON.stringify(revokedBGrant.body));
    const revokedList = await internalList(listQueryB);
    assert.equal(revokedList.response.status, 200, JSON.stringify(revokedList.body));
    assert.equal(revokedList.body.data[0].accessStatus, 'DENIED');

    const userProviderList = await internalList(
      `?patientId=${USER_B}&providerType=DOCTOR&providerId=${DOCTOR_USER_A}`,
    );
    assert.equal(userProviderList.response.status, 200, JSON.stringify(userProviderList.body));

    const nutritionistBQuery = `?providerType=NUTRITIONIST&providerId=${NUTRITIONIST_PROFILE_A}&patientId=${USER_B}`;
    const nutritionistBList = await internalList(nutritionistBQuery);
    assert.equal(nutritionistBList.response.status, 200, JSON.stringify(nutritionistBList.body));
    assert.equal(nutritionistBList.body.data[0].accessStatus, 'DENIED');

    const missingGetParams = await internalGet(reportA, `?providerType=DOCTOR`);
    assert.equal(missingGetParams.response.status, 400, JSON.stringify(missingGetParams.body));
    const invalidGetType = await internalGet(reportA, `?providerType=USER&providerId=${DOCTOR_USER_A}`);
    assert.equal(invalidGetType.response.status, 400, JSON.stringify(invalidGetType.body));
    const unapprovedGet = await internalGet(
      reportA,
      `?providerType=DOCTOR&providerId=${pendingDoctorId}`,
    );
    assert.equal(unapprovedGet.response.status, 403, JSON.stringify(unapprovedGet.body));
    const unknownGet = await internalGet(
      '00000000-0000-0000-0000-0000000007ff',
      doctorQuery,
    );
    assert.equal(unknownGet.response.status, 404, JSON.stringify(unknownGet.body));

    const noGrantGet = await internalGet(reportA, doctorQuery);
    assert.equal(noGrantGet.response.status, 403, JSON.stringify(noGrantGet.body));
    assert.equal(noGrantGet.body.success, false);
    assert.ok(!noGrantGet.buffer.toString('utf8').includes(PDF_SECRET_A));
    const careOnlyGet = await internalGet(reportB, doctorQuery);
    assert.equal(careOnlyGet.response.status, 403, JSON.stringify(careOnlyGet.body));

    const grantA = await createGrant(ownerToken, reportA, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      accessNote: 'M8 doctor consent',
    });
    assert.equal(grantA.response.status, 201, JSON.stringify(grantA.body));

    const doctorGet = await internalGet(reportA, doctorQuery);
    assert.equal(doctorGet.response.status, 200, JSON.stringify(doctorGet.body));
    assert.deepEqual(doctorGet.buffer, PDF_A);
    assert.equal(doctorGet.headers.get('content-type'), 'application/pdf');
    assert.match(doctorGet.headers.get('content-disposition') ?? '', /^inline; filename="M7_Report_A\.pdf"$/);
    assert.equal(doctorGet.headers.get('cache-control'), 'no-store');
    assert.equal(doctorGet.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(doctorGet.headers.get('content-length'), String(PDF_A.length));
    assert.ok(!doctorGet.buffer.toString('utf8').includes('contentBase64'));
    assert.ok(!doctorGet.buffer.toString('utf8').includes('encrypted_data'));

    const userProviderGet = await internalGet(
      reportA,
      `?providerType=DOCTOR&providerId=${DOCTOR_USER_A}`,
    );
    assert.equal(userProviderGet.response.status, 200, JSON.stringify(userProviderGet.body));
    assert.deepEqual(userProviderGet.buffer, PDF_A);

    const crossReportGet = await internalGet(reportA2, doctorQuery);
    assert.equal(crossReportGet.response.status, 403, JSON.stringify(crossReportGet.body));

    const grantedListA = await internalList(listQueryA);
    assert.equal(grantedListA.response.status, 200, JSON.stringify(grantedListA.body));
    assert.equal(grantedListA.body.meta.total, 2);
    const reportAItem = grantedListA.body.data.find((item) => item.id === reportA);
    const reportA2Item = grantedListA.body.data.find((item) => item.id === reportA2);
    assert.equal(reportAItem?.accessStatus, 'GRANTED');
    assert.equal(reportAItem?.accessNote, 'M8 doctor consent');
    assert.equal(reportA2Item?.accessStatus, 'DENIED');

    const originalRow = (
      await scopedClient.query(
        'SELECT auth_tag, file_name, file_type FROM medical_reports WHERE id = $1',
        [reportA],
      )
    ).rows[0];
    const tamperedTag = `${originalRow.auth_tag[0] === '0' ? '1' : '0'}${originalRow.auth_tag.slice(1)}`;
    await scopedClient.query('UPDATE medical_reports SET auth_tag = $2 WHERE id = $1', [reportA, tamperedTag]);
    const tamperedGet = await internalGet(reportA, doctorQuery);
    assert.equal(tamperedGet.response.status, 409, JSON.stringify(tamperedGet.body));
    assert.equal(tamperedGet.body.success, false);
    assert.ok(!tamperedGet.buffer.toString('utf8').includes(PDF_SECRET_A));
    await scopedClient.query('UPDATE medical_reports SET auth_tag = $2 WHERE id = $1', [
      reportA,
      originalRow.auth_tag,
    ]);

    await scopedClient.query(
      `UPDATE medical_reports
          SET file_name = $2, file_type = $3
        WHERE id = $1`,
      [reportA, '../../etc/passwd\r\nX-Injected: yes.pdf', 'text/html; charset=utf-8'],
    );
    const unsafeGet = await internalGet(reportA, doctorQuery);
    assert.equal(unsafeGet.response.status, 200, JSON.stringify(unsafeGet.body));
    assert.deepEqual(unsafeGet.buffer, PDF_A);
    assert.equal(unsafeGet.headers.get('content-type'), 'application/octet-stream');
    const disposition = unsafeGet.headers.get('content-disposition') ?? '';
    assert.ok(!disposition.includes('..'));
    assert.ok(!disposition.includes('/'));
    assert.ok(!disposition.includes('\r'));
    assert.ok(!disposition.includes('\n'));
    assert.match(disposition, /^inline; filename="[a-zA-Z0-9._-]+"$/);
    await scopedClient.query(
      'UPDATE medical_reports SET file_name = $2, file_type = $3 WHERE id = $1',
      [reportA, originalRow.file_name, originalRow.file_type],
    );

    const revokedGrant = await updateGrant(ownerToken, reportA, grantA.body.data.id, 'REVOKED');
    assert.equal(revokedGrant.response.status, 200, JSON.stringify(revokedGrant.body));
    const revokedGet = await internalGet(reportA, doctorQuery);
    assert.equal(revokedGet.response.status, 403, JSON.stringify(revokedGet.body));

    const expiredGrant = await createGrant(ownerToken, reportA, {
      granteeType: 'DOCTOR',
      granteeId: DOCTOR_PROFILE_A,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    assert.equal(expiredGrant.response.status, 201, JSON.stringify(expiredGrant.body));
    const expiredGet = await internalGet(reportA, doctorQuery);
    assert.equal(expiredGet.response.status, 403, JSON.stringify(expiredGet.body));
    assert.match(expiredGet.body.error.message, /expired/i);

    const nutritionistGrant = await createGrant(ownerToken, reportA, {
      granteeType: 'NUTRITIONIST',
      granteeId: NUTRITIONIST_PROFILE_A,
    });
    assert.equal(nutritionistGrant.response.status, 201, JSON.stringify(nutritionistGrant.body));
    const nutritionistGet = await internalGet(
      reportA,
      `?providerType=NUTRITIONIST&providerId=${NUTRITIONIST_PROFILE_A}`,
    );
    assert.equal(nutritionistGet.response.status, 200, JSON.stringify(nutritionistGet.body));
    assert.deepEqual(nutritionistGet.buffer, PDF_A);

    const providerLogs = await scopedClient.query(
      `SELECT action, grantee_type, grantee_id, actor_user_id
         FROM report_access_logs
        WHERE report_id = ANY($1::uuid[])
        ORDER BY id`,
      [[reportA, reportA2, reportB]],
    );
    const logRows = providerLogs.rows;
    assert.ok(
      logRows.some(
        (row) =>
          row.action === 'PROVIDER_VIEW' &&
          row.grantee_type === 'DOCTOR' &&
          row.grantee_id === DOCTOR_PROFILE_A &&
          row.actor_user_id === DOCTOR_USER_A,
      ),
      'successful provider retrieval must be logged with the provider identity',
    );
    assert.ok(
      logRows.some(
        (row) =>
          row.action === 'PROVIDER_VIEW' &&
          row.grantee_type === 'NUTRITIONIST' &&
          row.grantee_id === NUTRITIONIST_PROFILE_A &&
          row.actor_user_id === NUTRITIONIST_USER_A,
      ),
    );
    assert.ok(
      logRows.some(
        (row) =>
          row.action === 'DECRYPT_FAILED' &&
          row.grantee_type === 'DOCTOR' &&
          row.grantee_id === DOCTOR_PROFILE_A,
      ),
    );
    assert.ok(
      logRows.some(
        (row) =>
          row.action === 'DENIED' &&
          row.grantee_type === 'DOCTOR' &&
          row.grantee_id === DOCTOR_PROFILE_A,
      ),
    );

    const auditDeadline = Date.now() + 3000;
    let providerAudit = null;
    while (Date.now() < auditDeadline) {
      providerAudit = internalRequests.find(
        (entry) =>
          entry.url === '/internal/analytics/audit-logs' &&
          entry.body?.action === 'MEDICAL_REPORT_PROVIDER_VIEW' &&
          entry.body?.targetId === reportA,
      );
      if (providerAudit) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(providerAudit, 'provider retrieval must emit an audit event');
    assert.equal(providerAudit.method, 'POST');
    assert.equal(providerAudit.headers['x-internal-service-token'], INTERNAL_TOKEN);
    assert.equal(providerAudit.body.actorId, DOCTOR_USER_A);
    assert.equal(providerAudit.body.actorRole, 'DOCTOR');
    assert.equal(providerAudit.body.targetType, 'medical_report');
    assert.equal(providerAudit.body.metadata.providerId, DOCTOR_PROFILE_A);
    assert.ok(!JSON.stringify(providerAudit).includes(PDF_SECRET_A));
    assert.ok(!JSON.stringify(providerAudit).includes('encrypted_data'));

    const serviceLogs = service.getOutput();
    assert.ok(!serviceLogs.includes(PDF_SECRET_A), 'plaintext must not be logged');
    assert.ok(!serviceLogs.includes(PDF_SECRET_B), 'plaintext must not be logged');
    assert.ok(!serviceLogs.includes(encryptionKey), 'master key must not be logged');
    assert.ok(!serviceLogs.includes(PDF_A.toString('base64')), 'ciphertext must not be logged');
  } finally {
    await stopService(service);
    await new Promise((resolve) => internalServer.close(resolve));
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
