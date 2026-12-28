import { badRequest, conflict, db, forbidden, notFound } from '@nutrivedha/shared';
import {
  auditEvent,
  ensureNutritionist,
  isoString,
  mapNutritionistDocument,
  mapNutritionistProfile,
  mapVerificationStatus,
  normalizeNotificationPreferences,
  parseStringArray,
  resolveNutritionistRow,
  toNumber,
} from '../helpers.js';
import { removeStoredDocument, storePrivateDocument } from './document-storage.js';

export const NUTRITIONIST_REQUIRED_DOCUMENTS = [
  'Registration Certificate',
  'Qualification Degree',
  'Government ID Proof',
  'Professional Certification',
];

async function listDocs(nutritionistId: string) {
  return db.many(`SELECT * FROM nutritionist_documents WHERE nutritionist_id = $1 ORDER BY uploaded_at DESC`, [nutritionistId]);
}

export async function getProfile(userId: string, email?: string) {
  const row = await ensureNutritionist(userId, email);
  const docs = await listDocs(row.id);
  return mapNutritionistProfile(row, docs);
}

const FIELD_MAP: Record<string, string> = {
  fullName: 'full_name',
  email: 'email',
  mobile: 'mobile',
  specialization: 'specialization',
  qualifications: 'qualifications',
  registrationNumber: 'registration_number',
  experienceYears: 'experience_years',
  clinic: 'clinic',
  city: 'city',
  state: 'state',
  bio: 'bio',
  availability: 'availability',
};

function availabilityText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return JSON.stringify(value);
}

function buildProfileUpdate(
  patch: Record<string, any>,
  currentNotificationPreferences?: unknown,
): { sets: string[]; values: unknown[]; nextIndex: number } {
  const sets: string[] = [];
  const values: unknown[] = [];
  let index = 1;

  for (const [key, column] of Object.entries(FIELD_MAP)) {
    if (patch[key] === undefined) continue;
    if (key === 'availability') {
      if (typeof patch[key] === 'string' || patch[key] === null) {
        sets.push(`availability = to_jsonb($${index}::text)`);
        values.push(availabilityText(patch[key]));
      } else {
        sets.push(`availability = $${index}::jsonb`);
        values.push(JSON.stringify(patch[key]));
      }
    } else {
      sets.push(`${column} = $${index}`);
      values.push(patch[key]);
    }
    index += 1;
  }

  const avatar =
    patch.avatarUrl !== undefined
      ? patch.avatarUrl
      : patch.avatar !== undefined
        ? patch.avatar
        : patch.photoUrl;
  if (avatar !== undefined) {
    sets.push(`avatar_url = $${index}`);
    values.push(avatar || null);
    index += 1;
  }
  if (patch.certifications !== undefined) {
    sets.push(`certifications = $${index}`);
    values.push(parseStringArray(patch.certifications));
    index += 1;
  }
  if (patch.languages !== undefined) {
    sets.push(`languages = $${index}`);
    values.push(parseStringArray(patch.languages));
    index += 1;
  }
  if (patch.notificationPreferences !== undefined) {
    sets.push(`notification_preferences = $${index}::jsonb`);
    values.push(
      JSON.stringify(
        normalizeNotificationPreferences({
          ...normalizeNotificationPreferences(currentNotificationPreferences),
          ...patch.notificationPreferences,
        }),
      ),
    );
    index += 1;
  }

  return { sets, values, nextIndex: index };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

export async function updateProfile(userId: string, patch: Record<string, any>, email?: string) {
  const row = await ensureNutritionist(userId, email);
  if (patch.experienceYears !== undefined && Number(patch.experienceYears) < 0) {
    throw badRequest('experienceYears must be greater than or equal to 0.');
  }
  const { sets, values, nextIndex } = buildProfileUpdate(patch, row.notification_preferences);
  if (!sets.length) return getProfile(userId, email);
  sets.push('updated_at = NOW()');
  values.push(row.id);
  try {
    await db.query(`UPDATE nutritionist_profiles SET ${sets.join(', ')} WHERE id = $${nextIndex}`, values);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict('Registration number is already in use.');
    }
    throw error;
  }
  return getProfile(userId, email);
}

async function recordHistory(
  client: { query: (text: string, params?: unknown[]) => Promise<unknown> },
  nutritionistId: string,
  previousStatus: string | null,
  newStatus: string,
  reason: string | null,
) {
  await client.query(
    `INSERT INTO nutritionist_status_history (nutritionist_id, previous_status, new_status, changed_by_name, reason)
     VALUES ($1,$2,$3,$4,$5)`,
    [nutritionistId, previousStatus, newStatus, 'Nutritionist Portal', reason],
  );
}

export async function getVerification(userId: string, email?: string) {
  const row = await ensureNutritionist(userId, email);
  const docs = await listDocs(row.id);
  const status = mapVerificationStatus(row.verification_status);
  const mappedDocs = docs.map(mapNutritionistDocument);
  const missingDocuments = NUTRITIONIST_REQUIRED_DOCUMENTS.filter(
    (required) =>
      !mappedDocs.some((doc) => {
        const haystack = `${doc.name ?? ''} ${doc.type ?? ''} ${doc.label ?? ''}`.toLowerCase();
        const needle = required.toLowerCase();
        return haystack.includes(needle) || haystack.includes(needle.split(' ')[0]);
      }),
  );
  const progressByStatus: Record<string, number> = {
    NOT_SUBMITTED: 0,
    PENDING: 40,
    UNDER_REVIEW: 65,
    ADDITIONAL_DOCUMENTS: 50,
    REJECTED: 60,
    APPROVED: 100,
    SUSPENDED: 100,
  };
  return {
    status: mapVerificationStatus(status),
    remarks: row.verification_remarks ?? '',
    documents: mappedDocs,
    requiredDocuments: NUTRITIONIST_REQUIRED_DOCUMENTS,
    missingDocuments,
    progress: progressByStatus[status] ?? 0,
    submittedAt: isoString(row.submitted_at),
    reviewedAt: isoString(row.reviewed_at),
  };
}

function normalizeDocumentRecord(doc: unknown): Record<string, any> | null {
  if (typeof doc === 'string') {
    const value = doc.trim();
    if (!value) return null;
    return { name: value, label: value, type: 'Document', fileName: value, fileUrl: null };
  }
  if (!doc || typeof doc !== 'object') return null;
  const source = doc as Record<string, any>;
  const name = String(source.name ?? source.label ?? source.fileName ?? source.file_name ?? 'Document').trim() || 'Document';
  return {
    name,
    label: String(source.label ?? name).trim() || name,
    type: String(source.type ?? source.fileType ?? source.mimeType ?? 'Document').trim() || 'Document',
    fileName: String(source.fileName ?? source.file_name ?? name).trim() || name,
    fileUrl: source.fileUrl ?? source.file_url ?? null,
  };
}

async function insertDocument(
  client: { query: (text: string, params?: unknown[]) => Promise<any> },
  nutritionistId: string,
  doc: Record<string, any>,
  returning = false,
) {
  const result = await client.query(
    `INSERT INTO nutritionist_documents (nutritionist_id, label, name, type, file_name, file_url, status)
     VALUES ($1,$2,$3,$4,$5,$6,'Submitted')${returning ? ' RETURNING *' : ''}`,
    [nutritionistId, doc.label, doc.name, doc.type, doc.fileName, doc.fileUrl],
  );
  return returning ? result.rows[0] : undefined;
}

export async function submitVerification(userId: string, body: Record<string, any>, email?: string) {
  const row = await ensureNutritionist(userId, email);
  const docs: unknown[] = Array.isArray(body?.documents) ? body.documents : [];
  const profilePatch: Record<string, any> = {};
  for (const key of [
    'fullName',
    'mobile',
    'specialization',
    'qualifications',
    'certifications',
    'registrationNumber',
    'experienceYears',
    'clinic',
    'city',
    'state',
    'languages',
    'bio',
    'availability',
    'notificationPreferences',
    'avatar',
    'avatarUrl',
    'photoUrl',
  ]) {
    if (body?.[key] !== undefined) profilePatch[key] = body[key];
  }

  try {
    await db.transaction(async (client) => {
      const lockedResult = await client.query(`SELECT * FROM nutritionist_profiles WHERE id = $1 FOR UPDATE`, [row.id]);
      const lockedRow = lockedResult.rows[0];
      if (!lockedRow) throw conflict('Nutritionist profile not found.');
      const current = String(lockedRow.verification_status ?? 'NOT_SUBMITTED').toUpperCase();
      if (current === 'APPROVED') throw conflict('Verification is already approved.');
      if (current === 'PENDING' || current === 'UNDER_REVIEW') throw conflict('Verification is already under review.');
      if (current === 'SUSPENDED' || current === 'INACTIVE') throw forbidden('Suspended profiles cannot resubmit verification.');

      const { sets, values, nextIndex } = buildProfileUpdate(
        profilePatch,
        lockedRow.notification_preferences,
      );
      if (sets.length) {
        values.push(row.id);
        await client.query(`UPDATE nutritionist_profiles SET ${sets.join(', ')} WHERE id = $${nextIndex}`, values);
      }

      const note = typeof body?.note === 'string' ? body.note.trim() : '';
      const resubmission = current === 'ADDITIONAL_DOCUMENTS' || current === 'REJECTED';
      const existingRemarks = String(lockedRow.verification_remarks ?? '').trim();
      const remarks = resubmission && note
        ? [existingRemarks, note].filter(Boolean).join('\n')
        : lockedRow.verification_remarks ?? null;
      await client.query(
        `UPDATE nutritionist_profiles
            SET verification_status = 'PENDING', submitted_at = NOW(), reviewed_at = NULL,
                reviewed_by = NULL, approved_at = NULL, verification_remarks = $2, updated_at = NOW()
          WHERE id = $1`,
        [row.id, remarks],
      );
      await recordHistory(
        client,
        row.id,
        current,
        'PENDING',
        note || (resubmission ? 'Verification resubmitted.' : 'Verified profile submitted.'),
      );

      for (const rawDoc of docs) {
        const doc = normalizeDocumentRecord(rawDoc);
        if (doc) await insertDocument(client, row.id, doc);
      }
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict('Registration number is already in use.');
    }
    throw error;
  }

  await auditEvent(userId, 'NUTRITIONIST', 'NUTRITIONIST_VERIFICATION_SUBMITTED', 'nutritionist_profile', row.id, 'Nutritionist submitted verification.');
  return getVerification(userId, email);
}

export async function addDocument(userId: string, doc: Record<string, any>, email?: string) {
  const row = await ensureNutritionist(userId, email);
  const stored = doc.file
    ? await storePrivateDocument(doc.file as Parameters<typeof storePrivateDocument>[0])
    : null;
  const explicitName = String(doc.name ?? doc.label ?? '').trim();
  const providedFileName = String(doc.fileName ?? doc.file_name ?? '').trim();
  const fileUrl = stored ? stored.reference : doc.fileUrl ?? doc.file_url ?? null;
  if (!stored && !fileUrl && !providedFileName && !explicitName) {
    throw badRequest('A document file, file URL, or document name is required.');
  }
  const name = String(explicitName || stored?.fileName || providedFileName || 'Document').trim();

  let saved: Record<string, any>;
  try {
    saved = await db.transaction(async (client) => {
      const inserted = await insertDocument(
        client,
        row.id,
        {
          label: String(doc.label ?? name).trim() || name,
          name,
          type: String(doc.type ?? 'Document').trim() || 'Document',
          fileName: String(doc.fileName ?? stored?.fileName ?? name).trim() || name,
          fileUrl,
        },
        true,
      );
      const current = String(row.verification_status ?? 'NOT_SUBMITTED').toUpperCase();
      if (['NOT_SUBMITTED', 'ADDITIONAL_DOCUMENTS', 'REJECTED'].includes(current)) {
        await client.query(
          `UPDATE nutritionist_profiles
              SET verification_status = 'PENDING', submitted_at = NOW(), reviewed_at = NULL,
                  reviewed_by = NULL, approved_at = NULL, updated_at = NOW()
            WHERE id = $1`,
          [row.id],
        );
        await recordHistory(client, row.id, current, 'PENDING', `Document uploaded: ${name}`);
      }
      return inserted;
    });
  } catch (error) {
    if (stored) await removeStoredDocument(stored.storedName);
    throw error;
  }
  await auditEvent(userId, 'NUTRITIONIST', 'NUTRITIONIST_DOCUMENT_UPLOADED', 'nutritionist_document', saved.id, 'Nutritionist uploaded verification document.');
  return mapNutritionistDocument(saved);
}

const NOTIFICATION_PREFERENCE_KEYS = [
  'newAssignments',
  'consultations',
  'planReviews',
  'progressUpdates',
  'announcements',
] as const;

type SettingsNotificationPreferences = Record<(typeof NOTIFICATION_PREFERENCE_KEYS)[number], boolean>;

function serializeAvailability(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return JSON.stringify(value);
}

function validateAvailabilityText(value: string): void {
  const clockTokens = value.match(/\b\d{1,2}:\d{2}\b/g) ?? [];
  for (const token of clockTokens) {
    const [hours, minutes] = token.split(':').map(Number);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) {
      throw badRequest('availability contains an invalid time.');
    }
  }
}

function parseSettingsInput(body: unknown): {
  notificationPreferences?: Partial<SettingsNotificationPreferences>;
  availability?: string;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('Settings payload must be an object.');
  }
  const source = body as Record<string, unknown>;
  const parsed: {
    notificationPreferences?: Partial<SettingsNotificationPreferences>;
    availability?: string;
  } = {};

  if (source.notificationPreferences !== undefined) {
    const rawPreferences = source.notificationPreferences;
    if (!rawPreferences || typeof rawPreferences !== 'object' || Array.isArray(rawPreferences)) {
      throw badRequest('notificationPreferences must be an object.');
    }
    const prefs: Partial<SettingsNotificationPreferences> = {};
    for (const key of NOTIFICATION_PREFERENCE_KEYS) {
      const value = (rawPreferences as Record<string, unknown>)[key];
      if (value === undefined) continue;
      if (typeof value !== 'boolean') {
        throw badRequest(`notificationPreferences.${key} must be a boolean.`);
      }
      prefs[key] = value;
    }
    parsed.notificationPreferences = prefs;
  }

  if (source.availability !== undefined) {
    if (typeof source.availability !== 'string') {
      throw badRequest('availability must be a string.');
    }
    const availability = source.availability.trim();
    if (availability.length > 2000) throw badRequest('availability is too long.');
    validateAvailabilityText(availability);
    parsed.availability = availability;
  }

  return parsed;
}

export async function getSettings(userId: string, email?: string) {
  const row = await ensureNutritionist(userId, email);
  return {
    notificationPreferences: normalizeNotificationPreferences(row.notification_preferences),
    availability: serializeAvailability(row.availability),
  };
}

export async function updateSettings(userId: string, body: Record<string, any>, email?: string) {
  const row = await ensureNutritionist(userId, email);
  const input = parseSettingsInput(body);
  const result = await db.transaction(async (client) => {
    const lockedResult = await client.query(`SELECT * FROM nutritionist_profiles WHERE id = $1 FOR UPDATE`, [row.id]);
    const lockedRow = lockedResult.rows[0];
    if (!lockedRow) throw notFound('Nutritionist profile not found.');

    const current = normalizeNotificationPreferences(lockedRow.notification_preferences);
    const merged: SettingsNotificationPreferences = { ...current };
    if (input.notificationPreferences) {
      for (const key of NOTIFICATION_PREFERENCE_KEYS) {
        const value = input.notificationPreferences[key];
        if (value !== undefined) merged[key] = value;
      }
    }
    const availability =
      input.availability !== undefined ? input.availability : serializeAvailability(lockedRow.availability);

    await client.query(
      `UPDATE nutritionist_profiles SET notification_preferences = $2::jsonb, availability = to_jsonb($3::text), updated_at = NOW() WHERE id = $1`,
      [row.id, JSON.stringify(merged), availability],
    );
    return { notificationPreferences: merged, availability };
  });
  await auditEvent(userId, 'NUTRITIONIST', 'NUTRITIONIST_SETTINGS_UPDATED', 'nutritionist_profile', row.id, 'Nutritionist updated settings.');
  return result;
}

export { toNumber };
