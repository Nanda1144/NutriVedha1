import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PG_ENV_KEYS = [
  'PGHOST',
  'PGHOSTADDR',
  'PGPORT',
  'PGDATABASE',
  'PGUSER',
  'PGPASSWORD',
  'PGPASSFILE',
  'PGSERVICE',
  'PGSERVICEFILE',
  'PGOPTIONS',
  'PGAPPNAME',
  'PGSSLMODE',
  'PGSSLNEGOTIATION',
  'PGSSLCOMPRESSION',
  'PGSSLCERT',
  'PGSSLKEY',
  'PGSSLROOTCERT',
  'PGSSLCRL',
  'PGREQUIREPEER',
  'PGKRBSRVNAME',
  'PGGSSLIB',
  'PGCONNECT_TIMEOUT',
  'PGCLIENTENCODING',
  'PGTARGETSESSIONATTRS',
  'PGCHANNELBINDING',
];

const URL_PARAM_ENV = {
  application_name: 'PGAPPNAME',
  connect_timeout: 'PGCONNECT_TIMEOUT',
  sslmode: 'PGSSLMODE',
  sslnegotiation: 'PGSSLNEGOTIATION',
  sslcompression: 'PGSSLCOMPRESSION',
  sslcert: 'PGSSLCERT',
  sslkey: 'PGSSLKEY',
  sslrootcert: 'PGSSLROOTCERT',
  sslcrl: 'PGSSLCRL',
  options: 'PGOPTIONS',
  target_session_attrs: 'PGTARGETSESSIONATTRS',
  channel_binding: 'PGCHANNELBINDING',
  client_encoding: 'PGCLIENTENCODING',
};

function parsePort(value) {
  const port = Number(value || 5432);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PostgreSQL port must be an integer between 1 and 65535.');
  }
  return port;
}

export function parsePostgresUrl(connectionString, fallbackEnv = {}) {
  if (typeof connectionString !== 'string' || !connectionString.trim()) {
    throw new Error('PostgreSQL connection URL is required.');
  }
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('PostgreSQL connection URL is malformed.');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('PostgreSQL connection URL must use postgres:// or postgresql://.');
  }

  const database = decodeURIComponent(url.pathname.replace(/^\/+/, '')) || fallbackEnv.PGDATABASE;
  if (!database) {
    throw new Error('PostgreSQL connection URL must include a database name.');
  }
  const host = decodeURIComponent(url.hostname) || fallbackEnv.PGHOST;
  if (!host) {
    throw new Error('PostgreSQL connection URL must include a host.');
  }
  const port = parsePort(url.port || fallbackEnv.PGPORT);
  const user = url.username ? decodeURIComponent(url.username) : fallbackEnv.PGUSER;
  const password = url.password ? decodeURIComponent(url.password) : fallbackEnv.PGPASSWORD;

  const pgEnv = {
    PGHOST: host,
    PGPORT: String(port),
    PGDATABASE: database,
  };
  if (user) pgEnv.PGUSER = user;
  if (password !== undefined && password !== '') pgEnv.PGPASSWORD = password;

  for (const [param, envName] of Object.entries(URL_PARAM_ENV)) {
    if (url.searchParams.has(param)) {
      pgEnv[envName] = url.searchParams.get(param);
    } else if (fallbackEnv[envName] !== undefined && fallbackEnv[envName] !== '') {
      pgEnv[envName] = String(fallbackEnv[envName]);
    }
  }

  return {
    clientConfig: {
      connectionString,
      host,
      port,
      database,
      ...(user ? { user } : {}),
      ...(password !== undefined ? { password } : {}),
    },
    pgEnv,
    host,
    port,
    database,
  };
}

export function connectionFromEnv(env = process.env, { allowIndividualVars = true } = {}) {
  if (env.DATABASE_URL) {
    const parsed = parsePostgresUrl(env.DATABASE_URL, env);
    const pgEnv = { ...parsed.pgEnv };
    if (allowIndividualVars) {
      for (const key of PG_ENV_KEYS) {
        if (env[key] !== undefined && env[key] !== '') pgEnv[key] = String(env[key]);
      }
    }
    const port = parsePort(pgEnv.PGPORT);
    return {
      ...parsed,
      port,
      host: pgEnv.PGHOST,
      database: pgEnv.PGDATABASE,
      clientConfig: {
        ...parsed.clientConfig,
        host: pgEnv.PGHOST,
        port,
        database: pgEnv.PGDATABASE,
        ...(pgEnv.PGUSER ? { user: pgEnv.PGUSER } : {}),
        ...(pgEnv.PGPASSWORD !== undefined ? { password: pgEnv.PGPASSWORD } : {}),
      },
      pgEnv,
    };
  }

  if (!allowIndividualVars) {
    throw new Error('DATABASE_URL is required.');
  }
  if (!env.PGDATABASE) {
    throw new Error('DATABASE_URL or individual PGHOST/PGDATABASE variables are required.');
  }
  const host = env.PGHOST || 'localhost';
  const port = parsePort(env.PGPORT);
  const pgEnv = {
    PGHOST: host,
    PGPORT: String(port),
    PGDATABASE: env.PGDATABASE,
  };
  for (const key of PG_ENV_KEYS) {
    if (env[key] !== undefined && env[key] !== '' && key !== 'PGHOST' && key !== 'PGPORT' && key !== 'PGDATABASE') {
      pgEnv[key] = String(env[key]);
    }
  }
  return {
    clientConfig: {
      host,
      port,
      database: env.PGDATABASE,
      ...(env.PGUSER ? { user: env.PGUSER } : {}),
      ...(env.PGPASSWORD !== undefined ? { password: env.PGPASSWORD } : {}),
    },
    pgEnv,
    host,
    port,
    database: env.PGDATABASE,
  };
}

export function buildToolEnv(env, connection) {
  const result = { ...env };
  for (const key of PG_ENV_KEYS) delete result[key];
  delete result.DATABASE_URL;
  delete result.TARGET_DATABASE_URL;
  Object.assign(result, connection.pgEnv);
  return result;
}

function normalizeHost(host) {
  const normalized = String(host || '').toLowerCase();
  if (normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1') return 'localhost';
  return normalized;
}

export function sameDatabase(first, second) {
  return (
    normalizeHost(first.host) === normalizeHost(second.host) &&
    Number(first.port) === Number(second.port) &&
    String(first.database).toLowerCase() === String(second.database).toLowerCase()
  );
}

function extractMajor(version) {
  const match = String(version || '').match(/(\d+)(?:\.\d+)?/);
  return match ? Number(match[1]) : 0;
}

async function isFile(filePath) {
  try {
    return (await fsp.stat(filePath)).isFile();
  } catch {
    return false;
  }
}

function executableName(tool, env) {
  return env.OS === 'Windows_NT' || process.platform === 'win32' ? `${tool}.exe` : tool;
}

export async function findPgTool(tool, { pgBinDir, env = process.env, serverMajor } = {}) {
  const executable = executableName(tool, env);
  const explicitDir = pgBinDir || env.PG_BIN_DIR;
  if (explicitDir) {
    const explicitPath = path.join(path.resolve(explicitDir), executable);
    if (await isFile(explicitPath)) return explicitPath;
    throw new Error(`PG_BIN_DIR does not contain ${executable}: ${explicitPath}`);
  }

  const candidates = [];
  if (process.platform === 'win32') {
    const programFiles = env.ProgramFiles || env.PROGRAMFILES || 'C:\\Program Files';
    const pgRoot = path.join(programFiles, 'PostgreSQL');
    try {
      const directories = (await fsp.readdir(pgRoot, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort((a, b) => {
          const aPreferred = extractMajor(a) === Number(serverMajor) ? 1 : 0;
          const bPreferred = extractMajor(b) === Number(serverMajor) ? 1 : 0;
          if (aPreferred !== bPreferred) return bPreferred - aPreferred;
          return extractMajor(b) - extractMajor(a);
        });
      for (const directory of directories) {
        candidates.push(path.join(pgRoot, directory, 'bin', executable));
      }
    } catch {
      // The PATH lookup below may still find a client installation.
    }
  }

  for (const candidate of candidates) {
    if (await isFile(candidate)) return candidate;
  }

  const pathEntries = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  for (const directory of pathEntries) {
    const candidate = path.join(directory, executable);
    if (await isFile(candidate)) return candidate;
  }

  throw new Error(
    `Could not find ${executable}. Add PostgreSQL client tools to PATH or set PG_BIN_DIR.`,
  );
}

export function runCommand(command, args, { env = process.env, input, timeoutMs = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timer;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    };

    child.stdout.on('data', (chunk) => {
      if (stdout.length < 512 * 1024) stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 512 * 1024) stderr += chunk.toString();
    });
    child.once('error', (error) => finish(error));
    child.once('close', (code, signal) => finish(null, { code, signal, stdout, stderr }));
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        child.kill();
        finish(new Error(`Command timed out after ${timeoutMs}ms: ${path.basename(command)}`));
      }, timeoutMs);
    }
    if (input) {
      child.stdin.on('error', () => undefined);
      child.stdin.end(input);
    }
  });
}
