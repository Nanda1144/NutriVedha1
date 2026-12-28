import type { NextFunction, Request, Response } from 'express';

export interface LogFields {
  [key: string]: unknown;
}

const REDACTED = '[REDACTED]';
const MAX_LOGGED_ARRAY_ITEMS = 200;
const MAX_LOGGED_DEPTH = 8;

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|passcode|secret|token|authorization|cookie|apikey|privatekey|encryptionkey|masterkey|accesskey|credential|sessionid|ciphertext|wrappedkey|encrypteddata)/;
const SENSITIVE_EXACT_KEYS = new Set([
  'iv',
  'authtag',
  'body',
  'requestbody',
  'responsebody',
  'file',
  'filedata',
  'content',
  'medicalreport',
  'reportdata',
  'reporttext',
  'diagnosis',
  'prescription',
  'patientname',
  'notes',
  'symptoms',
  'email',
  'mobile',
  'phone',
  'address',
  'dateofbirth',
  'dob',
]);

function redactText(value: string): string {
  return value
    .replace(/\bpostgres(?:ql)?:\/\/[^:\s/@]+:[^@\s/]+@/gi, 'postgresql://[REDACTED]@')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, `Bearer ${REDACTED}`)
    .replace(/\b(?:sk|freellmapi)-[A-Za-z0-9._-]{8,}/gi, REDACTED)
    .replace(/\benc:v1:[0-9a-f]+:[0-9a-f]+:[0-9a-f]+\b/gi, REDACTED);
}

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return SENSITIVE_KEY_PATTERN.test(normalized) || SENSITIVE_EXACT_KEYS.has(normalized);
}

function sanitizeValue(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (depth > MAX_LOGGED_DEPTH) return '[MAX_DEPTH]';
  if (typeof value === 'string') return redactText(value);
  if (value === null || value === undefined) return value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol') return `[${typeof value}]`;
  if (value instanceof Error) {
    return {
      name: redactText(value.name),
      message: redactText(value.message),
    };
  }
  if (typeof value !== 'object') return redactText(String(value));
  if (seen.has(value)) return '[Circular]';

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value
        .slice(0, MAX_LOGGED_ARRAY_ITEMS)
        .map((item) => sanitizeValue(item, seen, depth + 1));
    }
    const sanitized: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      sanitized[key] = isSensitiveKey(key)
        ? REDACTED
        : sanitizeValue(child, seen, depth + 1);
    }
    return sanitized;
  } finally {
    seen.delete(value);
  }
}

export function sanitizeLogFields(fields?: LogFields): LogFields {
  if (!fields) return {};
  const seen = new WeakSet<object>();
  const sanitized: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    sanitized[key] = isSensitiveKey(key) ? REDACTED : sanitizeValue(value, seen, 0);
  }
  return sanitized;
}

function emit(level: string, message: string, fields?: LogFields): void {
  const record = {
    level,
    time: new Date().toISOString(),
    service: process.env.SERVICE_NAME ?? 'nutrivedha-service',
    msg: redactText(message),
    ...sanitizeLogFields(fields),
  };
  const line = JSON.stringify(record);
  if (level === 'error') {
    // eslint-disable-next-line no-console
    console.error(line);
  } else {
    // eslint-disable-next-line no-console
    console.log(line);
  }
}

export const logger = {
  info: (message: string, fields?: LogFields) => emit('info', message, fields),
  warn: (message: string, fields?: LogFields) => emit('warn', message, fields),
  error: (message: string, fields?: LogFields) => emit('error', message, fields),
  debug: (message: string, fields?: LogFields) => {
    if (process.env.NODE_ENV !== 'production') emit('debug', message, fields);
  },
};

/**
 * Emits one structured access log per completed HTTP request. Mount after
 * requestIdMiddleware so failures can be correlated with the response header.
 */
export function requestLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
  const startedAt = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const fields: LogFields = {
      requestId: String(res.getHeader('x-request-id') ?? ''),
      method: req.method,
      path: req.originalUrl.split('?')[0],
      statusCode: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    };

    if (res.statusCode >= 500) {
      logger.error('Request completed', fields);
    } else if (res.statusCode >= 400) {
      logger.warn('Request completed', fields);
    } else {
      logger.info('Request completed', fields);
    }
  });

  next();
}
