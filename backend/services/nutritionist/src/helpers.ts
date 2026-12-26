import { badRequest, forbidden, db, notFound } from '@nutrivedha/shared';
import type { NotificationRecipientType } from '@nutrivedha/shared';
import { audit, notify } from '@nutrivedha/shared';

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function assertUuid(value: unknown, label = 'id'): string {
  if (!isUuid(value)) throw badRequest(`Invalid ${label}.`);
  return value;
}

export function toNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function dateOnly(value: unknown): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const str = String(value);
  return /^\d{4}-\d{2}-\d{2}/.test(str) ? str.slice(0, 10) : str;
}

export function isoString(value: unknown): string | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function parseStringArray(value: unknown, fallback: string[] = []): string[] {
  if (Array.isArray(value)) return value.map(String).map((s) => s.trim()).filter(Boolean);
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return fallback;
}

const DEFAULT_NOTIFICATION_PREFS = {
  newAssignments: true,
  consultations: true,
  planReviews: true,
  progressUpdates: true,
  announcements: true,
};

export function normalizeNotificationPreferences(value: unknown): typeof DEFAULT_NOTIFICATION_PREFS {
  if (!value || typeof value !== 'object') return { ...DEFAULT_NOTIFICATION_PREFS };
  const source = value as Record<string, unknown>;
  return {
    newAssignments: source.newAssignments !== undefined ? Boolean(source.newAssignments) : true,
    consultations: source.consultations !== undefined ? Boolean(source.consultations) : true,
    planReviews: source.planReviews !== undefined ? Boolean(source.planReviews) : true,
    progressUpdates: source.progressUpdates !== undefined ? Boolean(source.progressUpdates) : true,
    announcements: source.announcements !== undefined ? Boolean(source.announcements) : true,
  };
}

export function mapVerificationStatus(status: unknown): string {
  const raw = String(status ?? 'NOT_SUBMITTED').toUpperCase();
  if (raw === 'INACTIVE') return 'SUSPENDED';
  return raw;
}

export function adminVerificationStatus(status: unknown): 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'INACTIVE' {
  const raw = String(status ?? '').toUpperCase();
  if (raw === 'APPROVED') return 'APPROVED';
  if (raw === 'REJECTED') return 'REJECTED';
  if (raw === 'SUSPENDED') return 'SUSPENDED';
  if (raw === 'INACTIVE') return 'INACTIVE';
  return 'PENDING';
}

export function mapNutritionistDocument(row: Record<string, any>) {
  return {
    id: row.id,
    name: row.name || row.label || row.file_name || 'Document',
    label: row.label,
    type: row.type || row.file_type || 'Document',
    fileName: row.file_name ?? undefined,
    fileUrl: row.file_url ?? undefined,
    uploadedAt: isoString(row.uploaded_at),
    status: row.status,
    verified: Boolean(row.verified),
    verifiedAt: isoString(row.verified_at),
    remarks: row.remarks ?? undefined,
  };
}

export function mapNutritionistProfile(row: Record<string, any>, documents: Record<string, any>[] = []) {
  const prefs = normalizeNotificationPreferences(row.notification_preferences);
  return {
    id: row.id,
    userId: row.user_id ?? undefined,
    fullName: row.full_name ?? '',
    email: row.email ?? '',
    mobile: row.mobile ?? '',
    avatar: row.avatar_url ?? '',
    photoUrl: row.avatar_url ?? undefined,
    specialization: row.specialization ?? '',
    qualifications: row.qualifications ?? '',
    certifications: Array.isArray(row.certifications) ? row.certifications.join(', ') : (row.certifications ?? ''),
    registrationNumber: row.registration_number ?? '',
    experienceYears: Number(row.experience_years ?? 0),
    clinic: row.clinic ?? '',
    city: row.city ?? '',
    state: row.state ?? '',
    languages: Array.isArray(row.languages) ? row.languages : [],
    bio: row.bio ?? '',
    verificationStatus: mapVerificationStatus(row.verification_status),
    verificationRemarks: row.verification_remarks ?? '',
    documents: documents.map(mapNutritionistDocument),
    availability: typeof row.availability === 'string' ? row.availability : row.availability ? JSON.stringify(row.availability) : '',
    notificationPreferences: prefs,
  };
}

export async function ensureNutritionist(userId: string, email?: string): Promise<Record<string, any>> {
  const existing = await db.one(
    `SELECT * FROM nutritionist_profiles WHERE user_id::text = $1 LIMIT 1`,
    [userId],
  );
  if (existing) return existing;
  if (!isUuid(userId)) throw notFound('Nutritionist profile not found.');
  const user = await db.one(`SELECT id, full_name, email FROM users WHERE id = $1`, [userId]);
  if (!user) throw notFound('Nutritionist profile not found.');
  const registration = `NUT-${userId.replace(/-/g, '').slice(0, 10).toUpperCase()}`;
  const inserted = await db.one(
    `INSERT INTO nutritionist_profiles (user_id, full_name, email, registration_number, verification_status)
     VALUES ($1,$2,$3,$4,'NOT_SUBMITTED')
     ON CONFLICT (registration_number) DO UPDATE SET updated_at = NOW()
     RETURNING *`,
    [userId, user.full_name ?? 'Nutritionist', email ?? user.email ?? null, registration],
  );
  if (!inserted) throw notFound('Nutritionist profile not found.');
  return inserted;
}

export async function resolveNutritionistRow(userId: string, email?: string): Promise<Record<string, any>> {
  return ensureNutritionist(userId, email);
}

export async function sendNotification(
  recipientType: NotificationRecipientType,
  recipientId: string | null | undefined,
  payload: { type: string; title: string; message: string; category?: string; link?: string; priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL'; metadata?: Record<string, unknown> },
): Promise<void> {
  if (!recipientId) return;
  try {
    await notify({ recipientType, recipientId, ...payload });
  } catch {
    // Best-effort notification emission.
  }
}

export async function auditEvent(
  actorId: string,
  actorRole: string,
  action: string,
  targetType: string,
  targetId: string,
  description: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  try {
    await audit({ actorId, actorRole, action, targetType, targetId, description, metadata });
  } catch {
    // Best-effort audit emission.
  }
}

export interface PatientAssignmentRow {
  id: string;
  nutritionist_id: string;
  patient_user_id: string;
  reference_id: string;
  assigned_date: string;
  access_level: string;
  authorized_fields: string[];
  plan_status: string;
  progress_status: string;
  primary_goal: string;
  restrictions: string[];
  next_consultation_at: string | null;
  notes: string | null;
}

export async function getAssignedPatient(
  nutritionistId: string,
  patientIdOrRowId: string,
  field?: string,
): Promise<PatientAssignmentRow> {
  if (!isUuid(patientIdOrRowId)) throw notFound('Patient not found.');
  const row = await db.one<PatientAssignmentRow>(
    `SELECT * FROM nutritionist_patients
      WHERE nutritionist_id = $1 AND (patient_user_id = $2 OR id = $2) LIMIT 1`,
    [nutritionistId, patientIdOrRowId],
  );
  if (!row) throw notFound('Patient not found or not assigned to you.');
  if (row.access_level === 'Consent pending') {
    throw forbidden('Patient consent is pending for this record.');
  }
  if (field && row.access_level === 'Limited access') {
    const requestedField = normalizeAuthorizedField(field);
    const allowedFields = (Array.isArray(row.authorized_fields) ? row.authorized_fields : []).map(normalizeAuthorizedField);
    if (!allowedFields.includes(requestedField)) {
      throw forbidden(`Access to ${field} is not authorized for this patient.`);
    }
  }
  return row;
}

export function normalizeAuthorizedField(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

export function isFieldAuthorizedForRow(row: Record<string, any> | null | undefined, field: string): boolean {
  const accessLevel = String(row?.access_level ?? 'Full access');
  if (accessLevel === 'Consent pending') return false;
  if (accessLevel === 'Limited access') {
    const fields = Array.isArray(row?.authorized_fields) ? row!.authorized_fields : [];
    return fields.map(normalizeAuthorizedField).includes(normalizeAuthorizedField(field));
  }
  return true;
}

export async function notifyNutritionistSelf(
  nutritionist: Record<string, any>,
  payload: { type: string; title: string; message: string; category?: string; link?: string },
) {
  const recipientId = nutritionist.user_id ? String(nutritionist.user_id) : String(nutritionist.id);
  await sendNotification('NUTRITIONIST', recipientId, payload);
}

export function getNutritionistRecipientId(nutritionist: Record<string, any>): string {
  return nutritionist.user_id ? String(nutritionist.user_id) : String(nutritionist.id);
}
