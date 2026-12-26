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
const PORT = 32533;
const DOCTOR_ONE_USER = '88888888-8888-8888-8888-000000000001';
const DOCTOR_ONE_PROFILE = '77777777-7777-7777-7777-000000000001';
const DOCTOR_TWO_PROFILE = '77777777-7777-7777-7777-000000000002';
const PATIENT_ID = '44444444-4444-4444-4444-444444444401';
const ADMIN_ID = '33333333-3333-3333-3333-333333333301';
const DOCTOR_A = 'dddddddd-dddd-4ddd-8ddd-000000000001';
const DOCTOR_B = 'dddddddd-dddd-4ddd-8ddd-000000000002';

const PROFILE_KEYS = [
  'avatarUrl',
  'bio',
  'city',
  'clinicAddress',
  'consultationFee',
  'consultationModes',
  'council',
  'email',
  'experienceYears',
  'fullName',
  'hospital',
  'id',
  'languages',
  'mobile',
  'qualifications',
  'registrationNumber',
  'specialization',
  'state',
  'workingHours',
  'yearOfRegistration',
].sort();

const REQUIRED_DOCUMENTS = [
  'Medical Council Registration Certificate',
  'Degree Certificate (BAMS/MD)',
  'Government ID Proof',
  'Clinic Address Proof',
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

function startService(databaseUrl, mockPort, docUploadDir) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.join(backendDir, 'services/telemedicine'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: databaseUrl,
      PORT: String(PORT),
      TELEMEDICINE_SERVICE_PORT: String(PORT),
      TRUST_GATEWAY_HEADERS: 'false',
      NOTIFICATION_SERVICE_URL: `http://127.0.0.1:${mockPort}`,
      ANALYTICS_SERVICE_URL: `http://127.0.0.1:${mockPort}`,
      INTERNAL_SERVICE_TOKEN: 'test-internal-token',
      INTERNAL_CALL_TIMEOUT_MS: '2000',
      DOCTOR_DOC_UPLOAD_DIR: docUploadDir,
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
      throw new Error(`telemedicine service exited (${service.child.exitCode})\n${service.getOutput()}`);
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
  throw new Error(`telemedicine service health timeout: ${problem}\n${service.getOutput()}`);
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

async function insertDoctorUser(client, id, email, fullName) {
  await client.query(
    `INSERT INTO users (id, email, phone, password_hash, full_name, role_id, is_active, is_verified)
     VALUES ($1,$2,$3,'test-password-hash',$4,(SELECT id FROM roles WHERE name = 'Doctor'),TRUE,TRUE)`,
    [id, email, `+91${id.replace(/\D/g, '').slice(-10)}`, fullName],
  );
}

async function statusHistoryRows(client, doctorId) {
  const result = await client.query(
    `SELECT previous_status, new_status, changed_by_name, reason
       FROM doctor_status_history
      WHERE doctor_id = $1
      ORDER BY created_at ASC, id ASC`,
    [doctorId],
  );
  return result.rows;
}

test('D1/D2 doctor profile, registration and verification workflow', { timeout: 180_000 }, async () => {
  assert.ok(baseDatabaseUrl, 'DATABASE_URL is required');
  assert.ok(jwtSecret && jwtSecret.length >= 8, 'JWT_SECRET is required');

  const schema = `telemedicine_d1d2_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scopedUrl = scopedDatabaseUrl(schema);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'telemedicine-d1d2-'));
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

    await insertDoctorUser(client, DOCTOR_A, 'doctor.d2a@nutrivedha.test', 'Dr. Diya Register');
    await insertDoctorUser(client, DOCTOR_B, 'doctor.d2b@nutrivedha.test', 'Dr. Dev Duplicate');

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

    service = startService(scopedUrl, mockPort, path.join(tempRoot, 'doctor-docs'));
    await waitForHealth(service);

    const doctorOneToken = signToken(DOCTOR_ONE_USER, 'DOCTOR', 'dr.ananya@nutrivedha.local');
    const doctorAToken = signToken(DOCTOR_A, 'DOCTOR', 'doctor.d2a@nutrivedha.test');
    const doctorBToken = signToken(DOCTOR_B, 'DOCTOR', 'doctor.d2b@nutrivedha.test');
    const patientToken = signToken(PATIENT_ID, 'USER', 'patient@nutrivedha.local');
    const adminToken = signToken(ADMIN_ID, 'ADMIN', 'admin@nutrivedha.local');

    const profileNoAuth = await apiRequest('GET', '/api/v1/doctor/profile', null);
    assert.equal(profileNoAuth.status, 401);
    const profilePatient = await apiRequest('GET', '/api/v1/doctor/profile', patientToken);
    assert.equal(profilePatient.status, 403);
    const profileAdmin = await apiRequest('GET', '/api/v1/doctor/profile', adminToken);
    assert.equal(profileAdmin.status, 403);
    const updateNoAuth = await apiRequest('PUT', '/api/v1/doctor/profile', null, { fullName: 'Unauthorized Doctor' });
    assert.equal(updateNoAuth.status, 401);
    const updatePatient = await apiRequest('PUT', '/api/v1/doctor/profile', patientToken, { fullName: 'Unauthorized Doctor' });
    assert.equal(updatePatient.status, 403);

    const initialProfile = await apiRequest('GET', '/api/v1/doctor/profile', doctorOneToken);
    assert.equal(initialProfile.status, 200, JSON.stringify(initialProfile.body));
    assert.equal(initialProfile.body.success, true);
    assert.deepEqual(Object.keys(initialProfile.body.data).sort(), PROFILE_KEYS);
    assert.equal(initialProfile.body.data.id, DOCTOR_ONE_PROFILE);
    assert.equal(initialProfile.body.data.fullName, 'Dr. Ananya Sharma');
    assert.equal(initialProfile.body.data.email, 'dr.ananya@nutrivedha.local');
    assert.equal(initialProfile.body.data.mobile, '+919000000101');
    assert.equal(initialProfile.body.data.avatarUrl, '');
    assert.equal(initialProfile.body.data.experienceYears, 12);
    assert.equal(initialProfile.body.data.consultationFee, 799);
    assert.deepEqual(initialProfile.body.data.languages, ['English', 'Hindi', 'Kannada']);
    assert.deepEqual(initialProfile.body.data.consultationModes, ['Video', 'Chat']);
    for (const hidden of ['verificationStatus', 'verification_status', 'approvedAt', 'adminNotes', 'rating', 'reviewCount', 'isAvailable']) {
      assert.ok(!(hidden in initialProfile.body.data), `profile must not expose ${hidden}`);
    }

    await client.query(
      `UPDATE doctor_profiles
          SET updated_at = '2000-01-01T00:00:00Z', verification_status = 'PENDING',
              verification_remarks = 'Admin hold', admin_notes = 'Internal admin note',
              rating = 4.25, review_count = 17, is_available = FALSE
        WHERE id = $1`,
      [DOCTOR_ONE_PROFILE],
    );

    const updatedProfile = await apiRequest('PUT', '/api/v1/doctor/profile', doctorOneToken, {
      fullName: 'Dr. Ananya Sharma Updated',
      email: 'ananya.updated@nutrivedha.local',
      mobile: '+91 98765 43210',
      avatarUrl: 'https://cdn.example.test/ananya.png',
      specialization: 'Ayurveda & Metabolic Health',
      qualifications: 'BAMS, MD (Ayu), Fellowship',
      registrationNumber: 'REG-AY-2026-001',
      experienceYears: 13,
      hospital: 'Updated Ayurveda Hospital',
      clinicAddress: '42 Updated Residency Road',
      city: 'Mysuru',
      state: 'Karnataka',
      languages: 'English, Kannada, Hindi',
      bio: 'Updated professional profile with metabolic and gut health focus.',
      consultationFee: 950.5,
      consultationModes: ['VIDEO', 'IN_PERSON', 'chat'],
      workingHours: 'Mon-Sat 09:00-18:00',
      council: 'Karnataka Ayurveda Council',
      yearOfRegistration: '2013',
      verificationStatus: 'APPROVED',
      verification_status: 'APPROVED',
      approvedAt: new Date().toISOString(),
      adminNotes: 'Doctor attempted to change admin notes',
      rating: 5,
      reviewCount: 999,
      isAvailable: true,
    });
    assert.equal(updatedProfile.status, 200, JSON.stringify(updatedProfile.body));
    assert.deepEqual(Object.keys(updatedProfile.body.data).sort(), PROFILE_KEYS);
    const profile = updatedProfile.body.data;
    assert.equal(profile.id, DOCTOR_ONE_PROFILE);
    assert.equal(profile.fullName, 'Dr. Ananya Sharma Updated');
    assert.equal(profile.email, 'ananya.updated@nutrivedha.local');
    assert.equal(profile.mobile, '+91 98765 43210');
    assert.equal(profile.avatarUrl, 'https://cdn.example.test/ananya.png');
    assert.equal(profile.specialization, 'Ayurveda & Metabolic Health');
    assert.equal(profile.qualifications, 'BAMS, MD (Ayu), Fellowship');
    assert.equal(profile.registrationNumber, 'REG-AY-2026-001');
    assert.equal(profile.experienceYears, 13);
    assert.equal(profile.hospital, 'Updated Ayurveda Hospital');
    assert.equal(profile.clinicAddress, '42 Updated Residency Road');
    assert.equal(profile.city, 'Mysuru');
    assert.equal(profile.state, 'Karnataka');
    assert.equal(profile.bio, 'Updated professional profile with metabolic and gut health focus.');
    assert.equal(profile.consultationFee, 950.5);
    assert.equal(profile.workingHours, 'Mon-Sat 09:00-18:00');
    assert.equal(profile.council, 'Karnataka Ayurveda Council');
    assert.equal(profile.yearOfRegistration, '2013');
    assert.deepEqual(profile.languages, ['English', 'Kannada', 'Hindi']);
    assert.deepEqual(profile.consultationModes, ['Video', 'In-Clinic', 'Chat']);

    const updatedRow = (
      await client.query(
        `SELECT registration_number, verification_status, verification_remarks, admin_notes,
                rating, review_count, is_available, updated_at
           FROM doctor_profiles WHERE id = $1`,
        [DOCTOR_ONE_PROFILE],
      )
    ).rows[0];
    assert.equal(updatedRow.registration_number, 'REG-AY-2026-001');
    assert.equal(updatedRow.verification_status, 'PENDING');
    assert.equal(updatedRow.verification_remarks, 'Admin hold');
    assert.equal(updatedRow.admin_notes, 'Internal admin note');
    assert.equal(Number(updatedRow.rating), 4.25);
    assert.equal(Number(updatedRow.review_count), 17);
    assert.equal(updatedRow.is_available, false);
    assert.ok(new Date(updatedRow.updated_at).getTime() > new Date('2000-01-01T00:00:00Z').getTime());

    const invalidFees = [-1, -0.01, 'not-a-number', null, true];
    for (const consultationFee of invalidFees) {
      const invalidFee = await apiRequest('PUT', '/api/v1/doctor/profile', doctorOneToken, { consultationFee });
      assert.equal(invalidFee.status, 400, `consultationFee=${JSON.stringify(consultationFee)} must be rejected`);
    }
    const invalidExperienceValues = [-1, 2.5, 'not-a-number', null, false];
    for (const experienceYears of invalidExperienceValues) {
      const invalidExperience = await apiRequest('PUT', '/api/v1/doctor/profile', doctorOneToken, { experienceYears });
      assert.equal(invalidExperience.status, 400, `experienceYears=${JSON.stringify(experienceYears)} must be rejected`);
    }
    const invalidEmail = await apiRequest('PUT', '/api/v1/doctor/profile', doctorOneToken, { email: 'not-an-email' });
    assert.equal(invalidEmail.status, 400);
    const invalidMobile = await apiRequest('PUT', '/api/v1/doctor/profile', doctorOneToken, { mobile: 'abc' });
    assert.equal(invalidMobile.status, 400);
    const invalidMode = await apiRequest('PUT', '/api/v1/doctor/profile', doctorOneToken, { consultationModes: ['TELEPATHY'] });
    assert.equal(invalidMode.status, 400);
    const invalidAvatar = await apiRequest('PUT', '/api/v1/doctor/profile', doctorOneToken, { avatarUrl: 'javascript:alert(1)' });
    assert.equal(invalidAvatar.status, 400);

    const duplicateRegistration = await apiRequest('PUT', '/api/v1/doctor/profile', doctorOneToken, {
      registrationNumber: 'REG-AY-2026-002',
    });
    assert.equal(duplicateRegistration.status, 409, JSON.stringify(duplicateRegistration.body));
    const unchangedRegistration = (
      await client.query(`SELECT registration_number, consultation_fee, experience_years FROM doctor_profiles WHERE id = $1`, [
        DOCTOR_ONE_PROFILE,
      ])
    ).rows[0];
    assert.equal(unchangedRegistration.registration_number, 'REG-AY-2026-001');
    assert.equal(Number(unchangedRegistration.consultation_fee), 950.5);
    assert.equal(unchangedRegistration.experience_years, 13);

    const registrationA = {
      fullName: 'Dr. Diya Register',
      email: 'ignored.body.email@example.test',
      mobile: '+91 90000 00011',
      avatarUrl: 'https://cdn.example.test/doctor-a.png',
      specialization: 'Panchakarma & Detoxification',
      qualifications: 'BAMS, MD (Ayu)',
      registrationNumber: 'REG-D2-UNIQUE-001',
      experienceYears: 8,
      hospital: 'D2 Ayurveda Hospital',
      clinicAddress: '10 Register Street',
      city: 'Pune',
      state: 'Maharashtra',
      languages: 'English, Hindi, Marathi',
      bio: 'Registration test doctor with a focus on supervised Panchakarma care.',
      consultationFee: 650,
      consultationModes: ['VIDEO', 'CHAT'],
      workingHours: 'Mon-Fri 09:00-17:00',
      council: 'Maharashtra Ayurveda Council',
      yearOfRegistration: '2016',
      verificationStatus: 'APPROVED',
      approvalStatus: 'APPROVED',
      documents: [
        'Medical Council Registration Certificate',
        {
          name: 'Degree Certificate (BAMS/MD)',
          fileName: 'degree-a.pdf',
          fileUrl: 'https://cdn.example.test/degree-a.pdf',
          fileType: 'application/pdf',
          fileSize: 12000,
        },
        'Government ID Proof',
      ],
    };
    const firstRegistration = await apiRequest('POST', '/api/v1/doctor/register', doctorAToken, registrationA);
    assert.equal(firstRegistration.status, 201, JSON.stringify(firstRegistration.body));
    assert.equal(firstRegistration.body.success, true);
    const verificationAfterFirst = firstRegistration.body.data;
    assert.equal(verificationAfterFirst.status, 'PENDING');
    assert.equal(verificationAfterFirst.progress, 40);
    assert.equal(verificationAfterFirst.remarks, '');
    assert.ok(!Number.isNaN(new Date(verificationAfterFirst.submittedAt).getTime()));
    assert.deepEqual(verificationAfterFirst.requiredDocuments, REQUIRED_DOCUMENTS);
    assert.deepEqual(verificationAfterFirst.missingDocuments, ['Clinic Address Proof']);
    assert.equal(verificationAfterFirst.documents.length, 3);
    assert.ok(verificationAfterFirst.documents.every((doc) => doc.status === 'Submitted' && doc.verified === false));
    assert.ok(verificationAfterFirst.documents.some((doc) => doc.fileName === 'degree-a.pdf' && doc.fileUrl === 'https://cdn.example.test/degree-a.pdf'));
    for (const hidden of ['verificationStatus', 'approvedAt', 'adminNotes']) {
      assert.ok(!(hidden in verificationAfterFirst), `registration response must not expose ${hidden}`);
    }

    const firstRow = (
      await client.query(
        `SELECT id, user_id, email, mobile, avatar_url, specialization, qualifications, registration_number,
                experience_years, hospital, clinic_address, city, state, languages, bio, consultation_fee,
                consultation_modes, working_hours, council, year_of_registration, verification_status,
                submitted_at, reviewed_at, approved_at, verification_remarks
           FROM doctor_profiles WHERE user_id = $1`,
        [DOCTOR_A],
      )
    ).rows[0];
    assert.ok(firstRow);
    assert.equal(firstRow.email, 'doctor.d2a@nutrivedha.test');
    assert.equal(firstRow.mobile, '+91 90000 00011');
    assert.equal(firstRow.avatar_url, 'https://cdn.example.test/doctor-a.png');
    assert.equal(firstRow.registration_number, 'REG-D2-UNIQUE-001');
    assert.equal(firstRow.experience_years, 8);
    assert.equal(Number(firstRow.consultation_fee), 650);
    assert.deepEqual(firstRow.languages, ['English', 'Hindi', 'Marathi']);
    assert.deepEqual(firstRow.consultation_modes, ['Video', 'Chat']);
    assert.equal(firstRow.verification_status, 'PENDING');
    assert.ok(firstRow.submitted_at);
    assert.equal(firstRow.reviewed_at, null);
    assert.equal(firstRow.approved_at, null);
    assert.equal(firstRow.verification_remarks, null);
    const historyAfterFirst = await statusHistoryRows(client, firstRow.id);
    assert.equal(historyAfterFirst.length, 1);
    assert.equal(historyAfterFirst[0].previous_status, null);
    assert.equal(historyAfterFirst[0].new_status, 'PENDING');
    assert.equal(historyAfterFirst[0].changed_by_name, 'Doctor Portal');

    const repeatedRegistration = await apiRequest('POST', '/api/v1/doctor/register', doctorAToken, {
      fullName: 'Dr. Diya Register Updated',
      specialization: 'Panchakarma & Detoxification',
      registrationNumber: 'REG-D2-UNIQUE-001',
      hospital: 'Repeated Registration Hospital',
      consultationFee: 700,
      council: 'Maharashtra Ayurveda Council Updated',
      documents: [
        'Medical Council Registration Certificate',
        {
          name: 'Degree Certificate (BAMS/MD)',
          fileName: 'degree-a-updated.pdf',
          fileUrl: 'https://cdn.example.test/degree-a-updated.pdf',
          fileType: 'application/pdf',
          fileSize: 13000,
        },
        'Government ID Proof',
        {
          label: 'Clinic Address Proof',
          fileName: 'clinic-proof.png',
          fileUrl: 'https://cdn.example.test/clinic-proof.png',
          fileType: 'image/png',
          fileSize: 54321,
        },
      ],
    });
    assert.equal(repeatedRegistration.status, 201, JSON.stringify(repeatedRegistration.body));
    assert.equal(repeatedRegistration.body.data.status, 'PENDING');
    assert.equal(repeatedRegistration.body.data.progress, 40);
    assert.deepEqual(repeatedRegistration.body.data.missingDocuments, []);
    assert.equal(repeatedRegistration.body.data.documents.length, 4);
    assert.ok(repeatedRegistration.body.data.documents.some((doc) => doc.fileName === 'clinic-proof.png'));
    assert.ok(!repeatedRegistration.body.data.documents.some((doc) => doc.fileName === 'degree-a.pdf'));

    const repeatedProfiles = await client.query(`SELECT * FROM doctor_profiles WHERE user_id = $1`, [DOCTOR_A]);
    assert.equal(repeatedProfiles.rows.length, 1);
    const repeatedRow = repeatedProfiles.rows[0];
    assert.equal(repeatedRow.id, firstRow.id);
    assert.equal(repeatedRow.full_name, 'Dr. Diya Register Updated');
    assert.equal(repeatedRow.hospital, 'Repeated Registration Hospital');
    assert.equal(Number(repeatedRow.consultation_fee), 700);
    assert.equal(repeatedRow.city, 'Pune');
    assert.equal(repeatedRow.state, 'Maharashtra');
    assert.equal(repeatedRow.council, 'Maharashtra Ayurveda Council Updated');
    assert.equal(repeatedRow.verification_status, 'PENDING');
    const docCount = await client.query(`SELECT COUNT(*)::int AS count FROM doctor_documents WHERE doctor_id = $1`, [firstRow.id]);
    assert.equal(docCount.rows[0].count, 4);
    const historyAfterRepeat = await statusHistoryRows(client, firstRow.id);
    assert.equal(historyAfterRepeat.length, 2);
    assert.ok(
      historyAfterRepeat.some(
        (row) => row.previous_status === 'PENDING' && row.new_status === 'PENDING' && row.reason.includes('updated'),
      ),
    );

    const pendingVerification = await apiRequest('GET', '/api/v1/doctor/verification', doctorAToken);
    assert.equal(pendingVerification.status, 200, JSON.stringify(pendingVerification.body));
    assert.equal(pendingVerification.body.data.status, 'PENDING');
    assert.equal(pendingVerification.body.data.progress, 40);
    assert.equal(pendingVerification.body.data.remarks, '');
    assert.deepEqual(pendingVerification.body.data.requiredDocuments, REQUIRED_DOCUMENTS);
    assert.deepEqual(pendingVerification.body.data.missingDocuments, []);
    assert.equal(pendingVerification.body.data.documents.length, 4);
    assert.ok(pendingVerification.body.data.submittedAt);
    const resubmitPending = await apiRequest('POST', '/api/v1/doctor/verification/resubmit', doctorAToken, {
      note: 'Cannot resubmit while pending',
    });
    assert.equal(resubmitPending.status, 409, JSON.stringify(resubmitPending.body));

    const additionalHistoryBefore = await statusHistoryRows(client, firstRow.id);
    await client.query(
      `UPDATE doctor_profiles
          SET verification_status = 'ADDITIONAL_DOCUMENTS', verification_remarks = 'Upload a clearer clinic address proof',
              reviewed_at = NOW(), updated_at = NOW()
        WHERE id = $1`,
      [firstRow.id],
    );
    await client.query(
      `INSERT INTO doctor_status_history (doctor_id, previous_status, new_status, changed_by_name, reason)
       VALUES ($1,'PENDING','ADDITIONAL_DOCUMENTS','Admin','Additional clinic proof requested')`,
      [firstRow.id],
    );
    const additionalVerification = await apiRequest('GET', '/api/v1/doctor/verification', doctorAToken);
    assert.equal(additionalVerification.status, 200, JSON.stringify(additionalVerification.body));
    assert.equal(additionalVerification.body.data.status, 'ADDITIONAL_DOCUMENTS_REQUIRED');
    assert.equal(additionalVerification.body.data.progress, 50);
    assert.equal(additionalVerification.body.data.remarks, 'Upload a clearer clinic address proof');
    assert.ok(additionalVerification.body.data.reviewedAt);

    const resubmitAdditional = await apiRequest('POST', '/api/v1/doctor/verification/resubmit', doctorAToken, {
      note: 'Uploaded updated clinic address proof',
    });
    assert.equal(resubmitAdditional.status, 200, JSON.stringify(resubmitAdditional.body));
    assert.equal(resubmitAdditional.body.data.status, 'PENDING');
    assert.equal(resubmitAdditional.body.data.progress, 40);
    assert.equal(resubmitAdditional.body.data.remarks, 'Upload a clearer clinic address proof\nUploaded updated clinic address proof');
    assert.ok(resubmitAdditional.body.data.submittedAt);
    const rowAfterAdditionalResubmit = (
      await client.query(
        `SELECT verification_status, submitted_at, reviewed_at, approved_at, verification_remarks
           FROM doctor_profiles WHERE id = $1`,
        [firstRow.id],
      )
    ).rows[0];
    assert.equal(rowAfterAdditionalResubmit.verification_status, 'PENDING');
    assert.equal(rowAfterAdditionalResubmit.reviewed_at, null);
    assert.equal(rowAfterAdditionalResubmit.approved_at, null);
    const historyAfterAdditional = await statusHistoryRows(client, firstRow.id);
    assert.equal(historyAfterAdditional.length, additionalHistoryBefore.length + 2);
    assert.ok(
      historyAfterAdditional.some(
        (row) =>
          row.previous_status === 'ADDITIONAL_DOCUMENTS' &&
          row.new_status === 'PENDING' &&
          row.reason === 'Uploaded updated clinic address proof' &&
          row.changed_by_name === 'Doctor Portal',
      ),
    );

    await client.query(
      `UPDATE doctor_profiles
          SET verification_status = 'REJECTED', verification_remarks = 'Degree certificate was not legible',
              reviewed_at = NOW(), updated_at = NOW()
        WHERE id = $1`,
      [firstRow.id],
    );
    await client.query(
      `INSERT INTO doctor_status_history (doctor_id, previous_status, new_status, changed_by_name, reason)
       VALUES ($1,'PENDING','REJECTED','Admin','Degree certificate unclear')`,
      [firstRow.id],
    );
    const rejectedVerification = await apiRequest('GET', '/api/v1/doctor/verification', doctorAToken);
    assert.equal(rejectedVerification.status, 200, JSON.stringify(rejectedVerification.body));
    assert.equal(rejectedVerification.body.data.status, 'REJECTED');
    assert.equal(rejectedVerification.body.data.progress, 60);
    assert.equal(rejectedVerification.body.data.remarks, 'Degree certificate was not legible');

    const resubmitRejected = await apiRequest('POST', '/api/v1/doctor/verification/resubmit', doctorAToken, {
      note: 'Attached a legible degree certificate',
    });
    assert.equal(resubmitRejected.status, 200, JSON.stringify(resubmitRejected.body));
    assert.equal(resubmitRejected.body.data.status, 'PENDING');
    assert.equal(resubmitRejected.body.data.progress, 40);
    assert.equal(
      resubmitRejected.body.data.remarks,
      'Degree certificate was not legible\nAttached a legible degree certificate',
    );
    const historyAfterRejected = await statusHistoryRows(client, firstRow.id);
    assert.ok(
      historyAfterRejected.some(
        (row) =>
          row.previous_status === 'REJECTED' &&
          row.new_status === 'PENDING' &&
          row.reason === 'Attached a legible degree certificate' &&
          row.changed_by_name === 'Doctor Portal',
      ),
    );

    await client.query(
      `UPDATE doctor_profiles
          SET verification_status = 'APPROVED', verification_remarks = 'Credentials approved by admin',
              approved_at = NOW(), reviewed_at = NOW(), updated_at = NOW()
        WHERE id = $1`,
      [firstRow.id],
    );
    await client.query(
      `INSERT INTO doctor_status_history (doctor_id, previous_status, new_status, changed_by_name, reason)
       VALUES ($1,'PENDING','APPROVED','Admin','Credentials approved')`,
      [firstRow.id],
    );
    const approvedVerification = await apiRequest('GET', '/api/v1/doctor/verification', doctorAToken);
    assert.equal(approvedVerification.status, 200, JSON.stringify(approvedVerification.body));
    assert.equal(approvedVerification.body.data.status, 'APPROVED');
    assert.equal(approvedVerification.body.data.progress, 100);
    assert.equal(approvedVerification.body.data.remarks, 'Credentials approved by admin');

    const approvedRowBefore = (
      await client.query(
        `SELECT verification_status, verification_remarks, approved_at, reviewed_at, submitted_at
           FROM doctor_profiles WHERE id = $1`,
        [firstRow.id],
      )
    ).rows[0];
    const historyBeforeBlockedResubmit = await statusHistoryRows(client, firstRow.id);
    const resubmitApproved = await apiRequest('POST', '/api/v1/doctor/verification/resubmit', doctorAToken, {
      note: 'Attempt to resubmit an approved profile',
    });
    assert.equal(resubmitApproved.status, 409, JSON.stringify(resubmitApproved.body));
    const approvedRowAfter = (
      await client.query(
        `SELECT verification_status, verification_remarks, approved_at, reviewed_at, submitted_at
           FROM doctor_profiles WHERE id = $1`,
        [firstRow.id],
      )
    ).rows[0];
    assert.deepEqual(approvedRowAfter, approvedRowBefore);
    const historyAfterBlockedResubmit = await statusHistoryRows(client, firstRow.id);
    assert.equal(historyAfterBlockedResubmit.length, historyBeforeBlockedResubmit.length);

    const selfApprovalAttempt = await apiRequest('PUT', '/api/v1/doctor/profile', doctorAToken, {
      verificationStatus: 'REJECTED',
      verification_status: 'REJECTED',
      approvedAt: null,
      verificationRemarks: 'Doctor self approval',
    });
    assert.equal(selfApprovalAttempt.status, 200, JSON.stringify(selfApprovalAttempt.body));
    assert.ok(!('verificationStatus' in selfApprovalAttempt.body.data));
    assert.ok(!('approvedAt' in selfApprovalAttempt.body.data));
    const statusAfterSelfApprovalAttempt = (
      await client.query(
        `SELECT verification_status, verification_remarks, approved_at, reviewed_at, submitted_at
           FROM doctor_profiles WHERE id = $1`,
        [firstRow.id],
      )
    ).rows[0];
    assert.deepEqual(statusAfterSelfApprovalAttempt, approvedRowAfter);

    const duplicateRegister = await apiRequest('POST', '/api/v1/doctor/register', doctorBToken, {
      fullName: 'Dr. Dev Duplicate',
      specialization: 'Ayurveda & Integrative Medicine',
      registrationNumber: 'REG-D2-UNIQUE-001',
      mobile: '+91 90000 00012',
      consultationFee: 500,
    });
    assert.equal(duplicateRegister.status, 409, JSON.stringify(duplicateRegister.body));
    const doctorBProfiles = await client.query(
      `SELECT COUNT(*)::int AS count FROM doctor_profiles WHERE user_id = $1`,
      [DOCTOR_B],
    );
    assert.equal(doctorBProfiles.rows[0].count, 0);

    const registerNoAuth = await apiRequest('POST', '/api/v1/doctor/register', null, registrationA);
    assert.equal(registerNoAuth.status, 401);
    const registerPatient = await apiRequest('POST', '/api/v1/doctor/register', patientToken, registrationA);
    assert.equal(registerPatient.status, 403);
    const registerInvalid = await apiRequest('POST', '/api/v1/doctor/register', doctorBToken, {
      fullName: 'Dr. Dev Duplicate',
      specialization: 'Ayurveda & Integrative Medicine',
      registrationNumber: 'REG-D2-UNIQUE-002',
      mobile: 'invalid-phone',
      consultationFee: -10,
    });
    assert.equal(registerInvalid.status, 400);
    const verificationNoAuth = await apiRequest('GET', '/api/v1/doctor/verification', null);
    assert.equal(verificationNoAuth.status, 401);
    const verificationPatient = await apiRequest('GET', '/api/v1/doctor/verification', patientToken);
    assert.equal(verificationPatient.status, 403);
    const resubmitNoAuth = await apiRequest('POST', '/api/v1/doctor/verification/resubmit', null, { note: 'No auth' });
    assert.equal(resubmitNoAuth.status, 401);
    const resubmitPatient = await apiRequest('POST', '/api/v1/doctor/verification/resubmit', patientToken, { note: 'Wrong role' });
    assert.equal(resubmitPatient.status, 403);

    const uploadDocument = async (form) => {
      const response = await fetch(`http://127.0.0.1:${PORT}/api/v1/doctor/verification/documents`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${doctorAToken}` },
        body: form,
      });
      const body = await response.json();
      return { status: response.status, body };
    };
    const validUploadForm = new FormData();
    validUploadForm.append('label', 'Degree Certificate (BAMS/MD)');
    validUploadForm.append(
      'file',
      new Blob([Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'ascii')], {
        type: 'application/pdf',
      }),
      'degree-upload.pdf',
    );
    const uploadedDocument = await uploadDocument(validUploadForm);
    assert.equal(uploadedDocument.status, 201, JSON.stringify(uploadedDocument.body));
    assert.equal(uploadedDocument.body.data.fileName, 'degree-upload.pdf');
    assert.equal(uploadedDocument.body.data.type, 'application/pdf');
    assert.match(uploadedDocument.body.data.fileUrl, /^private:\/\/doctor-documents\/[0-9a-f-]+\.pdf$/);
    const uploadedDocumentRow = (
      await client.query(`SELECT file_url, file_type, file_size_bytes FROM doctor_documents WHERE id = $1`, [
        uploadedDocument.body.data.id,
      ])
    ).rows[0];
    assert.equal(uploadedDocumentRow.file_url, uploadedDocument.body.data.fileUrl);
    assert.equal(uploadedDocumentRow.file_type, 'application/pdf');
    assert.ok(Number(uploadedDocumentRow.file_size_bytes) > 0);
    assert.equal((await fs.readdir(path.join(tempRoot, 'doctor-docs'))).length, 1);

    const invalidTypeForm = new FormData();
    invalidTypeForm.append('label', 'Unsupported upload');
    invalidTypeForm.append('file', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'malicious.html');
    const invalidTypeUpload = await uploadDocument(invalidTypeForm);
    assert.equal(invalidTypeUpload.status, 400, JSON.stringify(invalidTypeUpload.body));
    const mismatchedTypeForm = new FormData();
    mismatchedTypeForm.append('label', 'Fake PDF upload');
    mismatchedTypeForm.append('file', new Blob(['not a pdf'], { type: 'application/pdf' }), 'fake.pdf');
    const mismatchedTypeUpload = await uploadDocument(mismatchedTypeForm);
    assert.equal(mismatchedTypeUpload.status, 400, JSON.stringify(mismatchedTypeUpload.body));
    const rejectedUploads = await client.query(
      `SELECT COUNT(*)::int AS count FROM doctor_documents WHERE doctor_id = $1 AND file_name = ANY($2::text[])`,
      [firstRow.id, ['malicious.html', 'fake.pdf']],
    );
    assert.equal(rejectedUploads.rows[0].count, 0);
    assert.equal((await fs.readdir(path.join(tempRoot, 'doctor-docs'))).length, 1);

    const unsafeDocument = await apiRequest('POST', '/api/v1/doctor/verification/documents', doctorAToken, {
      label: 'Unsafe document',
      fileName: 'unsafe.pdf',
      fileUrl: 'javascript:alert(1)',
    });
    assert.equal(unsafeDocument.status, 400, JSON.stringify(unsafeDocument.body));
    const unsafeDocRows = await client.query(`SELECT id FROM doctor_documents WHERE doctor_id = $1 AND file_name = 'unsafe.pdf'`, [firstRow.id]);
    assert.equal(unsafeDocRows.rows.length, 0);
    const unsafeRegistration = await apiRequest('POST', '/api/v1/doctor/register', doctorBToken, {
      fullName: 'Dr. Unsafe Document',
      specialization: 'Ayurveda & Integrative Medicine',
      registrationNumber: 'REG-D2-UNSAFE-DOC',
      mobile: '+91 90000 00013',
      documents: [{ label: 'Unsafe document', fileName: 'unsafe-register.pdf', fileUrl: 'data:text/html,<script>alert(1)</script>' }],
    });
    assert.equal(unsafeRegistration.status, 400, JSON.stringify(unsafeRegistration.body));
    assert.equal((await client.query(`SELECT COUNT(*)::int AS count FROM doctor_profiles WHERE user_id = $1`, [DOCTOR_B])).rows[0].count, 0);

    const availabilityPayload = {
      day: 'Saturday',
      start: '02:00',
      end: '04:00',
      slotMinutes: 30,
      mode: 'Video',
    };
    const blocker = new pg.Client({ connectionString: scopedUrl });
    await blocker.connect();
    let firstSlot;
    let secondSlot;
    try {
      await blocker.query('BEGIN');
      await blocker.query(`SELECT id FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [firstRow.id]);
      firstSlot = apiRequest('POST', '/api/v1/doctor/availability', doctorAToken, availabilityPayload);
      secondSlot = apiRequest('POST', '/api/v1/doctor/availability', doctorAToken, availabilityPayload);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await blocker.query('COMMIT');
    } finally {
      await blocker.end().catch(() => undefined);
    }
    const slotResults = await Promise.all([firstSlot, secondSlot]);
    assert.deepEqual(
      slotResults.map((result) => result.status).sort((a, b) => a - b),
      [201, 409],
      JSON.stringify(slotResults.map((result) => result.body)),
    );
    const activeSlots = await client.query(
      `SELECT COUNT(*)::int AS count FROM doctor_availability
        WHERE doctor_id = $1 AND lower(day_of_week) = 'saturday' AND is_active = TRUE`,
      [firstRow.id],
    );
    assert.equal(activeSlots.rows[0].count, 1);

    assert.ok(audits.some((item) => item.action === 'DOCTOR_REGISTRATION_SUBMITTED'));
    assert.ok(audits.some((item) => item.action === 'DOCTOR_VERIFICATION_RESUBMITTED'));
  } finally {
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    await stopService(service);
    await client.end().catch(() => undefined);
    await adminClient.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
});
