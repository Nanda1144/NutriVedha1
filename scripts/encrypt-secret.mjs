#!/usr/bin/env node
import { createCipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ENCRYPTION_PREFIX = 'enc:v1:';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function getArg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function hasFlag(name) {
  return process.argv.includes(name);
}

function readEnvFile(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return '';
    }
    throw error;
  }
}

function readVar(text, name) {
  const match = text.match(new RegExp(`^[ \\t]*${name}[ \\t]*=[ \\t]*(.*)$`, 'm'));
  if (!match) {
    return undefined;
  }
  return match[1].trim().replace(/^(['"])(.*)\1$/, '$2');
}

function upsertVar(text, name, value) {
  const pattern = new RegExp(`^[ \\t]*${name}[ \\t]*=.*$`, 'm');
  const line = `${name}=${value}`;

  if (pattern.test(text)) {
    return text.replace(pattern, line);
  }

  const prefix = text.length > 0 && !text.endsWith('\n') ? `${text}\n` : text;
  return `${prefix}${line}\n`;
}

function writeEnvFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { encoding: 'utf8', mode: 0o600 });
}

function encrypt(plaintext, masterKeyHex) {
  const key = Buffer.from(masterKeyHex, 'hex');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTION_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext.toString('hex')}`;
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      let data = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => {
        data += chunk;
      });
      process.stdin.on('end', () => resolve(data.trim()));
      process.stdin.on('error', reject);
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    let promptWritten = false;
    const originalWrite = typeof rl._writeToOutput === 'function' ? rl._writeToOutput.bind(rl) : undefined;

    if (originalWrite) {
      rl._writeToOutput = (text) => {
        if (!promptWritten) {
          promptWritten = true;
          originalWrite(text);
        }
      };
    }

    rl.question(question, (answer) => {
      if (originalWrite) {
        originalWrite('\n');
      }
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  const envFile = path.resolve(getArg('--env-path') ?? path.join(ROOT, '.env'));
  let text = readEnvFile(envFile);
  let masterKey = readVar(text, 'FREELLM_KEYS_MASTER_KEY');

  if (!masterKey) {
    masterKey = randomBytes(32).toString('hex');
    text = upsertVar(text, 'FREELLM_KEYS_MASTER_KEY', masterKey);
    writeEnvFile(envFile, text);
    console.log(`Generated FREELLM_KEYS_MASTER_KEY in ${envFile}`);
  }

  if (!/^[0-9a-fA-F]{64}$/.test(masterKey)) {
    throw new Error('FREELLM_KEYS_MASTER_KEY must be exactly 64 hex characters (32 bytes).');
  }

  if (hasFlag('--generate-master-key')) {
    console.log('Master key is ready. No secret was encrypted.');
    return;
  }

  const target = getArg('--set');
  if (!target) {
    console.error('Usage:');
    console.error('  node scripts/encrypt-secret.mjs --set AI_PROVIDER_API_KEY');
    console.error('  node scripts/encrypt-secret.mjs --generate-master-key');
    console.error('Options: --env-path <path>');
    process.exitCode = 1;
    return;
  }

  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(target)) {
    throw new Error('Invalid environment variable name.');
  }

  const plaintext = await promptHidden(`Enter plaintext value for ${target} (input hidden): `);
  if (!plaintext) {
    throw new Error('No value provided; nothing was changed.');
  }

  text = upsertVar(text, target, encrypt(plaintext, masterKey));
  writeEnvFile(envFile, text);

  console.log(`Encrypted ${target} and saved it to ${envFile}.`);
}

main().catch((error) => {
  console.error('Failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
