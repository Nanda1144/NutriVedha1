import { badRequest, conflict, db, forbidden } from '@nutrivedha/shared';
import {
  assertUuid,
  auditEvent,
  ensureNutritionist,
  isoString,
  mapNutritionistDocument,
  mapNutritionistProfile,
  normalizeNotificationPreferences,
  parseStringArray,
  resolveNutritionistRow,
  toNumber,
} from '../helpers.js';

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

export async function updateProfile(userId: string, patch: Record<string, any>, email?: string) {
  const row = await ensureNutritionist(userId, email);
  if (patch.experienceYears !== undefined && Number(patch.experienceYears) < 0) {
    throw badRequest('experienceYears must be greater than or equal to 0.');
  }
  const sets: string[] = [];
  const values: unknown[] = [];
  let index = 1;
  for (const [key, column] of Object.entries(FIELD_MAP)) {
    if (patch[key] === undefined) continue;
    sets.push(`${column} = $${index}`);
    values.push(patch[key]);
    index += 1;
  }
  const avatar = patch.avatar !== undefined ? patch.avatar : patch.photoUrl;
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
    values.push(JSON.stringify(normalizeNotificationPreferences(patch.notificationPreferences)));
    index += 1;
  }
  if (!sets.length) return getProfile(userId, email);
  sets.push('updated_at = NOW()');
  values.push(row.id);
  try {
    await db.query(`UPDATE nutritionist_profiles SET ${sets.join(', ')} WHERE id = $${index}`, values);
  } catch (error) {
    if (typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505') {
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
  const status = String(row.verification_status ?? 'NOT_SUBMITTED').toUpperCase();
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
    status: status === 'INACTIVE' ? 'SUSPENDED' : status,
    remarks: row.verification_remarks ?? '',
    documents: mappedDocs,
    requiredDocuments: NUTRITIONIST_REQUIRED_DOCUMENTS,
    missingDocuments,
    progress: progressByStatus[status] ?? 0,
    submittedAt: isoString(row.submitted_at),
    reviewedAt: isoString(row.reviewed_at),
  };
}

export async function submitVerification(userId: string, body: Record<string, any>, email?: string) {
  const row = await ensureNutritionist(userId, email);
  const current = String(row.verification_status ?? 'NOT_SUBMITTED').toUpperCase();
  if (current === 'APPROVED') throw conflict('Verification is already approved.');
  if (current === 'PENDING' || current === 'UNDER_REVIEW') throw conflict('Verification is already under review.');
  if (current === 'SUSPENDED' || current === 'INACTIVE') throw forbidden('Suspended profiles cannot resubmit verification.');
  const docs: any[] = Array.isArray(body?.documents) ? body.documents : [];
  const profilePatch: Record<string, any> = {};
  for (const key of ['fullName', 'mobile', 'specialization', 'qualifications', 'certifications', 'registrationNumber', 'experienceYears', 'clinic', 'city', 'state', 'languages', 'bio', 'availability']) {
    if (body?.[key] !== undefined) profilePatch[key] = body[key];
  }
  await db.transaction(async (client) => {
    if (Object.keys(profilePatch).length) {
      const sets: string[] = [];
      const values: unknown[] = [];
      let index = 1;
      for (const [key, column] of Object.entries(FIELD_MAP)) {
        if (profilePatch[key] === undefined) continue;
        sets.push(`${column} = $${index}`);
        values.push(profilePatch[key]);
        index += 1;
      }
      if (profilePatch.certifications !== undefined) {
        sets.push(`certifications = $${index}`);
        values.push(parseStringArray(profilePatch.certifications));
        index += 1;
      }
      if (profilePatch.languages !== undefined) {
        sets.push(`languages = $${index}`);
        values.push(parseStringArray(profilePatch.languages));
        index += 1;
      }
      if (sets.length) {
        values.push(row.id);
        await client.query(`UPDATE nutritionist_profiles SET ${sets.join(', ')} WHERE id = $${index}`, values);
      }
    }
    await client.query(
      `UPDATE nutritionist_profiles SET verification_status = 'PENDING', submitted_at = NOW(), reviewed_at = NULL, updated_at = NOW() WHERE id = $1`,
      [row.id],
    );
    await recordHistory(client, row.id, current, 'PENDING', typeof body?.note === 'string' ? body.note : 'Verified profile submitted.');
    for (const doc of docs) {
      if (typeof doc === 'string') {
        await client.query(
          `INSERT INTO nutritionist_documents (nutritionist_id, label, name, type, file_name, status) VALUES ($1,$2,$2,'Document',$2,'Submitted')`,
          [row.id, doc],
        );
      } else if (doc && typeof doc === 'object') {
        const name = String(doc.name ?? doc.label ?? 'Document');
        await client.query(
          `INSERT INTO nutritionist_documents (nutritionist_id, label, name, type, file_name, file_url, status)
           VALUES ($1,$2,$3,$4,$5,$6,'Submitted')`,
          [
            row.id,
            String(doc.label ?? name),
            name,
            String(doc.type ?? 'Document'),
            String(doc.fileName ?? doc.file_name ?? name),
            doc.fileUrl ?? doc.file_url ?? null,
          ],
        );
      }
    }
  });
  await auditEvent(userId, 'NUTRITIONIST', 'NUTRITIONIST_VERIFICATION_SUBMITTED', 'nutritionist_profile', row.id, 'Nutritionist submitted verification.');
  return getVerification(userId, email);
}

export async function addDocument(userId: string, doc: Record<string, any>, email?: string) {
  const row = await ensureNutritionist(userId, email);
  const name = String(doc.name ?? doc.label ?? doc.fileName ?? 'Document').trim();
  if (!name) throw badRequest('Document name is required.');
  const saved = await db.transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO nutritionist_documents (nutritionist_id, label, name, type, file_name, file_url, status)
       VALUES ($1,$2,$3,$4,$5,$6,'Submitted') RETURNING *`,
      [
        row.id,
        String(doc.label ?? name),
        name,
        String(doc.type ?? 'Document'),
        String(doc.fileName ?? doc.file_name ?? name),
        doc.fileUrl ?? doc.file_url ?? null,
      ],
    );
    const current = String(row.verification_status ?? 'NOT_SUBMITTED').toUpperCase();
    if (['NOT_SUBMITTED', 'ADDITIONAL_DOCUMENTS', 'REJECTED'].includes(current)) {
      await client.query(
        `UPDATE nutritionist_profiles SET verification_status = 'PENDING', submitted_at = NOW(), reviewed_at = NULL, updated_at = NOW() WHERE id = $1`,
        [row.id],
      );
      await recordHistory(client, row.id, current, 'PENDING', `Document uploaded: ${name}`);
    }
    return inserted.rows[0];
  });
  await auditEvent(userId, 'NUTRITIONIST', 'NUTRITIONIST_DOCUMENT_UPLOADED', 'nutritionist_document', saved.id, 'Nutritionist uploaded verification document.');
  return mapNutritionistDocument(saved);
}

export async function getSettings(userId: string, email?: string) {
  const row = await ensureNutritionist(userId, email);
  return {
    notificationPreferences: normalizeNotificationPreferences(row.notification_preferences),
    availability: row.availability ?? '',
  };
}

export async function updateSettings(userId: string, body: Record<string, any>, email?: string) {
  const row = await ensureNutritionist(userId, email);
  const current = normalizeNotificationPreferences(row.notification_preferences);
  const incoming = body?.notificationPreferences && typeof body.notificationPreferences === 'object' ? body.notificationPreferences : {};
  const merged = {
    newAssignments: incoming.newAssignments !== undefined ? Boolean(incoming.newAssignments) : current.newAssignments,
    consultations: incoming.consultations !== undefined ? Boolean(incoming.consultations) : current.consultations,
    planReviews: incoming.planReviews !== undefined ? Boolean(incoming.planReviews) : current.planReviews,
    progressUpdates: incoming.progressUpdates !== undefined ? Boolean(incoming.progressUpdates) : current.progressUpdates,
    announcements: incoming.announcements !== undefined ? Boolean(incoming.announcements) : current.announcements,
  };
  const availability = body?.availability !== undefined ? String(body.availability) : row.availability ?? '';
  if (availability.length > 2000) throw badRequest('availability is too long.');
  await db.query(
    `UPDATE nutritionist_profiles SET notification_preferences = $2::jsonb, availability = $3, updated_at = NOW() WHERE id = $1`,
    [row.id, JSON.stringify(merged), availability],
  );
  await auditEvent(userId, 'NUTRITIONIST', 'NUTRITIONIST_SETTINGS_UPDATED', 'nutritionist_profile', row.id, 'Nutritionist updated settings.');
  return { notificationPreferences: merged, availability };
}

const NOTIFICATION_TYPES = new Set(['Assignment', 'Consultation', 'Plan Review', 'Progress', 'Announcement', 'Verification']);
let modernNotificationSchema: boolean | null = null;

async function hasModernNotificationSchema(): Promise<boolean> {
  if (modernNotificationSchema !== null) return modernNotificationSchema;
  const row = await db.one(
    `SELECT 1 AS present FROM information_schema.columns WHERE table_name = 'notifications' AND column_name = 'recipient_type' LIMIT 1`,
  );
  modernNotificationSchema = Boolean(row);
  return modernNotificationSchema;
}

function mapNotificationType(row: Record<string, any>): string {
  const raw = String(row.type ?? row.category ?? '').toLowerCase();
  if (raw.includes('assign')) return 'Assignment';
  if (raw.includes('consult')) return 'Consultation';
  if (raw.includes('plan') || raw.includes('review') || raw.includes('diet') || raw.includes('recipe')) return 'Plan Review';
  if (raw.includes('progress') || raw.includes('risk') || raw.includes('alert')) return 'Progress';
  if (raw.includes('verif') || raw.includes('document')) return 'Verification';
  if (raw.includes('announce')) return 'Announcement';
  return 'Announcement';
}

export async function listNotifications(userId: string, email?: string) {
  const row = await resolveNutritionistRow(userId, email);
  const recipientId = row.user_id ? String(row.user_id) : String(row.id);
  try {
    if (await hasModernNotificationSchema()) {
      const rows = await db.many(
        `SELECT * FROM notifications WHERE recipient_type = 'NUTRITIONIST' AND recipient_id::text = $1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100`,
        [recipientId],
      );
      return rows.map((item) => ({
        id: item.id,
        type: mapNotificationType(item),
        title: item.title,
        message: item.message,
        createdAt: isoString(item.created_at),
        read: Boolean(item.is_read),
      }));
    }
    const rows = await db.many(`SELECT * FROM notifications WHERE user_id::text = $1 ORDER BY created_at DESC LIMIT 100`, [recipientId]);
    return rows.map((item) => ({
      id: item.id,
      type: mapNotificationType(item),
      title: item.title,
      message: item.message,
      createdAt: isoString(item.created_at),
      read: Boolean(item.is_read),
    }));
  } catch {
    return [];
  }
}

export async function markNotificationRead(userId: string, id: string, email?: string) {
  const row = await resolveNutritionistRow(userId, email);
  assertUuid(id, 'notification id');
  const recipientId = row.user_id ? String(row.user_id) : String(row.id);
  try {
    if (await hasModernNotificationSchema()) {
      await db.query(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE id = $1 AND recipient_type = 'NUTRITIONIST' AND recipient_id::text = $2`,
        [id, recipientId],
      );
    } else {
      await db.query(`UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id::text = $2`, [id, recipientId]);
    }
  } catch {
    // notification schema may not exist yet
  }
}

export async function markAllNotificationsRead(userId: string, email?: string) {
  const row = await resolveNutritionistRow(userId, email);
  const recipientId = row.user_id ? String(row.user_id) : String(row.id);
  try {
    if (await hasModernNotificationSchema()) {
      await db.query(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE recipient_type = 'NUTRITIONIST' AND recipient_id::text = $1 AND is_read = FALSE`,
        [recipientId],
      );
    } else {
      await db.query(`UPDATE notifications SET is_read = TRUE WHERE user_id::text = $1 AND is_read = FALSE`, [recipientId]);
    }
  } catch {
    // notification schema may not exist yet
  }
}

export { toNumber };
