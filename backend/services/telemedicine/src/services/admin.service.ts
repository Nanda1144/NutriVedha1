import { badRequest, db, notFound } from '@nutrivedha/shared';
import { auditEvent, isUuid, isoString, sendNotification } from '../helpers.js';
import {
  adminDoctorTransitionRequiresReason,
  assertAdminDoctorStatusTransition,
  parseAdminDoctorTransitionStatus,
  toAdminDoctorStatus,
} from './doctor-status-state-machine.js';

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
          verifiedBy: row.verified_by ?? undefined,
          remarks: row.remarks ?? undefined,
        }
      : {}),
  };
}

function mapStatusHistory(row: Record<string, any>) {
  return {
    id: row.id,
    previousStatus: toAdminDoctorStatus(row.previous_status),
    newStatus: toAdminDoctorStatus(row.new_status),
    changedBy: row.changed_by_name ?? 'System',
    reason: row.reason ?? '',
    timestamp: isoString(row.created_at),
  };
}

type AppointmentStats = { total: number; completed: number };

function mapServiceProvider(
  row: Record<string, any>,
  docs: Record<string, any>[],
  history: Record<string, any>[],
  appointmentStats?: AppointmentStats,
): Record<string, any> {
  const status = toAdminDoctorStatus(row.verification_status);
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
    notesUpdatedBy: row.admin_notes_updated_by ?? undefined,
    notesUpdatedAt: isoString(row.admin_notes_updated_at),
    registrationNumber: row.registration_number ?? '',
    qualifications: row.qualifications ?? '',
    languages: Array.isArray(row.languages) ? row.languages : [],
    clinicAddress: row.clinic_address ?? '',
    bio: row.bio ?? '',
    council: row.council ?? '',
    yearOfRegistration: row.year_of_registration ?? '',
    documentsCount: docs.length,
    stats: {
      experienceYears: Number(row.experience_years ?? 0),
      consultationFee: Number(row.consultation_fee ?? 0),
      rating: Number(row.rating ?? 0),
      reviewCount: Number(row.review_count ?? 0),
      totalAppointments: appointmentStats?.total ?? 0,
      completedAppointments: appointmentStats?.completed ?? 0,
      documentsCount: docs.length,
    },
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

async function loadAppointmentStats(doctorIds: string[]): Promise<Map<string, AppointmentStats>> {
  const statsBy = new Map<string, AppointmentStats>();
  if (!doctorIds.length) return statsBy;
  const rows = await db.many(
    `SELECT doctor_id, COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed
       FROM appointments
      WHERE doctor_id = ANY($1::uuid[])
      GROUP BY doctor_id`,
    [doctorIds],
  );
  for (const row of rows) {
    statsBy.set(String(row.doctor_id), {
      total: Number(row.total ?? 0),
      completed: Number(row.completed ?? 0),
    });
  }
  return statsBy;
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
    `SELECT * FROM doctor_profiles WHERE ${where} ORDER BY COALESCE(submitted_at, created_at) DESC, id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  const ids = rows.map((row) => String(row.id));
  const [{ docsBy, historyBy }, appointmentStatsBy] = await Promise.all([
    loadDoctorGovernanceRows(ids),
    loadAppointmentStats(ids),
  ]);
  return {
    items: rows.map((row) =>
      mapServiceProvider(
        row,
        docsBy.get(String(row.id)) ?? [],
        historyBy.get(String(row.id)) ?? [],
        appointmentStatsBy.get(String(row.id)),
      ),
    ),
    total: Number(countRow?.total ?? 0),
  };
}

export async function adminGetDoctor(id: string) {
  if (!isUuid(id)) throw notFound('Doctor not found.');
  const row = await db.one(`SELECT * FROM doctor_profiles WHERE id = $1`, [id]);
  if (!row) throw notFound('Doctor not found.');
  const { docsBy, historyBy } = await loadDoctorGovernanceRows([id]);
  const appointmentStatsBy = await loadAppointmentStats([id]);
  const mapped = mapServiceProvider(
    row,
    docsBy.get(id) ?? [],
    historyBy.get(id) ?? [],
    appointmentStatsBy.get(id),
  );
  return {
    ...mapped,
    documents: (docsBy.get(id) ?? []).map((doc) => mapAdminDocument(doc, true)),
  };
}

export async function adminUpdateDoctorStatus(adminId: string, id: string, body: { status: string; reason?: string }) {
  if (!isUuid(id)) throw notFound('Doctor not found.');
  const target = parseAdminDoctorTransitionStatus(body.status);
  const row = await db.one(`SELECT * FROM doctor_profiles WHERE id = $1`, [id]);
  if (!row) throw notFound('Doctor not found.');
  const current = toAdminDoctorStatus(row.verification_status);
  assertAdminDoctorStatusTransition(current, target);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (adminDoctorTransitionRequiresReason(target) && !reason) {
    throw badRequest('A reason is required for rejection or suspension.');
  }
  const historyChangedBy = isUuid(adminId) ? adminId : null;
  await db.transaction(async (client) => {
    const locked = await client.query(`SELECT * FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [id]);
    const lockedRow = locked.rows[0];
    if (!lockedRow) throw notFound('Doctor not found.');
    const lockedCurrentRaw = lockedRow.verification_status;
    const lockedCurrent = toAdminDoctorStatus(lockedCurrentRaw);
    assertAdminDoctorStatusTransition(lockedCurrent, target);
    await client.query(
      `UPDATE doctor_profiles SET verification_status = $2::varchar, verification_remarks = COALESCE($3, verification_remarks),
         reviewed_at = NOW(), reviewed_by = $4,
         approved_at = CASE WHEN $2::text = 'APPROVED' THEN NOW() ELSE approved_at END,
         is_available = CASE WHEN $2::text = 'APPROVED' THEN is_available ELSE FALSE END,
         updated_at = NOW()
       WHERE id = $1`,
      [id, target, reason || null, historyChangedBy],
    );
    await client.query(
      `INSERT INTO doctor_status_history (doctor_id, previous_status, new_status, changed_by, changed_by_name, reason)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, lockedCurrentRaw, target, historyChangedBy, 'Admin', reason || null],
    );
  });
  const updated = await db.one(`SELECT * FROM doctor_profiles WHERE id = $1`, [id]);
  await sendNotification('DOCTOR', updated!.user_id ?? updated!.id, {
    type: 'VERIFICATION_UPDATE',
    category: 'VERIFICATION_UPDATE',
    title:
      target === 'APPROVED'
        ? 'Profile approved'
        : target === 'SUSPENDED'
          ? 'Profile suspended'
          : 'Verification rejected',
    message: reason || `Your verification status is now ${target}.`,
    link: '/doctor/profile',
    metadata: { previousStatus: current, status: target },
  });
  await auditEvent(
    adminId,
    'ADMIN',
    `ADMIN_DOCTOR_${target}`,
    'doctor_profile',
    id,
    `Admin changed doctor status to ${target}.`,
    { previousStatus: current, newStatus: target, reason: reason || undefined },
  );
  return adminGetDoctor(id);
}

export async function adminVerifyDoctorDocument(
  adminId: string,
  doctorId: string,
  documentId: string,
  input: { verified?: boolean; remarks?: string } = {},
) {
  if (!isUuid(doctorId) || !isUuid(documentId)) throw notFound('Document not found.');
  const doc = await db.one(`SELECT * FROM doctor_documents WHERE id = $1 AND doctor_id = $2`, [documentId, doctorId]);
  if (!doc) throw notFound('Document not found.');
  const nextVerified = typeof input.verified === 'boolean' ? input.verified : !Boolean(doc.verified);
  const remarks =
    input.remarks !== undefined
      ? String(input.remarks).trim() || null
      : (doc.remarks ?? null);
  const verifier = nextVerified && isUuid(adminId) ? adminId : null;
  const updated = await db.one(
    `UPDATE doctor_documents
        SET verified = $2::boolean,
            status = $3,
            verified_at = CASE WHEN $2::boolean THEN NOW() ELSE NULL END,
            verified_by = $4::uuid,
            remarks = $5,
            updated_at = NOW()
      WHERE id = $1 AND doctor_id = $6
      RETURNING *`,
    [documentId, nextVerified, nextVerified ? 'Approved' : 'Submitted', verifier, remarks, doctorId],
  );
  if (!updated) throw notFound('Document not found.');
  await auditEvent(
    adminId,
    'ADMIN',
    nextVerified ? 'DOCTOR_DOCUMENT_VERIFIED' : 'DOCTOR_DOCUMENT_UNVERIFIED',
    'doctor_document',
    documentId,
    nextVerified ? 'Admin verified doctor document.' : 'Admin unverified doctor document.',
    {
      doctorId,
      verified: nextVerified,
      previousVerified: Boolean(doc.verified),
      remarks: remarks ?? undefined,
    },
  );
  return mapAdminDocument(updated!, true);
}

export async function adminUpdateDoctorNotes(adminId: string, doctorId: string, notes: string) {
  if (!isUuid(doctorId)) throw notFound('Doctor not found.');
  const trimmed = typeof notes === 'string' ? notes.trim() : '';
  if (!trimmed) throw badRequest('Note content is required and cannot be empty.');
  if (trimmed.length > 10000) throw badRequest('Note content must be 10000 characters or fewer.');
  const updatedBy = isUuid(adminId) ? adminId : null;
  const updated = await db.one(
    `UPDATE doctor_profiles
        SET admin_notes = $2,
            admin_notes_updated_by = $3,
            admin_notes_updated_at = NOW(),
            updated_at = NOW()
      WHERE id = $1
      RETURNING id, admin_notes, admin_notes_updated_by, admin_notes_updated_at`,
    [doctorId, trimmed, updatedBy],
  );
  if (!updated) throw notFound('Doctor not found.');
  await auditEvent(
    adminId,
    'ADMIN',
    'DOCTOR_ADMIN_NOTES_UPDATED',
    'doctor_profile',
    doctorId,
    'Admin updated doctor internal notes.',
    { updatedBy, noteLength: trimmed.length },
  );
  const updatedAt = isoString(updated!.admin_notes_updated_at);
  return {
    id: doctorId,
    notes: updated!.admin_notes ?? trimmed,
    updatedBy: updated!.admin_notes_updated_by ?? undefined,
    updatedAt,
    notesUpdatedBy: updated!.admin_notes_updated_by ?? undefined,
    notesUpdatedAt: updatedAt,
  };
}
