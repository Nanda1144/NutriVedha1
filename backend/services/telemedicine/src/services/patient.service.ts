import { AppError, callInternal, conflict, db, forbidden, notFound, badRequest } from '@nutrivedha/shared';
import { config } from '../config/env.js';
import {
  assertUuid,
  auditEvent,
  canonicalMode,
  dateOnly,
  isUuid,
  isValidDateString,
  isoString,
  parseConsultationMode,
  patientReference,
  resolveDoctorForUser,
  sendNotification,
  throwDbConflict,
} from '../helpers.js';

const PATIENT_SELECT = `
  WITH patient_ids AS (
    SELECT patient_user_id AS id FROM doctor_patients
     WHERE doctor_id = $1 AND authorization_status <> 'DENIED'
    UNION
    SELECT a.user_id AS id FROM appointments a
     WHERE a.doctor_id = $1
       AND NOT EXISTS (
         SELECT 1 FROM doctor_patients denied
          WHERE denied.doctor_id = $1
            AND denied.patient_user_id = a.user_id
            AND denied.authorization_status = 'DENIED'
       )
  )
  SELECT u.id, u.full_name, u.email, u.phone,
         up.gender, up.date_of_birth, up.primary_dosha, up.blood_group, up.avatar_url,
         (SELECT ua.city FROM user_addresses ua WHERE ua.user_id = u.id ORDER BY ua.is_default DESC NULLS LAST LIMIT 1) AS city,
         prefs.allergies, diet.health_conditions AS chronic_conditions,
         dp.authorization_status, dp.authorization_note, dp.authorized_at,
         COALESCE(dp.last_visit_at, (SELECT MAX(a.appointment_date)::timestamptz FROM appointments a WHERE a.doctor_id = $1 AND a.user_id = u.id AND a.status = 'COMPLETED')) AS last_visit_at,
         COALESCE(NULLIF(dp.total_visits, 0), (SELECT COUNT(*) FROM appointments a WHERE a.doctor_id = $1 AND a.user_id = u.id AND a.status IN ('COMPLETED','CONFIRMED')))::int AS total_visits,
         COALESCE(dp.primary_concern, (SELECT a.reason FROM appointments a WHERE a.doctor_id = $1 AND a.user_id = u.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1)) AS primary_concern
  FROM patient_ids p
  JOIN users u ON u.id = p.id
  LEFT JOIN user_profiles up ON up.user_id = u.id
  LEFT JOIN user_preferences prefs ON prefs.user_id = u.id
  LEFT JOIN dietary_profiles diet ON diet.patient_user_id = u.id
  LEFT JOIN doctor_patients dp ON dp.doctor_id = $1 AND dp.patient_user_id = u.id
`;

function calcAge(dob: unknown): number {
  if (!dob) return 0;
  const birth = new Date(String(dob));
  if (Number.isNaN(birth.getTime())) return 0;
  const now = new Date();
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - birth.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < birth.getUTCDate())) age -= 1;
  return Math.max(0, age);
}

function mapGender(value: unknown): 'Female' | 'Male' | 'Other' {
  const raw = String(value ?? '').toLowerCase();
  if (raw.startsWith('f')) return 'Female';
  if (raw.startsWith('m')) return 'Male';
  return 'Other';
}

export function mapDoctorPatient(row: Record<string, any>) {
  const status = String(row.authorization_status ?? '').trim().toUpperCase();
  const authorized = status === 'AUTHORIZED' || (!status && Boolean(row.authorized_at));
  const allergies = authorized && Array.isArray(row.allergies) ? row.allergies : [];
  const conditions = authorized && Array.isArray(row.chronic_conditions) ? row.chronic_conditions : [];
  return {
    id: row.id,
    reference: patientReference(row.id),
    fullName: row.full_name ?? '',
    age: calcAge(row.date_of_birth),
    gender: mapGender(row.gender),
    avatarUrl: row.avatar_url ?? undefined,
    city: row.city ?? '',
    phone: authorized ? (row.phone ?? '') : '',
    email: authorized ? (row.email ?? '') : '',
    dosha: authorized ? (row.primary_dosha ?? undefined) : undefined,
    bloodGroup: authorized ? (row.blood_group ?? undefined) : undefined,
    allergies,
    conditions,
    authorized,
    authorizationNote: row.authorization_note ?? undefined,
    lastVisit: row.last_visit_at ? dateOnly(row.last_visit_at) : undefined,
    totalVisits: Number(row.total_visits ?? 0),
    primaryConcern: row.primary_concern ?? '',
  };
}

export async function listPatients(userId: string, query: { accessFilter?: string }) {
  const doctor = await resolveDoctorForUser(userId);
  const filter = String(query.accessFilter ?? 'ALL').trim().toUpperCase() || 'ALL';
  if (!['ALL', 'AUTHORIZED', 'LIMITED'].includes(filter)) {
    throw badRequest('accessFilter must be one of ALL, AUTHORIZED, LIMITED.');
  }
  const rows = await db.many(
    `${PATIENT_SELECT} ORDER BY COALESCE(dp.last_visit_at, u.created_at) DESC, u.full_name ASC, u.id ASC`,
    [doctor.id],
  );
  let mapped = rows.map(mapDoctorPatient);
  if (filter === 'AUTHORIZED') mapped = mapped.filter((patient) => patient.authorized);
  else if (filter === 'LIMITED') mapped = mapped.filter((patient) => !patient.authorized);
  return mapped;
}

export async function getPatient(userId: string, patientId: string) {
  const doctor = await resolveDoctorForUser(userId);
  if (!isUuid(patientId)) throw notFound('Patient not found.');
  const row = await db.one(`${PATIENT_SELECT} WHERE u.id = $2 LIMIT 1`, [doctor.id, patientId]);
  if (!row) throw notFound('Patient not found or not associated with your practice.');
  return mapDoctorPatient(row);
}

async function assertPatientRelationship(doctorId: string, patientId: string) {
  if (!isUuid(patientId)) throw notFound('Patient not found.');
  const row = await db.one(
    `SELECT 1 AS ok FROM doctor_patients WHERE doctor_id = $1 AND patient_user_id = $2
     UNION ALL
     SELECT 1 AS ok FROM appointments WHERE doctor_id = $1 AND user_id = $2 LIMIT 1`,
    [doctorId, patientId],
  );
  if (!row) throw forbidden('You do not have access to this patient.');
  const relationship = await db.one(
    `SELECT authorization_status FROM doctor_patients WHERE doctor_id = $1 AND patient_user_id = $2`,
    [doctorId, patientId],
  );
  if (relationship && String(relationship.authorization_status ?? '').toUpperCase() === 'DENIED') {
    throw forbidden('Patient has denied access to their records.');
  }
}

function mapPatientNote(row: Record<string, any>) {
  return {
    id: row.id,
    patientId: row.patient_id,
    date: dateOnly(row.note_date),
    text: row.note_text,
    author: row.author ?? '',
  };
}

export async function listPatientNotes(userId: string, patientId: string) {
  const doctor = await resolveDoctorForUser(userId);
  await assertPatientRelationship(doctor.id, patientId);
  const rows = await db.many(
    `SELECT * FROM patient_notes WHERE doctor_id = $1 AND patient_id = $2 ORDER BY created_at DESC, id DESC`,
    [doctor.id, patientId],
  );
  return rows.map(mapPatientNote);
}

export async function addPatientNote(userId: string, patientId: string, text: string) {
  const doctor = await resolveDoctorForUser(userId);
  await assertPatientRelationship(doctor.id, patientId);
  if (typeof text !== 'string' || !text.trim()) throw badRequest('Note text is required.');
  const normalized = text.trim();
  if (normalized.length > 10000) throw badRequest('Note text must be at most 10000 characters.');
  const row = await db.one(
    `INSERT INTO patient_notes (doctor_id, patient_id, note_text, author) VALUES ($1,$2,$3,$4) RETURNING *`,
    [doctor.id, patientId, normalized, doctor.full_name ?? 'Doctor'],
  );
  await auditEvent(userId, 'DOCTOR', 'PATIENT_NOTE_ADDED', 'patient_note', row!.id, 'Doctor added a clinical note.', {
    patientId,
  });
  return mapPatientNote(row!);
}

function mapReportCategory(reportType: unknown): string {
  const value = String(reportType ?? '').trim().toLowerCase();
  if (value.includes('blood')) return 'Blood Test';
  if (value.includes('prescription')) return 'Medical Prescription';
  if (value.includes('scan') || value.includes('x-ray') || value.includes('xray') || value.includes('mri') || value.includes('ct')) return 'Scan Report';
  if (value.includes('diagnostic')) return 'Diagnostic Report';
  return 'General Health Report';
}

function mapFileType(fileName: unknown, existing?: unknown): 'pdf' | 'image' {
  const value = String(existing ?? '').trim().toLowerCase();
  if (value.includes('pdf')) return 'pdf';
  if (value.includes('image') || value.includes('jpeg') || value.includes('jpg') || value.includes('png') || value.includes('webp')) return 'image';
  if (value === 'pdf' || value === 'image') return value;
  return String(fileName ?? '').trim().toLowerCase().endsWith('.pdf') ? 'pdf' : 'image';
}

export async function listPatientReports(userId: string, query: { patientId?: string; category?: string }) {
  const doctor = await resolveDoctorForUser(userId);
  let patientIds: string[];
  if (query.patientId) {
    await assertPatientRelationship(doctor.id, query.patientId);
    patientIds = [query.patientId];
  } else {
    const rows = await db.many(
      `SELECT DISTINCT patient_user_id::text AS id FROM doctor_patients
        WHERE doctor_id = $1 AND authorization_status <> 'DENIED'
       UNION
       SELECT DISTINCT a.user_id::text AS id FROM appointments a
        WHERE a.doctor_id = $1
          AND NOT EXISTS (
            SELECT 1 FROM doctor_patients denied
             WHERE denied.doctor_id = $1
               AND denied.patient_user_id = a.user_id
               AND denied.authorization_status = 'DENIED'
          )`,
      [doctor.id],
    );
    patientIds = rows.map((row) => String(row.id));
  }
  if (!patientIds.length) return [];
  const baseUrl = config.medicalServiceUrl;
  const responses = await Promise.all(
    patientIds.map((patientId) =>
      callInternal<{ success?: boolean; data?: Record<string, any>[] }>(
        baseUrl,
        `/internal/medical/reports?patientId=${encodeURIComponent(patientId)}&providerType=DOCTOR&providerId=${encodeURIComponent(doctor.id)}`,
        { method: 'GET' },
      ).then((response) => ({ patientId, response })),
    ),
  );
  const results: Record<string, any>[] = [];
  for (const { patientId, response } of responses) {
    if (Array.isArray(response?.data)) {
      for (const report of response.data) results.push({ ...report, patientId });
    }
  }
  const patientRows = await db.many(`SELECT id::text AS id, full_name FROM users WHERE id::text = ANY($1::text[])`, [patientIds]);
  const nameById = new Map(patientRows.map((row) => [String(row.id), String(row.full_name ?? '')]));
  const requestedCategoryRaw = String(query.category ?? '').trim();
  const requestedCategory = requestedCategoryRaw && requestedCategoryRaw.toLowerCase() !== 'all' ? requestedCategoryRaw : undefined;
  const mapped = results
    .map((report) => {
      const rawStatus = String(report.accessStatus ?? report.grantStatus ?? 'DENIED').trim().toUpperCase();
      const accessStatus = rawStatus === 'GRANTED' ? 'GRANTED' : rawStatus === 'EXPIRED' ? 'EXPIRED' : 'DENIED';
      const category = report.category ? mapReportCategory(report.category) : mapReportCategory(report.reportType);
      return {
        id: report.id,
        patientId: report.patientId,
        patientName: nameById.get(String(report.patientId)) ?? '',
        patientReference: patientReference(String(report.patientId)),
        title: report.title ?? report.reportTitle ?? 'Medical Report',
        category,
        uploadedAt: isoString(report.uploadedAt ?? report.dateUploaded),
        reportDate: dateOnly(report.reportDate ?? report.uploadedAt ?? report.dateUploaded),
        accessStatus,
        accessNote: report.accessNote ?? undefined,
        fileName: report.fileName ?? 'report',
        fileType: mapFileType(report.fileName, report.fileType),
        previewSnippet: accessStatus === 'GRANTED' ? (report.previewSnippet ?? '') : undefined,
        notes: report.notes ?? undefined,
      };
    })
    .filter(
      (report) =>
        !requestedCategory || report.category.toLowerCase() === requestedCategory.toLowerCase(),
    );
  mapped.sort((a, b) => String(b.uploadedAt ?? '').localeCompare(String(a.uploadedAt ?? '')));
  return mapped;
}

export async function downloadPatientReport(userId: string, reportId: string) {
  const doctor = await resolveDoctorForUser(userId);
  assertUuid(reportId, 'reportId');
  const token = process.env.INTERNAL_SERVICE_TOKEN ?? '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.internalCallTimeoutMs);
  let response: globalThis.Response;
  try {
    response = await fetch(
      `${config.medicalServiceUrl}/internal/medical/reports/${encodeURIComponent(reportId)}?providerType=DOCTOR&providerId=${encodeURIComponent(doctor.id)}`,
      {
        method: 'GET',
        headers: token ? { 'x-internal-service-token': token } : {},
        signal: controller.signal,
      },
    );
  } catch {
    throw new AppError(502, 'DEPENDENCY_UNAVAILABLE', 'Medical service is unavailable.');
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 403) {
    throw forbidden('Patient consent is not active for this report.');
  }
  if (response.status === 404) {
    throw notFound('Medical report not found.');
  }
  if (response.status === 400) {
    throw badRequest('Invalid report identifier.');
  }
  if (!response.ok) {
    throw new AppError(502, 'DEPENDENCY_UNAVAILABLE', 'Medical service is unavailable.');
  }
  const contentType = (response.headers.get('content-type') ?? 'application/octet-stream').split(';')[0].trim();
  const disposition = response.headers.get('content-disposition') ?? '';
  const nameMatch = /filename="?([^";]+)"?/i.exec(disposition);
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    contentType,
    fileName: nameMatch?.[1] ?? 'report',
  };
}

function mapConsultation(row: Record<string, any>) {
  return {
    id: row.id,
    reference: row.reference,
    appointmentRef: row.appointment_ref ?? '',
    patientId: row.patient_id,
    patientName: row.patient_name ?? '',
    patientReference: patientReference(row.patient_id),
    date: dateOnly(row.date ?? row.consultation_date),
    mode: canonicalMode(row.mode),
    summary: row.summary ?? '',
    notes: row.notes ?? '',
    prescriptionRef: row.prescription_ref ?? undefined,
    followUp: row.follow_up ?? '',
  };
}

export async function listConsultations(userId: string, patientId?: string, limit?: number) {
  const doctor = await resolveDoctorForUser(userId);
  const params: unknown[] = [doctor.id];
  let where = `c.doctor_id = $1
    AND NOT EXISTS (
      SELECT 1 FROM doctor_patients denied
       WHERE denied.doctor_id = c.doctor_id
         AND denied.patient_user_id = c.patient_id
         AND denied.authorization_status = 'DENIED'
    )`;
  if (patientId) {
    assertUuid(patientId, 'patientId');
    await assertPatientRelationship(doctor.id, patientId);
    params.push(patientId);
    where += ` AND c.patient_id = $${params.length}`;
  }
  let sql = `SELECT c.*, u.full_name AS patient_name
      FROM consultations c
      JOIN users u ON u.id = c.patient_id
     WHERE ${where}
     ORDER BY c.consultation_date DESC, c.created_at DESC, c.id DESC`;
  if (limit !== undefined) {
    params.push(Math.max(1, Math.min(100, Math.trunc(limit))));
    sql += ` LIMIT $${params.length}`;
  }
  const rows = await db.many(sql, params);
  return rows.map(mapConsultation);
}

export async function createConsultation(
  userId: string,
  body: {
    appointmentId?: string;
    appointmentRef?: string;
    summary: string;
    notes?: string;
    followUp?: string;
    prescriptionRef?: string;
    mode?: string;
    date?: string;
  },
) {
  const doctor = await resolveDoctorForUser(userId);
  if (typeof body.summary !== 'string' || !body.summary.trim()) throw badRequest('Consultation summary is required.');
  const summary = body.summary.trim();
  if (summary.length > 20000) throw badRequest('Consultation summary must be at most 20000 characters.');
  const appointmentId = typeof body.appointmentId === 'string' && body.appointmentId.trim() ? body.appointmentId.trim() : undefined;
  const appointmentRef = typeof body.appointmentRef === 'string' && body.appointmentRef.trim() ? body.appointmentRef.trim() : undefined;
  if (!appointmentId && !appointmentRef) throw badRequest('appointmentId or appointmentRef is required.');
  if (appointmentId) assertUuid(appointmentId, 'appointmentId');
  if (appointmentId && appointmentId.length > 64) throw badRequest('Invalid appointmentId.');
  if (appointmentRef && appointmentRef.length > 100) throw badRequest('Invalid appointmentRef.');
  if (body.date !== undefined && !isValidDateString(body.date)) throw badRequest('Invalid consultation date.');
  const date = body.date ?? new Date().toISOString().slice(0, 10);
  const notes = body.notes === undefined ? '' : String(body.notes).trim();
  const followUp = body.followUp === undefined ? '' : String(body.followUp).trim();
  const prescriptionRef = body.prescriptionRef === undefined ? null : String(body.prescriptionRef).trim() || null;
  if (notes.length > 20000) throw badRequest('notes must be at most 20000 characters.');
  if (followUp.length > 2000) throw badRequest('followUp must be at most 2000 characters.');
  if (prescriptionRef && prescriptionRef.length > 100) throw badRequest('prescriptionRef must be at most 100 characters.');

  let created: Record<string, any>;
  let appointment: Record<string, any>;
  try {
    const result = await db.transaction(async (client) => {
      const appointmentResult = appointmentId
        ? await client.query(
            `SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2 FOR UPDATE`,
            [appointmentId, doctor.id],
          )
        : await client.query(
            `SELECT * FROM appointments WHERE reference = $1 AND doctor_id = $2 FOR UPDATE`,
            [appointmentRef, doctor.id],
          );
      const lockedAppointment = appointmentResult.rows[0];
      if (!lockedAppointment) throw notFound('Appointment not found for this doctor.');
      if (!['CONFIRMED', 'COMPLETED'].includes(String(lockedAppointment.status ?? '').toUpperCase())) {
        throw conflict('Only confirmed or completed appointments can be documented in a consultation.');
      }
      const duplicate = await client.query(
        `SELECT id FROM consultations WHERE appointment_id = $1 LIMIT 1`,
        [lockedAppointment.id],
      );
      if (duplicate.rows[0]) {
        throw conflict('A consultation already exists for this appointment.');
      }
      const mode = parseConsultationMode(body.mode ?? lockedAppointment.mode);
      const inserted = await client.query(
        `INSERT INTO consultations
           (appointment_id, appointment_ref, doctor_id, patient_id, consultation_date, date, mode, summary, notes, follow_up, prescription_ref)
         VALUES ($1,$2,$3,$4,NOW(),$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [
          lockedAppointment.id,
          lockedAppointment.reference,
          doctor.id,
          lockedAppointment.user_id,
          date,
          mode,
          summary,
          notes,
          followUp,
          prescriptionRef,
        ],
      );
      const wasCompleted = String(lockedAppointment.status ?? '').toUpperCase() === 'COMPLETED';
      await client.query(
        `UPDATE appointments
            SET status = 'COMPLETED',
                completed_at = COALESCE(completed_at, NOW()),
                updated_at = NOW()
          WHERE id = $1 AND doctor_id = $2`,
        [lockedAppointment.id, doctor.id],
      );
      await client.query(
        `INSERT INTO doctor_patients (doctor_id, patient_user_id, authorization_status, last_visit_at, total_visits)
         VALUES ($1,$2,'LIMITED',NOW(),$3)
         ON CONFLICT (doctor_id, patient_user_id) DO UPDATE
           SET last_visit_at = NOW(),
               total_visits = doctor_patients.total_visits + $3,
               updated_at = NOW()`,
        [doctor.id, lockedAppointment.user_id, wasCompleted ? 0 : 1],
      );
      return { inserted: inserted.rows[0], lockedAppointment };
    });
    created = result.inserted;
    appointment = result.lockedAppointment;
  } catch (error) {
    throwDbConflict(error, 'A consultation already exists for this appointment.');
  }
  const patient = await db.one(`SELECT full_name FROM users WHERE id = $1`, [appointment.user_id]);
  const mapped = mapConsultation({ ...created, patient_name: patient?.full_name ?? '' });
  await sendNotification('USER', appointment.user_id, {
    type: 'CONSULTATION_COMPLETED',
    category: 'REMINDER',
    title: 'Consultation summary available',
    message: `Your consultation summary from ${doctor.full_name ?? 'your doctor'} is now available.`,
    link: '/user/appointments',
    metadata: {
      appointmentId: appointment.id,
      appointmentRef: appointment.reference,
      consultationId: created.id,
      consultationRef: created.reference,
    },
  });
  await auditEvent(userId, 'DOCTOR', 'CONSULTATION_CREATED', 'consultation', created.id, 'Doctor completed a consultation.', {
    appointmentId: appointment.id,
    appointmentRef: appointment.reference,
    patientId: appointment.user_id,
    mode: mapped.mode,
    date: mapped.date,
  });
  return mapped;
}

function mapMedicine(row: Record<string, any>) {
  return {
    id: row.id,
    name: row.name,
    dosage: row.dosage,
    frequency: row.frequency ?? '',
    duration: row.duration ?? '',
    instructions: row.instructions ?? '',
  };
}

function validateMedicines(medicines: unknown): Array<{ name: string; dosage: string; frequency: string; duration: string; instructions: string }> {
  if (!Array.isArray(medicines) || medicines.length === 0) throw badRequest('At least one medicine is required.');
  return medicines.map((item, index) => {
    const medicine = item as Record<string, unknown>;
    const name = String(medicine.name ?? '').trim();
    const dosage = String(medicine.dosage ?? '').trim();
    if (!name) throw badRequest(`Medicine ${index + 1}: name is required.`);
    if (name.length > 200) throw badRequest(`Medicine ${index + 1}: name must be at most 200 characters.`);
    if (!dosage) throw badRequest(`Medicine ${index + 1}: dosage is required.`);
    const frequency = String(medicine.frequency ?? '').trim();
    const duration = String(medicine.duration ?? '').trim();
    const instructions = String(medicine.instructions ?? '').trim();
    if (dosage.length > 120) throw badRequest(`Medicine ${index + 1}: dosage must be at most 120 characters.`);
    if (frequency.length > 120) throw badRequest(`Medicine ${index + 1}: frequency must be at most 120 characters.`);
    if (duration.length > 120) throw badRequest(`Medicine ${index + 1}: duration must be at most 120 characters.`);
    if (instructions.length > 1000) throw badRequest(`Medicine ${index + 1}: instructions must be at most 1000 characters.`);
    return {
      name,
      dosage,
      frequency,
      duration,
      instructions,
    };
  });
}

async function buildPrescriptions(rows: Record<string, any>[]) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const meds = await db.many(
    `SELECT * FROM prescription_medicines WHERE prescription_id = ANY($1::uuid[]) ORDER BY display_order ASC, created_at ASC`,
    [ids],
  );
  const grouped = new Map<string, Record<string, any>[]>();
  for (const med of meds) {
    const key = String(med.prescription_id);
    const list = grouped.get(key) ?? [];
    list.push(mapMedicine(med));
    grouped.set(key, list);
  }
  return rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    patientId: row.patient_id,
    patientName: row.patient_name ?? '',
    patientReference: patientReference(row.patient_id),
    consultationRef: row.consultation_ref ?? undefined,
    date: dateOnly(row.date),
    diagnosis: row.diagnosis ?? '',
    medicines: grouped.get(String(row.id)) ?? [],
    advice: row.advice ?? '',
    followUp: row.follow_up ?? '',
    status: row.status,
    notes: row.notes ?? undefined,
  }));
}

const PRESCRIPTION_SELECT = `SELECT p.*, u.full_name AS patient_name FROM prescriptions p JOIN users u ON u.id = p.patient_id`;

function normalizePrescriptionStatus(value: unknown, fallback = 'DRAFT'): 'DRAFT' | 'COMPLETED' {
  const status = String(value ?? fallback).trim().toUpperCase();
  if (!['DRAFT', 'COMPLETED'].includes(status)) throw badRequest('status must be DRAFT or COMPLETED.');
  return status as 'DRAFT' | 'COMPLETED';
}

function prescriptionDate(value: unknown, fallback?: string): string {
  if (value === undefined || value === null || value === '') {
    if (fallback) return fallback;
    return new Date().toISOString().slice(0, 10);
  }
  const normalized = String(value).trim();
  if (!isValidDateString(normalized)) throw badRequest('Invalid prescription date.');
  return normalized;
}

function prescriptionText(value: unknown, fallback = ''): string {
  return value === undefined ? fallback : String(value ?? '').trim();
}

async function resolvePrescriptionConsultation(
  doctorId: string,
  patientId: string,
  consultationIdInput: unknown,
  consultationRefInput: unknown,
) {
  const consultationId = consultationIdInput === undefined || consultationIdInput === null || consultationIdInput === ''
    ? null
    : assertUuid(consultationIdInput, 'consultationId');
  let consultationRef = consultationRefInput === undefined || consultationRefInput === null
    ? null
    : String(consultationRefInput).trim() || null;
  if (consultationRef && consultationRef.length > 60) throw badRequest('consultationRef must be at most 60 characters.');
  if (consultationId) {
    const consultation = await db.one(
      `SELECT id, reference, patient_id FROM consultations WHERE id = $1 AND doctor_id = $2`,
      [consultationId, doctorId],
    );
    if (!consultation) throw notFound('Consultation not found.');
    if (String(consultation.patient_id) !== patientId) {
      throw badRequest('Consultation does not belong to the selected patient.');
    }
    consultationRef = consultation.reference;
  }
  return { consultationId, consultationRef };
}

export async function listPrescriptions(userId: string, patientId?: string, limit?: number) {
  const doctor = await resolveDoctorForUser(userId);
  const params: unknown[] = [doctor.id];
  let where = `p.doctor_id = $1
    AND NOT EXISTS (
      SELECT 1 FROM doctor_patients denied
       WHERE denied.doctor_id = p.doctor_id
         AND denied.patient_user_id = p.patient_id
         AND denied.authorization_status = 'DENIED'
    )`;
  if (patientId) {
    assertUuid(patientId, 'patientId');
    await assertPatientRelationship(doctor.id, patientId);
    params.push(patientId);
    where += ` AND p.patient_id = $${params.length}`;
  }
  let sql = `${PRESCRIPTION_SELECT} WHERE ${where} ORDER BY p.created_at DESC, p.id DESC`;
  if (limit !== undefined) {
    params.push(Math.max(1, Math.min(100, Math.trunc(limit))));
    sql += ` LIMIT $${params.length}`;
  }
  const rows = await db.many(sql, params);
  return buildPrescriptions(rows);
}

export async function createPrescription(userId: string, body: Record<string, any>) {
  const doctor = await resolveDoctorForUser(userId);
  const patientId = assertUuid(body.patientId, 'patientId');
  await assertPatientRelationship(doctor.id, patientId);
  const diagnosis = String(body.diagnosis ?? '').trim();
  if (!diagnosis) throw badRequest('Diagnosis is required.');
  const medicines = validateMedicines(body.medicines);
  const status = normalizePrescriptionStatus(body.status);
  const date = prescriptionDate(body.date);
  const consultation = await resolvePrescriptionConsultation(
    doctor.id,
    patientId,
    body.consultationId,
    body.consultationRef,
  );
  const advice = prescriptionText(body.advice);
  const followUp = prescriptionText(body.followUp);
  if (followUp.length > 255) throw badRequest('followUp must be at most 255 characters.');
  const notes = prescriptionText(body.notes) || null;
  const created = await db.transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO prescriptions
         (doctor_id, patient_id, consultation_id, consultation_ref, date, diagnosis, advice, follow_up, status, notes, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::varchar,$10, CASE WHEN $9::text = 'COMPLETED' THEN NOW() ELSE NULL END)
       RETURNING id`,
      [
        doctor.id,
        patientId,
        consultation.consultationId,
        consultation.consultationRef,
        date,
        diagnosis,
        advice,
        followUp,
        status,
        notes,
      ],
    );
    const prescriptionId = inserted.rows[0].id as string;
    for (let i = 0; i < medicines.length; i += 1) {
      const med = medicines[i];
      await client.query(
        `INSERT INTO prescription_medicines (prescription_id, name, dosage, frequency, duration, instructions, display_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [prescriptionId, med.name, med.dosage, med.frequency, med.duration, med.instructions, i],
      );
    }
    return prescriptionId;
  });
  const rows = await db.many(`${PRESCRIPTION_SELECT} WHERE p.id = $1`, [created]);
  const mapped = (await buildPrescriptions(rows))[0];
  await auditEvent(userId, 'DOCTOR', 'PRESCRIPTION_CREATED', 'prescription', created, 'Doctor created a prescription.', {
    patientId,
    status,
  });
  if (status === 'COMPLETED') {
    await sendNotification('USER', patientId, {
      type: 'PRESCRIPTION_READY',
      category: 'REMINDER',
      title: 'New prescription available',
      message: `A prescription from ${doctor.full_name ?? 'your doctor'} is available.`,
      link: '/user/appointments',
      metadata: { prescriptionId: created, prescriptionRef: mapped.reference },
    });
  }
  return mapped;
}

export async function updatePrescription(userId: string, id: string, body: Record<string, any>) {
  const doctor = await resolveDoctorForUser(userId);
  assertUuid(id, 'prescription id');
  const medicines = body.medicines !== undefined ? validateMedicines(body.medicines) : null;
  if (body.status !== undefined) normalizePrescriptionStatus(body.status);
  await db.transaction(async (client) => {
    const existingResult = await client.query(
      `SELECT * FROM prescriptions WHERE id = $1 AND doctor_id = $2 FOR UPDATE`,
      [id, doctor.id],
    );
    const existing = existingResult.rows[0];
    if (!existing) throw notFound('Prescription not found.');
    if (String(existing.status).toUpperCase() === 'COMPLETED') {
      throw conflict('Completed prescriptions cannot be edited.');
    }
    const patientId = body.patientId !== undefined ? assertUuid(body.patientId, 'patientId') : String(existing.patient_id);
    if (patientId !== String(existing.patient_id)) throw badRequest('The patient on a prescription cannot be changed.');
    await assertPatientRelationship(doctor.id, patientId);
    const diagnosis = body.diagnosis !== undefined ? String(body.diagnosis).trim() : String(existing.diagnosis ?? '');
    if (!diagnosis) throw badRequest('Diagnosis is required.');
    const status = normalizePrescriptionStatus(body.status, existing.status);
    const date = prescriptionDate(body.date, dateOnly(existing.date));
    const consultationIdInput = body.consultationId !== undefined ? body.consultationId : existing.consultation_id;
    const consultationRefInput = body.consultationRef !== undefined ? body.consultationRef : existing.consultation_ref;
    const consultation = await resolvePrescriptionConsultation(
      doctor.id,
      patientId,
      consultationIdInput,
      consultationRefInput,
    );
    const advice = prescriptionText(body.advice, String(existing.advice ?? ''));
    const followUp = prescriptionText(body.followUp, String(existing.follow_up ?? ''));
    if (followUp.length > 255) throw badRequest('followUp must be at most 255 characters.');
    const notes = body.notes !== undefined
      ? prescriptionText(body.notes) || null
      : existing.notes ?? null;
    await client.query(
      `UPDATE prescriptions SET date=$2, diagnosis=$3, advice=$4, follow_up=$5, status=$6::varchar, notes=$7,
         consultation_id=$8, consultation_ref=$9,
         completed_at = CASE WHEN $6::text = 'COMPLETED' THEN COALESCE(completed_at, NOW()) ELSE NULL END,
         updated_at = NOW()
       WHERE id = $1 AND doctor_id = $10`,
      [
        id,
        date,
        diagnosis,
        advice,
        followUp,
        status,
        notes,
        consultation.consultationId,
        consultation.consultationRef,
        doctor.id,
      ],
    );
    if (medicines) {
      await client.query(`DELETE FROM prescription_medicines WHERE prescription_id = $1`, [id]);
      for (let i = 0; i < medicines.length; i += 1) {
        const med = medicines[i];
        await client.query(
          `INSERT INTO prescription_medicines (prescription_id, name, dosage, frequency, duration, instructions, display_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [id, med.name, med.dosage, med.frequency, med.duration, med.instructions, i],
        );
      }
    }
  });
  const rows = await db.many(`${PRESCRIPTION_SELECT} WHERE p.id = $1`, [id]);
  const mapped = (await buildPrescriptions(rows))[0];
  await auditEvent(userId, 'DOCTOR', 'PRESCRIPTION_UPDATED', 'prescription', id, 'Doctor updated a prescription.');
  return mapped;
}

export async function deletePrescription(userId: string, id: string) {
  const doctor = await resolveDoctorForUser(userId);
  assertUuid(id, 'prescription id');
  const existing = await db.one(`SELECT * FROM prescriptions WHERE id = $1 AND doctor_id = $2`, [id, doctor.id]);
  if (!existing) throw notFound('Prescription not found.');
  await assertPatientRelationship(doctor.id, String(existing.patient_id));
  const deleted = await db.one(`DELETE FROM prescriptions WHERE id = $1 AND doctor_id = $2 RETURNING id`, [id, doctor.id]);
  if (!deleted) throw notFound('Prescription not found.');
  await auditEvent(userId, 'DOCTOR', 'PRESCRIPTION_DELETED', 'prescription', id, 'Doctor deleted a prescription.');
}

export async function completePrescription(userId: string, id: string) {
  const doctor = await resolveDoctorForUser(userId);
  assertUuid(id, 'prescription id');
  const existing = await db.one(`SELECT * FROM prescriptions WHERE id = $1 AND doctor_id = $2`, [id, doctor.id]);
  if (!existing) throw notFound('Prescription not found.');
  await assertPatientRelationship(doctor.id, String(existing.patient_id));
  if (String(existing.status).toUpperCase() !== 'COMPLETED') {
    await db.query(
      `UPDATE prescriptions SET status = 'COMPLETED', completed_at = COALESCE(completed_at, NOW()), updated_at = NOW()
        WHERE id = $1 AND doctor_id = $2`,
      [id, doctor.id],
    );
  }
  const rows = await db.many(`${PRESCRIPTION_SELECT} WHERE p.id = $1`, [id]);
  const mapped = (await buildPrescriptions(rows))[0];
  if (String(existing.status).toUpperCase() !== 'COMPLETED') {
    await sendNotification('USER', existing.patient_id, {
      type: 'PRESCRIPTION_READY',
      category: 'REMINDER',
      title: 'New prescription available',
      message: `A prescription from ${doctor.full_name ?? 'your doctor'} is available.`,
      link: '/user/appointments',
      metadata: { prescriptionId: id, prescriptionRef: mapped.reference },
    });
    await auditEvent(userId, 'DOCTOR', 'PRESCRIPTION_COMPLETED', 'prescription', id, 'Doctor finalized a prescription.');
  }
  return mapped;
}
