// AA7: admin user management. Medical and order records are never deleted.
import { Request, Router } from 'express';
import { z } from 'zod';
import {
  asyncHandler, audit, badRequest, conflict, db, getAuth, notFound, parsePagination, requireActiveSession,
  requireAuth, requirePermission, requireRole, sendRaw,
} from '@nutrivedha/shared';

const STATUS = `CASE WHEN u.deletion_requested_at IS NOT NULL THEN 'PENDING_DELETION'
  WHEN u.is_active THEN 'ACTIVE' ELSE 'SUSPENDED' END`;
const FROM = `FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN user_profiles p ON p.user_id = u.id
  WHERE u.deleted_at IS NULL AND UPPER(r.name) NOT LIKE '%ADMIN%'`;
const SELECT = `SELECT u.id, u.full_name AS "fullName", u.email, COALESCE(u.phone, '') AS mobile, r.name AS role,
  CASE WHEN p.primary_dosha IS NULL THEN 'Unassessed' ELSE concat_ws('-', p.primary_dosha, p.secondary_dosha) END AS dosha,
  ${STATUS} AS status, u.created_at AS "registrationDate",
  COALESCE((SELECT MAX(created_at) FROM activity_events e WHERE e.user_id = u.id), u.updated_at) AS "lastActive",
  (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id)::int AS "ordersCount",
  (SELECT COUNT(*) FROM ai_requests x WHERE x.user_id = u.id)::int AS "healthScansCount",
  (SELECT COUNT(*) FROM appointments ap WHERE ap.user_id = u.id)::int AS "appointmentsCount",
  COALESCE((SELECT city FROM user_addresses d WHERE d.user_id = u.id ORDER BY is_default DESC LIMIT 1), '') AS city,
  COALESCE((SELECT state FROM user_addresses d WHERE d.user_id = u.id ORDER BY is_default DESC LIMIT 1), '') AS state,
  p.avatar_url AS "avatarUrl", u.deletion_reason AS "deletionReason", u.deletion_requested_at AS "deletionRequestedAt"`;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw badRequest('Invalid request.', result.error.flatten());
  return result.data;
}

async function find(id: string): Promise<any> {
  if (!z.guid().safeParse(id).success) throw badRequest('Invalid user id.');
  const row = await db.one(`${SELECT} ${FROM} AND u.id = $1`, [id]);
  if (!row) throw notFound('User not found.');
  return row;
}

const revoke = (id: string) => db.query(`UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1`, [id]);

async function record(req: Request, action: string, id: string, description: string) {
  const auth = getAuth(req);
  await audit({ actorId: auth.userId, actorRole: auth.role, action, targetType: 'user', targetId: id, description, ip: req.ip });
}

export function createAdminRouter(): Router {
  const router = Router();
  router.use(requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), requireActiveSession);
  const read = requirePermission('users:read');

  router.get('/users', read, asyncHandler(async (req, res) => {
    const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>, { page: 1, limit: 20, maxLimit: 100 });
    const text = (value: unknown) => (typeof value === 'string' && value && value !== 'ALL' ? value : null);
    const params = [text(req.query.search), text(req.query.role), text(req.query.status), text(req.query.dosha)];
    const filters = `($1::text IS NULL OR u.full_name ILIKE '%'||$1||'%' OR u.email ILIKE '%'||$1||'%' OR u.phone ILIKE '%'||$1||'%')
      AND ($2::text IS NULL OR UPPER(r.name) = UPPER($2)) AND ($3::text IS NULL OR ${STATUS} = $3)
      AND ($4::text IS NULL OR concat_ws('-', p.primary_dosha, p.secondary_dosha) = $4)`;
    const count: any = await db.one(`SELECT COUNT(*)::int AS total ${FROM} AND ${filters}`, params);
    const data = await db.many(`${SELECT} ${FROM} AND ${filters} ORDER BY u.created_at DESC LIMIT $5 OFFSET $6`,
      [...params, limit, offset]);
    sendRaw(res, { data, total: count.total, page, pageSize: limit, totalPages: Math.max(1, Math.ceil(count.total / limit)) });
  }));

  router.get('/users/:id', read, asyncHandler(async (req, res) => sendRaw(res, await find(String(req.params.id)))));

  router.patch('/users/:id/status', requirePermission('users:suspend'), asyncHandler(async (req, res) => {
    const body = parse(z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), reason: z.string().trim().min(3).max(500) }), req.body);
    const user = await find(String(req.params.id));
    if (user.status === 'PENDING_DELETION') throw conflict('Resolve the deletion request first.');
    await db.query(`UPDATE users SET is_active = $2, updated_at = NOW() WHERE id = $1`, [user.id, body.status === 'ACTIVE']);
    if (body.status === 'SUSPENDED') await revoke(user.id);
    await record(req, 'USER_STATUS_CHANGE', user.id, `Status set to ${body.status}.`);
    sendRaw(res, await find(user.id));
  }));

  // DELETE only opens a review; nothing is removed until it is approved.
  router.delete('/users/:id', requirePermission('users:write'), asyncHandler(async (req, res) => {
    const user = await find(String(req.params.id));
    await db.query(`UPDATE users SET deletion_requested_at = COALESCE(deletion_requested_at, NOW()), updated_at = NOW() WHERE id = $1`, [user.id]);
    await record(req, 'USER_DELETION_REVIEW', user.id, 'Deletion review opened.');
    sendRaw(res, { success: true });
  }));

  router.post('/users/:id/deletion-review', requirePermission('users:write'), asyncHandler(async (req, res) => {
    const body = parse(z.object({ action: z.enum(['APPROVE', 'REJECT']), notes: z.string().trim().min(3).max(500) }), req.body);
    const user = await find(String(req.params.id));
    if (user.status !== 'PENDING_DELETION') throw conflict('This user has no open deletion request.');
    if (body.action === 'APPROVE') {
      // Anonymize the account; related records are retained.
      await db.query(
        `UPDATE users SET email = 'deleted-' || id || '@deleted.invalid', full_name = 'Deleted user', phone = NULL,
           is_active = FALSE, deleted_at = NOW(), deletion_reason = $2, updated_at = NOW() WHERE id = $1`,
        [user.id, body.notes]);
      await revoke(user.id);
    } else {
      await db.query(`UPDATE users SET deletion_requested_at = NULL, deletion_reason = NULL, updated_at = NOW() WHERE id = $1`, [user.id]);
    }
    await record(req, 'USER_DELETION_REVIEW', user.id, `Deletion ${body.action.toLowerCase()}d.`);
    sendRaw(res, { success: true });
  }));

  return router;
}
