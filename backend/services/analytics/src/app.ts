import express, { Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { z } from 'zod';
import {
  asyncHandler,
  audit,
  badRequest,
  db,
  errorMiddleware,
  getAuth,
  notFound,
  notFoundMiddleware,
  parsePagination,
  requestIdMiddleware,
  requestLoggerMiddleware,
  requireActiveSession,
  requireAuth,
  requireInternal,
  requirePermission,
  requireRole,
  sendCreated,
  sendOk,
  sendRaw,
} from '@nutrivedha/shared';
import { config } from './config/env.js';
import { createDashboardRouter } from './dashboard.js';
import { createMonitoringRouter } from './monitoring.js';
import { createSettingsRouter } from './settings.js';

const SENSITIVE_KEY = /pass(word)?|token|secret|otp|authorization|cookie|diagnos|medical|prescription|report(content|text|data)/i;

/** AU1/AU3: hides sensitive values and caps stored metadata at about 4 KB. */
export function cleanMetadata(input: Record<string, unknown> | undefined): Record<string, unknown> {
  const clean = (value: unknown, depth: number): unknown => {
    if (depth > 4) return '[trimmed]';
    if (Array.isArray(value)) return value.slice(0, 50).map((item) => clean(item, depth + 1));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) =>
      [key, SENSITIVE_KEY.test(key) ? '[redacted]' : clean(item, depth + 1)]));
  };
  const result = clean(input ?? {}, 0) as Record<string, unknown>;
  return JSON.stringify(result).length > 4096 ? { truncated: true } : result;
}

const auditSchema = z.object({
  actorId: z.string().trim().min(1),
  actorRole: z.string().trim().min(1),
  action: z.string().trim().min(1).max(120),
  targetType: z.string().trim().min(1).max(120),
  targetId: z.union([z.string().trim(), z.number()]).optional().nullable(),
  description: z.string().trim().max(2000).optional().default(''),
  metadata: z.record(z.string(), z.unknown()).optional(),
  ip: z.string().trim().max(100).optional(),
  userAgent: z.string().trim().max(500).optional(),
});

const activitySchema = z.object({
  userId: z.string().trim().optional().nullable(),
  eventName: z.string().trim().min(1).max(100),
  eventData: z.record(z.string(), z.unknown()).optional(),
});

const maintenanceSchema = z
  .object({
    enabled: z.boolean().optional(),
    maintenanceMode: z.boolean().optional(),
    message: z.string().trim().max(500).optional(),
    allowedRoles: z.array(z.string().trim().min(1)).optional(),
    startsAt: z.string().trim().optional().nullable(),
    endsAt: z.string().trim().optional().nullable(),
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

function mapAuditLog(row: Record<string, any>) {
  return {
    id: row.id,
    adminId: row.actor_id,
    actorId: row.actor_id,
    adminName: row.actor_name ?? row.actor_id,
    actorName: row.actor_name ?? row.actor_id,
    adminEmail: row.actor_email ?? '',
    actorRole: row.actor_role ?? row.actor_type,
    action: row.action,
    resource: row.target_type ?? row.target_resource,
    targetType: row.target_type ?? row.target_resource,
    resourceId: row.target_id ?? undefined,
    targetId: row.target_id ?? undefined,
    timestamp: iso(row.timestamp ?? row.created_at),
    ipAddress: row.ip_address ?? '',
    userAgent: row.user_agent ?? '',
    status: (row.metadata && row.metadata.status) || 'SUCCESS',
    changesSummary: row.description ?? row.metadata?.description ?? '',
    description: row.description ?? row.metadata?.description ?? '',
    metadata: row.metadata ?? {},
    detailsJson: row.metadata ? JSON.stringify(row.metadata) : undefined,
  };
}

async function readMaintenance() {
  const row = await db.one(`SELECT * FROM maintenance_settings WHERE id = 1`);
  const now = Date.now();
  const startsAt = row?.starts_at ? new Date(row.starts_at).getTime() : null;
  const endsAt = row?.ends_at ? new Date(row.ends_at).getTime() : null;
  const outsideSchedule = (startsAt !== null && startsAt > now) || (endsAt !== null && endsAt < now);
  const enabled = Boolean(row?.enabled) && !outsideSchedule;
  return {
    enabled,
    message: row?.message ?? 'NutriVedha is temporarily undergoing scheduled maintenance. Please try again shortly.',
    allowedRoles: Array.isArray(row?.allowed_roles) && row.allowed_roles.length > 0
      ? row.allowed_roles.map(String)
      : ['ADMIN', 'SUPER_ADMIN'],
    startsAt: iso(row?.starts_at),
    endsAt: iso(row?.ends_at),
    updatedAt: iso(row?.updated_at),
    updatedBy: row?.updated_by ?? undefined,
  };
}

export function createInternalRouter(): express.Router {
  const router = express.Router();
  router.use(requireInternal);

  router.post(
    '/analytics/audit-logs',
    asyncHandler(async (req, res) => {
      const parsed = auditSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw badRequest('Invalid audit payload.', parsed.error.flatten());
      const payload = parsed.data;
      const row = await db.one(
        `INSERT INTO audit_logs
           (service_name, actor_type, actor_id, action, target_resource, target_id, metadata,
            actor_role, target_type, description, ip_address, user_agent, timestamp, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,NOW(),NOW())
         RETURNING id, timestamp`,
        [
          'internal-service',
          payload.actorRole,
          payload.actorId,
          payload.action.slice(0, 100),
          payload.targetType.slice(0, 100),
          payload.targetId !== undefined && payload.targetId !== null ? String(payload.targetId) : null,
          JSON.stringify(cleanMetadata(payload.metadata)),
          payload.actorRole.slice(0, 50),
          payload.targetType.slice(0, 100),
          payload.description ?? '',
          payload.ip ?? null,
          payload.userAgent ?? null,
        ],
      );
      sendCreated(res, { id: row?.id, timestamp: iso(row?.timestamp) });
    }),
  );

  router.post(
    '/analytics/activity-events',
    asyncHandler(async (req, res) => {
      const parsed = activitySchema.safeParse(req.body ?? {});
      if (!parsed.success) throw badRequest('Invalid activity event payload.', parsed.error.flatten());
      const payload = parsed.data;
      const row = await db.one(
        `INSERT INTO activity_events (user_id, event_name, event_data)
         VALUES (
           (SELECT id FROM users WHERE id::text = $1 LIMIT 1),
           $2,
           $3::jsonb
         )
         RETURNING id, created_at`,
        [
          payload.userId ?? null,
          payload.eventName.slice(0, 100),
          JSON.stringify(cleanMetadata(payload.eventData)),
        ],
      );
      sendCreated(res, { id: row?.id, createdAt: iso(row?.created_at) });
    }),
  );

  router.get(
    '/settings/maintenance',
    asyncHandler(async (_req, res) => {
      sendOk(res, await readMaintenance());
    }),
  );

  return router;
}

export function createAdminRouter(): express.Router {
  const router = express.Router();
  router.use(requireAuth, requireRole('ADMIN', 'SUPER_ADMIN', 'SUPERADMIN'), requireActiveSession);
  router.use(['/dashboard', '/analytics'], requirePermission('analytics:read'));
  router.use('/audit-logs', requirePermission('audit:read'));
  router.use(['/monitoring', '/settings'], (req, res, next) => {
    const reading = req.method === 'GET';
    if (reading && req.baseUrl.endsWith('/settings')) next();
    else requirePermission(reading ? 'analytics:read' : 'settings:write')(req, res, next);
  });
  router.use(createDashboardRouter());
  router.use(createMonitoringRouter());
  router.use(createSettingsRouter());

  router.get(
    '/audit-logs',
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>, {
        page: 1,
        limit: 20,
        maxLimit: 100,
      });
      const params: unknown[] = [];
      const conditions: string[] = [];
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      if (search) {
        params.push(`%${search}%`);
        conditions.push(`(
          al.action ILIKE $${params.length} OR al.actor_id ILIKE $${params.length}
          OR COALESCE(al.description, '') ILIKE $${params.length}
          OR COALESCE(al.target_type, al.target_resource, '') ILIKE $${params.length}
          OR COALESCE(al.target_id, '') ILIKE $${params.length}
          OR al.metadata::text ILIKE $${params.length}
        )`);
      }
      if (typeof req.query.action === 'string' && req.query.action.trim()) {
        params.push(req.query.action.trim());
        conditions.push(`al.action = $${params.length}`);
      }
      if (typeof req.query.actor === 'string' && req.query.actor.trim()) {
        params.push(`%${req.query.actor.trim()}%`);
        conditions.push(`(
          al.actor_id ILIKE $${params.length}
          OR COALESCE(a.display_name, u.full_name, '') ILIKE $${params.length}
        )`);
      }
      if (typeof req.query.dateFrom === 'string' && req.query.dateFrom.trim()) {
        params.push(req.query.dateFrom.trim());
        conditions.push(`COALESCE(al.timestamp, al.created_at) >= $${params.length}::timestamptz`);
      }
      if (typeof req.query.dateTo === 'string' && req.query.dateTo.trim()) {
        params.push(req.query.dateTo.trim());
        conditions.push(`COALESCE(al.timestamp, al.created_at) <= $${params.length}::timestamptz`);
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const countRow = await db.one(
        `SELECT COUNT(*)::int AS count FROM audit_logs al
         LEFT JOIN admin_accounts a ON a.id::text = al.actor_id
         LEFT JOIN users u ON u.id::text = al.actor_id
         ${where}`,
        params,
      );
      const rows = await db.many(
        `SELECT al.*,
                COALESCE(a.display_name, u.full_name, al.actor_id) AS actor_name,
                COALESCE(a.email, u.email, '') AS actor_email
         FROM audit_logs al
         LEFT JOIN admin_accounts a ON a.id::text = al.actor_id
         LEFT JOIN users u ON u.id::text = al.actor_id
         ${where}
         ORDER BY COALESCE(al.timestamp, al.created_at) DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset],
      );
      const total = Number(countRow?.count ?? 0);
      sendRaw(res, {
        data: rows.map(mapAuditLog),
        total,
        page,
        pageSize: limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    }),
  );

  router.get(
    '/audit-logs/:id',
    asyncHandler(async (req, res) => {
      if (!isUuid(req.params.id)) throw badRequest('Invalid audit log id.');
      const row = await db.one(
        `SELECT al.*,
                COALESCE(a.display_name, u.full_name, al.actor_id) AS actor_name,
                COALESCE(a.email, u.email, '') AS actor_email
         FROM audit_logs al
         LEFT JOIN admin_accounts a ON a.id::text = al.actor_id
         LEFT JOIN users u ON u.id::text = al.actor_id
         WHERE al.id = $1`,
        [req.params.id],
      );
      if (!row) throw notFound('Audit log not found.');
      sendRaw(res, mapAuditLog(row));
    }),
  );

  router.get(
    '/settings/maintenance',
    asyncHandler(async (_req, res) => {
      const maintenance = await readMaintenance();
      sendRaw(res, {
        maintenanceMode: maintenance.enabled,
        enabled: maintenance.enabled,
        message: maintenance.message,
        allowedRoles: maintenance.allowedRoles,
        startsAt: maintenance.startsAt,
        endsAt: maintenance.endsAt,
      });
    }),
  );

  const updateMaintenance = asyncHandler(async (req, res) => {
    const parsed = maintenanceSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest('Invalid maintenance payload.', parsed.error.flatten());
    const current = await readMaintenance();
    const input = parsed.data;
    const enabled = input.enabled ?? input.maintenanceMode ?? current.enabled;
    const message = input.message ?? current.message;
    const allowedRoles = input.allowedRoles && input.allowedRoles.length > 0 ? input.allowedRoles : current.allowedRoles;
    const startsAt = input.startsAt !== undefined ? input.startsAt || null : current.startsAt ?? null;
    const endsAt = input.endsAt !== undefined ? input.endsAt || null : current.endsAt ?? null;
    const auth = getAuth(req);
    const row = await db.one(
      `INSERT INTO maintenance_settings (id, enabled, message, allowed_roles, starts_at, ends_at, updated_by, updated_at)
       VALUES (1, $1, $2, $3::text[], $4::timestamptz, $5::timestamptz, $6::uuid, NOW())
       ON CONFLICT (id) DO UPDATE SET
         enabled = EXCLUDED.enabled,
         message = EXCLUDED.message,
         allowed_roles = EXCLUDED.allowed_roles,
         starts_at = EXCLUDED.starts_at,
         ends_at = EXCLUDED.ends_at,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()
       RETURNING *`,
      [enabled, message, allowedRoles, startsAt, endsAt, isUuid(auth.userId) ? auth.userId : null],
    );
    await audit({
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'MAINTENANCE_TOGGLE',
      targetType: 'maintenance_settings',
      targetId: '1',
      description: `Maintenance mode ${enabled ? 'enabled' : 'disabled'}.`,
      metadata: { enabled, message },
    });
    sendRaw(res, {
      maintenanceMode: Boolean(row?.enabled),
      enabled: Boolean(row?.enabled),
      message: row?.message,
      allowedRoles: row?.allowed_roles,
      startsAt: iso(row?.starts_at),
      endsAt: iso(row?.ends_at),
    });
  });

  router.post('/settings/maintenance', updateMaintenance);
  router.patch('/settings/maintenance', updateMaintenance);

  return router;
}

export function createPublicRouter(): express.Router {
  const router = express.Router();
  router.get(
    '/settings/public-theme',
    asyncHandler(async (_req, res) => {
      let value: unknown = null;
      try {
        const row = await db.one(`SELECT value FROM system_settings WHERE key = 'platform.public_theme'`);
        value = row?.value ?? null;
      } catch {
        value = null;
      }
      sendOk(res, {
        theme: value ?? { name: 'default', primaryColor: '#2f6f4e', accentColor: '#c9a227' },
      });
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
    });
  });

  app.use('/internal', createInternalRouter());

  const adminRouter = createAdminRouter();
  app.use('/admin', adminRouter);
  app.use('/api/v1/admin', adminRouter);

  const publicRouter = createPublicRouter();
  app.use('/', publicRouter);
  app.use('/api/v1', publicRouter);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}
