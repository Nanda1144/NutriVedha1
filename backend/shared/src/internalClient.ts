import './env.js';
import { logger } from './logger.js';

const NOTIFICATION_URL = (process.env.NOTIFICATION_SERVICE_URL ?? 'http://localhost:3010').replace(/\/+$/, '');
const ANALYTICS_URL = (process.env.ANALYTICS_SERVICE_URL ?? 'http://localhost:3011').replace(/\/+$/, '');
const TIMEOUT_MS = Number(process.env.INTERNAL_CALL_TIMEOUT_MS ?? 2500);

async function postInternal(path: string, baseUrl: string, body: Record<string, unknown>): Promise<unknown> {
  const token = process.env.INTERNAL_SERVICE_TOKEN ?? '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'x-internal-service-token': token } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      logger.warn('Internal service call failed', { path, status: response.status });
      return null;
    }
    try {
      return await response.json();
    } catch {
      return null;
    }
  } catch (error) {
    logger.warn('Internal service call unavailable', {
      path,
      error: error instanceof Error ? error.message : 'unknown',
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type NotificationRecipientType = 'USER' | 'DOCTOR' | 'NUTRITIONIST' | 'FITNESS_PARTNER' | 'ADMIN';

export interface NotificationPayload {
  recipientType: NotificationRecipientType;
  recipientId: string;
  type: string;
  title: string;
  message: string;
  link?: string;
  category?: string;
  priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
  metadata?: Record<string, unknown>;
}

/** Fire-and-forget in-app notification emission via Member 4 internal API. */
export function notify(payload: NotificationPayload): Promise<void> {
  if (!payload.recipientId) return Promise.resolve();
  void postInternal('/internal/notifications', NOTIFICATION_URL, payload as unknown as Record<string, unknown>);
  return Promise.resolve();
}

export interface AuditPayload {
  actorId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  description: string;
  metadata?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
}

/** Fire-and-forget append-only audit event via Member 4 internal API. */
export function audit(payload: AuditPayload): Promise<void> {
  void postInternal('/internal/analytics/audit-logs', ANALYTICS_URL, payload as unknown as Record<string, unknown>);
  return Promise.resolve();
}

export function activity(
  userId: string | undefined,
  eventName: string,
  eventData?: Record<string, unknown>,
): Promise<void> {
  if (!userId) return Promise.resolve();
  void postInternal('/internal/analytics/activity-events', ANALYTICS_URL, {
    userId,
    eventName,
    eventData: eventData ?? {},
  });
  return Promise.resolve();
}

export async function callInternal<T = unknown>(
  baseUrl: string,
  path: string,
  options: { method?: string; body?: Record<string, unknown>; timeoutMs?: number } = {},
): Promise<T | null> {
  const token = process.env.INTERNAL_SERVICE_TOKEN ?? '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'x-internal-service-token': token } : {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export { NOTIFICATION_URL, ANALYTICS_URL };
