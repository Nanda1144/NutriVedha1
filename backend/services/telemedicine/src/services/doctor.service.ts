import { AppError, badRequest, conflict, db, forbidden, notFound, type DbClient } from '@nutrivedha/shared';
import { config } from '../config/env.js';
import { mapDoctorAppointment } from './appointment.service.js';
import { removeStoredDocument, storePrivateDocument } from './document-storage.js';
import { listConsultations, listPatientReports, listPrescriptions } from './patient.service.js';
import {
  DOCTOR_REQUIRED_DOCUMENTS,
  assertUuid,
  auditEvent,
  canonicalMode,
  dateOnly,
  generateSlots,
  isUuid,
  isValidDateString,
  isoString,
  mapAvailability,
  mapDoctorProfile,
  mapDoctorVerificationStatus,
  normalizeDay,
  normalizeTime,
  parseConsultationMode,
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
    const languages = Array.isArray(patch.languages)
      ? patch.languages.map(String).map((item) => item.trim()).filter(Boolean)
      : String(patch.languages)
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
    sets.push(`languages = $${index}`);
    values.push(languages);
    index += 1;
  }
  if (patch.consultationModes !== undefined) {
    const modes = Array.isArray(patch.consultationModes)
      ? patch.consultationModes.map(parseConsultationMode)
      : [parseConsultationMode(patch.consultationModes)];
    sets.push(`consultation_modes = $${index}`);
    values.push(Array.from(new Set(modes)));
    index += 1;
  }
  if (!sets.length) return row;
  sets.push(`updated_at = NOW()`);
  values.push(row.id);
  const updated = await db.query(`UPDATE doctor_profiles SET ${sets.join(', ')} WHERE id = $${index} RETURNING *`, values);
  return updated.rows[0];
}

export async function updateProfile(userId: string, patch: Record<string, unknown>) {
  if (patch.experienceYears !== undefined) {
    const experienceYears = Number(patch.experienceYears);
    if (!Number.isFinite(experienceYears) || !Number.isInteger(experienceYears) || experienceYears < 0) {
      throw badRequest('experienceYears must be an integer greater than or equal to 0.');
    }
  }
  if (patch.consultationFee !== undefined) {
    const consultationFee = Number(patch.consultationFee);
    if (!Number.isFinite(consultationFee) || consultationFee < 0) {
      throw badRequest('consultationFee must be greater than or equal to 0.');
    }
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

function normalizeDocumentFileUrl(value: unknown) {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (raw.length > 2000) throw badRequest('Document fileUrl is too long.');
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw badRequest('Document fileUrl must be a valid http(s) URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw badRequest('Document fileUrl must be a valid http(s) URL.');
  }
  return raw;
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
  const remarks = row.verification_remarks ?? '';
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
    remarks,
    submittedAt: isoString(row.submitted_at),
    reviewedAt: isoString(row.reviewed_at),
    adminRemarks: remarks || undefined,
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
  const languages: string[] | null =
    body.languages === undefined
      ? null
      : Array.isArray(body.languages)
        ? body.languages.map(String).map((item) => item.trim()).filter(Boolean)
        : String(body.languages)
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
  const modes: string[] | null =
    body.consultationModes === undefined
      ? null
      : Array.from(
          new Set(
            (Array.isArray(body.consultationModes) && body.consultationModes.length
              ? body.consultationModes
              : ['Video']
            ).map(parseConsultationMode),
          ),
        );
  const docs: any[] = Array.isArray(body.documents) ? body.documents : [];
  const email = authEmail || body.email || null;
  try {
    const doctorId = await db.transaction(async (client) => {
      const existingByUser = await client.query(
        `SELECT * FROM doctor_profiles WHERE user_id::text = $1 LIMIT 1 FOR UPDATE`,
        [userId],
      );
      const existing = existingByUser.rows[0] ?? null;
      const existingByReg = await client.query(`SELECT id FROM doctor_profiles WHERE registration_number = $1 LIMIT 1`, [
        body.registrationNumber,
      ]);
      if (existingByReg.rows[0] && existingByReg.rows[0].id !== existing?.id) {
        throw conflict('Registration number is already registered.');
      }
      let row: Record<string, any>;
      let previousStatus: string | null = null;
      if (existing) {
        previousStatus = existing.verification_status ?? null;
        if (['APPROVED', 'SUSPENDED', 'INACTIVE'].includes(String(previousStatus ?? '').toUpperCase())) {
          throw conflict('An approved, suspended, or inactive doctor profile cannot be reset through registration.');
        }
        const updated = await client.query(
          `UPDATE doctor_profiles SET
             full_name = $2, email = $3, mobile = $4, avatar_url = $5,
             specialization = $6, qualifications = $7, registration_number = $8, experience_years = $9,
             hospital = $10, clinic_address = $11, city = $12, state = $13, languages = $14, bio = $15,
             consultation_fee = $16, consultation_modes = $17, working_hours = $18, council = $19,
             year_of_registration = $20, verification_status = 'PENDING', verification_remarks = NULL,
             submitted_at = NOW(), reviewed_at = NULL, approved_at = NULL, updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [
            existing.id,
            body.fullName,
            email ?? existing.email ?? null,
            body.mobile ?? existing.mobile ?? null,
            body.avatarUrl !== undefined ? body.avatarUrl || null : existing.avatar_url ?? null,
            body.specialization,
            body.qualifications ?? existing.qualifications ?? '',
            body.registrationNumber,
            body.experienceYears ?? existing.experience_years ?? 0,
            body.hospital ?? existing.hospital ?? '',
            body.clinicAddress ?? existing.clinic_address ?? '',
            body.city ?? existing.city ?? '',
            body.state ?? existing.state ?? '',
            languages ?? existing.languages ?? [],
            body.bio ?? existing.bio ?? '',
            body.consultationFee ?? existing.consultation_fee ?? 0,
            modes ?? existing.consultation_modes ?? ['Video'],
            body.workingHours ?? existing.working_hours ?? '',
            body.council ?? existing.council ?? '',
            body.yearOfRegistration ?? existing.year_of_registration ?? '',
          ],
        );
        row = updated.rows[0];
      } else {
        const inserted = await client.query(
          `INSERT INTO doctor_profiles
            (user_id, full_name, email, mobile, avatar_url, specialization, qualifications, registration_number, experience_years,
             hospital, clinic_address, city, state, languages, bio, consultation_fee, consultation_modes, working_hours,
             council, year_of_registration, verification_status, submitted_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'PENDING',NOW()) RETURNING *`,
          [
            isUuid(userId) ? userId : null,
            body.fullName,
            email,
            body.mobile ?? null,
            body.avatarUrl !== undefined ? body.avatarUrl || null : null,
            body.specialization,
            body.qualifications ?? '',
            body.registrationNumber,
            body.experienceYears ?? 0,
            body.hospital ?? '',
            body.clinicAddress ?? '',
            body.city ?? '',
            body.state ?? '',
            languages ?? [],
            body.bio ?? '',
            body.consultationFee ?? 0,
            modes ?? ['Video'],
            body.workingHours ?? '',
            body.council ?? '',
            body.yearOfRegistration ?? '',
          ],
        );
        row = inserted.rows[0];
      }
      await recordStatusChange(
        client,
        row.id,
        previousStatus,
        'PENDING',
        existing ? 'Doctor updated and resubmitted registration.' : 'Doctor submitted verification.',
        'Doctor Portal',
      );
      if (docs.length) {
        if (existing) await client.query(`DELETE FROM doctor_documents WHERE doctor_id = $1`, [row.id]);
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
                normalizeDocumentFileUrl(doc.fileUrl ?? doc.file_url),
                doc.fileType ?? doc.file_type ?? doc.type ?? null,
                doc.fileSize ?? doc.file_size_bytes ?? null,
              ],
            );
          }
        }
      }
      return String(row.id);
    });
    const fresh = await db.one(`SELECT * FROM doctor_profiles WHERE id = $1`, [doctorId]);
    if (!fresh) throw notFound('Doctor profile not found.');
    await auditEvent(
      userId,
      'DOCTOR',
      'DOCTOR_REGISTRATION_SUBMITTED',
      'doctor_profile',
      doctorId,
      'Doctor submitted registration for verification.',
    );
    return buildVerification(fresh);
  } catch (error) {
    throwDbConflict(error, 'Registration number is already registered.');
  }
}

export async function resubmitVerification(userId: string, note: string) {
  const noteText = note.trim();
  const updated = await db.transaction(async (client) => {
    const currentResult = await client.query(
      `SELECT * FROM doctor_profiles WHERE user_id::text = $1 LIMIT 1 FOR UPDATE`,
      [userId],
    );
    const row = currentResult.rows[0];
    if (!row) throw notFound('Doctor profile not found. Complete registration first.');
    const status = String(row.verification_status ?? 'NOT_SUBMITTED').toUpperCase();
    if (status === 'APPROVED') throw conflict('Verification is already approved and cannot be resubmitted.');
    if (status === 'SUSPENDED' || status === 'INACTIVE') {
      throw forbidden('Suspended or inactive profiles cannot be resubmitted.');
    }
    if (!['ADDITIONAL_DOCUMENTS', 'REJECTED'].includes(status)) {
      throw conflict('Verification can only be resubmitted when additional documents are requested or after rejection.');
    }
    const remarks = noteText
      ? row.verification_remarks
        ? `${row.verification_remarks}\n${noteText}`
        : noteText
      : row.verification_remarks;
    const result = await client.query(
      `UPDATE doctor_profiles SET verification_status = 'PENDING', submitted_at = NOW(), reviewed_at = NULL,
         approved_at = NULL, verification_remarks = $2, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [row.id, remarks],
    );
    await recordStatusChange(
      client,
      row.id,
      status,
      'PENDING',
      noteText || 'Doctor resubmitted verification.',
      'Doctor Portal',
    );
    return result.rows[0];
  });
  await auditEvent(
    userId,
    'DOCTOR',
    'DOCTOR_VERIFICATION_RESUBMITTED',
    'doctor_profile',
    updated.id,
    'Doctor resubmitted verification.',
  );
  return buildVerification(updated);
}

export async function addDocument(userId: string, doc: Record<string, any>) {
  const row = await resolveDoctorForUser(userId);
  const stored = doc.file ? await storePrivateDocument(doc.file) : null;
  const label = String(doc.label ?? doc.name ?? stored?.fileName ?? 'Document').trim();
  const fileName = String(doc.fileName ?? doc.file_name ?? stored?.fileName ?? label).trim();
  try {
    if (!label) throw badRequest('Document label is required.');
    const saved = await db.transaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO doctor_documents (doctor_id, label, file_name, file_url, file_type, file_size_bytes, status)
         VALUES ($1,$2,$3,$4,$5,$6,'Submitted') RETURNING *`,
        [
          row.id,
          label,
          fileName,
          stored ? stored.reference : normalizeDocumentFileUrl(doc.fileUrl ?? doc.file_url),
          doc.fileType ?? doc.file_type ?? null,
          doc.fileSize ?? doc.file_size_bytes ?? null,
        ],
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
  } catch (error) {
    if (stored) await removeStoredDocument(stored.storedName);
    throw error;
  }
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

async function assertNoOverlap(client: DbClient, doctorId: string, day: string, start: string, end: string, excludeId?: string) {
  const params: unknown[] = [doctorId, day, end, start];
  let sql = `SELECT id FROM doctor_availability WHERE doctor_id = $1 AND lower(day_of_week) = lower($2) AND is_active = TRUE AND start_time < $3 AND end_time > $4`;
  if (excludeId) {
    params.push(excludeId);
    sql += ` AND id <> $5`;
  }
  const overlap = await client.query(sql, params);
  if (overlap.rows[0]) throw conflict('Availability slot overlaps with an existing active slot for this day.');
}

export async function createAvailability(userId: string, body: Record<string, any>) {
  const row = await resolveDoctorForUser(userId);
  const day = normalizeDay(body.day ?? body.dayOfWeek ?? body.day_of_week);
  const { start, end, breakStart, breakEnd, slotMinutes } = validateSlotTimes(body);
  const active = body.active === undefined ? body.isActive !== false : Boolean(body.active);
  const inserted = await db.transaction(async (client) => {
    await client.query(`SELECT id FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [row.id]);
    if (active) await assertNoOverlap(client, row.id, day, start, end);
    const result = await client.query(
      `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, break_start, break_end, mode, slot_minutes, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [row.id, day, start, end, breakStart, breakEnd, canonicalMode(body.mode), slotMinutes, active],
    );
    return result.rows[0];
  });
  await auditEvent(userId, 'DOCTOR', 'DOCTOR_AVAILABILITY_CREATED', 'doctor_availability', inserted.id, 'Doctor created an availability slot.');
  return mapAvailability(inserted);
}

export async function updateAvailability(userId: string, id: string, body: Record<string, any>) {
  const row = await resolveDoctorForUser(userId);
  assertUuid(id, 'availability id');
  const updated = await db.transaction(async (client) => {
    await client.query(`SELECT id FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [row.id]);
    const existingResult = await client.query(
      `SELECT * FROM doctor_availability WHERE id = $1 AND doctor_id = $2 FOR UPDATE`,
      [id, row.id],
    );
    const existing = existingResult.rows[0];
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
    if (active) await assertNoOverlap(client, row.id, day, times.start, times.end, id);
    const updatedResult = await client.query(
      `UPDATE doctor_availability SET day_of_week=$2, start_time=$3, end_time=$4, break_start=$5, break_end=$6, mode=$7, slot_minutes=$8, is_active=$9, updated_at=NOW() WHERE id=$1 RETURNING *`,
      [id, day, times.start, times.end, times.breakStart, times.breakEnd, canonicalMode(body.mode ?? existing.mode), times.slotMinutes, active],
    );
    return updatedResult.rows[0];
  });
  await auditEvent(userId, 'DOCTOR', 'DOCTOR_AVAILABILITY_UPDATED', 'doctor_availability', id, 'Doctor updated an availability slot.');
  return mapAvailability(updated);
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
  const updated = await db.transaction(async (client) => {
    await client.query(`SELECT id FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [row.id]);
    const existingResult = await client.query(
      `SELECT * FROM doctor_availability WHERE id = $1 AND doctor_id = $2 FOR UPDATE`,
      [id, row.id],
    );
    const existing = existingResult.rows[0];
    if (!existing) throw notFound('Availability slot not found.');
    const nextActive = active === undefined ? !existing.is_active : active;
    if (nextActive) await assertNoOverlap(client, row.id, existing.day_of_week, existing.start_time, existing.end_time, id);
    const updatedResult = await client.query(
      `UPDATE doctor_availability SET is_active=$2, updated_at=NOW() WHERE id=$1 RETURNING *`,
      [id, nextActive],
    );
    return updatedResult.rows[0];
  });
  return mapAvailability(updated);
}

export async function listLeaves(userId: string) {
  const row = await resolveDoctorForUser(userId);
  const rows = await db.many(
    `SELECT * FROM doctor_leaves WHERE doctor_id = $1 ORDER BY leave_date ASC, created_at ASC, id ASC`,
    [row.id],
  );
  return rows.map((leave) => ({ id: leave.id, date: dateOnly(leave.leave_date), reason: leave.reason ?? '' }));
}

export async function addLeave(userId: string, date: string, reason: string) {
  const doctor = await resolveDoctorForUser(userId);
  if (!isValidDateString(date)) throw badRequest('leaveDate must be a valid date in YYYY-MM-DD format.');
  const today = new Date().toISOString().slice(0, 10);
  if (date < today) throw badRequest('Leave date cannot be in the past.');
  const leaveReason = typeof reason === 'string' ? reason.trim() : '';

  let created: { leave: Record<string, any>; affected: Record<string, any>[] };
  try {
    created = await db.transaction(async (client) => {
      await client.query(`SELECT id FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [doctor.id]);
      const duplicate = await client.query(
        `SELECT id FROM doctor_leaves WHERE doctor_id = $1 AND leave_date = $2::date`,
        [doctor.id, date],
      );
      if (duplicate.rows.length) throw conflict('Leave is already marked for this date.');
      const inserted = await client.query(
        `INSERT INTO doctor_leaves (doctor_id, leave_date, reason)
         VALUES ($1, $2::date, $3)
         RETURNING *`,
        [doctor.id, date, leaveReason],
      );
      const affected = await client.query(
        `SELECT a.*, u.full_name AS patient_name, up.avatar_url AS patient_avatar_url
           FROM appointments a
           JOIN users u ON u.id = a.user_id
           LEFT JOIN user_profiles up ON up.user_id = u.id
          WHERE a.doctor_id = $1
            AND a.appointment_date = $2::date
            AND a.status = 'CONFIRMED'
          ORDER BY a.appointment_time ASC, a.id ASC`,
        [doctor.id, date],
      );
      return { leave: inserted.rows[0], affected: affected.rows };
    });
  } catch (error) {
    throwDbConflict(error, 'Leave is already marked for this date.');
  }

  const affectedAppointments = created.affected.map(mapDoctorAppointment);
  const affectedAppointmentIds = affectedAppointments.map((appointment) => appointment.id);
  const leave = {
    id: created.leave.id,
    date: dateOnly(created.leave.leave_date),
    reason: created.leave.reason ?? '',
  };

  for (const appointment of affectedAppointments) {
    await sendNotification('USER', appointment.patientId, {
      type: 'APPOINTMENT_RESCHEDULE_REQUIRED',
      category: 'RESCHEDULE_REQUEST',
      title: 'Appointment needs rescheduling',
      message: `${doctor.full_name || 'Your doctor'} has marked leave on ${leave.date}. Your confirmed appointment at ${appointment.timeSlot} needs to be rescheduled.`,
      link: '/user/appointments',
      metadata: {
        appointmentId: appointment.id,
        leaveId: leave.id,
        reference: appointment.reference,
        date: leave.date,
        timeSlot: appointment.timeSlot,
        requiresReschedule: true,
      },
    });
    await sendNotification('DOCTOR', doctor.user_id ?? doctor.id, {
      type: 'APPOINTMENT_RESCHEDULE_REQUIRED',
      category: 'RESCHEDULE_REQUEST',
      title: 'Leave conflicts with confirmed appointments',
      message: `${appointment.patientName || 'A patient'} has a confirmed appointment on ${leave.date} at ${appointment.timeSlot} that needs rescheduling.`,
      link: '/doctor/appointment-requests',
      metadata: {
        appointmentId: appointment.id,
        leaveId: leave.id,
        reference: appointment.reference,
        patientId: appointment.patientId,
        date: leave.date,
        timeSlot: appointment.timeSlot,
        requiresReschedule: true,
      },
    });
  }

  await auditEvent(
    userId,
    'DOCTOR',
    'DOCTOR_LEAVE_ADDED',
    'doctor_leave',
    leave.id,
    affectedAppointmentIds.length
      ? `Doctor marked leave on ${leave.date}; ${affectedAppointmentIds.length} confirmed appointment(s) require rescheduling.`
      : `Doctor marked leave on ${leave.date}.`,
    {
      date: leave.date,
      reason: leave.reason,
      affectedAppointmentIds,
      affectedAppointmentCount: affectedAppointmentIds.length,
      requiresRescheduling: affectedAppointmentIds.length > 0,
    },
  );

  return {
    ...leave,
    affectedAppointments,
    affectedAppointmentIds,
    requiresRescheduling: affectedAppointmentIds.length > 0,
  };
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
    defaultMode: patch.defaultMode !== undefined ? parseConsultationMode(patch.defaultMode) : current.defaultMode,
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

export async function getDashboard(userId: string, authorization = '') {
  const doctor = await resolveDoctorForUser(userId);
  const today = new Date().toISOString().slice(0, 10);
  const [counts, recentPrescriptions, recentConsultations, reports, unreadNotifications] = await Promise.all([
    db.one(
      `SELECT
         (SELECT COUNT(*)::int FROM appointments
           WHERE doctor_id = $1 AND status IN ('PENDING','RESCHEDULE_REQUESTED')) AS pending_requests,
         (SELECT COUNT(*)::int FROM appointments
           WHERE doctor_id = $1 AND appointment_date = $2::date) AS today_appointments,
         (SELECT COUNT(*)::int FROM (
            SELECT patient_user_id AS patient_id FROM doctor_patients
             WHERE doctor_id = $1 AND COALESCE(authorization_status, '') <> 'DENIED'
            UNION
            SELECT a.user_id AS patient_id FROM appointments a
             WHERE a.doctor_id = $1
               AND NOT EXISTS (
                 SELECT 1 FROM doctor_patients denied
                  WHERE denied.doctor_id = $1
                    AND denied.patient_user_id = a.user_id
                    AND denied.authorization_status = 'DENIED'
               )
          ) patients) AS total_patients`,
      [doctor.id, today],
    ),
    listPrescriptions(userId, undefined, 5).catch(() => []),
    listConsultations(userId, undefined, 5).catch(() => []),
    listPatientReports(userId, {}).catch(() => []),
    getUnreadNotificationCount(userId, authorization).catch(() => 0),
  ]);
  return {
    pendingRequests: Number(counts?.pending_requests ?? 0),
    todayAppointments: Number(counts?.today_appointments ?? 0),
    totalPatients: Number(counts?.total_patients ?? 0),
    unreadNotifications: Number(unreadNotifications ?? 0),
    sharedReports: reports.filter((report) => report.accessStatus === 'GRANTED').length,
    recentPrescriptions,
    recentConsultations,
  };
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
    isRead: Boolean(row.isRead ?? row.is_read),
    createdAt: isoString(row.createdAt ?? row.created_at),
    link: row.link ?? undefined,
  };
}

function notificationServiceError(message = 'Notification service is unavailable.') {
  return new AppError(503, 'NOTIFICATION_SERVICE_UNAVAILABLE', message);
}

async function callNotificationService(
  method: 'GET' | 'PATCH' | 'POST',
  path: string,
  authorization: string,
  body?: Record<string, unknown>,
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.internalCallTimeoutMs);
  try {
    const response = await fetch(`${config.notificationServiceUrl}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: authorization,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null) as Record<string, any> | null;
    if (response.status === 404) {
      throw notFound(payload?.error?.message ?? 'Notification not found.');
    }
    if (response.status === 400) {
      throw badRequest(payload?.error?.message ?? 'Invalid notification request.');
    }
    if (!response.ok) throw notificationServiceError();
    return payload ?? {};
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw notificationServiceError();
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchDoctorNotifications(authorization: string, limit = 100) {
  const payload = await callNotificationService(
    'GET',
    `/api/v1/doctor/notifications?page=1&limit=${Math.max(1, Math.min(100, limit))}`,
    authorization,
  );
  const items = Array.isArray(payload.data) ? payload.data : [];
  const metaUnread = Number(payload.meta?.unreadCount);
  return {
    items,
    unreadCount: Number.isFinite(metaUnread)
      ? metaUnread
      : items.filter((item) => !Boolean(item?.isRead ?? item?.is_read)).length,
  };
}

export async function listNotifications(
  userId: string,
  query: Record<string, unknown> = {},
  authorization = '',
) {
  await resolveDoctorForUser(userId);
  const { items } = await fetchDoctorNotifications(authorization, 100);
  const unreadOnly = ['1', 'true', 'yes', 'unread'].includes(String(query.unread ?? query.filter ?? query.status ?? '').toLowerCase());
  const category = query.category ? String(query.category).toUpperCase() : '';
  return items
    .map(mapDoctorNotification)
    .filter((item) => !unreadOnly || !item.isRead)
    .filter((item) => !category || item.category === category);
}

export async function getUnreadNotificationCount(userId: string, authorization = '') {
  await resolveDoctorForUser(userId);
  const { unreadCount } = await fetchDoctorNotifications(authorization, 1);
  return unreadCount;
}

export async function markNotificationRead(userId: string, id: string, authorization = '') {
  await resolveDoctorForUser(userId);
  assertUuid(id, 'notification id');
  const payload = await callNotificationService(
    'PATCH',
    `/api/v1/doctor/notifications/${encodeURIComponent(id)}/read`,
    authorization,
  );
  return payload.data ?? { id, isRead: true };
}

export async function markAllNotificationsRead(userId: string, authorization = '') {
  await resolveDoctorForUser(userId);
  const payload = await callNotificationService(
    'PATCH',
    '/api/v1/doctor/notifications/read-all',
    authorization,
  );
  return payload.data ?? { updated: true };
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
