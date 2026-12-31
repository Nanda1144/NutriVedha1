import { randomUUID } from 'node:crypto';
import express, { Express, NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { z } from 'zod';
import {
  activity,
  asyncHandler,
  audit,
  badRequest,
  conflict,
  db,
  getAuth,
  notFound,
  parsePagination,
  requireActiveSession,
  requireAuth,
  requirePermission,
  requireInternal,
  requireRole,
  sendCreated,
  sendNoContent,
  sendOk,
  sendRaw,
  type NotificationRecipientType,
} from '@nutrivedha/shared';
import {
  errorMiddleware,
  notFoundMiddleware,
  requestIdMiddleware,
  requestLoggerMiddleware,
} from '@nutrivedha/shared';
import { config } from './config/env.js';
import { dispatchChannels } from './adapters.js';

const RECIPIENT_TYPES = ['USER', 'DOCTOR', 'NUTRITIONIST', 'FITNESS_PARTNER', 'ADMIN'] as const;
const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'] as const;

const notificationSchema = z.object({
  recipientType: z.enum(RECIPIENT_TYPES),
  recipientId: z.string().trim().min(1),
  type: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1),
  link: z.string().trim().optional().nullable(),
  category: z.string().trim().max(50).optional().nullable(),
  priority: z.enum(PRIORITIES).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const broadcastSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().optional(),
    message: z.string().trim().optional(),
    category: z.string().trim().max(50).optional(),
    type: z.string().trim().max(80).optional(),
    audience: z.union([z.string(), z.array(z.string())]).optional(),
    channels: z.array(z.string()).optional(),
    link: z.string().trim().optional(),
    scheduleAt: z.string().trim().optional(),
    recipientIds: z.array(z.string()).optional(),
    userIds: z.array(z.string()).optional(),
  })
  .refine((value) => Boolean((value.body ?? value.message ?? '').trim()), {
    message: 'body or message is required',
    path: ['body'],
  });

const preferenceSchema = z
  .object({
    preferences: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const bannerSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    subtitle: z.string().trim().max(300).optional(),
    targetUrl: z.string().trim().regex(/^$|^https?:\/\/|^\/(?!\/)/, 'Use an http(s) or site-relative URL.').optional(),
    imageUrl: z.string().trim().regex(/^$|^https?:\/\/|^\/(?!\/)/, 'Use an http(s) or site-relative URL.').optional(),
    status: z.enum(['PUBLISHED', 'DRAFT', 'ARCHIVED']).optional(),
    placement: z.enum(['HERO', 'PROMO_STRIP', 'FOOTER_CALLOUT']).optional(),
    priority: z.coerce.number().int().optional(),
    startDate: z.iso.datetime({ offset: true }).or(z.iso.date()).optional().nullable(),
    endDate: z.iso.datetime({ offset: true }).or(z.iso.date()).optional().nullable(),
  })
  .passthrough();

const faqSchema = z
  .object({
    question: z.string().trim().min(1),
    answer: z.string().trim().min(1),
    category: z.string().trim().min(1).max(50).optional(),
    isPublished: z.boolean().optional(),
    displayOrder: z.coerce.number().int().optional(),
    audience: z.array(z.string().trim().min(1).max(50)).min(1).optional(),
  })
  .passthrough();

const announcementSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    message: z.string().trim().min(1),
    type: z.enum(['INFO', 'MAINTENANCE', 'PROMOTION', 'CRITICAL']).optional(),
    isPublished: z.boolean().optional(),
    targetAudience: z.string().trim().max(50).optional(),
    startsAt: z.iso.datetime({ offset: true }).optional().nullable(),
    endsAt: z.iso.datetime({ offset: true }).optional().nullable(),
  })
  .passthrough();

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function iso(value: unknown): string | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function assertMandatoryKept(incoming: Record<string, unknown>): void {
  const blocked = Object.entries(incoming).filter(([key, value]) => value === false && /security|critical/i.test(key));
  if (blocked.length) throw badRequest('Security and critical alerts cannot be disabled.');
}

function normalizePreferenceKey(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function filterList<T extends object>(req: Request, res: Response, items: T[]): T[] {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const found = search
    ? items.filter((item) => Object.values(item).some((v) => typeof v === 'string' && v.toLowerCase().includes(search)))
    : items;
  res.setHeader('X-Total-Count', found.length);
  if (req.query.page === undefined && req.query.limit === undefined) return found;
  const { offset, limit } = parsePagination(req.query as Record<string, unknown>, { page: 1, limit: 20, maxLimit: 100 });
  return found.slice(offset, offset + limit);
}

function assertDateRange(start: unknown, end: unknown): void {
  if (start && end && new Date(end as string) <= new Date(start as string)) {
    throw badRequest('The end date must be after the start date.');
  }
}

async function auditPublish(req: Request, targetType: string, targetId: string): Promise<void> {
  const auth = getAuth(req);
  await audit({ actorId: auth.userId, actorRole: auth.role, action: 'CONTENT_PUBLISH', targetType, targetId,
    description: `Published ${targetType}.` });
}

function mapNotification(row: Record<string, any>) {
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    type: row.type ?? row.category ?? 'GENERAL',
    category: row.category ?? 'GENERAL',
    priority: row.priority ?? 'NORMAL',
    link: row.link ?? undefined,
    isRead: Boolean(row.is_read),
    readAt: iso(row.read_at),
    metadata: row.metadata ?? {},
    createdAt: iso(row.created_at),
  };
}

async function recipientExists(
  recipientType: NotificationRecipientType,
  recipientId: string,
): Promise<boolean> {
  try {
    if (recipientType === 'USER') {
      return Boolean(await db.one(`SELECT 1 FROM users WHERE id::text = $1`, [recipientId]));
    }
    if (recipientType === 'DOCTOR') {
      const row = await db.one(
        `SELECT 1 FROM doctor_profiles WHERE id::text = $1 OR user_id::text = $1 LIMIT 1`,
        [recipientId],
      );
      if (row) return true;
    } else if (recipientType === 'NUTRITIONIST') {
      const row = await db.one(
        `SELECT 1 FROM nutritionist_profiles WHERE id::text = $1 OR user_id::text = $1 LIMIT 1`,
        [recipientId],
      );
      if (row) return true;
    }
    if (recipientType === 'ADMIN') {
      const admin = await db.one(`SELECT 1 FROM admin_accounts WHERE id::text = $1 LIMIT 1`, [recipientId]);
      if (admin) return true;
    }
    const user = await db.one(`SELECT 1 FROM users WHERE id::text = $1 LIMIT 1`, [recipientId]);
    return Boolean(user);
  } catch {
    return false;
  }
}

async function loadPreferences(recipientType: NotificationRecipientType, recipientId: string): Promise<Record<string, unknown>> {
  try {
    const row = await db.one(
      `SELECT preferences FROM notification_preferences WHERE recipient_type = $1 AND recipient_id = $2`,
      [recipientType, recipientId],
    );
    if (row?.preferences && typeof row.preferences === 'object') {
      return row.preferences as Record<string, unknown>;
    }
  } catch {
    // Table may not exist before migration 004 is applied.
  }

  if (recipientType === 'NUTRITIONIST') {
    try {
      const row = await db.one(
        `SELECT notification_preferences FROM nutritionist_profiles WHERE id::text = $1 OR user_id::text = $1 ORDER BY (user_id::text = $1) DESC LIMIT 1`,
        [recipientId],
      );
      if (row?.notification_preferences && typeof row.notification_preferences === 'object') {
        return row.notification_preferences as Record<string, unknown>;
      }
    } catch {
      // Optional profile table.
    }
  }
  return {};
}

const PREFERENCE_DEFAULTS: Record<string, boolean> = Object.fromEntries(
  ['inApp', 'email', 'sms', 'push', 'APPOINTMENT', 'PRESCRIPTION', 'DIET_PLAN', 'ORDER', 'MEMBERSHIP', 'SESSION',
    'ASSIGNMENT', 'ATTENDANCE', 'SYSTEM', 'BROADCAST', 'PAYMENT'].map((key) => [key, true]),
);

/** Security and critical messages are always delivered. */
function isSuppressedBy(
  prefs: Record<string, unknown>,
  type: string,
  category: string | null | undefined,
  priority: string,
): boolean {
  if (priority === 'CRITICAL' || type.toUpperCase().includes('SECURITY')) return false;
  if (prefs.enabled === false) return true;

  const candidates = new Set<string>();
  for (const value of [type, category]) {
    const key = normalizePreferenceKey(value);
    if (!key) continue;
    candidates.add(key);
    candidates.add(`${key}s`);
    candidates.add(`new${key}s`);
  }
  return Object.entries(prefs).some(([key, value]) => value === false && candidates.has(normalizePreferenceKey(key)));
}

async function isNotificationSuppressed(
  recipientType: NotificationRecipientType,
  recipientId: string,
  type: string,
  category: string | null | undefined,
  priority: string,
): Promise<boolean> {
  return isSuppressedBy(await loadPreferences(recipientType, recipientId), type, category, priority);
}

export async function createNotification(payload: z.infer<typeof notificationSchema>) {
  if (!(await recipientExists(payload.recipientType, payload.recipientId))) {
    throw notFound('Notification recipient not found.');
  }

  const priority = payload.priority ?? 'NORMAL';
  if (
    await isNotificationSuppressed(
      payload.recipientType,
      payload.recipientId,
      payload.type,
      payload.category,
      priority,
    )
  ) {
    return { id: null, skipped: true };
  }

  const userId = payload.recipientType === 'USER' && isUuid(payload.recipientId) ? payload.recipientId : null;
  const category = (payload.category ?? 'GENERAL').slice(0, 50);
  const row = await db.one(
    `INSERT INTO notifications
       (recipient_type, recipient_id, user_id, type, title, message, link, category, priority, metadata, is_read)
     VALUES ($1, $2, $3::uuid, $4, $5, $6, $7, $8, $9, $10::jsonb, FALSE)
     RETURNING id, created_at`,
    [
      payload.recipientType,
      payload.recipientId,
      userId,
      payload.type.slice(0, 80),
      payload.title,
      payload.message,
      payload.link ?? null,
      category,
      priority,
      JSON.stringify(payload.metadata ?? {}),
    ],
  );

  await activity(userId ?? undefined, 'NOTIFICATION_SENT', { notificationId: row?.id, type: payload.type });

  return { id: row?.id, skipped: false };
}

async function getProviderRecipientIds(recipientType: NotificationRecipientType, userId: string): Promise<string[]> {
  const ids = [userId];
  try {
    if (recipientType === 'DOCTOR') {
      const row = await db.one(
        `SELECT id FROM doctor_profiles WHERE user_id::text = $1 OR id::text = $1 LIMIT 1`,
        [userId],
      );
      if (row?.id) ids.push(String(row.id));
    } else if (recipientType === 'NUTRITIONIST') {
      const row = await db.one(
        `SELECT id FROM nutritionist_profiles WHERE user_id::text = $1 OR id::text = $1 LIMIT 1`,
        [userId],
      );
      if (row?.id) ids.push(String(row.id));
    }
  } catch {
    // Optional provider profile tables.
  }
  return ids;
}

function mapCampaign(row: Record<string, any>) {
  const stats = (row.stats && typeof row.stats === 'object' ? row.stats : {}) as Record<string, any>;
  const status = String(row.status ?? 'SENT');
  const mappedStatus = status === 'SCHEDULED' || status === 'DRAFT' ? 'SCHEDULED' : 'SENT';
  return {
    id: row.id,
    title: row.title,
    body: row.message,
    category: row.category ?? 'SYSTEM',
    audience: row.audience,
    targetCount: Number(stats.sent ?? stats.target ?? 0),
    deliveredCount: Number(stats.delivered ?? stats.sent ?? 0),
    readCount: Number(row.read_count ?? 0),
    status: mappedStatus,
    sentAt: iso(row.sent_at),
    createdBy: row.created_by ?? 'System',
    createdAt: iso(row.created_at),
    channels: Array.isArray(row.channels) ? row.channels : ['IN_APP'],
    scheduledAt: iso(row.scheduled_at),
  };
}

const CAMPAIGN_SELECT = `SELECT c.*, (SELECT COUNT(*)::int FROM notifications n
    WHERE n.metadata->>'campaignId' = c.id::text AND n.is_read) AS read_count FROM notification_campaigns c`;

const BATCH_SIZE = 500;

/** Stores one in-app notification per recipient who has not opted out. Email, SMS and push have no adapter yet. */
async function deliverCampaign(client: any, campaign: Record<string, any>) {
  const stats = campaign.stats ?? {};
  const { recipients } = await resolveAudience(String(campaign.audience).split(','), stats.recipientIds, undefined);
  const type = String(stats.type ?? 'BROADCAST').slice(0, 80);
  let sent = 0;
  for (let start = 0; start < recipients.length; start += BATCH_SIZE) {
    const batch = recipients.slice(start, start + BATCH_SIZE);
    const saved = await client.query(
      `SELECT recipient_type, recipient_id::text AS recipient_id, preferences FROM notification_preferences
       WHERE recipient_id::text = ANY($1::text[])`,
      [batch.map((r) => r.id)],
    );
    const byRecipient = new Map<string, Record<string, unknown>>(
      saved.rows.map((row: any) => [`${row.recipient_type}:${row.recipient_id}`, row.preferences ?? {}]));
    const wanted: typeof batch = [];
    for (const recipient of batch) {
      // Nutritionists may keep preferences on their profile, so they are looked up one by one.
      const prefs = byRecipient.get(`${recipient.type}:${recipient.id}`)
        ?? (recipient.type === 'NUTRITIONIST' ? await loadPreferences(recipient.type, recipient.id) : {});
      if (!isSuppressedBy(prefs, type, campaign.category, 'NORMAL')) wanted.push(recipient);
    }
    if (!wanted.length) continue;
    await client.query(
      `INSERT INTO notifications
         (recipient_type, recipient_id, user_id, type, title, message, link, category, priority, metadata, is_read)
       SELECT t.kind, t.rid, t.uid, $4, $5, $6, $7, $8, 'NORMAL', $9::jsonb, FALSE
       FROM unnest($1::text[], $2::text[], $3::uuid[]) AS t(kind, rid, uid)`,
      [wanted.map((r) => r.type), wanted.map((r) => r.id),
        wanted.map((r) => (r.type === 'USER' && isUuid(r.id) ? r.id : null)),
        type, campaign.title, campaign.message, stats.link ?? null, campaign.category,
        JSON.stringify({ campaignId: campaign.id })],
    );
    sent += wanted.length;
  }
  await client.query(
    `UPDATE notification_campaigns SET status = 'SENT', sent_at = NOW(), updated_at = NOW(), stats = $2::jsonb WHERE id = $1`,
    [campaign.id, JSON.stringify({ ...stats, target: recipients.length, sent, delivered: sent,
      skipped: recipients.length - sent, failed: 0,
      channels: dispatchChannels(campaign.channels ?? []) })],
  );
}

/** Sends campaigns whose time has come. Row locks stop two instances sending the same one. */
export async function dispatchDueCampaigns(): Promise<void> {
  await db.transaction(async (client) => {
    const due = await client.query(
      `SELECT * FROM notification_campaigns WHERE status = 'SCHEDULED' AND scheduled_at <= NOW()
       ORDER BY scheduled_at LIMIT 5 FOR UPDATE SKIP LOCKED`,
    );
    for (const campaign of due.rows) await deliverCampaign(client, campaign);
  });
}

async function resolveAudience(
  audienceInput: string | string[] | undefined,
  recipientIds: string[] | undefined,
  userIds: string[] | undefined,
): Promise<{ audienceLabel: string; recipients: Array<{ type: NotificationRecipientType; id: string }> }> {
  const raw = Array.isArray(audienceInput) ? audienceInput : [audienceInput ?? 'ALL_USERS'];
  const labels = raw.map((value) => String(value).trim()).filter(Boolean);
  const audienceLabel = labels.join(',') || 'ALL_USERS';
  const normalized = labels.map((label) => label.toUpperCase().replace(/[\s-]+/g, '_'));
  const recipients = new Map<string, { type: NotificationRecipientType; id: string }>();

  const add = (type: NotificationRecipientType, id: unknown) => {
    if (id === null || id === undefined || id === '') return;
    const key = `${type}:${String(id)}`;
    if (!recipients.has(key)) recipients.set(key, { type, id: String(id) });
  };

  for (const label of normalized) {
    if (label === 'ALL_USERS' || label === 'ALL' || label === 'USERS' || label === 'SUBSCRIBERS') {
      try {
        const rows = await db.many(`SELECT id FROM users WHERE is_active = TRUE ORDER BY created_at ASC`);
        for (const row of rows) add('USER', row.id);
      } catch {
        // Ignore unavailable table.
      }
    } else if (label === 'SELECTED_USERS' || label === 'SELECTED') {
      for (const id of [...(recipientIds ?? []), ...(userIds ?? [])]) add('USER', id);
    } else if (label === 'DOCTORS' || label === 'DOCTOR') {
      try {
        const rows = await db.many(`SELECT COALESCE(user_id, id) AS recipient_id FROM doctor_profiles`);
        for (const row of rows) add('DOCTOR', row.recipient_id);
      } catch {
        // Optional provider table.
      }
    } else if (label === 'NUTRITIONISTS' || label === 'NUTRITIONIST') {
      try {
        const rows = await db.many(`SELECT COALESCE(user_id, id) AS recipient_id FROM nutritionist_profiles`);
        for (const row of rows) add('NUTRITIONIST', row.recipient_id);
      } catch {
        // Optional provider table.
      }
    } else if (label === 'FARMERS' || label === 'DELIVERY') {
      const rows = await db.many(
        `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = $1 AND u.is_active = TRUE`,
        [label === 'FARMERS' ? 'Farmer' : 'DeliveryPartner'],
      );
      for (const row of rows) add('USER', row.id);
    } else if (label === 'TRAINERS' || label === 'TRAINER' || label === 'FITNESS_PARTNERS') {
      try {
        const rows = await db.many(
          `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
           WHERE r.name IN ('Trainer', 'FitnessPartner', 'Fitness Partner') AND u.is_active = TRUE`,
        );
        for (const row of rows) add('FITNESS_PARTNER', row.id);
      } catch {
        // Ignore unavailable table.
      }
    }
  }

  // If explicit selected IDs were supplied without a known audience, honour them as users.
  if (recipients.size === 0 && (recipientIds || userIds)) {
    for (const id of [...(recipientIds ?? []), ...(userIds ?? [])]) add('USER', id);
  }
  return { audienceLabel, recipients: [...recipients.values()] };
}

export function createInternalRouter(): express.Router {
  const router = express.Router();
  router.use(requireInternal);

  router.post(
    '/notifications',
    asyncHandler(async (req, res) => {
      const parsed = notificationSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw badRequest('Invalid notification payload.', parsed.error.flatten());
      }
      const result = await createNotification(parsed.data);
      sendCreated(res, result);
    }),
  );

  return router;
}

export function createUserRouter(): express.Router {
  const router = express.Router();
  router.use(requireAuth, requireRole('USER', 'ADMIN', 'SUPER_ADMIN'));

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>, {
        page: 1,
        limit: 20,
        maxLimit: 100,
      });
      const unread = await db.one(
        `SELECT COUNT(*)::int AS count FROM notifications
         WHERE deleted_at IS NULL AND is_read = FALSE
           AND ((recipient_type = 'USER' AND recipient_id = $1) OR (recipient_type IS NULL AND user_id::text = $1))`,
        [auth.userId],
      );
      const filters = [
        typeof req.query.type === 'string' ? req.query.type : null,
        typeof req.query.category === 'string' ? req.query.category : null,
        req.query.isRead === 'true' ? true : req.query.isRead === 'false' ? false : null,
      ];
      const filterSql = (from: number) =>
        ` AND ($${from}::text IS NULL OR type = $${from}) AND ($${from + 1}::text IS NULL OR category = $${from + 1})` +
        ` AND ($${from + 2}::boolean IS NULL OR is_read = $${from + 2})`;
      const totalRow = await db.one(
        `SELECT COUNT(*)::int AS count FROM notifications
         WHERE deleted_at IS NULL
           AND ((recipient_type = 'USER' AND recipient_id = $1) OR (recipient_type IS NULL AND user_id::text = $1))${filterSql(2)}`,
        [auth.userId, ...filters],
      );
      const rows = await db.many(
        `SELECT * FROM notifications
         WHERE deleted_at IS NULL
           AND ((recipient_type = 'USER' AND recipient_id = $1) OR (recipient_type IS NULL AND user_id::text = $1))
           ${filterSql(4)}
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [auth.userId, limit, offset, ...filters],
      );
      const total = Number(totalRow?.count ?? 0);
      sendOk(res, rows.map(mapNotification), 200, {
        total,
        unreadCount: Number(unread?.count ?? 0),
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    }),
  );

  router.get(
    '/preferences',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const prefs = await loadPreferences('USER', auth.userId);
      sendOk(res, { preferences: { ...PREFERENCE_DEFAULTS, ...prefs } });
    }),
  );

  router.put(
    '/preferences',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const parsed = preferenceSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw badRequest('Invalid notification preferences.', parsed.error.flatten());
      const incoming = parsed.data.preferences ?? (req.body as Record<string, unknown>);
      assertMandatoryKept(incoming);
      const current = await loadPreferences('USER', auth.userId);
      const merged = { ...current, ...incoming };
      await db.query(
        `INSERT INTO notification_preferences (recipient_type, recipient_id, preferences, updated_at)
         VALUES ('USER', $1, $2::jsonb, NOW())
         ON CONFLICT (recipient_type, recipient_id)
         DO UPDATE SET preferences = EXCLUDED.preferences, updated_at = NOW()`,
        [auth.userId, JSON.stringify(merged)],
      );
      sendOk(res, { preferences: merged });
    }),
  );

  router.patch(
    '/read-all',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      await db.query(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW()
         WHERE deleted_at IS NULL AND is_read = FALSE
           AND ((recipient_type = 'USER' AND recipient_id = $1) OR (recipient_type IS NULL AND user_id::text = $1))`,
        [auth.userId],
      );
      sendOk(res, { updated: true });
    }),
  );

  router.patch(
    '/:id/read',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      if (!isUuid(req.params.id)) throw badRequest('Invalid notification id.');
      const updated = await db.one(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW()
         WHERE id = $1 AND deleted_at IS NULL
           AND ((recipient_type = 'USER' AND recipient_id = $2) OR (recipient_type IS NULL AND user_id::text = $2))
         RETURNING *`,
        [req.params.id, auth.userId],
      );
      if (!updated) throw notFound('Notification not found.');
      sendOk(res, mapNotification(updated));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      if (!isUuid(req.params.id)) throw badRequest('Invalid notification id.');
      const updated = await db.one(
        `UPDATE notifications SET deleted_at = NOW()
         WHERE id = $1 AND deleted_at IS NULL
           AND ((recipient_type = 'USER' AND recipient_id = $2) OR (recipient_type IS NULL AND user_id::text = $2))
         RETURNING id`,
        [req.params.id, auth.userId],
      );
      if (!updated) throw notFound('Notification not found.');
      sendNoContent(res);
    }),
  );

  return router;
}

export function createProviderRouter(recipientType: NotificationRecipientType, roles: string[]): express.Router {
  const router = express.Router();
  router.use(requireAuth, requireRole(...roles));

  async function recipientIdsForRequest(req: Request): Promise<string[]> {
    return getProviderRecipientIds(recipientType, getAuth(req).userId);
  }

  router.get(
    '/notifications',
    asyncHandler(async (req, res) => {
      const ids = await recipientIdsForRequest(req);
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>, {
        page: 1,
        limit: 20,
        maxLimit: 100,
      });
      const totalRow = await db.one(
        `SELECT COUNT(*)::int AS count FROM notifications
         WHERE deleted_at IS NULL AND recipient_type = $1 AND recipient_id = ANY($2::text[])`,
        [recipientType, ids],
      );
      const unread = await db.one(
        `SELECT COUNT(*)::int AS count FROM notifications
         WHERE deleted_at IS NULL AND recipient_type = $1 AND recipient_id = ANY($2::text[]) AND is_read = FALSE`,
        [recipientType, ids],
      );
      const rows = await db.many(
        `SELECT * FROM notifications
         WHERE deleted_at IS NULL AND recipient_type = $1 AND recipient_id = ANY($2::text[])
         ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
        [recipientType, ids, limit, offset],
      );
      const total = Number(totalRow?.count ?? 0);
      sendOk(res, rows.map(mapNotification), 200, {
        total,
        unreadCount: Number(unread?.count ?? 0),
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    }),
  );

  router.get(
    '/notifications/preferences',
    asyncHandler(async (req, res) => {
      const ids = await recipientIdsForRequest(req);
      const prefs = await loadPreferences(recipientType, ids[0] ?? getAuth(req).userId);
      sendOk(res, { preferences: { ...PREFERENCE_DEFAULTS, ...prefs } });
    }),
  );

  router.put(
    '/notifications/preferences',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const parsed = preferenceSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw badRequest('Invalid notification preferences.', parsed.error.flatten());
      const incoming = parsed.data.preferences ?? (req.body as Record<string, unknown>);
      assertMandatoryKept(incoming);
      const current = await loadPreferences(recipientType, auth.userId);
      const merged = { ...current, ...incoming };
      await db.query(
        `INSERT INTO notification_preferences (recipient_type, recipient_id, preferences, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW())
         ON CONFLICT (recipient_type, recipient_id)
         DO UPDATE SET preferences = EXCLUDED.preferences, updated_at = NOW()`,
        [recipientType, auth.userId, JSON.stringify(merged)],
      );
      sendOk(res, { preferences: merged });
    }),
  );

  router.patch(
    '/notifications/read-all',
    asyncHandler(async (req, res) => {
      const ids = await recipientIdsForRequest(req);
      await db.query(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW()
         WHERE deleted_at IS NULL AND is_read = FALSE AND recipient_type = $1 AND recipient_id = ANY($2::text[])`,
        [recipientType, ids],
      );
      sendOk(res, { updated: true });
    }),
  );

  router.patch(
    '/notifications/:id/read',
    asyncHandler(async (req, res) => {
      const ids = await recipientIdsForRequest(req);
      if (!isUuid(req.params.id)) throw badRequest('Invalid notification id.');
      const updated = await db.one(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW()
         WHERE id = $1 AND deleted_at IS NULL AND recipient_type = $2 AND recipient_id = ANY($3::text[])
         RETURNING *`,
        [req.params.id, recipientType, ids],
      );
      if (!updated) throw notFound('Notification not found.');
      sendOk(res, mapNotification(updated));
    }),
  );

  return router;
}

export function createAdminRouter(): express.Router {
  const router = express.Router();
  router.use(requireAuth, requireRole('ADMIN', 'SUPER_ADMIN', 'SUPERADMIN'), requireActiveSession);
  router.use('/content', requirePermission('content:write'));
  router.use('/notifications', (req, res, next) =>
    requirePermission(...(req.method === 'GET' ? ['notifications:read', 'notifications:broadcast'] : ['notifications:broadcast']))(req, res, next));

  router.get(
    '/notifications',
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>, {
        page: 1,
        limit: 20,
        maxLimit: 100,
      });
      const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
      const date = (value: unknown) => {
        const raw = text(value);
        if (raw && Number.isNaN(Date.parse(raw))) throw badRequest('Invalid date filter.');
        return raw;
      };
      const filters = [text(req.query.type), text(req.query.channel), text(req.query.status),
        date(req.query.dateFrom), date(req.query.dateTo)];
      const where = ` WHERE ($1::text IS NULL OR c.category = $1) AND ($2::text IS NULL OR $2 = ANY(c.channels))
        AND ($3::text IS NULL OR c.status = $3) AND ($4::timestamptz IS NULL OR c.created_at >= $4)
        AND ($5::timestamptz IS NULL OR c.created_at <= $5)`;
      const totalRow = await db.one(`SELECT COUNT(*)::int AS count FROM notification_campaigns c${where}`, filters);
      const rows = await db.many(
        `${CAMPAIGN_SELECT}${where} ORDER BY c.created_at DESC LIMIT $6 OFFSET $7`,
        [...filters, limit, offset],
      );
      const total = Number(totalRow?.count ?? 0);
      sendRaw(res, {
        data: rows.map(mapCampaign),
        total,
        page,
        pageSize: limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    }),
  );

  router.get(
    '/notifications/:id',
    asyncHandler(async (req, res) => {
      if (!isUuid(req.params.id)) throw badRequest('Invalid notification campaign id.');
      const row = await db.one(`${CAMPAIGN_SELECT} WHERE c.id = $1`, [req.params.id]);
      if (!row) throw notFound('Notification campaign not found.');
      // Ids and read state only: no names or contact details.
      const sample = await db.many(
        `SELECT recipient_type AS "recipientType", recipient_id AS "recipientId", is_read AS "isRead"
         FROM notifications WHERE metadata->>'campaignId' = $1 ORDER BY created_at LIMIT 20`,
        [req.params.id],
      );
      sendRaw(res, {
        ...mapCampaign(row),
        skippedCount: Number(row.stats?.skipped ?? 0),
        failedCount: Number(row.stats?.failed ?? 0),
        channelStatus: row.stats?.channels ?? {},
        recipientSample: sample,
      });
    }),
  );

  router.post(
    '/notifications/broadcast',
    asyncHandler(async (req, res) => {
      const parsed = broadcastSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw badRequest('Invalid broadcast payload.', parsed.error.flatten());
      const auth = getAuth(req);
      const input = parsed.data;
      const message = (input.message ?? input.body ?? '').trim();
      const { audienceLabel, recipients } = await resolveAudience(input.audience, input.recipientIds, input.userIds);
      const scheduledAt = input.scheduleAt ? new Date(input.scheduleAt) : null;
      if (scheduledAt && Number.isNaN(scheduledAt.getTime())) {
        throw badRequest('scheduleAt must be a valid ISO date.');
      }
      const isScheduled = Boolean(scheduledAt && scheduledAt.getTime() > Date.now());
      const channels = input.channels && input.channels.length > 0 ? input.channels : ['IN_APP'];
      const campaignId = randomUUID();
      const category = input.category ?? input.type ?? 'SYSTEM';

      await db.transaction(async (client) => {
        const inserted = await client.query(
          `INSERT INTO notification_campaigns
             (id, title, message, category, audience, channels, status, scheduled_at, created_by, stats)
           VALUES ($1, $2, $3, $4, $5, $6::text[], 'SCHEDULED', $7, $8, $9::jsonb) RETURNING *`,
          [campaignId, input.title, message, category.slice(0, 50), audienceLabel, channels, scheduledAt,
            auth.userId,
            JSON.stringify({ target: recipients.length, sent: 0, delivered: 0, failed: 0,
              type: input.type, link: input.link, recipientIds: [...(input.recipientIds ?? []), ...(input.userIds ?? [])] })],
        );
        if (!isScheduled) await deliverCampaign(client, inserted.rows[0]);
      });

      const row = await db.one(`${CAMPAIGN_SELECT} WHERE c.id = $1`, [campaignId]);
      await audit({
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'NOTIFICATION_BROADCAST',
        targetType: 'notification_campaign',
        targetId: campaignId,
        description: `Broadcast notification "${input.title}" to ${audienceLabel}.`,
        metadata: { audience: audienceLabel, channels, recipients: recipients.length, scheduled: isScheduled },
      });
      sendRaw(res, mapCampaign(row!), 201);
    }),
  );

  router.delete(
    '/notifications/:id',
    asyncHandler(async (req, res) => {
      if (!isUuid(req.params.id)) throw badRequest('Invalid notification campaign id.');
      const row = await db.one(
        `UPDATE notification_campaigns SET status = 'CANCELLED', updated_at = NOW()
         WHERE id = $1 AND status = 'SCHEDULED' RETURNING id`,
        [req.params.id],
      );
      if (!row) {
        const exists = await db.one(`SELECT 1 FROM notification_campaigns WHERE id = $1`, [req.params.id]);
        if (!exists) throw notFound('Notification campaign not found.');
        throw conflict('Only scheduled campaigns can be cancelled.');
      }
      const auth = getAuth(req);
      await audit({ actorId: auth.userId, actorRole: auth.role, action: 'NOTIFICATION_CANCEL',
        targetType: 'notification_campaign', targetId: req.params.id, description: 'Cancelled scheduled campaign.' });
      sendRaw(res, { deleted: true, id: req.params.id });
    }),
  );

  // ---- Content management (banners, FAQs, announcements) -------------------

  router.get(
    '/content/banners',
    asyncHandler(async (req, res) => {
      const rows = await db.many(`SELECT * FROM banners ORDER BY display_order ASC, priority DESC, created_at DESC`);
      sendRaw(
        res,
        filterList(req, res, rows.map((row) => ({
          id: row.id,
          title: row.title,
          subtitle: row.subtitle ?? '',
          targetUrl: row.target_url ?? '',
          imageUrl: row.image_url ?? '',
          status: row.status ?? 'DRAFT',
          placement: row.placement ?? 'HERO',
          priority: Number(row.priority ?? 0),
          startDate: iso(row.start_date),
          endDate: iso(row.end_date),
        }))),
      );
    }),
  );

  router.post(
    '/content/banners',
    asyncHandler(async (req, res) => {
      const parsed = bannerSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw badRequest('Invalid banner payload.', parsed.error.flatten());
      const b = parsed.data;
      assertDateRange(b.startDate, b.endDate);
      const row = await db.one(
        `INSERT INTO banners (title, subtitle, target_url, image_url, status, placement, priority, start_date, end_date, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [
          b.title,
          b.subtitle ?? '',
          b.targetUrl ?? '',
          b.imageUrl ?? '',
          b.status ?? 'DRAFT',
          b.placement ?? 'HERO',
          b.priority ?? 0,
          b.startDate ?? null,
          b.endDate ?? null,
          getAuth(req).userId,
        ],
      );
      if (row!.status === 'PUBLISHED') await auditPublish(req, 'banner', row!.id);
      sendRaw(
        res,
        {
          id: row!.id,
          title: row!.title,
          subtitle: row!.subtitle,
          targetUrl: row!.target_url,
          imageUrl: row!.image_url,
          status: row!.status,
          placement: row!.placement,
          priority: row!.priority,
          startDate: iso(row!.start_date),
          endDate: iso(row!.end_date),
        },
        201,
      );
    }),
  );

  // PATCH behaves like PUT: both accept partial changes.
  router.patch('/content/banners/:id', (req, _res, next) => {
    req.method = 'PUT';
    next();
  });

  router.put(
    '/content/banners/:id',
    asyncHandler(async (req, res) => {
      if (!isUuid(req.params.id)) throw badRequest('Invalid banner id.');
      const partial = bannerSchema.partial().safeParse(req.body ?? {});
      if (!partial.success) throw badRequest('Invalid banner payload.', partial.error.flatten());
      const b = partial.data;
      const current = await db.one(`SELECT * FROM banners WHERE id = $1`, [req.params.id]);
      if (!current) throw notFound('Banner not found.');
      assertDateRange(
        b.startDate !== undefined ? b.startDate : current.start_date,
        b.endDate !== undefined ? b.endDate : current.end_date,
      );
      const row = await db.one(
        `UPDATE banners SET title = $2, subtitle = $3, target_url = $4, image_url = $5, status = $6, placement = $7,
           priority = $8, start_date = $9, end_date = $10, updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [
          req.params.id,
          b.title ?? current.title,
          b.subtitle ?? current.subtitle,
          b.targetUrl ?? current.target_url,
          b.imageUrl ?? current.image_url,
          b.status ?? current.status,
          b.placement ?? current.placement,
          b.priority ?? current.priority,
          b.startDate !== undefined ? b.startDate : current.start_date,
          b.endDate !== undefined ? b.endDate : current.end_date,
        ],
      );
      if (row!.status === 'PUBLISHED' && current.status !== 'PUBLISHED') await auditPublish(req, 'banner', row!.id);
      sendRaw(res, {
        id: row!.id,
        title: row!.title,
        subtitle: row!.subtitle,
        targetUrl: row!.target_url,
        imageUrl: row!.image_url,
        status: row!.status,
        placement: row!.placement,
        priority: row!.priority,
        startDate: iso(row!.start_date),
        endDate: iso(row!.end_date),
      });
    }),
  );

  router.delete(
    '/content/banners/:id',
    asyncHandler(async (req, res) => {
      if (!isUuid(req.params.id)) throw badRequest('Invalid banner id.');
      const row = await db.one(`DELETE FROM banners WHERE id = $1 RETURNING id`, [req.params.id]);
      if (!row) throw notFound('Banner not found.');
      sendRaw(res, { deleted: true, id: req.params.id });
    }),
  );

  const mapFaq = (row: Record<string, any>) => ({
    id: row.id,
    question: row.question,
    answer: row.answer,
    category: row.category ?? 'GENERAL',
    isPublished: Boolean(row.is_published),
    displayOrder: Number(row.display_order ?? 0),
    audience: row.audience ?? ['ALL'],
  });

  router.get(
    '/content/faqs',
    asyncHandler(async (req, res) => {
      const rows = await db.many(`SELECT * FROM faqs ORDER BY display_order ASC, created_at DESC`);
      sendRaw(res, filterList(req, res, rows.map(mapFaq)));
    }),
  );

  router.post(
    '/content/faqs',
    asyncHandler(async (req, res) => {
      const parsed = faqSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw badRequest('Invalid FAQ payload.', parsed.error.flatten());
      const f = parsed.data;
      const row = await db.one(
        `INSERT INTO faqs (question, answer, category, is_published, display_order, audience)
         VALUES ($1,$2,$3,$4,$5,$6::text[]) RETURNING *`,
        [f.question, f.answer, f.category ?? 'GENERAL', f.isPublished ?? false, f.displayOrder ?? 0, f.audience ?? ['ALL']],
      );
      if (row!.is_published) await auditPublish(req, 'faq', row!.id);
      sendRaw(res, mapFaq(row!), 201);
    }),
  );

  router.put(
    '/content/faqs/:id',
    asyncHandler(async (req, res) => {
      if (!isUuid(req.params.id)) throw badRequest('Invalid FAQ id.');
      const partial = faqSchema.partial().safeParse(req.body ?? {});
      if (!partial.success) throw badRequest('Invalid FAQ payload.', partial.error.flatten());
      const current = await db.one(`SELECT * FROM faqs WHERE id = $1`, [req.params.id]);
      if (!current) throw notFound('FAQ not found.');
      const f = partial.data;
      const row = await db.one(
        `UPDATE faqs SET question = $2, answer = $3, category = $4, is_published = $5, display_order = $6,
           audience = COALESCE($7::text[], audience), updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [
          req.params.id,
          f.question ?? current.question,
          f.answer ?? current.answer,
          f.category ?? current.category,
          f.isPublished ?? current.is_published,
          f.displayOrder ?? current.display_order,
          f.audience ?? null,
        ],
      );
      if (row!.is_published && !current.is_published) await auditPublish(req, 'faq', row!.id);
      sendRaw(res, mapFaq(row!));
    }),
  );

  router.delete(
    '/content/faqs/:id',
    asyncHandler(async (req, res) => {
      if (!isUuid(req.params.id)) throw badRequest('Invalid FAQ id.');
      const row = await db.one(`DELETE FROM faqs WHERE id = $1 RETURNING id`, [req.params.id]);
      if (!row) throw notFound('FAQ not found.');
      sendRaw(res, { deleted: true, id: req.params.id });
    }),
  );

  const mapAnnouncement = (row: Record<string, any>) => ({
    id: row.id,
    title: row.title,
    message: row.message,
    type: row.type ?? 'INFO',
    isPublished: Boolean(row.is_published),
    targetAudience: row.target_audience ?? 'ALL',
    startsAt: iso(row.starts_at),
    endsAt: iso(row.ends_at),
    createdAt: iso(row.created_at),
  });

  router.get(
    '/content/announcements',
    asyncHandler(async (req, res) => {
      const rows = await db.many(`SELECT * FROM announcements ORDER BY created_at DESC`);
      sendRaw(res, filterList(req, res, rows.map(mapAnnouncement)));
    }),
  );

  router.post(
    '/content/announcements',
    asyncHandler(async (req, res) => {
      const parsed = announcementSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw badRequest('Invalid announcement payload.', parsed.error.flatten());
      const a = parsed.data;
      assertDateRange(a.startsAt, a.endsAt);
      const row = await db.one(
        `INSERT INTO announcements (title, message, type, is_published, target_audience, starts_at, ends_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [a.title, a.message, a.type ?? 'INFO', a.isPublished ?? false, a.targetAudience ?? 'ALL',
          a.startsAt ?? null, a.endsAt ?? null],
      );
      if (row!.is_published) await auditPublish(req, 'announcement', row!.id);
      sendRaw(res, mapAnnouncement(row!), 201);
    }),
  );

  router.put(
    '/content/announcements/:id',
    asyncHandler(async (req, res) => {
      if (!isUuid(req.params.id)) throw badRequest('Invalid announcement id.');
      const partial = announcementSchema.partial().safeParse(req.body ?? {});
      if (!partial.success) throw badRequest('Invalid announcement payload.', partial.error.flatten());
      const current = await db.one(`SELECT * FROM announcements WHERE id = $1`, [req.params.id]);
      if (!current) throw notFound('Announcement not found.');
      const a = partial.data;
      const startsAt = a.startsAt !== undefined ? a.startsAt : current.starts_at;
      const endsAt = a.endsAt !== undefined ? a.endsAt : current.ends_at;
      assertDateRange(startsAt, endsAt);
      const row = await db.one(
        `UPDATE announcements SET title = $2, message = $3, type = $4, is_published = $5, target_audience = $6,
           starts_at = $7, ends_at = $8, updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [
          req.params.id,
          a.title ?? current.title,
          a.message ?? current.message,
          a.type ?? current.type,
          a.isPublished ?? current.is_published,
          a.targetAudience ?? current.target_audience,
          startsAt,
          endsAt,
        ],
      );
      if (row!.is_published && !current.is_published) await auditPublish(req, 'announcement', row!.id);
      sendRaw(res, mapAnnouncement(row!));
    }),
  );

  router.delete(
    '/content/announcements/:id',
    asyncHandler(async (req, res) => {
      if (!isUuid(req.params.id)) throw badRequest('Invalid announcement id.');
      const row = await db.one(`DELETE FROM announcements WHERE id = $1 RETURNING id`, [req.params.id]);
      if (!row) throw notFound('Announcement not found.');
      sendRaw(res, { deleted: true, id: req.params.id });
    }),
  );

  return router;
}

export function createPublicContentRouter(): express.Router {
  const router = express.Router();

  router.get(
    '/banners',
    asyncHandler(async (_req, res) => {
      const rows = await db.many(
        `SELECT * FROM banners WHERE status = 'PUBLISHED' AND (start_date IS NULL OR start_date <= NOW())
         AND (end_date IS NULL OR end_date >= NOW()) ORDER BY priority DESC, display_order ASC`,
      );
      sendOk(res, rows.map((row) => ({
        id: row.id,
        title: row.title,
        subtitle: row.subtitle ?? '',
        targetUrl: row.target_url ?? '',
        imageUrl: row.image_url ?? '',
        placement: row.placement ?? 'HERO',
        priority: Number(row.priority ?? 0),
      })));
    }),
  );

  router.get(
    '/faqs',
    asyncHandler(async (req, res) => {
      const audience = typeof req.query.audience === 'string' ? req.query.audience : undefined;
      const rows = audience
        ? await db.many(
            `SELECT * FROM faqs WHERE is_published = TRUE AND (audience IS NULL OR $1 = ANY(audience) OR 'ALL' = ANY(audience))
             ORDER BY display_order ASC`,
            [audience],
          )
        : await db.many(`SELECT * FROM faqs WHERE is_published = TRUE ORDER BY display_order ASC`);
      sendOk(res, rows.map((row) => ({
        id: row.id,
        question: row.question,
        answer: row.answer,
        category: row.category ?? 'GENERAL',
        displayOrder: Number(row.display_order ?? 0),
      })));
    }),
  );

  router.get(
    '/announcements',
    asyncHandler(async (req, res) => {
      const audience = typeof req.query.audience === 'string' ? req.query.audience : null;
      const rows = await db.many(
        `SELECT * FROM announcements WHERE is_published = TRUE AND (starts_at IS NULL OR starts_at <= NOW())
         AND (ends_at IS NULL OR ends_at >= NOW())
         AND ($1::text IS NULL OR target_audience IN ('ALL', $1)) ORDER BY created_at DESC`,
        [audience],
      );
      sendOk(res, rows.map((row) => ({
        id: row.id,
        title: row.title,
        message: row.message,
        type: row.type ?? 'INFO',
        targetAudience: row.target_audience ?? 'ALL',
        createdAt: iso(row.created_at),
      })));
    }),
  );

  return router;
}

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins.length ? config.corsOrigins : true, credentials: true }));
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(requestIdMiddleware);
  app.use(requestLoggerMiddleware);

  app.get('/health', async (_req, res) => {
    const healthy = await db.healthCheck();
    res.setHeader('Cache-Control', 'no-store');
    res.status(healthy ? 200 : 503).json({
      service: config.serviceName,
      status: healthy ? 'UP' : 'DEGRADED',
      port: config.port,
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      db: healthy ? 'UP' : 'DOWN',
      adapters: { inApp: 'configured', email: 'not_configured', sms: 'not_configured', push: 'not_configured' },
    });
  });

  app.use('/internal', createInternalRouter());
  app.use('/api/v1/content', createPublicContentRouter());
  app.use('/content', createPublicContentRouter());

  const doctorProvider = createProviderRouter('DOCTOR', ['DOCTOR']);
  const nutritionProvider = createProviderRouter('NUTRITIONIST', ['NUTRITIONIST']);
  const fitnessProvider = createProviderRouter('FITNESS_PARTNER', ['FITNESS_PARTNER', 'TRAINER', 'FITNESS']);
  app.use('/doctor', doctorProvider);
  app.use('/api/v1/doctor', doctorProvider);
  app.use('/nutritionist', nutritionProvider);
  app.use('/api/v1/nutritionist', nutritionProvider);
  app.use('/fitness-partner', fitnessProvider);
  app.use('/api/v1/fitness-partner', fitnessProvider);

  const adminRouter = createAdminRouter();
  app.use('/admin', adminRouter);
  app.use('/api/v1/admin', adminRouter);

  const userRouter = createUserRouter();
  app.use('/api/v1/notifications', userRouter);
  app.use('/notifications', userRouter);
  // Gateway strips the /api/v1/notifications prefix before proxying.
  app.use('/', userRouter);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}
