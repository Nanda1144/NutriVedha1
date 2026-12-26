import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import { encryptSecret } from '../services/ai/dist/utils/crypto.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '..', '..');
dotenv.config({ path: path.join(repoRoot, '.env'), override: false });

const services = [
  { name: 'ai', dir: 'backend/services/ai', portEnv: 'AI_SERVICE_PORT', port: 32303, role: 'USER' },
  { name: 'medical', dir: 'backend/services/medical', portEnv: 'MEDICAL_SERVICE_PORT', port: 32305, role: 'USER' },
  { name: 'telemedicine', dir: 'backend/services/telemedicine', portEnv: 'TELEMEDICINE_SERVICE_PORT', port: 32306, role: 'USER' },
  { name: 'nutritionist', dir: 'backend/services/nutritionist', portEnv: 'NUTRITIONIST_SERVICE_PORT', port: 32312, role: 'NUTRITIONIST' },
];

function authToken(service) {
  const secret = process.env.JWT_SECRET;
  assert.ok(secret && secret.length >= 8, 'JWT_SECRET must be available for the authenticated 404 check');
  return jwt.sign(
    {
      sub: '00000000-0000-4000-8000-000000000001',
      role: service.role,
      email: 'member2-test@nutrivedha.local',
      permissions: [],
    },
    secret,
    { expiresIn: '5m' },
  );
}

function startService(service) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: path.join(repoRoot, service.dir),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      TRUST_GATEWAY_HEADERS: 'false',
      [service.portEnv]: String(service.port),
      PORT: String(service.port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const output = [];
  const collect = (chunk) => {
    const text = chunk.toString();
    output.push(text);
    if (output.length > 100) output.shift();
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);

  return { child, output };
}

function baseUrl(service) {
  return `http://127.0.0.1:${service.port}`;
}

function logsFor(running) {
  return `\n--- ${running.service.name} output ---\n${running.output.join('').slice(-4000)}`;
}

async function waitForHealth(running, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let lastProblem = 'no response';

  while (Date.now() < deadline) {
    if (running.child.exitCode !== null) {
      throw new Error(`${running.service.name} exited early with code ${running.child.exitCode}${logsFor(running)}`);
    }
    try {
      const response = await fetch(`${baseUrl(running.service)}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      const body = await response.json();
      if (response.status === 200 && body.status === 'UP' && body.db === 'UP') {
        return body;
      }
      lastProblem = `HTTP ${response.status} body=${JSON.stringify(body)}`;
    } catch (error) {
      lastProblem = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`${running.service.name} health check did not become UP: ${lastProblem}${logsFor(running)}`);
}

function waitForExit(child, timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve({ code: child.exitCode, signal: child.signalCode, timedOut: false });
      return;
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ code: child.exitCode, signal: child.signalCode, timedOut: true });
    }, timeoutMs);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, timedOut: false });
    });
  });
}

test('Member 2 services start, report DB health, log requests, enforce 404, and shut down', { timeout: 60_000 }, async () => {
  const runningServices = services.map((service) => ({
    service,
    ...startService(service),
  }));

  try {
    const healthBodies = await Promise.all(runningServices.map((running) => waitForHealth(running)));

    for (let index = 0; index < runningServices.length; index += 1) {
      const running = runningServices[index];
      const body = healthBodies[index];

      assert.equal(body.service, running.service.name);
      assert.equal(body.status, 'UP');
      assert.equal(body.db, 'UP');
      assert.equal(body.port, running.service.port);
      assert.ok(!Number.isNaN(Date.parse(body.timestamp)), `${running.service.name} timestamp should be ISO-8601`);
    }

    const healthChecks = await Promise.all(
      runningServices.map(async (running) => {
        const requestId = `test-${running.service.name}-health`;
        const response = await fetch(`${baseUrl(running.service)}/health`, {
          headers: { 'x-request-id': requestId },
        });
        return { running, response };
      }),
    );

    for (const { running, response } of healthChecks) {
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-request-id'), `test-${running.service.name}-health`);
      const body = await response.json();
      assert.equal(body.service, running.service.name);
      assert.equal(body.status, 'UP');
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
    for (const running of runningServices) {
      const output = running.output.join('');
      assert.match(output, /"msg":"Request completed"/, `${running.service.name} should emit structured request logs`);
      assert.ok(output.includes('"requestId":"test-'), `${running.service.name} request log should include requestId`);
    }

    const notFoundChecks = await Promise.all(
      runningServices.map(async (running) => {
        const response = await fetch(`${baseUrl(running.service)}/__member2_missing_route__`, {
          headers: { Authorization: `Bearer ${authToken(running.service)}` },
        });
        const body = await response.json();
        return { running, response, body };
      }),
    );

    for (const { running, response, body } of notFoundChecks) {
      assert.equal(response.status, 404, `${running.service.name} unknown route should return 404`);
      assert.equal(body.code, 'NOT_FOUND');
      assert.equal(body.success, false);
      assert.ok(response.headers.get('x-request-id'), `${running.service.name} should emit x-request-id`);
    }

    const ai = runningServices.find((running) => running.service.name === 'ai');
    const keysWithoutAuth = await fetch(`${baseUrl(ai.service)}/keys/status`);
    assert.equal(keysWithoutAuth.status, 401, 'AI keys/status must require authentication');

    const keysWithSpoofedHeaders = await fetch(`${baseUrl(ai.service)}/keys/status`, {
      headers: { 'x-user-id': '00000000-0000-4000-8000-000000000001', 'x-user-role': 'ADMIN' },
    });
    assert.equal(keysWithSpoofedHeaders.status, 401, 'x-user-* headers must not be trusted by default');

    const chatWithoutAuth = await fetch(`${baseUrl(ai.service)}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }),
    });
    assert.equal(chatWithoutAuth.status, 401, 'AI chat must require authentication');

    await Promise.all(
      runningServices.map(async (running) => {
        running.child.kill('SIGTERM');
        const result = await waitForExit(running.child);
        assert.equal(result.timedOut, false, `${running.service.name} should exit promptly after SIGTERM${logsFor(running)}`);
        if (process.platform !== 'win32') {
          assert.equal(result.code, 0, `${running.service.name} should exit with code 0 on SIGTERM${logsFor(running)}`);
        }
      }),
    );
  } finally {
    await Promise.all(
      runningServices.map(async (running) => {
        if (running.child.exitCode === null && running.child.signalCode === null) {
          running.child.kill('SIGKILL');
          await waitForExit(running.child, 2000);
        }
      }),
    );
  }
});

test('invalid service environment fails fast with a clear message and no secret leakage', async () => {
  const invalidSecret = 'not-a-valid-medical-encryption-key';
  const child = spawn(process.execPath, ['-e', "require('./dist/config/env.js')"], {
    cwd: path.join(repoRoot, 'backend/services/medical'),
    env: {
      ...process.env,
      MEDICAL_ENCRYPTION_KEY: invalidSecret,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });

  const result = await waitForExit(child, 10_000);
  assert.equal(result.timedOut, false);
  assert.notEqual(result.code, 0, 'invalid env should cause a non-zero exit');
  assert.match(output, /\[medical\] Invalid environment configuration/);
  assert.match(output, /MEDICAL_ENCRYPTION_KEY/);
  assert.ok(!output.includes(invalidSecret), 'validation output must not echo the invalid secret value');
});

function runConfigProbe(serviceDir, script, overrides) {
  const child = spawn(process.execPath, ['-e', script], {
    cwd: path.join(repoRoot, serviceDir),
    env: {
      ...process.env,
      ...overrides,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  return { child, getOutput: () => output };
}

test('canonical AI_PROVIDER_* variables override legacy aliases without leaking credentials', async () => {
  const masterKey = crypto.randomBytes(32).toString('hex');
  const canonicalA = 'canonical-key-alpha';
  const canonicalB = 'canonical-key-beta-longer';
  const legacy = 'legacy-key-must-not-be-used';
  const encryptedCanonical = [
    encryptSecret(canonicalA, masterKey),
    encryptSecret(canonicalB, masterKey),
  ].join(',');

  const probe = runConfigProbe(
    'backend/services/ai',
    `const { config } = require('./dist/config/env.js');
     console.log(JSON.stringify({
       provider: config.provider,
       model: config.model,
       timeoutMs: config.timeoutMs,
       llmTimeoutMs: config.llmTimeoutMs,
       keyCount: config.keys.length,
       keyIds: config.keys.map((key) => key.id),
       decryptedLengths: config.keys.map((key) => key.secret.reveal().length),
       issues: config.issues,
     }));`,
    {
      NODE_ENV: 'test',
      AI_PROVIDER: 'freellm',
      AI_PROVIDER_API_KEY: encryptedCanonical,
      AI_PROVIDER_MODEL: 'canonical-model',
      AI_PROVIDER_TIMEOUT_MS: '4321',
      FREELLM_KEYS_MASTER_KEY: masterKey,
      FREELLM_MODEL: 'legacy-model',
      FREELLM_TIMEOUT_MS: '9999',
      FREELLM_API_KEY_1: encryptSecret(legacy, masterKey),
      FREELLM_API_KEY_2: '',
      FREELLM_API_KEY_3: '',
      FREELLM_API_KEY_4: '',
      FREELLM_API_KEY_5: '',
    },
  );

  const result = await waitForExit(probe.child, 10_000);
  const output = probe.getOutput();
  assert.equal(result.timedOut, false);
  assert.equal(result.code, 0, `config probe failed: ${output}`);

  const parsed = JSON.parse(output.trim());
  assert.equal(parsed.provider, 'freellm');
  assert.equal(parsed.model, 'canonical-model');
  assert.equal(parsed.timeoutMs, 4321);
  assert.equal(parsed.llmTimeoutMs, 4321);
  assert.equal(parsed.keyCount, 2);
  assert.deepEqual(parsed.keyIds, ['provider-key-1', 'provider-key-2']);
  assert.deepEqual(parsed.decryptedLengths, [canonicalA.length, canonicalB.length]);
  assert.deepEqual(parsed.issues, []);
  assert.ok(!output.includes(canonicalA), 'probe must not print provider credential A');
  assert.ok(!output.includes(canonicalB), 'probe must not print provider credential B');
  assert.ok(!output.includes(legacy), 'probe must not print legacy credential');
});

test('MEDICAL_STORAGE_PROVIDER supports database and rejects unsupported providers safely', async () => {
  const medicalKey = crypto.randomBytes(32).toString('base64');
  const validProbe = runConfigProbe(
    'backend/services/medical',
    `const { config } = require('./dist/config/env.js');
     console.log(JSON.stringify({
       storageProvider: config.storageProvider,
       encryptionKeyVersion: config.encryptionKeyVersion,
     }));`,
    {
      NODE_ENV: 'test',
      MEDICAL_ENCRYPTION_KEY: medicalKey,
      MEDICAL_ENCRYPTION_KEY_VERSION: '3',
      MEDICAL_STORAGE_PROVIDER: ' database ',
    },
  );
  const validResult = await waitForExit(validProbe.child, 10_000);
  const validOutput = validProbe.getOutput();
  assert.equal(validResult.timedOut, false);
  assert.equal(validResult.code, 0, `medical config probe failed: ${validOutput}`);
  const parsed = JSON.parse(validOutput.trim());
  assert.equal(parsed.storageProvider, 'database');
  assert.equal(parsed.encryptionKeyVersion, 3);
  assert.ok(!validOutput.includes(medicalKey), 'probe must not print the medical key');

  const invalidProbe = runConfigProbe(
    'backend/services/medical',
    "require('./dist/config/env.js')",
    {
      NODE_ENV: 'test',
      MEDICAL_ENCRYPTION_KEY: medicalKey,
      MEDICAL_STORAGE_PROVIDER: 'filesystem',
    },
  );
  const invalidResult = await waitForExit(invalidProbe.child, 10_000);
  const invalidOutput = invalidProbe.getOutput();
  assert.equal(invalidResult.timedOut, false);
  assert.notEqual(invalidResult.code, 0, 'unsupported storage provider should fail fast');
  assert.match(invalidOutput, /\[medical\] Invalid environment configuration/);
  assert.match(invalidOutput, /MEDICAL_STORAGE_PROVIDER/);
  assert.ok(!invalidOutput.includes(medicalKey), 'validation output must not echo the medical key');
});
