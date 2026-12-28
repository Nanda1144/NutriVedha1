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
const DOCTOR_PROFILE_A = '77777777-7777-7777-7777-000000000001';
const MEDICAL_PORT = 32528;
const INTERNAL_TOKEN = 'medical-m4-internal-token';
const PDF_SECRET_MARKER = 'M4_SECRET_PDF_CONTENT_31b9e6';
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
      TRUST_GATEWAY_HEADERS: 'false',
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

async function uploadReport(token, reportTitle) {
  const form = new FormData();
  form.append('file', new Blob([PDF_BUFFER], { type: 'application/pdf' }), 'report.pdf');
  form.append('reportTitle', reportTitle);
  form.append('reportType', 'Blood Test');
  form.append('reportDate', '2026-03-12');
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function createGrant(token, reportId) {
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports/${reportId}/grants`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ granteeType: 'DOCTOR', granteeId: DOCTOR_PROFILE_A }),
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function deleteReport(token, reportId) {
  const response = await fetch(
    `http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports/${reportId ?? '00000000-0000-0000-0000-000000000000'}`,
    {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    },
  );
  const body = await response.json().catch(() => null);
  return { response, body };
}

test('M4 deletes reports transactionally with active-grant revocation, rollback safety, audit and repeat-delete handling', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `medical_m4_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'medical-m4-temp-'));
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const scopedClient = new pg.Client({ connectionString: scopedUrl });
  const auditRequests = [];
  const auditServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      let body = null;
      try {
        body = JSON.parse(raw || 'null');
      } catch {
        body = null;
      }
      auditRequests.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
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

    await new Promise((resolve) => auditServer.listen(0, '127.0.0.1', resolve));
    const auditPort = auditServer.address().port;

    service = startMedicalService({
      DATABASE_URL: scopedUrl,
      MEDICAL_ENCRYPTION_KEY: encryptionKey,
      MEDICAL_ENCRYPTION_KEY_VERSION: '1',
      UPLOAD_MAX_FILE_SIZE_MB: '5',
      ANALYTICS_SERVICE_URL: `http://127.0.0.1:${auditPort}`,
      TMP: tempRoot,
      TEMP: tempRoot,
      TMPDIR: tempRoot,
    });
    await waitForHealth(service);

    const ownerToken = signToken(USER_A, 'USER');
    const otherOwnerToken = signToken(USER_B, 'USER');

    const uploaded = await uploadReport(ownerToken, 'M4 Deletable Report');
    assert.equal(uploaded.response.status, 201, JSON.stringify(uploaded.body));
    const reportId = uploaded.body.data.id;

    const grant = await createGrant(ownerToken, reportId);
    assert.equal(grant.response.status, 201, JSON.stringify(grant.body));

    const unauth = await deleteReport(null, reportId);
    assert.equal(unauth.response.status, 401, JSON.stringify(unauth.body));

    const nonOwner = await deleteReport(otherOwnerToken, reportId);
    assert.equal(nonOwner.response.status, 403, JSON.stringify(nonOwner.body));
    const stillPresent = await scopedClient.query('SELECT id FROM medical_reports WHERE id = $1', [reportId]);
    assert.equal(stillPresent.rows.length, 1, 'non-owner delete must not remove the report');

    const unknown = await deleteReport(ownerToken, '00000000-0000-0000-0000-0000000000ff');
    assert.equal(unknown.response.status, 404, JSON.stringify(unknown.body));

    await scopedClient.query(`
      CREATE OR REPLACE FUNCTION fail_grant_revoke() RETURNS trigger AS $$
      BEGIN
        IF NEW.status = 'REVOKED' THEN
          RAISE EXCEPTION 'forced grant revocation failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_fail_grant_revoke BEFORE UPDATE ON report_access_grants
        FOR EACH ROW EXECUTE FUNCTION fail_grant_revoke();
    `);
    const grantRollback = await deleteReport(ownerToken, reportId);
    assert.equal(grantRollback.response.status, 500, JSON.stringify(grantRollback.body));
    assert.equal(grantRollback.body.success, false);
    await scopedClient.query('DROP TRIGGER trg_fail_grant_revoke ON report_access_grants');
    await scopedClient.query('DROP FUNCTION fail_grant_revoke()');
    const afterGrantRollback = await scopedClient.query(
      'SELECT status FROM report_access_grants WHERE report_id = $1',
      [reportId],
    );
    assert.deepEqual(afterGrantRollback.rows.map((row) => row.status), ['GRANTED']);
    const reportAfterGrantRollback = await scopedClient.query('SELECT id FROM medical_reports WHERE id = $1', [reportId]);
    assert.equal(reportAfterGrantRollback.rows.length, 1, 'report must remain after transaction rollback');

    await scopedClient.query(`
      CREATE OR REPLACE FUNCTION fail_report_delete() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'forced object storage deletion failure';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_fail_report_delete BEFORE DELETE ON medical_reports
        FOR EACH ROW EXECUTE FUNCTION fail_report_delete();
    `);
    const storageFailure = await deleteReport(ownerToken, reportId);
    assert.equal(storageFailure.response.status, 500, JSON.stringify(storageFailure.body));
    assert.equal(storageFailure.body.success, false);
    await scopedClient.query('DROP TRIGGER trg_fail_report_delete ON medical_reports');
    await scopedClient.query('DROP FUNCTION fail_report_delete()');
    const afterStorageFailure = await scopedClient.query(
      'SELECT status FROM report_access_grants WHERE report_id = $1',
      [reportId],
    );
    assert.deepEqual(afterStorageFailure.rows.map((row) => row.status), ['GRANTED']);
    const reportAfterStorageFailure = await scopedClient.query('SELECT id FROM medical_reports WHERE id = $1', [reportId]);
    assert.equal(reportAfterStorageFailure.rows.length, 1, 'report must remain when storage deletion fails');

    const deleted = await deleteReport(ownerToken, reportId);
    assert.equal(deleted.response.status, 200, JSON.stringify(deleted.body));
    assert.equal(deleted.body.success, true);
    assert.equal(deleted.body.data.deleted, true);
    const remainingReport = await scopedClient.query('SELECT id FROM medical_reports WHERE id = $1', [reportId]);
    assert.equal(remainingReport.rows.length, 0);
    const remainingGrants = await scopedClient.query('SELECT id FROM report_access_grants WHERE report_id = $1', [reportId]);
    assert.equal(remainingGrants.rows.length, 0, 'active grants must be revoked/removed with the report');
    const remainingLogs = await scopedClient.query('SELECT id FROM report_access_logs WHERE report_id = $1', [reportId]);
    assert.equal(remainingLogs.rows.length, 0);

    const repeated = await deleteReport(ownerToken, reportId);
    assert.equal(repeated.response.status, 404, JSON.stringify(repeated.body));

    const auditDeadline = Date.now() + 3000;
    let deleteAudit = null;
    while (Date.now() < auditDeadline) {
      deleteAudit = auditRequests.find(
        (entry) =>
          entry.url === '/internal/analytics/audit-logs' &&
          entry.body?.action === 'MEDICAL_REPORT_DELETE' &&
          entry.body?.targetId === reportId,
      );
      if (deleteAudit) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(deleteAudit, 'deletion must emit an audit event through the internal analytics API');
    assert.equal(deleteAudit.method, 'POST');
    assert.equal(deleteAudit.headers['x-internal-service-token'], INTERNAL_TOKEN);
    assert.equal(deleteAudit.body.actorId, USER_A);
    assert.equal(deleteAudit.body.actorRole, 'USER');
    assert.equal(deleteAudit.body.targetType, 'medical_report');

    const otherUpload = await uploadReport(ownerToken, 'M4 Simple Delete');
    assert.equal(otherUpload.response.status, 201, JSON.stringify(otherUpload.body));
    const simpleId = otherUpload.body.data.id;
    const simpleDelete = await deleteReport(ownerToken, simpleId);
    assert.equal(simpleDelete.response.status, 200, JSON.stringify(simpleDelete.body));
    const simpleRepeat = await deleteReport(ownerToken, simpleId);
    assert.equal(simpleRepeat.response.status, 404, JSON.stringify(simpleRepeat.body));

    const logs = service.getOutput();
    assert.ok(!logs.includes(PDF_SECRET_MARKER), 'plaintext must not be logged');
    assert.ok(!logs.includes(encryptionKey), 'encryption key must not be logged');
    assert.ok(!logs.includes(PDF_BUFFER.toString('base64')), 'ciphertext must not be logged');
  } finally {
    await stopService(service);
    await new Promise((resolve) => auditServer.close(resolve));
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
