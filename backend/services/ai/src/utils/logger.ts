import { Secret } from './crypto.js';

const registeredSecrets = new Set<string>();

export function registerSecret(value?: string | null): void {
  if (value && value.length >= 6) {
    registeredSecrets.add(value);
  }
}

export function registerSecretObject(secret: Secret): void {
  registerSecret(secret.reveal());
}

export function redactText(input: string): string {
  let output = input;

  for (const secret of registeredSecrets) {
    output = output.split(secret).join('[REDACTED]');
  }

  output = output.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  output = output.replace(/freellmapi-[A-Za-z0-9._-]+/gi, '[REDACTED]');

  return output;
}

function formatValue(value: unknown, seen: Set<unknown>): string {
  if (typeof value === 'string') {
    return redactText(value);
  }
  if (value instanceof Secret) {
    return value.toString();
  }
  if (value instanceof Error) {
    return redactText(value.stack ?? `${value.name}: ${value.message}`);
  }
  if (value === null) {
    return 'null';
  }
  if (value === undefined) {
    return 'undefined';
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (typeof value === 'function') {
    return `[function ${value.name || 'anonymous'}]`;
  }
  if (typeof value === 'symbol') {
    return value.toString();
  }
  if (seen.has(value)) {
    return '[circular]';
  }

  seen.add(value);
  try {
    return redactText(
      JSON.stringify(value, (_key, item) => {
        if (item instanceof Secret) {
          return item.toString();
        }
        if (typeof item === 'string') {
          return redactText(item);
        }
        return item;
      }),
    );
  } catch {
    return '[unserializable]';
  }
}

function write(level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG', args: unknown[]): void {
  const line = args.map((arg) => formatValue(arg, new Set<unknown>())).join(' ');
  const message = `[ai][${level}] ${line}`;

  if (level === 'ERROR') {
    console.error(message);
    return;
  }
  if (level === 'WARN') {
    console.warn(message);
    return;
  }
  console.log(message);
}

export const logger = {
  info: (...args: unknown[]): void => write('INFO', args),
  warn: (...args: unknown[]): void => write('WARN', args),
  error: (...args: unknown[]): void => write('ERROR', args),
  debug: (...args: unknown[]): void => {
    if (process.env.NODE_ENV !== 'production') {
      write('DEBUG', args);
    }
  },
};
