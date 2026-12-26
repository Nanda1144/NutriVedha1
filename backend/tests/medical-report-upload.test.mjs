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
const USER_ID = '44444444-4444-4444-4444-444444444403';
const MEDICAL_PORT = 32525;
const PDF_SECRET_MARKER = 'SECRET_PDF_CONTENT_4a80f1c7';
const PDF_BUFFER = Buffer.from(
  `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Marker (${PDF_SECRET_MARKER}) >>\nendobj\ntrailer\n<<>>\n%%EOF\n`,
  'utf8',
);
const PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const JPEG_BUFFER = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EB//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EB//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EB//2Q==',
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

async function uploadReport(token, { buffer, type, name, fields = {} }) {
  const form = new FormData();
  if (buffer) form.append('file', new Blob([buffer], { type }), name);
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      for (const item of value) form.append(key, item);
    } else {
      form.append(key, value);
    }
  }
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports`, {
    method: 'POST',
    headers,
    body: form,
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function filesIn(dir) {
  try {
    return await fs.readdir(dir);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

test('M1 medical report upload stores only AES-256-GCM envelope encrypted metadata and enforces validation', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `medical_m1_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'medical-m1-temp-'));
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

    const userToken = signToken(USER_ID, 'USER');
    const doctorToken = signToken(USER_ID, 'DOCTOR');

    const unauthenticated = await uploadReport(null, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: 'report.pdf',
      fields: { reportTitle: 'Unauthenticated', reportType: 'Blood Test' },
    });
    assert.equal(unauthenticated.response.status, 401, JSON.stringify(unauthenticated.body));

    const wrongRole = await uploadReport(doctorToken, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: 'report.pdf',
      fields: { reportTitle: 'Doctor Upload', reportType: 'Blood Test' },
    });
    assert.equal(wrongRole.response.status, 403, JSON.stringify(wrongRole.body));

    const missingTitle = await uploadReport(userToken, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: 'report.pdf',
      fields: { reportType: 'Blood Test' },
    });
    assert.equal(missingTitle.response.status, 400, JSON.stringify(missingTitle.body));

    const missingType = await uploadReport(userToken, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: 'report.pdf',
      fields: { reportTitle: 'Missing Type' },
    });
    assert.equal(missingType.response.status, 400, JSON.stringify(missingType.body));

    const invalidDate = await uploadReport(userToken, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: 'report.pdf',
      fields: { reportTitle: 'Bad Date', reportType: 'Blood Test', reportDate: '2026-02-31' },
    });
    assert.equal(invalidDate.response.status, 400, JSON.stringify(invalidDate.body));

    const missingFile = await uploadReport(userToken, {
      fields: { reportTitle: 'No File', reportType: 'Blood Test' },
    });
    assert.equal(missingFile.response.status, 400, JSON.stringify(missingFile.body));

    const invalidMime = await uploadReport(userToken, {
      buffer: Buffer.from('plain text report'),
      type: 'text/plain',
      name: 'notes.txt',
      fields: { reportTitle: 'Invalid Type', reportType: 'Blood Test' },
    });
    assert.equal(invalidMime.response.status, 400, JSON.stringify(invalidMime.body));

    const mismatchedMime = await uploadReport(userToken, {
      buffer: PNG_BUFFER,
      type: 'image/jpeg',
      name: 'fake.jpg',
      fields: { reportTitle: 'Mismatch', reportType: 'Dermatology' },
    });
    assert.equal(mismatchedMime.response.status, 400, JSON.stringify(mismatchedMime.body));

    const corruptImage = await uploadReport(userToken, {
      buffer: Buffer.from('this is not a png file at all'),
      type: 'image/png',
      name: 'corrupt.png',
      fields: { reportTitle: 'Corrupt', reportType: 'Dermatology' },
    });
    assert.equal(corruptImage.response.status, 400, JSON.stringify(corruptImage.body));

    const corruptPdf = await uploadReport(userToken, {
      buffer: Buffer.from('this is not a pdf'),
      type: 'application/pdf',
      name: 'corrupt.pdf',
      fields: { reportTitle: 'Corrupt PDF', reportType: 'Blood Test' },
    });
    assert.equal(corruptPdf.response.status, 400, JSON.stringify(corruptPdf.body));

    const oversized = await uploadReport(userToken, {
      buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 0x41),
      type: 'image/png',
      name: 'huge.png',
      fields: { reportTitle: 'Oversized', reportType: 'Dermatology' },
    });
    assert.equal(oversized.response.status, 400, JSON.stringify(oversized.body));
    assert.match(oversized.body.error.message, /File exceeds|maximum/i);

    const pdfUpload = await uploadReport(userToken, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: '../../evil<script>.pdf',
      fields: {
        reportTitle: '  Annual   Blood Panel <2026>  ',
        reportType: 'Blood Test',
        reportDate: '2026-02-15',
        tags: 'Bloodwork, Follow-up',
      },
    });
    assert.equal(pdfUpload.response.status, 201, JSON.stringify(pdfUpload.body));
    assert.equal(pdfUpload.body.success, true);
    const report = pdfUpload.body.data;
    assert.deepEqual(Object.keys(report).sort(), [
      'dateUploaded',
      'encryptionAlgorithm',
      'fileName',
      'fileSizeBytes',
      'id',
      'isEncrypted',
      'previewSnippet',
      'reportDate',
      'reportTitle',
      'reportType',
      'tags',
      'userId',
    ]);
    assert.equal(report.userId, USER_ID);
    assert.equal(report.reportTitle, 'Annual Blood Panel 2026');
    assert.equal(report.reportType, 'Blood Test');
    assert.equal(report.reportDate, '2026-02-15');
    assert.match(report.dateUploaded, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(report.fileSizeBytes, PDF_BUFFER.length);
    assert.equal(report.fileName, 'evil_script_.pdf');
    assert.equal(report.isEncrypted, true);
    assert.equal(report.encryptionAlgorithm, 'AES-256-GCM');
    assert.deepEqual(report.tags, ['Bloodwork', 'Follow-up']);
    assert.ok(report.previewSnippet);
    const responseJson = JSON.stringify(pdfUpload.body);
    assert.ok(!responseJson.includes(PDF_SECRET_MARKER));
    assert.ok(!responseJson.includes(PDF_BUFFER.toString('base64')));
    assert.ok(!responseJson.includes('encryptedData'));
    assert.ok(!responseJson.includes('wrappedKey'));

    const storedPdf = await scopedClient.query('SELECT * FROM medical_reports WHERE id = $1', [report.id]);
    assert.equal(storedPdf.rows.length, 1);
    const pdfRow = storedPdf.rows[0];
    assert.equal(pdfRow.user_id, USER_ID);
    assert.equal(pdfRow.report_title, 'Annual Blood Panel 2026');
    assert.equal(pdfRow.report_type, 'Blood Test');
    assert.equal(pdfRow.file_name, 'evil_script_.pdf');
    assert.equal(pdfRow.file_type, 'application/pdf');
    assert.equal(Number(pdfRow.file_size_bytes), PDF_BUFFER.length);
    assert.equal(pdfRow.encryption_algorithm, 'AES-256-GCM');
    assert.equal(pdfRow.key_version, 1);
    assert.match(pdfRow.iv, /^[0-9a-f]{24}$/);
    assert.match(pdfRow.auth_tag, /^[0-9a-f]{32}$/);
    assert.match(pdfRow.wrapped_key_iv, /^[0-9a-f]{24}$/);
    assert.match(pdfRow.wrapped_key_auth_tag, /^[0-9a-f]{32}$/);
    assert.ok(pdfRow.wrapped_data_key.length > 20);
    assert.ok(pdfRow.encrypted_data.length > 20);
    assert.notEqual(pdfRow.encrypted_data, PDF_BUFFER.toString('base64'));
    assert.ok(!Buffer.from(pdfRow.encrypted_data, 'base64').equals(PDF_BUFFER));
    assert.ok(!JSON.stringify(pdfRow).includes(PDF_SECRET_MARKER));
    assert.ok(!JSON.stringify(pdfRow).includes(encryptionKey));
    assert.deepEqual(pdfRow.tags, ['Bloodwork', 'Follow-up']);

    const directMasterDecrypt = () => {
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        Buffer.from(encryptionKey, 'hex'),
        Buffer.from(pdfRow.iv, 'hex'),
        { authTagLength: 16 },
      );
      decipher.setAuthTag(Buffer.from(pdfRow.auth_tag, 'hex'));
      return Buffer.concat([
        decipher.update(Buffer.from(pdfRow.encrypted_data, 'base64')),
        decipher.final(),
      ]);
    };
    assert.throws(directMasterDecrypt, 'ciphertext must be encrypted with the wrapped per-file data key');

    const uploadLog = await scopedClient.query(
      `SELECT action, grantee_type, actor_user_id FROM report_access_logs WHERE report_id = $1`,
      [report.id],
    );
    assert.equal(uploadLog.rows.some((row) => row.action === 'UPLOAD' && row.grantee_type === 'USER'), true);

    const downloadPdf = await fetch(
      `http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports/${report.id}`,
      { headers: { Authorization: `Bearer ${userToken}` } },
    );
    assert.equal(downloadPdf.status, 200);
    assert.equal(downloadPdf.headers.get('content-type'), 'application/pdf');
    assert.equal(downloadPdf.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await downloadPdf.arrayBuffer()), PDF_BUFFER);

    const pngUpload = await uploadReport(userToken, {
      buffer: PNG_BUFFER,
      type: 'image/png',
      name: 'derm-scan.png',
      fields: {
        reportTitle: 'Dermatology Scan',
        reportType: 'Dermatology',
        tags: ['Skin', 'Follow-up'],
      },
    });
    assert.equal(pngUpload.response.status, 201, JSON.stringify(pngUpload.body));
    assert.equal(pngUpload.body.data.encryptionAlgorithm, 'AES-256-GCM');
    assert.equal(pngUpload.body.data.fileSizeBytes, PNG_BUFFER.length);
    assert.equal(pngUpload.body.data.fileName, 'derm-scan.png');

    const storedPng = await scopedClient.query('SELECT * FROM medical_reports WHERE id = $1', [pngUpload.body.data.id]);
    const pngRow = storedPng.rows[0];
    assert.match(pngRow.iv, /^[0-9a-f]{24}$/);
    assert.match(pngRow.wrapped_key_iv, /^[0-9a-f]{24}$/);
    assert.notEqual(pngRow.iv, pdfRow.iv);
    assert.notEqual(pngRow.wrapped_key_iv, pdfRow.wrapped_key_iv);
    assert.notEqual(pngRow.encrypted_data, pdfRow.encrypted_data);
    assert.notEqual(pngRow.wrapped_data_key, pdfRow.wrapped_data_key);

    const downloadPng = await fetch(
      `http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports/${pngUpload.body.data.id}`,
      { headers: { Authorization: `Bearer ${userToken}` } },
    );
    assert.equal(downloadPng.status, 200);
    assert.equal(downloadPng.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await downloadPng.arrayBuffer()), PNG_BUFFER);

    const jpegUpload = await uploadReport(userToken, {
      buffer: JPEG_BUFFER,
      type: 'image/jpeg',
      name: 'photo.jpg',
      fields: { reportTitle: 'Photo Report', reportType: 'Dermatology' },
    });
    assert.equal(jpegUpload.response.status, 201, JSON.stringify(jpegUpload.body));

    await scopedClient.query(`
      CREATE OR REPLACE FUNCTION fail_medical_insert() RETURNS trigger AS $$
      BEGIN
        IF NEW.report_title = 'FORCE_STORAGE_FAILURE' THEN
          RAISE EXCEPTION 'forced storage failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_fail_medical_insert BEFORE INSERT ON medical_reports
        FOR EACH ROW EXECUTE FUNCTION fail_medical_insert();
    `);
    const storageFailure = await uploadReport(userToken, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: 'fail.pdf',
      fields: { reportTitle: 'FORCE_STORAGE_FAILURE', reportType: 'Blood Test' },
    });
    assert.equal(storageFailure.response.status, 500, JSON.stringify(storageFailure.body));
    assert.equal(storageFailure.body.success, false);
    await scopedClient.query('DROP TRIGGER trg_fail_medical_insert ON medical_reports');
    await scopedClient.query('DROP FUNCTION fail_medical_insert()');
    const failedRows = await scopedClient.query(
      `SELECT COUNT(*)::int AS total FROM medical_reports WHERE report_title = 'FORCE_STORAGE_FAILURE'`,
    );
    assert.equal(failedRows.rows[0].total, 0);

    await scopedClient.query(`
      CREATE OR REPLACE FUNCTION fail_access_log_insert() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'forced database metadata failure';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_fail_access_log_insert BEFORE INSERT ON report_access_logs
        FOR EACH ROW EXECUTE FUNCTION fail_access_log_insert();
    `);
    const databaseFailure = await uploadReport(userToken, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: 'fail-db.pdf',
      fields: { reportTitle: 'Atomic DB Failure', reportType: 'Blood Test' },
    });
    assert.equal(databaseFailure.response.status, 500, JSON.stringify(databaseFailure.body));
    assert.equal(databaseFailure.body.success, false);
    await scopedClient.query('DROP TRIGGER trg_fail_access_log_insert ON report_access_logs');
    await scopedClient.query('DROP FUNCTION fail_access_log_insert()');
    const atomicRows = await scopedClient.query(
      `SELECT COUNT(*)::int AS total FROM medical_reports WHERE report_title = 'Atomic DB Failure'`,
    );
    assert.equal(atomicRows.rows[0].total, 0, 'metadata insert must roll back when the transaction fails');

    const logs = service.getOutput();
    assert.ok(!logs.includes(PDF_SECRET_MARKER), 'plaintext medical content must not be logged');
    assert.ok(!logs.includes(encryptionKey), 'master encryption key must not be logged');
    assert.ok(!logs.includes(PDF_BUFFER.toString('base64')), 'ciphertext must not be logged');
    assert.deepEqual(await filesIn(tempRoot), [], 'no temporary plaintext files may remain');
  } finally {
    await stopService(service);
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
