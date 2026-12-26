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
const MEDICAL_PORT = 32526;

const REPORT_KEYS = [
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

async function listReports(token, query = '') {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(`http://127.0.0.1:${MEDICAL_PORT}/api/v1/medical/reports${query}`, { headers });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function insertReport(client, data) {
  const result = await client.query(
    `INSERT INTO medical_reports
       (user_id, report_title, report_type, report_date, file_name, file_type, file_size_bytes,
        encrypted_data, iv, auth_tag, preview_snippet, tags, uploaded_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING id`,
    [
      data.userId,
      data.title,
      data.type,
      data.reportDate ?? null,
      data.fileName,
      data.fileType ?? 'application/pdf',
      data.size,
      data.encryptedData ?? `ENCRYPTED_SECRET_${data.title}`,
      '0123456789abcdef01234567',
      '0123456789abcdef0123456789abcdef',
      data.preview ?? 'Secure encrypted document stored with AES-256-GCM authenticated envelope encryption.',
      data.tags ?? [],
      data.uploadedAt,
    ],
  );
  return result.rows[0].id;
}

function assertNoEncryptionMaterial(payload) {
  const json = JSON.stringify(payload);
  assert.ok(!json.includes('ENCRYPTED_SECRET_'), 'ciphertext must never be returned');
  assert.ok(!json.includes('encryptedData'), 'ciphertext field must never be returned');
  assert.ok(!json.includes('encrypted_data'), 'ciphertext column must never be returned');
  assert.ok(!json.includes('wrappedKey'), 'wrapped key field must never be returned');
  assert.ok(!json.includes('wrapped_data_key'), 'wrapped key column must never be returned');
  assert.ok(!json.includes('auth_tag'), 'authentication tag must never be returned');
  assert.ok(!json.includes('"iv"'), 'iv must never be returned');
  assert.ok(!json.includes('0123456789abcdef01234567'), 'raw iv must never be returned');
  assert.ok(!json.includes('0123456789abcdef0123456789abcdef'), 'raw auth tag must never be returned');
}

test('M2 medical report listing filters, sorts, paginates, and isolates metadata without decryption', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `medical_m2_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'medical-m2-temp-'));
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

    const bloodPanelId = await insertReport(scopedClient, {
      userId: USER_A,
      title: 'Annual Blood Panel',
      type: 'Blood Test',
      reportDate: '2026-01-10',
      fileName: 'blood-panel.pdf',
      size: 1000,
      tags: ['Bloodwork', 'Annual'],
      preview: 'Safe summary preview',
      uploadedAt: '2026-01-11T10:00:00Z',
    });
    const dermScanId = await insertReport(scopedClient, {
      userId: USER_A,
      title: 'Dermatology Scan',
      type: 'Dermatology',
      reportDate: '2026-02-15',
      fileName: 'derm-scan.png',
      fileType: 'image/png',
      size: 500,
      tags: ['Skin', 'Follow-up'],
      uploadedAt: '2026-02-16T10:00:00Z',
    });
    const chestXrayId = await insertReport(scopedClient, {
      userId: USER_A,
      title: 'Chest X-Ray',
      type: 'Imaging',
      reportDate: null,
      fileName: 'chest-xray.pdf',
      size: 300,
      tags: ['Chest', 'Routine'],
      preview: '<script>alert(1)</script> Safe chest preview',
      uploadedAt: '2026-03-01T10:00:00Z',
    });
    const allergyId = await insertReport(scopedClient, {
      userId: USER_A,
      title: 'Allergy Bloodwork',
      type: 'Blood Test',
      reportDate: '2025-12-20',
      fileName: 'allergy.pdf',
      size: 700,
      tags: ['Allergy', 'Bloodwork'],
      uploadedAt: '2025-12-21T10:00:00Z',
    });
    const otherUserReportId = await insertReport(scopedClient, {
      userId: USER_B,
      title: 'Private Blood Panel',
      type: 'Blood Test',
      reportDate: '2026-01-10',
      fileName: 'private-blood.pdf',
      size: 900,
      tags: ['Bloodwork', 'Private'],
      uploadedAt: '2026-01-12T10:00:00Z',
    });

    const userToken = signToken(USER_A, 'USER');
    const otherUserToken = signToken(USER_B, 'USER');
    const doctorToken = signToken(USER_A, 'DOCTOR');

    const unauthenticated = await listReports(null);
    assert.equal(unauthenticated.response.status, 401, JSON.stringify(unauthenticated.body));
    const wrongRole = await listReports(doctorToken);
    assert.equal(wrongRole.response.status, 403, JSON.stringify(wrongRole.body));

    const defaultList = await listReports(userToken);
    assert.equal(defaultList.response.status, 200, JSON.stringify(defaultList.body));
    assert.equal(defaultList.body.success, true);
    assert.equal(defaultList.body.data.length, 4);
    assert.deepEqual(
      defaultList.body.data.map((report) => report.id),
      [chestXrayId, dermScanId, bloodPanelId, allergyId],
    );
    assert.equal(defaultList.body.meta.total, 4);
    assert.equal(defaultList.body.meta.page, 1);
    assert.equal(defaultList.body.meta.pageSize, 20);
    assert.equal(defaultList.body.meta.limit, 20);
    assert.equal(defaultList.body.meta.offset, 0);
    assert.equal(defaultList.body.meta.totalPages, 1);
    assertNoEncryptionMaterial(defaultList.body);
    assert.ok(!JSON.stringify(defaultList.body).includes('Private Blood Panel'));
    assert.ok(!JSON.stringify(defaultList.body).includes(otherUserReportId));

    const first = defaultList.body.data.find((report) => report.id === bloodPanelId);
    assert.deepEqual(Object.keys(first).sort(), REPORT_KEYS);
    assert.equal(first.userId, USER_A);
    assert.equal(first.reportTitle, 'Annual Blood Panel');
    assert.equal(first.reportType, 'Blood Test');
    assert.equal(first.reportDate, '2026-01-10');
    assert.equal(first.dateUploaded, '2026-01-11');
    assert.equal(first.fileName, 'blood-panel.pdf');
    assert.equal(first.fileSizeBytes, 1000);
    assert.equal(first.isEncrypted, true);
    assert.equal(first.encryptionAlgorithm, 'AES-256-GCM');
    assert.equal(first.previewSnippet, 'Safe summary preview');
    assert.deepEqual(first.tags, ['Bloodwork', 'Annual']);
    assert.equal(defaultList.body.data.find((report) => report.id === chestXrayId).reportDate, undefined);
    const sanitizedPreview = defaultList.body.data.find((report) => report.id === chestXrayId).previewSnippet;
    assert.ok(sanitizedPreview);
    assert.ok(!sanitizedPreview.includes('<'));
    assert.ok(!sanitizedPreview.includes('>'));

    const searchByTitle = await listReports(userToken, '?search=Annual');
    assert.equal(searchByTitle.response.status, 200);
    assert.deepEqual(searchByTitle.body.data.map((report) => report.id), [bloodPanelId]);
    assert.equal(searchByTitle.body.meta.total, 1);

    const searchByTag = await listReports(userToken, '?search=Skin');
    assert.deepEqual(searchByTag.body.data.map((report) => report.id), [dermScanId]);

    const searchByTypeAndFile = await listReports(userToken, '?q=Blood');
    assert.deepEqual(
      searchByTypeAndFile.body.data.map((report) => report.id).sort(),
      [bloodPanelId, allergyId].sort(),
    );
    assert.ok(!JSON.stringify(searchByTypeAndFile.body).includes(otherUserReportId));

    const literalWildcardSearch = await listReports(userToken, '?search=%25');
    assert.equal(literalWildcardSearch.response.status, 200);
    assert.deepEqual(literalWildcardSearch.body.data, []);
    assert.equal(literalWildcardSearch.body.meta.total, 0);

    const typeFilter = await listReports(userToken, '?reportType=Blood%20Test');
    assert.deepEqual(typeFilter.body.data.map((report) => report.id).sort(), [bloodPanelId, allergyId].sort());
    assert.equal(typeFilter.body.meta.total, 2);

    const typeAliasFilter = await listReports(userToken, '?type=Dermatology');
    assert.deepEqual(typeAliasFilter.body.data.map((report) => report.id), [dermScanId]);

    const allTypeFilter = await listReports(userToken, '?reportType=All');
    assert.equal(allTypeFilter.body.data.length, 4);

    const exactDateFilter = await listReports(userToken, '?date=2026-02-15');
    assert.deepEqual(exactDateFilter.body.data.map((report) => report.id), [dermScanId]);
    assert.equal(exactDateFilter.body.meta.total, 1);

    const fromToDateFilter = await listReports(userToken, '?dateFrom=2026-01-01&dateTo=2026-01-31');
    assert.deepEqual(fromToDateFilter.body.data.map((report) => report.id), [bloodPanelId]);
    assert.equal(fromToDateFilter.body.meta.total, 1);

    const dateAliasFilter = await listReports(userToken, '?from=2025-12-01&to=2025-12-31');
    assert.deepEqual(dateAliasFilter.body.data.map((report) => report.id), [allergyId]);

    const uploadedDateFallback = await listReports(userToken, '?startDate=2026-03-01&endDate=2026-03-01');
    assert.deepEqual(uploadedDateFallback.body.data.map((report) => report.id), [chestXrayId]);

    const invalidDate = await listReports(userToken, '?dateFrom=2026-02-31');
    assert.equal(invalidDate.response.status, 400, JSON.stringify(invalidDate.body));
    const reversedRange = await listReports(userToken, '?dateFrom=2026-03-01&dateTo=2026-01-01');
    assert.equal(reversedRange.response.status, 400, JSON.stringify(reversedRange.body));

    const titleAsc = await listReports(userToken, '?sortBy=reportTitle&order=asc');
    assert.deepEqual(
      titleAsc.body.data.map((report) => report.reportTitle),
      ['Allergy Bloodwork', 'Annual Blood Panel', 'Chest X-Ray', 'Dermatology Scan'],
    );

    const sizeDesc = await listReports(userToken, '?sortBy=fileSizeBytes&order=desc');
    assert.deepEqual(
      sizeDesc.body.data.map((report) => report.id),
      [bloodPanelId, allergyId, dermScanId, chestXrayId],
    );

    const dateAsc = await listReports(userToken, '?sort=dateUploaded&order=asc');
    assert.deepEqual(
      dateAsc.body.data.map((report) => report.id),
      [allergyId, bloodPanelId, dermScanId, chestXrayId],
    );

    const combinedSortAlias = await listReports(userToken, '?sort=report_date:asc&order=asc');
    assert.deepEqual(
      combinedSortAlias.body.data.map((report) => report.id),
      [allergyId, bloodPanelId, dermScanId, chestXrayId],
    );

    const invalidSort = await listReports(userToken, '?sortBy=encrypted_data&order=asc');
    assert.equal(invalidSort.response.status, 400, JSON.stringify(invalidSort.body));
    const invalidOrder = await listReports(userToken, '?sortBy=reportTitle&order=sideways');
    assert.equal(invalidOrder.response.status, 400, JSON.stringify(invalidOrder.body));

    const pageTwo = await listReports(userToken, '?page=2&limit=2');
    assert.equal(pageTwo.response.status, 200);
    assert.deepEqual(pageTwo.body.data.map((report) => report.id), [bloodPanelId, allergyId]);
    assert.equal(pageTwo.body.meta.total, 4);
    assert.equal(pageTwo.body.meta.page, 2);
    assert.equal(pageTwo.body.meta.pageSize, 2);
    assert.equal(pageTwo.body.meta.limit, 2);
    assert.equal(pageTwo.body.meta.offset, 2);
    assert.equal(pageTwo.body.meta.totalPages, 2);

    const offsetPage = await listReports(userToken, '?limit=2&offset=2');
    assert.deepEqual(offsetPage.body.data.map((report) => report.id), [bloodPanelId, allergyId]);
    assert.equal(offsetPage.body.meta.page, 2);
    assert.equal(offsetPage.body.meta.offset, 2);
    assert.equal(offsetPage.body.meta.totalPages, 2);

    const emptyPage = await listReports(userToken, '?page=3&limit=2');
    assert.equal(emptyPage.response.status, 200);
    assert.deepEqual(emptyPage.body.data, []);
    assert.equal(emptyPage.body.meta.total, 4);
    assert.equal(emptyPage.body.meta.offset, 4);
    assert.equal(emptyPage.body.meta.totalPages, 2);

    const mismatchedPagination = await listReports(userToken, '?page=2&limit=2&offset=1');
    assert.equal(mismatchedPagination.response.status, 400, JSON.stringify(mismatchedPagination.body));
    const excessiveLimit = await listReports(userToken, '?limit=101');
    assert.equal(excessiveLimit.response.status, 400, JSON.stringify(excessiveLimit.body));
    const zeroPage = await listReports(userToken, '?page=0');
    assert.equal(zeroPage.response.status, 400, JSON.stringify(zeroPage.body));

    const combined = await listReports(
      userToken,
      '?search=Blood&reportType=Blood%20Test&dateFrom=2025-12-01&dateTo=2026-01-31&sortBy=reportTitle&order=asc&limit=1&page=1',
    );
    assert.equal(combined.response.status, 200, JSON.stringify(combined.body));
    assert.deepEqual(combined.body.data.map((report) => report.id), [allergyId]);
    assert.equal(combined.body.meta.total, 2);
    assert.equal(combined.body.meta.totalPages, 2);

    const otherUserList = await listReports(otherUserToken);
    assert.equal(otherUserList.response.status, 200);
    assert.deepEqual(otherUserList.body.data.map((report) => report.id), [otherUserReportId]);
    assert.equal(otherUserList.body.meta.total, 1);

    const accessLogs = await scopedClient.query('SELECT COUNT(*)::int AS total FROM report_access_logs');
    assert.equal(accessLogs.rows[0].total, 0, 'listing metadata must not decrypt or log report access');
  } finally {
    await stopService(service);
    await scopedClient.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
