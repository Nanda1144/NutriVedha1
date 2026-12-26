import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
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
const PORT = 32537;
const NUTRITIONIST_USER_A = '88888888-8888-8888-8888-000000000004';
const NUTRITIONIST_USER_B = '88888888-8888-8888-8888-000000000005';
const NUTRITIONIST_PROFILE_A = '99999999-9999-9999-9999-000000000001';
const NUTRITIONIST_PROFILE_B = '99999999-9999-9999-9999-000000000002';
const PATIENT_ID = '44444444-4444-4444-4444-444444444401';
const ADMIN_ID = '33333333-3333-3333-3333-333333333301';
const MAX_UPLOAD_BYTES = 1024 * 1024;

const REQUIRED_DOCUMENTS = [
  'Registration Certificate',
  'Qualification Degree',
  'Government ID Proof',
  'Professional Certification',
];

const PDF_BUFFER = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Marker (N1_PRIVATE_DOCUMENT_SECRET) >>\nendobj\ntrailer\n<<>>\n%%EOF\n',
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

function signToken(sub, role = 'USER', email = `${role.toLowerCase()}@nutrivedha.local`) {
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

function startService(databaseUrl, mockPort, uploadDir) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.join(backendDir, 'services/nutritionist'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: databaseUrl,
      PORT: String(PORT),
      NUTRITIONIST_SERVICE_PORT: String(PORT),
      TRUST_GATEWAY_HEADERS: 'false',
      NOTIFICATION_SERVICE_URL: `http://127.0.0.1:${mockPort}`,
      ANALYTICS_SERVICE_URL: `http://127.0.0.1:${mockPort}`,
      INTERNAL_SERVICE_TOKEN: 'test-internal-token',
      INTERNAL_CALL_TIMEOUT_MS: '2000',
      NUTRITIONIST_DOC_MAX_MB: '1',
      NUTRITIONIST_DOC_UPLOAD_DIR: uploadDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let output = '';
  const collect = (chunk) => {
    output += chunk.toString();
    if (output.length > 50_000) output = output.slice(-25_000);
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
      throw new Error(`nutritionist service exited (${service.child.exitCode})\n${service.getOutput()}`);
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
  throw new Error(`nutritionist service health timeout: ${problem}\n${service.getOutput()}`);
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

async function apiRequest(method, urlPath, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`http://127.0.0.1:${PORT}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { response, status: response.status, body: parsed };
}

async function uploadDocument(token, { buffer, type, name, fields = {} } = {}) {
  const form = new FormData();
  if (buffer) form.append('file', new Blob([buffer], { type }), name);
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) form.append(key, String(value));
  }
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`http://127.0.0.1:${PORT}/api/v1/nutritionist/verification/documents`, {
    method: 'POST',
    headers,
    body: form,
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { response, status: response.status, body: parsed };
}

async function historyRows(client, nutritionistId) {
  const result = await client.query(
    `SELECT previous_status, new_status, changed_by_name, reason
       FROM nutritionist_status_history
      WHERE nutritionist_id = $1
      ORDER BY created_at ASC, id ASC`,
    [nutritionistId],
  );
  return result.rows;
}

async function profileRow(client, id) {
  return (await client.query(`SELECT * FROM nutritionist_profiles WHERE id = $1`, [id])).rows[0];
}

test('N1 nutritionist profile, verification and private document workflow', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `nutritionist_n1_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nutritionist-n1-'));
  const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
  const client = new pg.Client({ connectionString: scopedUrl });
  let service;
  let mockServer;
  const audits = [];

  try {
    await adminClient.connect();
    await ensureSharedExtensions(adminClient);
    await adminClient.query(`CREATE SCHEMA "${schema}"`);
    await client.connect();
    await client.query(`SET search_path TO "${schema}", public`);

    const initialSql = await fs.readFile(path.join(repoRoot, 'database/schema/initial_schema.sql'), 'utf8');
    await client.query(initialSql);
    const migrated = runMigrations(scopedUrl);
    assert.equal(migrated.status, 0, `${migrated.stdout}\n${migrated.stderr}`);
    const seedSql = await fs.readFile(path.join(repoRoot, 'database/seed/seed.sql'), 'utf8');
    await client.query(seedSql);

    mockServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk.toString();
      });
      req.on('end', () => {
        if (req.url === '/internal/analytics/audit-logs') {
          try {
            audits.push(JSON.parse(raw));
          } catch {
            audits.push({ raw });
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { id: randomUUID() } }));
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = mockServer.address().port;

    service = startService(scopedUrl, mockPort, tempRoot);
    await waitForHealth(service);

    const nutritionistAToken = signToken(NUTRITIONIST_USER_A, 'NUTRITIONIST', 'meera@nutrivedha.local');
    const nutritionistBToken = signToken(NUTRITIONIST_USER_B, 'NUTRITIONIST', 'arjun.nutri@nutrivedha.local');
    const profileIdToken = signToken(NUTRITIONIST_PROFILE_A, 'NUTRITIONIST', 'meera@nutrivedha.local');
    const patientToken = signToken(PATIENT_ID, 'USER', 'patient@nutrivedha.local');
    const adminToken = signToken(ADMIN_ID, 'ADMIN', 'admin@nutrivedha.local');

    const meNoAuth = await apiRequest('GET', '/api/v1/nutritionist/me', null);
    assert.equal(meNoAuth.status, 401);
    const mePatient = await apiRequest('GET', '/api/v1/nutritionist/me', patientToken);
    assert.equal(mePatient.status, 403);
    const meAdmin = await apiRequest('GET', '/api/v1/nutritionist/me', adminToken);
    assert.equal(meAdmin.status, 403);
    const profileIdAccess = await apiRequest('GET', '/api/v1/nutritionist/me', profileIdToken);
    assert.equal(profileIdAccess.status, 404, JSON.stringify(profileIdAccess.body));

    const initialProfile = await apiRequest('GET', '/api/v1/nutritionist/me', nutritionistAToken);
    assert.equal(initialProfile.status, 200, JSON.stringify(initialProfile.body));
    assert.equal(initialProfile.body.success, true);
    assert.equal(initialProfile.body.data.id, NUTRITIONIST_PROFILE_A);
    assert.equal(initialProfile.body.data.fullName, 'Meera Iyer');
    assert.equal(initialProfile.body.data.email, 'meera@nutrivedha.local');
    assert.equal(initialProfile.body.data.mobile, '+919000000104');
    assert.equal(initialProfile.body.data.verificationStatus, 'APPROVED');
    assert.deepEqual(initialProfile.body.data.languages, ['English', 'Hindi', 'Kannada']);

    const updatedProfile = await apiRequest('PUT', '/api/v1/nutritionist/me', nutritionistAToken, {
      fullName: '  Meera Iyer Updated  ',
      email: 'meera.updated@nutrivedha.local',
      mobile: '+91 98765 43210',
      avatarUrl: 'https://cdn.example.test/meera.png',
      specialization: 'Clinical Nutrition & Metabolic Health',
      qualifications: 'MSc Clinical Nutrition, BSc Food Science',
      certifications: 'Certified Ayurvedic Nutritionist, Diabetes Lifestyle Coach',
      registrationNumber: 'REG-N1-UNIQUE-001',
      experienceYears: 12,
      clinic: 'Updated Integrative Clinic',
      city: 'Mysuru',
      state: 'Karnataka',
      languages: 'English, Kannada, Hindi',
      bio: 'Updated nutritionist profile focused on metabolic and gut health.',
      availability: { weekdays: '09:00-17:00', weekend: 'Closed' },
      notificationPreferences: { announcements: false },
      verificationStatus: 'REJECTED',
      verification_status: 'REJECTED',
      verificationRemarks: 'Nutritionist self approval attempt',
      approvedAt: null,
    });
    assert.equal(updatedProfile.status, 200, JSON.stringify(updatedProfile.body));
    const profile = updatedProfile.body.data;
    assert.equal(profile.id, NUTRITIONIST_PROFILE_A);
    assert.equal(profile.fullName, 'Meera Iyer Updated');
    assert.equal(profile.email, 'meera.updated@nutrivedha.local');
    assert.equal(profile.mobile, '+91 98765 43210');
    assert.equal(profile.avatar, 'https://cdn.example.test/meera.png');
    assert.equal(profile.experienceYears, 12);
    assert.equal(profile.registrationNumber, 'REG-N1-UNIQUE-001');
    assert.deepEqual(profile.languages, ['English', 'Kannada', 'Hindi']);
    assert.equal(profile.notificationPreferences.announcements, false);
    assert.equal(profile.notificationPreferences.consultations, true);
    assert.equal(profile.verificationStatus, 'APPROVED');

    const updatedRow = await profileRow(client, NUTRITIONIST_PROFILE_A);
    assert.equal(updatedRow.full_name, 'Meera Iyer Updated');
    assert.equal(updatedRow.avatar_url, 'https://cdn.example.test/meera.png');
    assert.equal(updatedRow.verification_status, 'APPROVED');
    assert.equal(updatedRow.verification_remarks, null);
    assert.equal(updatedRow.availability.weekdays, '09:00-17:00');
    assert.equal(updatedRow.notification_preferences.announcements, false);
    assert.equal(updatedRow.notification_preferences.consultations, true);
    assert.equal(Number(updatedRow.experience_years), 12);

    for (const experienceYears of [-1, 2.5, 'not-a-number', null, false]) {
      const invalid = await apiRequest('PUT', '/api/v1/nutritionist/me', nutritionistAToken, { experienceYears });
      assert.equal(invalid.status, 400, `experienceYears=${JSON.stringify(experienceYears)} must be rejected`);
    }
    for (const patch of [
      { mobile: 'abc' },
      { avatar: 'javascript:alert(1)' },
      { avatarUrl: 'data:text/html,<script>alert(1)</script>' },
      { fullName: ' A ' },
      { registrationNumber: '   ' },
      { email: 'not-an-email' },
      { specialization: ' ' },
    ]) {
      const invalid = await apiRequest('PUT', '/api/v1/nutritionist/me', nutritionistAToken, patch);
      assert.equal(invalid.status, 400, `${JSON.stringify(patch)} must be rejected`);
    }

    const duplicateRegistration = await apiRequest('PUT', '/api/v1/nutritionist/me', nutritionistBToken, {
      registrationNumber: 'REG-N1-UNIQUE-001',
    });
    assert.equal(duplicateRegistration.status, 409, JSON.stringify(duplicateRegistration.body));
    const profileB = await profileRow(client, NUTRITIONIST_PROFILE_B);
    assert.equal(profileB.registration_number, 'REG-NU-2026-002');

    await client.query(`DELETE FROM nutritionist_status_history WHERE nutritionist_id = $1`, [NUTRITIONIST_PROFILE_A]);
    await client.query(`DELETE FROM nutritionist_documents WHERE nutritionist_id = $1`, [NUTRITIONIST_PROFILE_A]);
    await client.query(
      `UPDATE nutritionist_profiles
          SET verification_status = 'NOT_SUBMITTED', verification_remarks = NULL, submitted_at = NULL,
              reviewed_at = NULL, reviewed_by = NULL, approved_at = NULL, updated_at = NOW()
        WHERE id = $1`,
      [NUTRITIONIST_PROFILE_A],
    );

    const firstSubmission = await apiRequest('POST', '/api/v1/nutritionist/verification', nutritionistAToken, {
      fullName: 'Meera Iyer Verification',
      mobile: '+91 90000 00044',
      specialization: 'Clinical Nutrition',
      qualifications: 'MSc Clinical Nutrition',
      certifications: ['Certified Nutritionist'],
      registrationNumber: 'REG-N1-UNIQUE-001',
      experienceYears: '11',
      clinic: 'Verification Clinic',
      city: 'Bengaluru',
      state: 'Karnataka',
      languages: 'English, Hindi, Kannada',
      bio: 'Verification submission profile.',
      availability: 'Mon-Fri 09:00-17:00',
      notificationPreferences: { progressUpdates: false },
      verificationStatus: 'APPROVED',
      note: 'Initial submission',
      documents: [
        'Registration Certificate',
        {
          name: 'Qualification Degree',
          fileName: 'degree.pdf',
          fileUrl: 'https://cdn.example.test/degree.pdf',
          fileType: 'application/pdf',
        },
        'Government ID Proof',
      ],
    });
    assert.equal(firstSubmission.status, 200, JSON.stringify(firstSubmission.body));
    const pending = firstSubmission.body.data;
    assert.equal(pending.status, 'PENDING');
    assert.equal(pending.progress, 40);
    assert.equal(pending.remarks, '');
    assert.ok(pending.submittedAt);
    assert.deepEqual(pending.requiredDocuments, REQUIRED_DOCUMENTS);
    assert.deepEqual(pending.missingDocuments, ['Professional Certification']);
    assert.equal(pending.documents.length, 3);
    assert.ok(pending.documents.every((doc) => doc.status === 'Submitted' && doc.verified === false));
    assert.ok(
      pending.documents.some(
        (doc) => doc.fileName === 'degree.pdf' && doc.fileUrl === 'https://cdn.example.test/degree.pdf',
      ),
    );

    const submittedRow = await profileRow(client, NUTRITIONIST_PROFILE_A);
    assert.equal(submittedRow.full_name, 'Meera Iyer Verification');
    assert.equal(Number(submittedRow.experience_years), 11);
    assert.equal(submittedRow.availability, 'Mon-Fri 09:00-17:00');
    assert.equal(submittedRow.notification_preferences.progressUpdates, false);
    assert.equal(submittedRow.notification_preferences.newAssignments, true);
    assert.equal(submittedRow.verification_status, 'PENDING');
    assert.ok(submittedRow.submitted_at);
    assert.equal(submittedRow.reviewed_at, null);
    assert.equal(submittedRow.reviewed_by, null);
    assert.equal(submittedRow.approved_at, null);
    const firstHistory = await historyRows(client, NUTRITIONIST_PROFILE_A);
    assert.equal(firstHistory.length, 1);
    assert.equal(firstHistory[0].previous_status, 'NOT_SUBMITTED');
    assert.equal(firstHistory[0].new_status, 'PENDING');
    assert.equal(firstHistory[0].changed_by_name, 'Nutritionist Portal');
    assert.equal(firstHistory[0].reason, 'Initial submission');

    const repeatedWhilePending = await apiRequest('POST', '/api/v1/nutritionist/verification', nutritionistAToken, {
      note: 'Cannot submit while pending',
    });
    assert.equal(repeatedWhilePending.status, 409, JSON.stringify(repeatedWhilePending.body));
    assert.equal((await historyRows(client, NUTRITIONIST_PROFILE_A)).length, 1);

    const pendingVerification = await apiRequest('GET', '/api/v1/nutritionist/verification', nutritionistAToken);
    assert.equal(pendingVerification.status, 200, JSON.stringify(pendingVerification.body));
    assert.equal(pendingVerification.body.data.status, 'PENDING');
    assert.equal(pendingVerification.body.data.documents.length, 3);

    const selfApprovalWhilePending = await apiRequest('PUT', '/api/v1/nutritionist/me', nutritionistAToken, {
      verificationStatus: 'APPROVED',
      verification_status: 'APPROVED',
      approvedAt: new Date().toISOString(),
      verificationRemarks: 'Self approval',
      notificationPreferences: { progressUpdates: true },
    });
    assert.equal(selfApprovalWhilePending.status, 200, JSON.stringify(selfApprovalWhilePending.body));
    const rowAfterSelfApproval = await profileRow(client, NUTRITIONIST_PROFILE_A);
    assert.equal(rowAfterSelfApproval.verification_status, 'PENDING');
    assert.equal(rowAfterSelfApproval.approved_at, null);
    assert.equal(rowAfterSelfApproval.verification_remarks, null);
    assert.equal(rowAfterSelfApproval.notification_preferences.progressUpdates, true);

    await client.query(
      `UPDATE nutritionist_profiles
          SET verification_status = 'ADDITIONAL_DOCUMENTS',
              verification_remarks = 'Upload a clearer professional certification',
              reviewed_at = NOW(), updated_at = NOW()
        WHERE id = $1`,
      [NUTRITIONIST_PROFILE_A],
    );
    await client.query(
      `INSERT INTO nutritionist_status_history (nutritionist_id, previous_status, new_status, changed_by_name, reason)
       VALUES ($1,'PENDING','ADDITIONAL_DOCUMENTS','Admin','Additional certificate requested')`,
      [NUTRITIONIST_PROFILE_A],
    );
    const additionalVerification = await apiRequest('GET', '/api/v1/nutritionist/verification', nutritionistAToken);
    assert.equal(additionalVerification.status, 200, JSON.stringify(additionalVerification.body));
    assert.equal(additionalVerification.body.data.status, 'ADDITIONAL_DOCUMENTS');
    assert.equal(additionalVerification.body.data.progress, 50);
    assert.equal(additionalVerification.body.data.remarks, 'Upload a clearer professional certification');
    assert.ok(additionalVerification.body.data.reviewedAt);

    const resubmitAdditional = await apiRequest('POST', '/api/v1/nutritionist/verification', nutritionistAToken, {
      note: 'Uploaded clearer certificate',
      documents: [
        {
          name: 'Professional Certification',
          fileName: 'certificate.pdf',
          fileUrl: 'https://cdn.example.test/certificate.pdf',
          fileType: 'application/pdf',
        },
      ],
    });
    assert.equal(resubmitAdditional.status, 200, JSON.stringify(resubmitAdditional.body));
    assert.equal(resubmitAdditional.body.data.status, 'PENDING');
    assert.equal(resubmitAdditional.body.data.progress, 40);
    assert.equal(
      resubmitAdditional.body.data.remarks,
      'Upload a clearer professional certification\nUploaded clearer certificate',
    );
    assert.deepEqual(resubmitAdditional.body.data.missingDocuments, []);
    assert.equal(resubmitAdditional.body.data.documents.length, 4);
    const rowAfterAdditional = await profileRow(client, NUTRITIONIST_PROFILE_A);
    assert.equal(rowAfterAdditional.verification_status, 'PENDING');
    assert.equal(rowAfterAdditional.reviewed_at, null);
    assert.equal(rowAfterAdditional.approved_at, null);
    const additionalHistory = await historyRows(client, NUTRITIONIST_PROFILE_A);
    assert.ok(
      additionalHistory.some(
        (row) =>
          row.previous_status === 'ADDITIONAL_DOCUMENTS' &&
          row.new_status === 'PENDING' &&
          row.reason === 'Uploaded clearer certificate' &&
          row.changed_by_name === 'Nutritionist Portal',
      ),
    );

    await client.query(
      `UPDATE nutritionist_profiles
          SET verification_status = 'REJECTED', verification_remarks = 'Degree certificate was not legible',
              reviewed_at = NOW(), updated_at = NOW()
        WHERE id = $1`,
      [NUTRITIONIST_PROFILE_A],
    );
    const resubmitRejected = await apiRequest('POST', '/api/v1/nutritionist/verification', nutritionistAToken, {
      note: 'Attached a legible degree certificate',
    });
    assert.equal(resubmitRejected.status, 200, JSON.stringify(resubmitRejected.body));
    assert.equal(resubmitRejected.body.data.status, 'PENDING');
    assert.equal(
      resubmitRejected.body.data.remarks,
      'Degree certificate was not legible\nAttached a legible degree certificate',
    );
    const rejectedHistory = await historyRows(client, NUTRITIONIST_PROFILE_A);
    assert.ok(
      rejectedHistory.some(
        (row) =>
          row.previous_status === 'REJECTED' &&
          row.new_status === 'PENDING' &&
          row.reason === 'Attached a legible degree certificate',
      ),
    );

    await client.query(
      `UPDATE nutritionist_profiles
          SET verification_status = 'APPROVED', verification_remarks = 'Credentials approved by admin',
              approved_at = NOW(), reviewed_at = NOW(), updated_at = NOW()
        WHERE id = $1`,
      [NUTRITIONIST_PROFILE_A],
    );
    const approvedRowBefore = await profileRow(client, NUTRITIONIST_PROFILE_A);
    const approvedHistoryBefore = await historyRows(client, NUTRITIONIST_PROFILE_A);
    const resubmitApproved = await apiRequest('POST', '/api/v1/nutritionist/verification', nutritionistAToken, {
      note: 'Attempt to resubmit approved profile',
    });
    assert.equal(resubmitApproved.status, 409, JSON.stringify(resubmitApproved.body));
    const approvedRowAfter = await profileRow(client, NUTRITIONIST_PROFILE_A);
    assert.deepEqual(approvedRowAfter, approvedRowBefore);
    assert.equal((await historyRows(client, NUTRITIONIST_PROFILE_A)).length, approvedHistoryBefore.length);
    const approvedVerification = await apiRequest('GET', '/api/v1/nutritionist/verification', nutritionistAToken);
    assert.equal(approvedVerification.status, 200);
    assert.equal(approvedVerification.body.data.status, 'APPROVED');
    assert.equal(approvedVerification.body.data.progress, 100);
    assert.equal(approvedVerification.body.data.remarks, 'Credentials approved by admin');

    await client.query(
      `UPDATE nutritionist_profiles SET verification_status = 'SUSPENDED', updated_at = NOW() WHERE id = $1`,
      [NUTRITIONIST_PROFILE_A],
    );
    const suspendedResubmit = await apiRequest('POST', '/api/v1/nutritionist/verification', nutritionistAToken, {
      note: 'Suspended resubmit',
    });
    assert.equal(suspendedResubmit.status, 403, JSON.stringify(suspendedResubmit.body));

    await client.query(
      `UPDATE nutritionist_profiles
          SET verification_status = 'ADDITIONAL_DOCUMENTS', verification_remarks = 'Upload government ID',
              reviewed_at = NOW(), updated_at = NOW()
        WHERE id = $1`,
      [NUTRITIONIST_PROFILE_A],
    );
    const documentAuth = await uploadDocument(null, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: 'id.pdf',
      fields: { name: 'Government ID Proof' },
    });
    assert.equal(documentAuth.status, 401);
    const documentRole = await uploadDocument(patientToken, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: 'id.pdf',
      fields: { name: 'Government ID Proof' },
    });
    assert.equal(documentRole.status, 403);
    const invalidMime = await uploadDocument(nutritionistAToken, {
      buffer: Buffer.from('plain text document'),
      type: 'text/plain',
      name: 'id.txt',
      fields: { name: 'Government ID Proof' },
    });
    assert.equal(invalidMime.status, 400, JSON.stringify(invalidMime.body));
    assert.match(invalidMime.body.error.message, /Unsupported file type/i);
    const oversized = await uploadDocument(nutritionistAToken, {
      buffer: Buffer.alloc(MAX_UPLOAD_BYTES + 1, 0x41),
      type: 'application/pdf',
      name: 'large.pdf',
      fields: { name: 'Government ID Proof' },
    });
    assert.equal(oversized.status, 400, JSON.stringify(oversized.body));
    assert.match(oversized.body.error.message, /exceeds|size/i);
    const missingFile = await uploadDocument(nutritionistAToken, {});
    assert.equal(missingFile.status, 400, JSON.stringify(missingFile.body));

    const uploadedPdf = await uploadDocument(nutritionistAToken, {
      buffer: PDF_BUFFER,
      type: 'application/pdf',
      name: '../../evil<script>.pdf',
      fields: { name: '  Government ID Proof  ', label: 'Gov ID', type: 'Government ID' },
    });
    assert.equal(uploadedPdf.status, 201, JSON.stringify(uploadedPdf.body));
    assert.equal(uploadedPdf.body.success, true);
    const uploadedDoc = uploadedPdf.body.data;
    assert.equal(uploadedDoc.name, 'Government ID Proof');
    assert.equal(uploadedDoc.label, 'Gov ID');
    assert.equal(uploadedDoc.type, 'application/pdf');
    assert.equal(uploadedDoc.fileName, 'evil_script_.pdf');
    assert.match(uploadedDoc.fileUrl, /^private:\/\/nutritionist-documents\//);
    assert.equal(uploadedDoc.status, 'Submitted');
    assert.equal(uploadedDoc.verified, false);
    const storedName = uploadedDoc.fileUrl.split('/').pop();
    const storedBytes = await fs.readFile(path.join(tempRoot, storedName));
    assert.deepEqual(storedBytes, PDF_BUFFER);
    const storedDocRow = (
      await client.query(`SELECT * FROM nutritionist_documents WHERE id = $1`, [uploadedDoc.id])
    ).rows[0];
    assert.equal(storedDocRow.file_url, uploadedDoc.fileUrl);
    assert.equal(storedDocRow.file_name, 'evil_script_.pdf');
    assert.ok(!JSON.stringify(uploadedPdf.body).includes('N1_PRIVATE_DOCUMENT_SECRET'));

    const rowAfterUpload = await profileRow(client, NUTRITIONIST_PROFILE_A);
    assert.equal(rowAfterUpload.verification_status, 'PENDING');
    assert.equal(rowAfterUpload.reviewed_at, null);
    assert.equal(rowAfterUpload.approved_at, null);
    const uploadHistory = await historyRows(client, NUTRITIONIST_PROFILE_A);
    assert.ok(
      uploadHistory.some(
        (row) =>
          row.previous_status === 'ADDITIONAL_DOCUMENTS' &&
          row.new_status === 'PENDING' &&
          row.reason === 'Document uploaded: Government ID Proof',
      ),
    );

    const uploadedMetadataOnly = await uploadDocument(nutritionistAToken, {
      fields: {
        name: 'Qualification Degree',
        fileName: 'degree-upload.pdf',
        fileUrl: 'https://cdn.example.test/degree-upload.pdf',
      },
    });
    assert.equal(uploadedMetadataOnly.status, 201, JSON.stringify(uploadedMetadataOnly.body));
    assert.equal(uploadedMetadataOnly.body.data.fileUrl, 'https://cdn.example.test/degree-upload.pdf');
    assert.equal(uploadedMetadataOnly.body.data.fileName, 'degree-upload.pdf');

    await client.query(
      `UPDATE nutritionist_profiles
          SET verification_status = 'NOT_SUBMITTED', verification_remarks = NULL, submitted_at = NULL,
              reviewed_at = NULL, approved_at = NULL, updated_at = NOW()
        WHERE id = $1`,
      [NUTRITIONIST_PROFILE_B],
    );
    const duplicateSubmit = await apiRequest('POST', '/api/v1/nutritionist/verification', nutritionistBToken, {
      fullName: 'Arjun Deshpande Duplicate',
      specialization: 'Sports Nutrition',
      registrationNumber: 'REG-N1-UNIQUE-001',
      documents: ['Registration Certificate'],
    });
    assert.equal(duplicateSubmit.status, 409, JSON.stringify(duplicateSubmit.body));
    const profileBAfterDuplicate = await profileRow(client, NUTRITIONIST_PROFILE_B);
    assert.equal(profileBAfterDuplicate.registration_number, 'REG-NU-2026-002');
    assert.equal(profileBAfterDuplicate.verification_status, 'NOT_SUBMITTED');

    const profileBMe = await apiRequest('GET', '/api/v1/nutritionist/me', nutritionistBToken);
    assert.equal(profileBMe.status, 200, JSON.stringify(profileBMe.body));
    assert.equal(profileBMe.body.data.id, NUTRITIONIST_PROFILE_B);
    assert.equal(profileBMe.body.data.fullName, 'Arjun Deshpande');

    const verificationNoAuth = await apiRequest('GET', '/api/v1/nutritionist/verification', null);
    assert.equal(verificationNoAuth.status, 401);
    const submissionNoAuth = await apiRequest('POST', '/api/v1/nutritionist/verification', null, {
      registrationNumber: 'REG-UNAUTH',
    });
    assert.equal(submissionNoAuth.status, 401);
    const submissionWrongRole = await apiRequest('POST', '/api/v1/nutritionist/verification', patientToken, {
      registrationNumber: 'REG-WRONG-ROLE',
    });
    assert.equal(submissionWrongRole.status, 403);

    assert.ok(audits.some((item) => item.action === 'NUTRITIONIST_VERIFICATION_SUBMITTED'));
    assert.ok(audits.some((item) => item.action === 'NUTRITIONIST_DOCUMENT_UPLOADED'));
  } finally {
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    await stopService(service);
    await client.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
