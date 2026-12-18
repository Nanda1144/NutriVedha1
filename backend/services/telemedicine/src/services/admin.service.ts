import { badRequest, conflict, db, notFound } from '@nutrivedha/shared';
import {
  assertUuid,
  auditEvent,
  dateOnly,
  isoString,
  sendNotification,
  toNumber,
} from '../helpers.js';

function adminStatus(status: unknown): 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'INACTIVE' {
  const raw = String(status ?? '').toUpperCase();
  if (raw === 'APPROVED') return 'APPROVED';
  if (raw === 'REJECTED') return 'REJECTED';
  if (raw === 'SUSPENDED') return 'SUSPENDED';
  if (raw === 'INACTIVE') return 'INACTIVE';
  return 'PENDING';
}

function mapAdminDocument(row: Record<string, any>, includeFlags = false) {
  return {
    id: row.id,
    label: row.label,
    fileName: row.file_name,
    uploadedAt: isoString(row.uploaded_at),
    verified: Boolean(row.verified),
    ...(includeFlags
      ? {
          fileUrl: row.file_url ?? undefined,
          fileType: row.file_type ?? undefined,
          status: row.status,
          verifiedAt: isoString(row.verified_at),
          remarks: row.remarks ?? undefined,
        }
      : {}),
  };
}

function mapStatusHistory(row: Record<string, any>) {
  return {
    id: row.id,
    previousStatus: adminStatus(row.previous_status),
    newStatus: adminStatus(row.new_status),
    changedBy: row.changed_by_name ?? 'System',
    reason: row.reason ?? '',
    timestamp: isoString(row.created_at),
  };
}

function mapServiceProvider(
  row: Record<string, any>,
  docs: Record<string, any>[],
  history: Record<string, any>[],
): Record<string, any> {
  const status = adminStatus(row.verification_status);
  return {
    id: row.id,
    kind: 'DOCTOR',
    fullName: row.full_name ?? '',
    businessName: row.hospital ?? undefined,
    email: row.email ?? '',
    mobile: row.mobile ?? '',
    city: row.city ?? '',
    state: row.state ?? '',
    specialty: row.specialization ?? '',
    experienceYears: Number(row.experience_years ?? 0),
    rating: Number(row.rating ?? 0),
    consultationFee: Number(row.consultation_fee ?? 0),
    status,
    avatarUrl: row.avatar_url ?? undefined,
    appliedAt: isoString(row.submitted_at ?? row.created_at),
    approvedAt: isoString(row.approved_at),
    documents: docs.map((doc) => mapAdminDocument(doc)),
    statusHistory: history.map(mapStatusHistory),
    notes: row.admin_notes ?? undefined,
    registrationNumber: row.registration_number ?? '',
    qualifications: row.qualifications ?? '',
    languages: Array.isArray(row.languages) ? row.languages : [],
    clinicAddress: row.clinic_address ?? '',
    bio: row.bio ?? '',
    council: row.council ?? '',
    yearOfRegistration: row.year_of_registration ?? '',
    reviewCount: Number(row.review_count ?? 0),
    isAvailable: Boolean(row.is_available),
    verificationRemarks: row.verification_remarks ?? undefined,
  };
}

async function loadDoctorGovernanceRows(doctorIds: string[]) {
  if (!doctorIds.length) return { docsBy: new Map<string, Record<string, any>[]>(), historyBy: new Map<string, Record<string, any>[]>() };
  const docs = await db.many(`SELECT * FROM doctor_documents WHERE doctor_id = ANY($1::uuid[]) ORDER BY uploaded_at DESC`, [doctorIds]);
  const history = await db.many(`SELECT * FROM doctor_status_history WHERE doctor_id = ANY($1::uuid[]) ORDER BY created_at DESC`, [doctorIds]);
  const docsBy = new Map<string, Record<string, any>[]>();
  const historyBy = new Map<string, Record<string, any>[]>();
  for (const doc of docs) {
    const key = String(doc.doctor_id);
    docsBy.set(key, [...(docsBy.get(key) ?? []), doc]);
  }
  for (const item of history) {
    const key = String(item.doctor_id);
    historyBy.set(key, [...(historyBy.get(key) ?? []), item]);
  }
  return { docsBy, historyBy };
}

export async function adminListDoctors(query: {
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
    if (status === 'PENDING') {
      conditions.push(`verification_status IN ('NOT_SUBMITTED','PENDING','UNDER_REVIEW','ADDITIONAL_DOCUMENTS')`);
    } else if (['APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE'].includes(status)) {
      params.push(status);
      conditions.push(`verification_status = $${params.length}`);
    } else {
      throw badRequest('Invalid status filter.');
    }
  }
  const where = conditions.join(' AND ');
  const countRow = await db.one(`SELECT COUNT(*)::int AS total FROM doctor_profiles WHERE ${where}`, params);
  const rows = await db.many(
    `SELECT * FROM doctor_profiles WHERE ${where} ORDER BY COALESCE(submitted_at, created_at) DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  const ids = rows.map((row) => String(row.id));
  const { docsBy, historyBy } = await loadDoctorGovernanceRows(ids);
  return {
    items: rows.map((row) => mapServiceProvider(row, docsBy.get(String(row.id)) ?? [], historyBy.get(String(row.id)) ?? [])),
    total: Number(countRow?.total ?? 0),
  };
}

export async function adminGetDoctor(id: string) {
  assertUuid(id, 'doctor id');
  const row = await db.one(`SELECT * FROM doctor_profiles WHERE id = $1`, [id]);
  if (!row) throw notFound('Doctor not found.');
  const { docsBy, historyBy } = await loadDoctorGovernanceRows([id]);
  const mapped = mapServiceProvider(row, docsBy.get(id) ?? [], historyBy.get(id) ?? []);
  const appointmentStats = await db.one(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed FROM appointments WHERE doctor_id = $1`,
    [id],
  );
  return {
    ...mapped,
    documents: (docsBy.get(id) ?? []).map((doc) => mapAdminDocument(doc, true)),
    stats: {
      experienceYears: Number(row.experience_years ?? 0),
      consultationFee: Number(row.consultation_fee ?? 0),
      rating: Number(row.rating ?? 0),
      reviewCount: Number(row.review_count ?? 0),
      totalAppointments: Number(appointmentStats?.total ?? 0),
      completedAppointments: Number(appointmentStats?.completed ?? 0),
      documentsCount: (docsBy.get(id) ?? []).length,
    },
  };
}

export async function adminUpdateDoctorStatus(adminId: string, id: string, body: { status: string; reason?: string }) {
  assertUuid(id, 'doctor id');
  const target = String(body.status ?? '').toUpperCase();
  if (!['APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE'].includes(target)) {
    throw badRequest('status must be one of APPROVED, REJECTED, SUSPENDED, INACTIVE.');
  }
  const row = await db.one(`SELECT * FROM doctor_profiles WHERE id = $1`, [id]);
  if (!row) throw notFound('Doctor not found.');
  const current = adminStatus(row.verification_status);
  const reason = body.reason?.trim();
  const allowed: Record<string, string[]> = {
    PENDING: ['APPROVED', 'REJECTED'],
    REJECTED: ['APPROVED'],
    INACTIVE: ['APPROVED'],
    APPROVED: ['REJECTED', 'SUSPENDED', 'INACTIVE'],
    SUSPENDED: ['APPROVED'],
  };
  if (!allowed[current]?.includes(target)) {
    throw conflict(`Cannot transition doctor verification from ${current} to ${target}.`);
  }
  if ((target === 'REJECTED' || target === 'SUSPENDED') && !reason) {
    throw badRequest('A reason is required for rejection or suspension.');
  }
  await db.transaction(async (client) => {
    await client.query(
      `UPDATE doctor_profiles SET verification_status = $2::varchar, verification_remarks = COALESCE($3, verification_remarks),
         reviewed_at = NOW(), reviewed_by = NULL,
         approved_at = CASE WHEN $2::text = 'APPROVED' THEN NOW() ELSE approved_at END,
         is_available = CASE WHEN $2::text = 'APPROVED' THEN is_available ELSE FALSE END,
         updated_at = NOW()
       WHERE id = $1`,
      [id, target, reason ?? null],
    );
    await client.query(
      `INSERT INTO doctor_status_history (doctor_id, previous_status, new_status, changed_by_name, reason)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, row.verification_status, target, 'Admin', reason ?? null],
    );
  });
  const updated = await db.one(`SELECT * FROM doctor_profiles WHERE id = $1`, [id]);
  await sendNotification('DOCTOR', updated!.user_id ?? updated!.id, {
    type: 'VERIFICATION_UPDATE',
    category: 'VERIFICATION_UPDATE',
    title: target === 'APPROVED' ? 'Profile approved' : target === 'SUSPENDED' ? 'Profile suspended' : target === 'REJECTED' ? 'Verification rejected' : 'Profile deactivated',
    message: reason || `Your verification status is now ${target}.`,
    link: '/doctor/profile',
  });
  await auditEvent(adminId, 'ADMIN', `ADMIN_DOCTOR_${target}`, 'doctor_profile', id, `Admin changed doctor status to ${target}.`, { reason });
  return adminGetDoctor(id);
}

export async function adminVerifyDoctorDocument(adminId: string, doctorId: string, documentId: string) {
  assertUuid(doctorId, 'doctor id');
  assertUuid(documentId, 'document id');
  const doc = await db.one(`SELECT * FROM doctor_documents WHERE id = $1 AND doctor_id = $2`, [documentId, doctorId]);
  if (!doc) throw notFound('Document not found.');
  const nextVerified = !doc.verified;
  const updated = await db.one(
    `UPDATE doctor_documents SET verified = $2::boolean, status = $3, verified_at = CASE WHEN $2::boolean THEN NOW() ELSE NULL END,
       verified_by = NULL, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [documentId, nextVerified, nextVerified ? 'Approved' : 'Submitted'],
  );
  await auditEvent(adminId, 'ADMIN', nextVerified ? 'DOCTOR_DOCUMENT_VERIFIED' : 'DOCTOR_DOCUMENT_UNVERIFIED', 'doctor_document', documentId, 'Admin toggled doctor document verification.');
  return mapAdminDocument(updated!, true);
}

export async function adminUpdateDoctorNotes(adminId: string, doctorId: string, notes: string) {
  assertUuid(doctorId, 'doctor id');
  const updated = await db.one(`UPDATE doctor_profiles SET admin_notes = $2, updated_at = NOW() WHERE id = $1 RETURNING id`, [doctorId, notes ?? '']);
  if (!updated) throw notFound('Doctor not found.');
  await auditEvent(adminId, 'ADMIN', 'DOCTOR_ADMIN_NOTES_UPDATED', 'doctor_profile', doctorId, 'Admin updated doctor internal notes.');
  return { id: doctorId, notes: notes ?? '' };
}
