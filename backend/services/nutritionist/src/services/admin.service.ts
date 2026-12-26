import { badRequest, db, notFound } from '@nutrivedha/shared';
import {
  auditEvent,
  isUuid,
  isoString,
  mapNutritionistDocument,
  normalizeNotificationPreferences,
  sendNotification,
  toNumber,
} from '../helpers.js';
import {
  adminNutritionistTransitionRequiresReason,
  assertAdminNutritionistStatusTransition,
  parseAdminNutritionistTransitionStatus,
  toAdminNutritionistStatus,
} from './nutritionist-status-state-machine.js';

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
    previousStatus: row.previous_status ? toAdminNutritionistStatus(row.previous_status) : 'PENDING',
    newStatus: toAdminNutritionistStatus(row.new_status),
    changedBy: row.changed_by_name ?? 'System',
    reason: row.reason ?? '',
    timestamp: isoString(row.created_at),
  };
}

type NutritionistStats = {
  assignedPatients: number;
  dietPlans: number;
  aiPlans: number;
};

function mapProvider(
  row: Record<string, any>,
  docs: Record<string, any>[],
  history: Record<string, any>[],
  stats?: NutritionistStats,
) {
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
    status: toAdminNutritionistStatus(row.verification_status),
    avatarUrl: row.avatar_url ?? undefined,
    appliedAt: isoString(row.submitted_at ?? row.created_at),
    approvedAt: isoString(row.approved_at),
    documents: docs.map((doc) => mapAdminDocument(doc)),
    documentsCount: docs.length,
    statusHistory: history.map(mapHistory),
    notes: row.admin_notes ?? undefined,
    notesUpdatedBy: row.admin_notes_updated_by ?? undefined,
    notesUpdatedAt: isoString(row.admin_notes_updated_at),
    registrationNumber: row.registration_number ?? '',
    qualifications: row.qualifications ?? '',
    certifications: Array.isArray(row.certifications) ? row.certifications : [],
    languages: Array.isArray(row.languages) ? row.languages : [],
    bio: row.bio ?? '',
    clinic: row.clinic ?? '',
    availability: typeof row.availability === 'string' ? row.availability : row.availability ? JSON.stringify(row.availability) : '',
    notificationPreferences: normalizeNotificationPreferences(row.notification_preferences),
    verificationRemarks: row.verification_remarks ?? undefined,
    stats: {
      experienceYears: Number(row.experience_years ?? 0),
      documentsCount: docs.length,
      assignedPatients: stats?.assignedPatients ?? 0,
      dietPlans: stats?.dietPlans ?? 0,
      aiPlans: stats?.aiPlans ?? 0,
    },
  };
}

async function loadGovernance(ids: string[]) {
  const docsBy = new Map<string, Record<string, any>[]>();
  const historyBy = new Map<string, Record<string, any>[]>();
  if (!ids.length) return { docsBy, historyBy };
  const [docs, history] = await Promise.all([
    db.many(`SELECT * FROM nutritionist_documents WHERE nutritionist_id = ANY($1::uuid[]) ORDER BY uploaded_at DESC`, [ids]),
    db.many(`SELECT * FROM nutritionist_status_history WHERE nutritionist_id = ANY($1::uuid[]) ORDER BY created_at DESC`, [ids]),
  ]);
  for (const doc of docs) docsBy.set(String(doc.nutritionist_id), [...(docsBy.get(String(doc.nutritionist_id)) ?? []), doc]);
  for (const item of history) historyBy.set(String(item.nutritionist_id), [...(historyBy.get(String(item.nutritionist_id)) ?? []), item]);
  return { docsBy, historyBy };
}

async function loadNutritionistStats(ids: string[]): Promise<Map<string, NutritionistStats>> {
  const statsBy = new Map<string, NutritionistStats>();
  if (!ids.length) return statsBy;
  const rows = await db.many(
    `SELECT p.id AS nutritionist_id,
            (SELECT COUNT(*)::int FROM nutritionist_patients np WHERE np.nutritionist_id = p.id) AS assigned_patients,
            (SELECT COUNT(*)::int FROM nutritionist_diet_plans ndp WHERE ndp.nutritionist_id = p.id) AS diet_plans,
            (SELECT COUNT(*)::int FROM ai_generated_plan_reviews apr WHERE apr.nutritionist_id = p.id) AS ai_plans
       FROM nutritionist_profiles p
      WHERE p.id = ANY($1::uuid[])`,
    [ids],
  );
  for (const row of rows) {
    statsBy.set(String(row.nutritionist_id), {
      assignedPatients: Number(row.assigned_patients ?? 0),
      dietPlans: Number(row.diet_plans ?? 0),
      aiPlans: Number(row.ai_plans ?? 0),
    });
  }
  return statsBy;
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
      `(full_name ILIKE $${params.length} OR email ILIKE $${params.length} OR registration_number ILIKE $${params.length}
        OR specialization ILIKE $${params.length} OR COALESCE(city, '') ILIKE $${params.length}
        OR COALESCE(state, '') ILIKE $${params.length} OR COALESCE(mobile, '') ILIKE $${params.length})`,
    );
  }
  if (query.status) {
    const status = query.status.toUpperCase();
    if (status === 'PENDING') conditions.push(`verification_status IN ('NOT_SUBMITTED','PENDING','UNDER_REVIEW','ADDITIONAL_DOCUMENTS')`);
    else if (['NOT_SUBMITTED', 'UNDER_REVIEW', 'ADDITIONAL_DOCUMENTS'].includes(status)) {
      params.push(status);
      conditions.push(`verification_status = $${params.length}`);
    } else if (['APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE'].includes(status)) {
      params.push(status);
      conditions.push(`verification_status = $${params.length}`);
    } else throw badRequest('Invalid status filter.');
  }
  const where = conditions.join(' AND ');
  const countRow = await db.one(`SELECT COUNT(*)::int AS total FROM nutritionist_profiles WHERE ${where}`, params);
  const rows = await db.many(
    `SELECT * FROM nutritionist_profiles WHERE ${where} ORDER BY COALESCE(submitted_at, created_at) DESC, id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  const ids = rows.map((row) => String(row.id));
  const [{ docsBy, historyBy }, statsBy] = await Promise.all([loadGovernance(ids), loadNutritionistStats(ids)]);
  return {
    items: rows.map((row) =>
      mapProvider(
        row,
        docsBy.get(String(row.id)) ?? [],
        historyBy.get(String(row.id)) ?? [],
        statsBy.get(String(row.id)),
      ),
    ),
    total: Number(countRow?.total ?? 0),
  };
}

export async function adminGetNutritionist(id: string) {
  if (!isUuid(id)) throw notFound('Nutritionist not found.');
  const row = await db.one(`SELECT * FROM nutritionist_profiles WHERE id = $1`, [id]);
  if (!row) throw notFound('Nutritionist not found.');
  const [{ docsBy, historyBy }, statsBy] = await Promise.all([loadGovernance([id]), loadNutritionistStats([id])]);
  const mapped = mapProvider(row, docsBy.get(id) ?? [], historyBy.get(id) ?? [], statsBy.get(id));
  return {
    ...mapped,
    documents: (docsBy.get(id) ?? []).map((doc) => mapAdminDocument(doc, true)),
  };
}

export async function adminUpdateNutritionistStatus(adminId: string, id: string, body: { status: string; reason?: string }) {
  if (!isUuid(id)) throw notFound('Nutritionist not found.');
  const target = parseAdminNutritionistTransitionStatus(body.status);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (adminNutritionistTransitionRequiresReason(target) && !reason) {
    throw badRequest('A reason is required for rejection or suspension.');
  }
  const adminUuid = isUuid(adminId) ? adminId : null;
  const { previousStatus, currentStatus } = await db.transaction(async (client) => {
    const locked = await client.query(`SELECT * FROM nutritionist_profiles WHERE id = $1 FOR UPDATE`, [id]);
    const lockedRow = locked.rows[0];
    if (!lockedRow) throw notFound('Nutritionist not found.');
    const lockedCurrentRaw = String(lockedRow.verification_status ?? '');
    const lockedCurrent = toAdminNutritionistStatus(lockedCurrentRaw);
    assertAdminNutritionistStatusTransition(lockedCurrent, target);
    await client.query(
      `UPDATE nutritionist_profiles
          SET verification_status = $2::varchar,
              verification_remarks = COALESCE($3, verification_remarks),
              reviewed_at = NOW(),
              reviewed_by = $4,
              approved_at = CASE WHEN $2::text = 'APPROVED' THEN NOW() ELSE approved_at END,
              updated_at = NOW()
        WHERE id = $1`,
      [id, target, reason || null, adminUuid],
    );
    await client.query(
      `INSERT INTO nutritionist_status_history
         (nutritionist_id, previous_status, new_status, changed_by, changed_by_name, reason)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, lockedCurrentRaw, target, adminUuid, 'Admin', reason || null],
    );
    return { previousStatus: lockedCurrent, currentStatus: lockedCurrentRaw };
  });
  const updated = await db.one(`SELECT * FROM nutritionist_profiles WHERE id = $1`, [id]);
  const recipientId = updated?.user_id ? String(updated.user_id) : String(updated?.id ?? id);
  await sendNotification('NUTRITIONIST', recipientId, {
    type: 'VERIFICATION_UPDATE',
    category: 'Verification',
    title: target === 'APPROVED' ? 'Profile approved' : target === 'SUSPENDED' ? 'Profile suspended' : 'Verification rejected',
    message: reason || `Your verification status is now ${target}.`,
    link: '/nutritionist/profile',
    metadata: { previousStatus, status: target },
  });
  await auditEvent(
    adminId,
    'ADMIN',
    `ADMIN_NUTRITIONIST_${target}`,
    'nutritionist_profile',
    id,
    `Admin changed nutritionist status to ${target}.`,
    { previousStatus, previousRawStatus: currentStatus, newStatus: target, reason: reason || undefined },
  );
  return adminGetNutritionist(id);
}

export async function adminVerifyNutritionistDocument(
  adminId: string,
  nutritionistId: string,
  documentId: string,
  input: { verified?: boolean; remarks?: string } = {},
) {
  if (!isUuid(nutritionistId) || !isUuid(documentId)) throw notFound('Document not found.');
  const doc = await db.one(`SELECT * FROM nutritionist_documents WHERE id = $1 AND nutritionist_id = $2`, [documentId, nutritionistId]);
  if (!doc) throw notFound('Document not found.');
  const nextVerified = typeof input.verified === 'boolean' ? input.verified : !Boolean(doc.verified);
  const remarks = input.remarks !== undefined ? String(input.remarks).trim() || null : (doc.remarks ?? null);
  const verifier = nextVerified && isUuid(adminId) ? adminId : null;
  const updated = await db.one(
    `UPDATE nutritionist_documents
        SET verified = $2::boolean,
            status = $3,
            verified_at = CASE WHEN $2::boolean THEN NOW() ELSE NULL END,
            verified_by = $4::uuid,
            remarks = $5,
            updated_at = NOW()
      WHERE id = $1 AND nutritionist_id = $6
      RETURNING *`,
    [documentId, nextVerified, nextVerified ? 'Approved' : 'Submitted', verifier, remarks, nutritionistId],
  );
  if (!updated) throw notFound('Document not found.');
  await auditEvent(
    adminId,
    'ADMIN',
    nextVerified ? 'NUTRITIONIST_DOCUMENT_VERIFIED' : 'NUTRITIONIST_DOCUMENT_UNVERIFIED',
    'nutritionist_document',
    documentId,
    nextVerified ? 'Admin verified nutritionist document.' : 'Admin unverified nutritionist document.',
    {
      nutritionistId,
      verified: nextVerified,
      previousVerified: Boolean(doc.verified),
      remarks: remarks ?? undefined,
    },
  );
  return mapAdminDocument(updated, true);
}

export async function adminUpdateNutritionistNotes(adminId: string, nutritionistId: string, notes: string) {
  if (!isUuid(nutritionistId)) throw notFound('Nutritionist not found.');
  const trimmed = typeof notes === 'string' ? notes.trim() : '';
  if (!trimmed) throw badRequest('Note content is required and cannot be empty.');
  if (trimmed.length > 10000) throw badRequest('Note content must be 10000 characters or fewer.');
  const updatedBy = isUuid(adminId) ? adminId : null;
  const updated = await db.one(
    `UPDATE nutritionist_profiles
        SET admin_notes = $2,
            admin_notes_updated_by = $3,
            admin_notes_updated_at = NOW(),
            updated_at = NOW()
      WHERE id = $1
      RETURNING id, admin_notes, admin_notes_updated_by, admin_notes_updated_at`,
    [nutritionistId, trimmed, updatedBy],
  );
  if (!updated) throw notFound('Nutritionist not found.');
  await auditEvent(
    adminId,
    'ADMIN',
    'NUTRITIONIST_ADMIN_NOTES_UPDATED',
    'nutritionist_profile',
    nutritionistId,
    'Admin updated nutritionist internal notes.',
    { updatedBy, noteLength: trimmed.length },
  );
  const updatedAt = isoString(updated.admin_notes_updated_at);
  return {
    id: nutritionistId,
    notes: updated.admin_notes ?? trimmed,
    updatedBy: updated.admin_notes_updated_by ?? undefined,
    updatedAt,
    notesUpdatedBy: updated.admin_notes_updated_by ?? undefined,
    notesUpdatedAt: updatedAt,
  };
}

export { toNumber };
