import { AppError, badRequest, forbidden, notFound, unauthorized } from '@nutrivedha/shared';
import { config } from '../config/env.js';
import { assertUuid, isoString, resolveNutritionistRow } from '../helpers.js';

const NUTRITIONIST_NOTIFICATION_TYPES = new Set([
  'Assignment',
  'Consultation',
  'Plan Review',
  'Progress',
  'Announcement',
  'Verification',
]);

type NutritionistNotificationType =
  | 'Assignment'
  | 'Consultation'
  | 'Plan Review'
  | 'Progress'
  | 'Announcement'
  | 'Verification';

interface NutritionistNotification {
  id: string;
  type: NutritionistNotificationType;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
}

interface NotificationFilters {
  unread?: string;
  filter?: string;
  status?: string;
  type?: string;
  category?: string;
}

function notificationServiceError(message = 'Notification service is unavailable.') {
  return new AppError(503, 'NOTIFICATION_SERVICE_UNAVAILABLE', message);
}

function downstreamMessage(payload: Record<string, any> | null, fallback: string): string {
  return String(payload?.error?.message ?? payload?.message ?? fallback);
}

async function callNotificationService(
  method: 'GET' | 'PATCH',
  path: string,
  authorization: string,
): Promise<Record<string, any>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.internalCallTimeoutMs);
  try {
    const response = await fetch(`${config.notificationServiceUrl}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(authorization ? { Authorization: authorization } : {}),
      },
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => null)) as Record<string, any> | null;
    if (response.status === 404) {
      throw notFound(downstreamMessage(payload, 'Notification not found.'));
    }
    if (response.status === 400) {
      throw badRequest(downstreamMessage(payload, 'Invalid notification request.'));
    }
    if (response.status === 401) {
      throw unauthorized(downstreamMessage(payload, 'Authentication required.'));
    }
    if (response.status === 403) {
      throw forbidden(downstreamMessage(payload, 'You do not have access to this notification.'));
    }
    if (!response.ok) throw notificationServiceError();
    return payload ?? {};
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw notificationServiceError();
  } finally {
    clearTimeout(timeout);
  }
}

function mapNotificationType(row: Record<string, any>): NutritionistNotificationType {
  const direct = typeof row.type === 'string' ? row.type.trim() : '';
  if (NUTRITIONIST_NOTIFICATION_TYPES.has(direct)) return direct as NutritionistNotificationType;
  const raw = `${row.type ?? ''} ${row.category ?? ''}`.toLowerCase();
  if (raw.includes('assign')) return 'Assignment';
  if (raw.includes('consult')) return 'Consultation';
  if (raw.includes('plan') || raw.includes('review') || raw.includes('diet') || raw.includes('recipe')) return 'Plan Review';
  if (raw.includes('progress') || raw.includes('risk') || raw.includes('alert')) return 'Progress';
  if (raw.includes('verif') || raw.includes('document')) return 'Verification';
  return 'Announcement';
}

function notificationRead(row: Record<string, any>): boolean {
  const value = row.read !== undefined ? row.read : row.isRead !== undefined ? row.isRead : row.is_read;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return String(value ?? '').trim().toLowerCase() === 'true';
}

function mapNutritionistNotification(row: Record<string, any>): NutritionistNotification {
  return {
    id: String(row.id ?? ''),
    type: mapNotificationType(row),
    title: String(row.title ?? ''),
    message: String(row.message ?? ''),
    createdAt: isoString(row.createdAt ?? row.created_at) ?? '',
    read: notificationRead(row),
  };
}

export async function listNotifications(
  userId: string,
  email: string | undefined,
  authorization: string,
  query: NotificationFilters = {},
): Promise<NutritionistNotification[]> {
  await resolveNutritionistRow(userId, email);
  const payload = await callNotificationService(
    'GET',
    '/api/v1/nutritionist/notifications?page=1&limit=100',
    authorization,
  );
  const rawItems = Array.isArray(payload.data)
    ? payload.data
    : Array.isArray(payload.items)
      ? payload.items
      : Array.isArray(payload)
        ? payload
        : [];
  const unreadValue = query.unread ?? query.filter ?? query.status;
  const unreadOnly = ['1', 'true', 'yes', 'unread'].includes(String(unreadValue ?? '').trim().toLowerCase());
  const typeValue = String(query.type ?? query.category ?? '').trim().toLowerCase();
  const typeFilter = !typeValue || typeValue === 'all' ? '' : typeValue;
  return rawItems
    .map(mapNutritionistNotification)
    .filter((item) => item.id && (!unreadOnly || !item.read))
    .filter((item) => !typeFilter || item.type.toLowerCase() === typeFilter);
}

export async function markNotificationRead(
  userId: string,
  id: string,
  email: string | undefined,
  authorization: string,
) {
  await resolveNutritionistRow(userId, email);
  assertUuid(id, 'notification id');
  const payload = await callNotificationService(
    'PATCH',
    `/api/v1/nutritionist/notifications/${encodeURIComponent(id)}/read`,
    authorization,
  );
  return payload.data ?? { id, isRead: true };
}

export async function markAllNotificationsRead(
  userId: string,
  email: string | undefined,
  authorization: string,
) {
  await resolveNutritionistRow(userId, email);
  const payload = await callNotificationService(
    'PATCH',
    '/api/v1/nutritionist/notifications/read-all',
    authorization,
  );
  return payload.data ?? { updated: true };
}
