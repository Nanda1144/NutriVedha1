import { badRequest, conflict, db, notFound } from '@nutrivedha/shared';
import {
  adminVerificationStatus,
  assertUuid,
  auditEvent,
  isoString,
  mapNutritionistDocument,
  normalizeNotificationPreferences,
  sendNotification,
  toNumber,
} from '../helpers.js';

function mapAdminDocument(row: Record<string, any>, includeFlags = false) {
  const base = mapNutritionistDocument(row);
  return {
    id: base.id,
    label: base.label ?? base.name,
    fileName: base.fileName ?? '',
    uploadedAt: base.uploadedAt,
    verified: base.verified,
    ...(includeFlags
      ? {
          name: base.name,
          type: base.type,
          fileUrl: base.fileUrl,
          status: base.status,
          verifiedAt: base.verifiedAt,
          remarks: base.remarks,
        }
      : {}),
  };
}

function mapHistory(row: Record<string, any>) {
  return {
    id: row.id,
    previousStatus: row.previous_status ? adminVerificationStatus(row.previous_status) : 'PENDING',
    newStatus: adminVerificationStatus(row.new_status),
    changedBy: row.changed_by_name ?? 'System',
    reason: row.reason ?? '',
    timestamp: isoString(row.created_at),
  };
}

function mapProvider(row: Record<string, any>, docs: Record<string, any>[], history: Record<string, any>[]) {
  return {
    id: row.id,
    kind: 'NUTRITIONIST',
    fullName: row.full_name ?? '',
    businessName: row.clinic ?? undefined,
    email: row.email ?? '',
    mobile: row.mobile ?? '',
    city: row.city ?? '',
    state: row.state ?? '',
    specialty: row.specialization ?? '',
    experienceYears: Number(row.experience_years ?? 0),
    rating: 0,
    status: adminVerificationStatus(row.verification_status),
    avatarUrl: row.avatar_url ?? undefined,
    appliedAt: isoString(row.submitted_at ?? row.created_at),
    approvedAt: isoString(row.approved_at),
    documents: docs.map((doc) => mapAdminDocument(doc)),
    statusHistory: history.map(mapHistory),
    notes: row.admin_notes ?? undefined,
    registrationNumber: row.registration_number ?? '',
    qualifications: row.qualifications ?? '',
    certifications: Array.isArray(row.certifications) ? row.certifications : [],
    languages: Array.isArray(row.languages) ? row.languages : [],
    bio: row.bio ?? '',
    clinic: row.clinic ?? '',
    availability: row.availability ?? '',
    notificationPreferences: normalizeNotificationPreferences(row.notification_preferences),
    verificationRemarks: row.verification_remarks ?? undefined,
  };
}

async function loadGovernance(ids: string[]) {
  const docsBy = new Map<string, Record<string, any>[]>();
  const historyBy = new Map<string, Record<string, any>[]>();
  if (!ids.length) return { docsBy, historyBy };
  const docs = await db.many(`SELECT * FROM nutritionist_documents WHERE nutritionist_id = ANY($1::uuid[]) ORDER BY uploaded_at DESC`, [ids]);
  const history = await db.many(`SELECT * FROM nutritionist_status_history WHERE nutritionist_id = ANY($1::uuid[]) ORDER BY created_at DESC`, [ids]);
  for (const doc of docs) docsBy.set(String(doc.nutritionist_id), [...(docsBy.get(String(doc.nutritionist_id)) ?? []), doc]);
  for (const item of history) historyBy.set(String(item.nutritionist_id), [...(historyBy.get(String(item.nutritionist_id)) ?? []), item]);
  return { docsBy, historyBy };
}

export async function adminListNutritionists(query: {
  search?: string;
  status?: string;
  page: number;
  limit: number;
  offset: number;
}) {
  const params: unknown[] = [];
  const conditions: string[] = ['1=1'];
  if (query.search?.trim()) {
    params.push(`%${query.search.trim()}%`);
    conditions.push(
      `(full_name ILIKE $${params.length} OR email ILIKE $${params.length} OR registration_number ILIKE $${params.length} OR specialization ILIKE $${params.length})`,
    );
  }
  if (query.status) {
    const status = query.status.toUpperCase();
    if (status === 'PENDING') conditions.push(`verification_status IN ('NOT_SUBMITTED','PENDING','UNDER_REVIEW','ADDITIONAL_DOCUMENTS')`);
    else if (['APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE'].includes(status)) {
      params.push(status);
      conditions.push(`verification_status = $${params.length}`);
    } else throw badRequest('Invalid status filter.');
  }
  const where = conditions.join(' AND ');
  const countRow = await db.one(`SELECT COUNT(*)::int AS total FROM nutritionist_profiles WHERE ${where}`, params);
  const rows = await db.many(
    `SELECT * FROM nutritionist_profiles WHERE ${where} ORDER BY COALESCE(submitted_at, created_at) DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  const ids = rows.map((row) => String(row.id));
  const { docsBy, historyBy } = await loadGovernance(ids);
  return {
    items: rows.map((row) => mapProvider(row, docsBy.get(String(row.id)) ?? [], historyBy.get(String(row.id)) ?? [])),
    total: Number(countRow?.total ?? 0),
  };
}

export async function adminGetNutritionist(id: string) {
  assertUuid(id, 'nutritionist id');
  const row = await db.one(`SELECT * FROM nutritionist_profiles WHERE id = $1`, [id]);
  if (!row) throw notFound('Nutritionist not found.');
  const { docsBy, historyBy } = await loadGovernance([id]);
  const mapped = mapProvider(row, docsBy.get(id) ?? [], historyBy.get(id) ?? []);
  const stats = await db.one(
    `SELECT
       (SELECT COUNT(*)::int FROM nutritionist_patients WHERE nutritionist_id = $1) AS patients,
       (SELECT COUNT(*)::int FROM nutritionist_diet_plans WHERE nutritionist_id = $1) AS diet_plans,
       (SELECT COUNT(*)::int FROM ai_generated_plan_reviews WHERE nutritionist_id = $1) AS ai_plans`,
    [id],
  );
  return {
    ...mapped,
    documents: (docsBy.get(id) ?? []).map((doc) => mapAdminDocument(doc, true)),
    stats: {
      experienceYears: Number(row.experience_years ?? 0),
      documentsCount: (docsBy.get(id) ?? []).length,
      assignedPatients: Number(stats?.patients ?? 0),
      dietPlans: Number(stats?.diet_plans ?? 0),
      aiPlans: Number(stats?.ai_plans ?? 0),
    },
  };
}

export async function adminUpdateNutritionistStatus(adminId: string, id: string, body: { status: string; reason?: string }) {
  assertUuid(id, 'nutritionist id');
  const target = String(body.status ?? '').toUpperCase();
  if (!['APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE'].includes(target)) {
    throw badRequest('status must be one of APPROVED, REJECTED, SUSPENDED, INACTIVE.');
  }
  const row = await db.one(`SELECT * FROM nutritionist_profiles WHERE id = $1`, [id]);
  if (!row) throw notFound('Nutritionist not found.');
  const current = adminVerificationStatus(row.verification_status);
  const reason = body.reason?.trim();
  const allowed: Record<string, string[]> = {
    PENDING: ['APPROVED', 'REJECTED'],
    REJECTED: ['APPROVED'],
    SUSPENDED: ['APPROVED'],
    APPROVED: ['REJECTED', 'SUSPENDED', 'INACTIVE'],
  };
  if (!allowed[current]?.includes(target)) {
    throw conflict(`Cannot transition nutritionist verification from ${current} to ${target}.`);
  }
  if ((target === 'REJECTED' || target === 'SUSPENDED') && !reason) {
    throw badRequest('A reason is required for rejection or suspension.');
  }
  await db.transaction(async (client) => {
    await client.query(
      `UPDATE nutritionist_profiles SET verification_status = $2::varchar, verification_remarks = COALESCE($3, verification_remarks),
         reviewed_at = NOW(), reviewed_by = NULL,
         approved_at = CASE WHEN $2::text = 'APPROVED' THEN NOW() ELSE approved_at END,
         updated_at = NOW()
       WHERE id = $1`,
      [id, target, reason ?? null],
    );
    await client.query(
      `INSERT INTO nutritionist_status_history (nutritionist_id, previous_status, new_status, changed_by_name, reason)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, row.verification_status, target, 'Admin', reason ?? null],
    );
  });
  await sendNotification('NUTRITIONIST', row.user_id ? String(row.user_id) : String(row.id), {
    type: 'VERIFICATION_UPDATE',
    category: 'Verification',
    title: target === 'APPROVED' ? 'Profile approved' : target === 'SUSPENDED' ? 'Profile suspended' : target === 'REJECTED' ? 'Verification rejected' : 'Profile deactivated',
    message: reason || `Your verification status is now ${target}.`,
    link: '/nutritionist/profile',
  });
  await auditEvent(adminId, 'ADMIN', `ADMIN_NUTRITIONIST_${target}`, 'nutritionist_profile', id, `Admin changed nutritionist status to ${target}.`, { reason });
  return adminGetNutritionist(id);
}

export async function adminVerifyNutritionistDocument(adminId: string, nutritionistId: string, documentId: string) {
  assertUuid(nutritionistId, 'nutritionist id');
  assertUuid(documentId, 'document id');
  const doc = await db.one(`SELECT * FROM nutritionist_documents WHERE id = $1 AND nutritionist_id = $2`, [documentId, nutritionistId]);
  if (!doc) throw notFound('Document not found.');
  const nextVerified = !doc.verified;
  const updated = await db.one(
    `UPDATE nutritionist_documents SET verified = $2::boolean, status = $3, verified_at = CASE WHEN $2::boolean THEN NOW() ELSE NULL END,
       verified_by = NULL, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [documentId, nextVerified, nextVerified ? 'Approved' : 'Submitted'],
  );
  await auditEvent(adminId, 'ADMIN', nextVerified ? 'NUTRITIONIST_DOCUMENT_VERIFIED' : 'NUTRITIONIST_DOCUMENT_UNVERIFIED', 'nutritionist_document', documentId, 'Admin toggled nutritionist document verification.');
  return mapAdminDocument(updated!, true);
}

export async function adminUpdateNutritionistNotes(adminId: string, nutritionistId: string, notes: string) {
  assertUuid(nutritionistId, 'nutritionist id');
  const updated = await db.one(`UPDATE nutritionist_profiles SET admin_notes = $2, updated_at = NOW() WHERE id = $1 RETURNING id`, [nutritionistId, notes ?? '']);
  if (!updated) throw notFound('Nutritionist not found.');
  await auditEvent(adminId, 'ADMIN', 'NUTRITIONIST_ADMIN_NOTES_UPDATED', 'nutritionist_profile', nutritionistId, 'Admin updated nutritionist internal notes.');
  return { id: nutritionistId, notes: notes ?? '' };
}

export { toNumber };
