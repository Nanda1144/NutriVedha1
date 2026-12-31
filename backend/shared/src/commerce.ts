// Member 3 helpers: request parsing, the admin guard and seller / delivery partner governance.
import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission, requireRole, getAuth } from './auth.js';
import { requireActiveSession } from './adminSession.js';
import { db } from './db.js';
import { badRequest, conflict, notFound } from './errors.js';
import { asyncHandler } from './errors.js';
import { sendRaw } from './http.js';
import { audit, notify } from './internalClient.js';

export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw badRequest('Invalid request.', result.error.flatten());
  return result.data;
}

export const uuidParam = (value: unknown): string => parseInput(z.guid(), value);

export const pageQuery = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

/** Admin list shape used by the admin portal. */
export const paginated = <T>(data: T[], total: number, page: number, pageSize: number) =>
  ({ data, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) });

export const likeTerm = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;

export const adminGuard = (...permissions: string[]): RequestHandler[] => [
  requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), requireActiveSession, requirePermission(...permissions),
] as RequestHandler[];

const TRANSITIONS: Record<string, string[]> = {
  PENDING: ['APPROVED', 'REJECTED'],
  APPROVED: ['SUSPENDED', 'INACTIVE'],
  SUSPENDED: ['APPROVED', 'INACTIVE'],
  INACTIVE: ['APPROVED'],
  REJECTED: ['APPROVED'],
  NOT_SUBMITTED: ['APPROVED', 'REJECTED'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED'],
  ADDITIONAL_DOCUMENTS: ['APPROVED', 'REJECTED'],
};
const ADMIN_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE'];

export interface ProviderConfig {
  kind: 'SELLER' | 'DELIVERY_PARTNER' | 'FITNESS_PARTNER';
  table: 'sellers' | 'delivery_partners' | 'fitness_partner_profiles';
  documents: 'seller_documents' | 'delivery_partner_documents' | 'fitness_partner_documents';
  read: string[];
  verify: string[];
}

/** Routes: list, detail, status, document verification and private notes. Table names come from code only. */
export function providerRouter(config: ProviderConfig): Router {
  const { kind, table, documents } = config;
  const router = Router();
  const read = adminGuard(...config.read);
  const verify = adminGuard(...config.verify);

  async function present(rows: any[]) {
    const ids = rows.map((r) => r.id);
    const [docs, history] = await Promise.all([
      db.many<any>(`SELECT * FROM ${documents} WHERE provider_id = ANY($1::uuid[]) ORDER BY uploaded_at`, [ids]),
      db.many<any>(
        `SELECT * FROM commerce_status_history WHERE kind = $1 AND provider_id = ANY($2::uuid[]) ORDER BY created_at`,
        [kind, ids]),
    ]);
    return rows.map((r) => ({
      id: r.id, kind, fullName: r.full_name, businessName: r.business_name ?? undefined, email: r.email,
      mobile: r.mobile, city: r.city, state: r.state, specialty: r.specialty, experienceYears: r.experience_years,
      rating: Number(r.rating),
      commissionPct: kind === 'SELLER' ? Number(r.commission_pct) : undefined,
      vehicleType: r.vehicle_type ?? undefined,
      serviceZones: kind === 'DELIVERY_PARTNER' ? r.service_zones : undefined,
      // The admin portal knows fewer states than the fitness verification workflow.
      status: ADMIN_STATUSES.includes(r.status) ? r.status : 'PENDING', appliedAt: r.applied_at, approvedAt: r.approved_at ?? undefined,
      notes: r.notes ?? undefined,
      documents: docs.filter((d) => d.provider_id === r.id).map((d) => ({
        id: d.id, label: d.label, fileName: d.file_name, uploadedAt: d.uploaded_at, verified: d.verified,
      })),
      statusHistory: history.filter((h) => h.provider_id === r.id).map((h) => ({
        id: h.id, previousStatus: h.previous_status, newStatus: h.new_status, changedBy: h.changed_by,
        reason: h.reason, timestamp: h.created_at,
      })),
    }));
  }

  async function one(id: string) {
    const row = await db.one<any>(`SELECT * FROM ${table} WHERE id = $1`, [uuidParam(id)]);
    if (!row) throw notFound('Provider not found.');
    return (await present([row]))[0];
  }

  router.get('/', ...read, asyncHandler(async (req, res) => {
    const q = parseInput(z.object({ ...pageQuery, search: z.string().max(100).optional(), status: z.string().max(20).optional() }), req.query);
    const params = [q.search ? likeTerm(q.search) : null, q.status && q.status !== 'ALL' ? q.status : null];
    const where = `($1::text IS NULL OR full_name ILIKE $1 OR business_name ILIKE $1 OR email ILIKE $1 OR city ILIKE $1)
      AND ($2::text IS NULL OR status = $2 OR ($2 = 'PENDING' AND status IN ('UNDER_REVIEW', 'ADDITIONAL_DOCUMENTS', 'NOT_SUBMITTED')))`;
    const count = await db.one<any>(`SELECT COUNT(*)::int AS n FROM ${table} WHERE ${where}`, params);
    const rows = await db.many<any>(`SELECT * FROM ${table} WHERE ${where} ORDER BY applied_at DESC, id LIMIT $3 OFFSET $4`,
      [...params, q.limit, (q.page - 1) * q.limit]);
    sendRaw(res, paginated(await present(rows), count!.n, q.page, q.limit));
  }));

  router.get('/:id', ...read, asyncHandler(async (req, res) => sendRaw(res, await one(String(req.params.id)))));

  router.patch('/:id/status', ...verify, asyncHandler(async (req, res) => {
    const id = uuidParam(req.params.id);
    const body = parseInput(z.object({
      status: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE']), reason: z.string().trim().max(500).default(''),
    }), req.body);
    if (['REJECTED', 'SUSPENDED'].includes(body.status) && body.reason.length < 3) throw badRequest('A reason is required.');
    const adminId = getAuth(req).userId;
    const userId = await db.transaction(async (client) => {
      const row = (await client.query(`SELECT status, user_id FROM ${table} WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!row) throw notFound('Provider not found.');
      if (!TRANSITIONS[row.status].includes(body.status)) throw conflict(`Cannot change ${row.status} to ${body.status}.`);
      await client.query(
        `UPDATE ${table} SET status = $2::varchar,
           approved_at = CASE WHEN $2::varchar = 'APPROVED' THEN NOW() ELSE approved_at END WHERE id = $1`,
        [id, body.status]);
      await client.query(
        `INSERT INTO commerce_status_history (kind, provider_id, previous_status, new_status, changed_by, reason)
         VALUES ($1, $2, $3, $4, $5, $6)`, [kind, id, row.status, body.status, adminId, body.reason]);
      return row.user_id as string | null;
    });
    await audit({ actorId: adminId, actorRole: getAuth(req).role, action: `${kind}_STATUS_CHANGE`,
      targetType: kind, targetId: id, description: `Status set to ${body.status}.`, ip: req.ip });
    if (userId) {
      await notify({ recipientType: kind === 'FITNESS_PARTNER' ? 'FITNESS_PARTNER' : 'USER', recipientId: userId, type: 'VERIFICATION_STATUS',
        title: 'Account status updated', message: `Your ${kind.toLowerCase().replace('_', ' ')} status is now ${body.status}.` });
    }
    sendRaw(res, await one(id));
  }));

  router.patch('/:id/documents/:documentId/verify', ...verify, asyncHandler(async (req, res) => {
    const id = uuidParam(req.params.id);
    const { verified } = parseInput(z.object({ verified: z.boolean().default(true) }), req.body ?? {});
    const row = await db.one(`UPDATE ${documents} SET verified = $3 WHERE id = $1 AND provider_id = $2 RETURNING id`,
      [uuidParam(req.params.documentId), id, verified]);
    if (!row) throw notFound('Document not found for this provider.');
    await audit({ actorId: getAuth(req).userId, actorRole: getAuth(req).role, action: `${kind}_DOCUMENT_VERIFY`,
      targetType: kind, targetId: id, description: `Document ${verified ? 'verified' : 'unverified'}.`, ip: req.ip });
    sendRaw(res, await one(id));
  }));

  router.patch('/:id/notes', ...verify, asyncHandler(async (req, res) => {
    const id = uuidParam(req.params.id);
    const { notes } = parseInput(z.object({ notes: z.string().trim().max(2000) }), req.body);
    if (!(await db.one(`UPDATE ${table} SET notes = $2 WHERE id = $1 RETURNING id`, [id, notes]))) throw notFound('Provider not found.');
    sendRaw(res, await one(id));
  }));

  return router;
}
