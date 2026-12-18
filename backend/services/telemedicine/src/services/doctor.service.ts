import { badRequest, conflict, db, forbidden, notFound } from '@nutrivedha/shared';
import {
  DOCTOR_REQUIRED_DOCUMENTS,
  assertUuid,
  auditEvent,
  canonicalMode,
  dateOnly,
  generateSlots,
  isUuid,
  isoString,
  mapAvailability,
  mapDoctorProfile,
  mapDoctorVerificationStatus,
  normalizeDay,
  normalizeTime,
  resolveDoctorForUser,
  sendNotification,
  throwDbConflict,
  toNumber,
} from '../helpers.js';

export async function getProfile(userId: string) {
  const row = await resolveDoctorForUser(userId);
  return mapDoctorProfile(row);
}

const PROFILE_FIELD_MAP: Record<string, string> = {
  fullName: 'full_name',
  email: 'email',
  mobile: 'mobile',
  avatarUrl: 'avatar_url',
  specialization: 'specialization',
  qualifications: 'qualifications',
  registrationNumber: 'registration_number',
  experienceYears: 'experience_years',
  hospital: 'hospital',
  clinicAddress: 'clinic_address',
  city: 'city',
  state: 'state',
  bio: 'bio',
  consultationFee: 'consultation_fee',
  workingHours: 'working_hours',
  council: 'council',
  yearOfRegistration: 'year_of_registration',
};

async function updateProfileFields(userId: string, patch: Record<string, unknown>) {
  const row = await resolveDoctorForUser(userId);
  const sets: string[] = [];
  const values: unknown[] = [];
  let index = 1;
  for (const [key, column] of Object.entries(PROFILE_FIELD_MAP)) {
    if (patch[key] === undefined) continue;
    sets.push(`${column} = $${index}`);
    values.push(patch[key]);
    index += 1;
  }
  if (patch.languages !== undefined) {
    sets.push(`languages = $${index}`);
    values.push(patch.languages);
    index += 1;
  }
  if (patch.consultationModes !== undefined) {
    sets.push(`consultation_modes = $${index}`);
    values.push((patch.consultationModes as unknown[]).map(canonicalMode));
    index += 1;
  }
  if (!sets.length) return row;
  sets.push(`updated_at = NOW()`);
  values.push(row.id);
  const updated = await db.query(`UPDATE doctor_profiles SET ${sets.join(', ')} WHERE id = $${index} RETURNING *`, values);
  return updated.rows[0];
}

export async function updateProfile(userId: string, patch: Record<string, unknown>) {
  if (patch.experienceYears !== undefined && Number(patch.experienceYears) < 0) {
    throw badRequest('experienceYears must be greater than or equal to 0.');
  }
  if (patch.consultationFee !== undefined && Number(patch.consultationFee) < 0) {
    throw badRequest('consultationFee must be greater than or equal to 0.');
  }
  try {
    const row = await updateProfileFields(userId, patch);
    return mapDoctorProfile(row);
  } catch (error) {
    throwDbConflict(error, 'Registration number is already in use.');
  }
}

function mapDocument(row: Record<string, any>) {
  return {
    id: row.id,
    label: row.label,
    name: row.label,
    fileName: row.file_name,
    fileUrl: row.file_url ?? undefined,
    type: row.file_type ?? undefined,
    sizeBytes: row.file_size_bytes ? Number(row.file_size_bytes) : undefined,
    uploadedAt: isoString(row.uploaded_at),
    status: row.status,
    verified: Boolean(row.verified),
    verifiedAt: isoString(row.verified_at),
    remarks: row.remarks ?? undefined,
  };
}

async function buildVerification(row: Record<string, any>) {
  const docs = await db.many(`SELECT * FROM doctor_documents WHERE doctor_id = $1 ORDER BY uploaded_at DESC`, [row.id]);
  const missingDocuments = DOCTOR_REQUIRED_DOCUMENTS.filter(
    (required) =>
      !docs.some((doc) => {
        const haystack = `${doc.label ?? ''} ${doc.file_name ?? ''}`.toLowerCase();
        const needle = required.toLowerCase();
        const short = needle.split('(')[0].trim();
        return haystack.includes(needle) || haystack.includes(short);
      }),
  );
  const status = mapDoctorVerificationStatus(row.verification_status);
  const progressByStatus: Record<string, number> = {
    NOT_SUBMITTED: 0,
    PENDING: 40,
    UNDER_REVIEW: 65,
    ADDITIONAL_DOCUMENTS_REQUIRED: 50,
    REJECTED: 60,
    APPROVED: 100,
    SUSPENDED: 100,
  };
  return {
    status,
    submittedAt: isoString(row.submitted_at),
    reviewedAt: isoString(row.reviewed_at),
    adminRemarks: row.verification_remarks ?? undefined,
    requiredDocuments: DOCTOR_REQUIRED_DOCUMENTS,
    missingDocuments,
    progress: progressByStatus[status] ?? 0,
    documents: docs.map(mapDocument),
  };
}

export async function getVerification(userId: string) {
  const row = await resolveDoctorForUser(userId);
  return buildVerification(row);
}

async function recordStatusChange(
  client: { query: (text: string, params?: unknown[]) => Promise<unknown> },
  doctorId: string,
  previousStatus: string | null,
  newStatus: string,
  reason: string | null,
  changedByName = 'Doctor Portal',
) {
  await client.query(
    `INSERT INTO doctor_status_history (doctor_id, previous_status, new_status, changed_by_name, reason) VALUES ($1,$2,$3,$4,$5)`,
    [doctorId, previousStatus, newStatus, changedByName, reason],
  );
}

export async function registerDoctor(userId: string, authEmail: string | undefined, body: Record<string, any>) {
  const languages: string[] = Array.isArray(body.languages)
    ? body.languages.map(String).filter(Boolean)
    : String(body.languages ?? '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
  const modes = (Array.isArray(body.consultationModes) && body.consultationModes.length ? body.consultationModes : ['Video']).map(canonicalMode);
  const docs: any[] = Array.isArray(body.documents) ? body.documents : [];
  try {
    return await db.transaction(async (client) => {
      const existingByUser = await client.query(
        `SELECT * FROM doctor_profiles WHERE user_id::text = $1 OR id::text = $1 ORDER BY (user_id::text = $1) DESC LIMIT 1`,
        [userId],
      );
      const existingByReg = await client.query(`SELECT * FROM doctor_profiles WHERE registration_number = $1`, [
        body.registrationNumber,
      ]);
      let row: Record<string, any>;
      let previousStatus: string | null = null;
      if (existingByUser.rows[0]) {
        row = existingByUser.rows[0];
        previousStatus = row.verification_status;
        const updated = await client.query(
          `UPDATE doctor_profiles SET
             full_name = $2, email = COALESCE($3, email), mobile = COALESCE($4, mobile),
             specialization = $5, qualifications = $6, registration_number = $7, experience_years = $8,
             hospital = $9, clinic_address = $10, city = $11, state = $12, languages = $13, bio = $14,
             consultation_fee = $15, consultation_modes = $16, working_hours = $17, council = $18,
             year_of_registration = $19, verification_status = 'PENDING', verification_remarks = NULL,
             submitted_at = NOW(), reviewed_at = NULL, approved_at = NULL, updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [
            row.id,
            body.fullName,
            authEmail ?? body.email,
            body.mobile ?? null,
            body.specialization,
            body.qualifications ?? '',
            body.registrationNumber,
            body.experienceYears ?? 0,
            body.hospital ?? '',
            body.clinicAddress ?? '',
            body.city ?? '',
            body.state ?? '',
            languages,
            body.bio ?? '',
            body.consultationFee ?? 0,
            modes,
            body.workingHours ?? '',
            body.council ?? '',
            body.yearOfRegistration ?? '',
          ],
        );
        row = updated.rows[0];
      } else {
        if (existingByReg.rows[0]) throw conflict('Registration number is already registered.');
        const inserted = await client.query(
          `INSERT INTO doctor_profiles
            (user_id, full_name, email, mobile, specialization, qualifications, registration_number, experience_years,
             hospital, clinic_address, city, state, languages, bio, consultation_fee, consultation_modes, working_hours,
             council, year_of_registration, verification_status, submitted_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'PENDING',NOW()) RETURNING *`,
          [
            isUuid(userId) ? userId : null,
            body.fullName,
            authEmail ?? body.email ?? null,
            body.mobile ?? null,
            body.specialization,
            body.qualifications ?? '',
            body.registrationNumber,
            body.experienceYears ?? 0,
            body.hospital ?? '',
            body.clinicAddress ?? '',
            body.city ?? '',
            body.state ?? '',
            languages,
            body.bio ?? '',
            body.consultationFee ?? 0,
            modes,
            body.workingHours ?? '',
            body.council ?? '',
            body.yearOfRegistration ?? '',
          ],
        );
        row = inserted.rows[0];
      }
      await recordStatusChange(client, row.id, previousStatus, 'PENDING', 'Doctor submitted verification.', 'Doctor Portal');
      for (const doc of docs) {
        if (typeof doc === 'string') {
          await client.query(
            `INSERT INTO doctor_documents (doctor_id, label, file_name, status) VALUES ($1,$2,$3,'Submitted')`,
            [row.id, doc, doc],
          );
        } else if (doc && typeof doc === 'object') {
          await client.query(
            `INSERT INTO doctor_documents (doctor_id, label, file_name, file_url, file_type, file_size_bytes, status)
             VALUES ($1,$2,$3,$4,$5,$6,'Submitted')`,
            [
              row.id,
              String(doc.label ?? doc.name ?? 'Document'),
              String(doc.fileName ?? doc.file_name ?? doc.name ?? 'document'),
              doc.fileUrl ?? doc.file_url ?? null,
              doc.fileType ?? doc.file_type ?? doc.type ?? null,
              doc.fileSize ?? doc.file_size_bytes ?? null,
            ],
          );
        }
      }
      await auditEvent(userId, 'DOCTOR', 'DOCTOR_REGISTRATION_SUBMITTED', 'doctor_profile', row.id, 'Doctor submitted registration for verification.');
      return buildVerification(row);
    });
  } catch (error) {
    throwDbConflict(error, 'Registration number is already registered.');
  }
}

export async function resubmitVerification(userId: string, note: string) {
  const row = await resolveDoctorForUser(userId);
  const status = String(row.verification_status).toUpperCase();
  if (status === 'APPROVED') throw conflict('Verification is already approved and cannot be resubmitted.');
  if (status === 'PENDING' || status === 'UNDER_REVIEW') throw conflict('Verification is already under review.');
  if (status === 'SUSPENDED' || status === 'INACTIVE') throw forbidden('Suspended or inactive profiles cannot be resubmitted.');
  const updated = await db.transaction(async (client) => {
    const remarks = note ? (row.verification_remarks ? `${row.verification_remarks}\n${note}` : note) : row.verification_remarks;
    const result = await client.query(
      `UPDATE doctor_profiles SET verification_status = 'PENDING', submitted_at = NOW(), reviewed_at = NULL, verification_remarks = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [row.id, remarks],
    );
    await recordStatusChange(client, row.id, status, 'PENDING', note || 'Doctor resubmitted verification.', 'Doctor Portal');
    return result.rows[0];
  });
  await auditEvent(userId, 'DOCTOR', 'DOCTOR_VERIFICATION_RESUBMITTED', 'doctor_profile', row.id, 'Doctor resubmitted verification.');
  return buildVerification(updated);
}

export async function addDocument(userId: string, doc: Record<string, any>) {
  const row = await resolveDoctorForUser(userId);
  const label = String(doc.label ?? doc.name ?? 'Document').trim();
  const fileName = String(doc.fileName ?? doc.file_name ?? label).trim();
  if (!label) throw badRequest('Document label is required.');
  const saved = await db.transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO doctor_documents (doctor_id, label, file_name, file_url, file_type, file_size_bytes, status)
       VALUES ($1,$2,$3,$4,$5,$6,'Submitted') RETURNING *`,
      [row.id, label, fileName, doc.fileUrl ?? doc.file_url ?? null, doc.fileType ?? doc.file_type ?? null, doc.fileSize ?? doc.file_size_bytes ?? null],
    );
    const current = String(row.verification_status).toUpperCase();
    if (['NOT_SUBMITTED', 'ADDITIONAL_DOCUMENTS', 'REJECTED'].includes(current)) {
      await client.query(
        `UPDATE doctor_profiles SET verification_status = 'PENDING', submitted_at = NOW(), reviewed_at = NULL, updated_at = NOW() WHERE id = $1`,
        [row.id],
      );
      await recordStatusChange(client, row.id, current, 'PENDING', `Document uploaded: ${label}`, 'Doctor Portal');
    }
    return inserted.rows[0];
  });
  await auditEvent(userId, 'DOCTOR', 'DOCTOR_DOCUMENT_UPLOADED', 'doctor_document', saved.id, `Doctor uploaded document ${label}.`);
  return mapDocument(saved);
}

export async function listAvailability(userId: string) {
  const row = await resolveDoctorForUser(userId);
  const rows = await db.many(`SELECT * FROM doctor_availability WHERE doctor_id = $1 ORDER BY day_of_week, start_time`, [row.id]);
  return rows.map(mapAvailability);
}

function validateSlotTimes(body: Record<string, any>) {
  const start = normalizeTime(body.start ?? body.startTime ?? body.start_time);
  const end = normalizeTime(body.end ?? body.endTime ?? body.end_time);
  if (start >= end) throw badRequest('End time must be after start time.');
  let breakStart: string | null = null;
  let breakEnd: string | null = null;
  if (body.breakStart ?? body.break_start) breakStart = normalizeTime(body.breakStart ?? body.break_start);
  if (body.breakEnd ?? body.break_end) breakEnd = normalizeTime(body.breakEnd ?? body.break_end);
  if ((breakStart && !breakEnd) || (!breakStart && breakEnd)) throw badRequest('Both breakStart and breakEnd are required together.');
  if (breakStart && breakEnd) {
    if (breakStart >= breakEnd) throw badRequest('Break end must be after break start.');
    if (breakStart < start || breakEnd > end) throw badRequest('Break must fall within working hours.');
  }
  const slotMinutes = Math.trunc(toNumber(body.slotMinutes ?? body.slot_minutes ?? 30, 30));
  if (slotMinutes < 5 || slotMinutes > 240) throw badRequest('slotMinutes must be between 5 and 240.');
  return { start, end, breakStart, breakEnd, slotMinutes };
}

async function assertNoOverlap(doctorId: string, day: string, start: string, end: string, excludeId?: string) {
  const params: unknown[] = [doctorId, day, end, start];
  let sql = `SELECT id FROM doctor_availability WHERE doctor_id = $1 AND lower(day_of_week) = lower($2) AND is_active = TRUE AND start_time < $3 AND end_time > $4`;
  if (excludeId) {
    params.push(excludeId);
    sql += ` AND id <> $5`;
  }
  const overlap = await db.one(sql, params);
  if (overlap) throw conflict('Availability slot overlaps with an existing active slot for this day.');
}

export async function createAvailability(userId: string, body: Record<string, any>) {
  const row = await resolveDoctorForUser(userId);
  const day = normalizeDay(body.day ?? body.dayOfWeek ?? body.day_of_week);
  const { start, end, breakStart, breakEnd, slotMinutes } = validateSlotTimes(body);
  const active = body.active === undefined ? body.isActive !== false : Boolean(body.active);
  if (active) await assertNoOverlap(row.id, day, start, end);
  const inserted = await db.one(
    `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, break_start, break_end, mode, slot_minutes, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [row.id, day, start, end, breakStart, breakEnd, canonicalMode(body.mode), slotMinutes, active],
  );
  await auditEvent(userId, 'DOCTOR', 'DOCTOR_AVAILABILITY_CREATED', 'doctor_availability', inserted!.id, 'Doctor created an availability slot.');
  return mapAvailability(inserted!);
}

export async function updateAvailability(userId: string, id: string, body: Record<string, any>) {
  const row = await resolveDoctorForUser(userId);
  assertUuid(id, 'availability id');
  const existing = await db.one(`SELECT * FROM doctor_availability WHERE id = $1 AND doctor_id = $2`, [id, row.id]);
  if (!existing) throw notFound('Availability slot not found.');
  const day = body.day !== undefined || body.dayOfWeek !== undefined || body.day_of_week !== undefined ? normalizeDay(body.day ?? body.dayOfWeek ?? body.day_of_week) : existing.day_of_week;
  const times = validateSlotTimes({
    start: body.start ?? body.startTime ?? body.start_time ?? existing.start_time,
    end: body.end ?? body.endTime ?? body.end_time ?? existing.end_time,
    breakStart: body.breakStart ?? body.break_start ?? existing.break_start,
    breakEnd: body.breakEnd ?? body.break_end ?? existing.break_end,
    slotMinutes: body.slotMinutes ?? body.slot_minutes ?? existing.slot_minutes,
  });
  const active = body.active !== undefined ? Boolean(body.active) : body.isActive !== undefined ? Boolean(body.isActive) : Boolean(existing.is_active);
  if (active) await assertNoOverlap(row.id, day, times.start, times.end, id);
  const updated = await db.one(
    `UPDATE doctor_availability SET day_of_week=$2, start_time=$3, end_time=$4, break_start=$5, break_end=$6, mode=$7, slot_minutes=$8, is_active=$9, updated_at=NOW() WHERE id=$1 RETURNING *`,
    [id, day, times.start, times.end, times.breakStart, times.breakEnd, canonicalMode(body.mode ?? existing.mode), times.slotMinutes, active],
  );
  await auditEvent(userId, 'DOCTOR', 'DOCTOR_AVAILABILITY_UPDATED', 'doctor_availability', id, 'Doctor updated an availability slot.');
  return mapAvailability(updated!);
}

export async function deleteAvailability(userId: string, id: string) {
  const row = await resolveDoctorForUser(userId);
  assertUuid(id, 'availability id');
  const deleted = await db.one(`DELETE FROM doctor_availability WHERE id = $1 AND doctor_id = $2 RETURNING id`, [id, row.id]);
  if (!deleted) throw notFound('Availability slot not found.');
  await auditEvent(userId, 'DOCTOR', 'DOCTOR_AVAILABILITY_DELETED', 'doctor_availability', id, 'Doctor deleted an availability slot.');
}

export async function toggleAvailability(userId: string, id: string, active?: boolean) {
  const row = await resolveDoctorForUser(userId);
  assertUuid(id, 'availability id');
  const existing = await db.one(`SELECT * FROM doctor_availability WHERE id = $1 AND doctor_id = $2`, [id, row.id]);
  if (!existing) throw notFound('Availability slot not found.');
  const nextActive = active === undefined ? !existing.is_active : active;
  if (nextActive) await assertNoOverlap(row.id, existing.day_of_week, existing.start_time, existing.end_time, id);
  const updated = await db.one(`UPDATE doctor_availability SET is_active=$2, updated_at=NOW() WHERE id=$1 RETURNING *`, [id, nextActive]);
  return mapAvailability(updated!);
}

export async function listLeaves(userId: string) {
  const row = await resolveDoctorForUser(userId);
  const rows = await db.many(`SELECT * FROM doctor_leaves WHERE doctor_id = $1 AND leave_date >= CURRENT_DATE - 7 ORDER BY leave_date`, [row.id]);
  return rows.map((leave) => ({ id: leave.id, date: dateOnly(leave.leave_date), reason: leave.reason ?? '' }));
}

export async function addLeave(userId: string, date: string, reason: string) {
  const row = await resolveDoctorForUser(userId);
  try {
    const inserted = await db.one(
      `INSERT INTO doctor_leaves (doctor_id, leave_date, reason) VALUES ($1,$2,$3) RETURNING *`,
      [row.id, date, reason ?? ''],
    );
    await auditEvent(userId, 'DOCTOR', 'DOCTOR_LEAVE_ADDED', 'doctor_leave', inserted!.id, `Doctor marked leave on ${date}.`);
    return { id: inserted!.id, date: dateOnly(inserted!.leave_date), reason: inserted!.reason ?? '' };
  } catch (error) {
    throwDbConflict(error, 'Leave is already marked for this date.');
  }
}

export async function deleteLeave(userId: string, id: string) {
  const row = await resolveDoctorForUser(userId);
  assertUuid(id, 'leave id');
  const deleted = await db.one(`DELETE FROM doctor_leaves WHERE id=$1 AND doctor_id=$2 RETURNING id`, [id, row.id]);
  if (!deleted) throw notFound('Leave not found.');
  await auditEvent(userId, 'DOCTOR', 'DOCTOR_LEAVE_DELETED', 'doctor_leave', id, 'Doctor removed a leave block.');
}

function mapSettings(row: Record<string, any>) {
  return {
    emailNotifications: Boolean(row.email_notifications),
    smsNotifications: Boolean(row.sms_notifications),
    pushNotifications: Boolean(row.push_notifications),
    appointmentReminders: Boolean(row.appointment_reminders),
    autoAcceptAppointments: Boolean(row.auto_accept_appointments),
    defaultMode: canonicalMode(row.default_mode),
    slotDurationMinutes: Number(row.slot_duration_minutes ?? 30),
    bufferMinutes: Number(row.buffer_minutes ?? 5),
    shareProfilePublicly: Boolean(row.share_profile_publicly),
    allowPatientReports: Boolean(row.allow_patient_reports),
    showFee: Boolean(row.show_fee),
  };
}

export async function getSettings(userId: string) {
  const doctor = await resolveDoctorForUser(userId);
  let row = await db.one(`SELECT * FROM doctor_settings WHERE doctor_id = $1`, [doctor.id]);
  if (!row) {
    row = await db.one(`INSERT INTO doctor_settings (doctor_id) VALUES ($1) ON CONFLICT (doctor_id) DO NOTHING RETURNING *`, [doctor.id]);
    if (!row) row = await db.one(`SELECT * FROM doctor_settings WHERE doctor_id = $1`, [doctor.id]);
  }
  return mapSettings(row!);
}

export async function updateSettings(userId: string, patch: Record<string, any>) {
  const doctor = await resolveDoctorForUser(userId);
  const current = await getSettings(userId);
  const next = {
    emailNotifications: patch.emailNotifications ?? current.emailNotifications,
    smsNotifications: patch.smsNotifications ?? current.smsNotifications,
    pushNotifications: patch.pushNotifications ?? current.pushNotifications,
    appointmentReminders: patch.appointmentReminders ?? current.appointmentReminders,
    autoAcceptAppointments: patch.autoAcceptAppointments ?? current.autoAcceptAppointments,
    defaultMode: patch.defaultMode !== undefined ? canonicalMode(patch.defaultMode) : current.defaultMode,
    slotDurationMinutes: patch.slotDurationMinutes !== undefined ? Math.trunc(Number(patch.slotDurationMinutes)) : current.slotDurationMinutes,
    bufferMinutes: patch.bufferMinutes !== undefined ? Math.trunc(Number(patch.bufferMinutes)) : current.bufferMinutes,
    shareProfilePublicly: patch.shareProfilePublicly ?? current.shareProfilePublicly,
    allowPatientReports: patch.allowPatientReports ?? current.allowPatientReports,
    showFee: patch.showFee ?? current.showFee,
  };
  if (next.slotDurationMinutes < 10 || next.slotDurationMinutes > 120) throw badRequest('slotDurationMinutes must be between 10 and 120.');
  if (next.bufferMinutes < 0 || next.bufferMinutes > 60) throw badRequest('bufferMinutes must be between 0 and 60.');
  const row = await db.one(
    `INSERT INTO doctor_settings (doctor_id, email_notifications, sms_notifications, push_notifications, appointment_reminders,
       auto_accept_appointments, default_mode, slot_duration_minutes, buffer_minutes, share_profile_publicly,
       allow_patient_reports, show_fee)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (doctor_id) DO UPDATE SET
       email_notifications=$2, sms_notifications=$3, push_notifications=$4, appointment_reminders=$5,
       auto_accept_appointments=$6, default_mode=$7, slot_duration_minutes=$8, buffer_minutes=$9,
       share_profile_publicly=$10, allow_patient_reports=$11, show_fee=$12, updated_at=NOW()
     RETURNING *`,
    [
      doctor.id,
      next.emailNotifications,
      next.smsNotifications,
      next.pushNotifications,
      next.appointmentReminders,
      next.autoAcceptAppointments,
      next.defaultMode,
      next.slotDurationMinutes,
      next.bufferMinutes,
      next.shareProfilePublicly,
      next.allowPatientReports,
      next.showFee,
    ],
  );
  await auditEvent(userId, 'DOCTOR', 'DOCTOR_SETTINGS_UPDATED', 'doctor_settings', doctor.id, 'Doctor updated settings.');
  return mapSettings(row!);
}

const NOTIFICATION_CATEGORIES = new Set([
  'APPOINTMENT_REQUEST',
  'APPOINTMENT_CONFIRMATION',
  'APPOINTMENT_CANCELLATION',
  'RESCHEDULE_REQUEST',
  'REMINDER',
  'ADMIN_ANNOUNCEMENT',
  'VERIFICATION_UPDATE',
]);

let modernNotificationSchema: boolean | null = null;
async function hasModernNotificationSchema(): Promise<boolean> {
  if (modernNotificationSchema !== null) return modernNotificationSchema;
  const row = await db.one(
    `SELECT 1 AS present FROM information_schema.columns WHERE table_name = 'notifications' AND column_name = 'recipient_type' LIMIT 1`,
  );
  modernNotificationSchema = Boolean(row);
  return modernNotificationSchema;
}

function mapDoctorNotification(row: Record<string, any>) {
  const rawCategory = String(row.category ?? 'ADMIN_ANNOUNCEMENT').toUpperCase();
  const category = NOTIFICATION_CATEGORIES.has(rawCategory)
    ? rawCategory
    : rawCategory.includes('APPOINT')
      ? 'APPOINTMENT_REQUEST'
      : 'ADMIN_ANNOUNCEMENT';
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    category,
    isRead: Boolean(row.is_read),
    createdAt: isoString(row.created_at),
    link: row.link ?? undefined,
  };
}

export async function listNotifications(userId: string) {
  const doctor = await resolveDoctorForUser(userId);
  try {
    if (await hasModernNotificationSchema()) {
      const rows = await db.many(
        `SELECT * FROM notifications WHERE recipient_type = 'DOCTOR' AND recipient_id::text = $1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100`,
        [doctor.user_id ? String(doctor.user_id) : doctor.id],
      );
      return rows.map(mapDoctorNotification);
    }
    const rows = await db.many(`SELECT * FROM notifications WHERE user_id::text = $1 ORDER BY created_at DESC LIMIT 100`, [
      doctor.user_id ? String(doctor.user_id) : doctor.id,
    ]);
    return rows.map(mapDoctorNotification);
  } catch {
    return [];
  }
}

export async function markNotificationRead(userId: string, id: string) {
  const doctor = await resolveDoctorForUser(userId);
  assertUuid(id, 'notification id');
  try {
    if (await hasModernNotificationSchema()) {
      await db.query(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE id = $1 AND recipient_type = 'DOCTOR' AND recipient_id::text = $2`,
        [id, doctor.user_id ? String(doctor.user_id) : doctor.id],
      );
    } else {
      await db.query(`UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id::text = $2`, [
        id,
        doctor.user_id ? String(doctor.user_id) : doctor.id,
      ]);
    }
  } catch {
    // notification schema may not be present yet
  }
}

export async function markAllNotificationsRead(userId: string) {
  const doctor = await resolveDoctorForUser(userId);
  try {
    if (await hasModernNotificationSchema()) {
      await db.query(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE recipient_type = 'DOCTOR' AND recipient_id::text = $1 AND is_read = FALSE`,
        [doctor.user_id ? String(doctor.user_id) : doctor.id],
      );
    } else {
      await db.query(`UPDATE notifications SET is_read = TRUE WHERE user_id::text = $1 AND is_read = FALSE`, [
        doctor.user_id ? String(doctor.user_id) : doctor.id,
      ]);
    }
  } catch {
    // notification schema may not be present yet
  }
}

export async function listAuditLogs(userId: string, query: { page: number; limit: number; offset: number; action?: string }) {
  const doctor = await resolveDoctorForUser(userId);
  const params: unknown[] = [String(doctor.user_id ?? doctor.id), doctor.id];
  let where = `(actor_id::text = $1 OR actor_id::text = $2)`;
  if (query.action) {
    params.push(`%${query.action}%`);
    where += ` AND action ILIKE $${params.length}`;
  }
  try {
    const countRow = await db.one(`SELECT COUNT(*)::int AS total FROM audit_logs WHERE ${where}`, params);
    const rows = await db.many(
      `SELECT * FROM audit_logs WHERE ${where} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.limit, query.offset],
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        action: row.action,
        description: row.metadata?.description ?? row.action,
        targetType: row.target_resource,
        targetId: row.target_id ?? undefined,
        metadata: row.metadata ?? undefined,
        createdAt: isoString(row.created_at),
      })),
      total: Number(countRow?.total ?? 0),
    };
  } catch {
    return { items: [], total: 0 };
  }
}

export { generateSlots };
