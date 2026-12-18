import { callInternal, conflict, db, forbidden, notFound, badRequest } from '@nutrivedha/shared';
import {
  assertUuid,
  auditEvent,
  canonicalMode,
  dateOnly,
  isUuid,
  isValidDateString,
  isoString,
  patientReference,
  resolveDoctorForUser,
  sendNotification,
} from '../helpers.js';

const PATIENT_SELECT = `
  WITH patient_ids AS (
    SELECT patient_user_id AS id FROM doctor_patients WHERE doctor_id = $1
    UNION
    SELECT user_id AS id FROM appointments WHERE doctor_id = $1
  )
  SELECT u.id, u.full_name, u.email, u.phone,
         up.gender, up.date_of_birth, up.primary_dosha, up.blood_group, up.avatar_url,
         (SELECT ua.city FROM user_addresses ua WHERE ua.user_id = u.id ORDER BY ua.is_default DESC NULLS LAST LIMIT 1) AS city,
         prefs.allergies, prefs.chronic_conditions,
         dp.authorization_status, dp.authorization_note, dp.authorized_at,
         COALESCE(dp.last_visit_at, (SELECT MAX(a.appointment_date)::timestamptz FROM appointments a WHERE a.doctor_id = $1 AND a.user_id = u.id AND a.status = 'COMPLETED')) AS last_visit_at,
         COALESCE(NULLIF(dp.total_visits, 0), (SELECT COUNT(*) FROM appointments a WHERE a.doctor_id = $1 AND a.user_id = u.id AND a.status IN ('COMPLETED','CONFIRMED')))::int AS total_visits,
         COALESCE(dp.primary_concern, (SELECT a.reason FROM appointments a WHERE a.doctor_id = $1 AND a.user_id = u.id ORDER BY a.created_at DESC LIMIT 1)) AS primary_concern
  FROM patient_ids p
  JOIN users u ON u.id = p.id
  LEFT JOIN user_profiles up ON up.user_id = u.id
  LEFT JOIN user_preferences prefs ON prefs.user_id = u.id
  LEFT JOIN doctor_patients dp ON dp.doctor_id = $1 AND dp.patient_user_id = u.id
`;

function calcAge(dob: unknown): number {
  if (!dob) return 0;
  const birth = new Date(String(dob));
  if (Number.isNaN(birth.getTime())) return 0;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const monthDiff = now.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) age -= 1;
  return Math.max(0, age);
}

function mapGender(value: unknown): 'Female' | 'Male' | 'Other' {
  const raw = String(value ?? '').toLowerCase();
  if (raw.startsWith('f')) return 'Female';
  if (raw.startsWith('m')) return 'Male';
  return 'Other';
}

export function mapDoctorPatient(row: Record<string, any>) {
  const authorized = String(row.authorization_status ?? '').toUpperCase() === 'AUTHORIZED' || (!row.authorization_status && Boolean(row.authorized_at));
  const allergies = Array.isArray(row.allergies) ? row.allergies : [];
  const conditions = Array.isArray(row.chronic_conditions) ? row.chronic_conditions : [];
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
    dosha: row.primary_dosha ?? undefined,
    bloodGroup: row.blood_group ?? undefined,
    allergies: Array.isArray(allergies) ? allergies : [],
    conditions: Array.isArray(conditions) ? conditions : [],
    authorized,
    authorizationNote: row.authorization_note ?? undefined,
    lastVisit: row.last_visit_at ? dateOnly(row.last_visit_at) : undefined,
    totalVisits: Number(row.total_visits ?? 0),
    primaryConcern: row.primary_concern ?? '',
  };
}

export async function listPatients(userId: string, query: { accessFilter?: string }) {
  const doctor = await resolveDoctorForUser(userId);
  const rows = await db.many(`${PATIENT_SELECT} ORDER BY COALESCE(dp.last_visit_at, u.created_at) DESC`, [doctor.id]);
  let mapped = rows.map(mapDoctorPatient);
  const filter = String(query.accessFilter ?? 'ALL').toUpperCase();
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
  const relationship = await db.one(`SELECT authorization_status FROM doctor_patients WHERE doctor_id = $1 AND patient_user_id = $2`, [doctorId, patientId]);
  if (relationship && String(relationship.authorization_status) === 'DENIED') {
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
  const rows = await db.many(`SELECT * FROM patient_notes WHERE doctor_id = $1 AND patient_id = $2 ORDER BY created_at DESC`, [
    doctor.id,
    patientId,
  ]);
  return rows.map(mapPatientNote);
}

export async function addPatientNote(userId: string, patientId: string, text: string) {
  const doctor = await resolveDoctorForUser(userId);
  await assertPatientRelationship(doctor.id, patientId);
  if (!text?.trim()) throw badRequest('Note text is required.');
  const row = await db.one(
    `INSERT INTO patient_notes (doctor_id, patient_id, note_text, author) VALUES ($1,$2,$3,$4) RETURNING *`,
    [doctor.id, patientId, text.trim(), doctor.full_name ?? 'Doctor'],
  );
  await auditEvent(userId, 'DOCTOR', 'PATIENT_NOTE_ADDED', 'patient_note', row!.id, 'Doctor added a clinical note.');
  return mapPatientNote(row!);
}

function mapReportCategory(reportType: unknown): string {
  const value = String(reportType ?? '').toLowerCase();
  if (value.includes('blood')) return 'Blood Test';
  if (value.includes('prescription')) return 'Medical Prescription';
  if (value.includes('scan') || value.includes('x-ray') || value.includes('xray') || value.includes('mri') || value.includes('ct')) return 'Scan Report';
  if (value.includes('diagnostic')) return 'Diagnostic Report';
  return 'General Health Report';
}

function mapFileType(fileName: unknown, existing?: unknown): 'pdf' | 'image' {
  const value = String(existing ?? '').toLowerCase();
  if (value.includes('pdf')) return 'pdf';
  if (value.includes('image') || value.includes('jpeg') || value.includes('jpg') || value.includes('png')) return 'image';
  return String(fileName ?? '').toLowerCase().endsWith('.pdf') ? 'pdf' : 'image';
}

export async function listPatientReports(userId: string, query: { patientId?: string; category?: string }) {
  const doctor = await resolveDoctorForUser(userId);
  let patientIds: string[];
  if (query.patientId) {
    await assertPatientRelationship(doctor.id, query.patientId);
    patientIds = [query.patientId];
  } else {
    const rows = await db.many(
      `SELECT DISTINCT patient_user_id::text AS id FROM doctor_patients WHERE doctor_id = $1
       UNION
       SELECT DISTINCT user_id::text AS id FROM appointments WHERE doctor_id = $1`,
      [doctor.id],
    );
    patientIds = rows.map((row) => String(row.id));
  }
  if (!patientIds.length) return [];
  const baseUrl = (process.env.MEDICAL_SERVICE_URL ?? 'http://localhost:3005').replace(/\/+$/, '');
  const results: Record<string, any>[] = [];
  for (const patientId of patientIds) {
    const response = await callInternal<{ success?: boolean; data?: Record<string, any>[] }>(
      baseUrl,
      `/internal/medical/reports?patientId=${encodeURIComponent(patientId)}&providerType=DOCTOR&providerId=${encodeURIComponent(doctor.id)}`,
      { method: 'GET' },
    );
    if (Array.isArray(response?.data)) {
      for (const report of response.data) results.push({ ...report, patientId: report.patientId ?? patientId });
    }
  }
  const patientRows = await db.many(`SELECT id::text AS id, full_name FROM users WHERE id::text = ANY($1::text[])`, [patientIds]);
  const nameById = new Map(patientRows.map((row) => [String(row.id), String(row.full_name ?? '')]));
  const requestedCategory = query.category && query.category !== 'All' ? query.category : undefined;
  const mapped = results
    .map((report) => {
      const rawStatus = String(report.accessStatus ?? 'DENIED').toUpperCase();
      const accessStatus = rawStatus === 'GRANTED' ? 'GRANTED' : rawStatus === 'EXPIRED' ? 'EXPIRED' : 'DENIED';
      const category = mapReportCategory(report.reportType);
      return {
        id: report.id,
        patientId: report.patientId,
        patientName: nameById.get(String(report.patientId)) ?? '',
        patientReference: patientReference(String(report.patientId)),
        title: report.reportTitle ?? 'Medical Report',
        category,
        uploadedAt: isoString(report.uploadedAt ?? report.dateUploaded),
        reportDate: dateOnly(report.reportDate ?? report.uploadedAt ?? report.dateUploaded),
        accessStatus,
        accessNote: report.accessNote ?? undefined,
        fileName: report.fileName ?? 'report',
        fileType: mapFileType(report.fileName, report.fileType),
        previewSnippet: accessStatus === 'GRANTED' ? (report.previewSnippet ?? '') : '',
        notes: undefined,
      };
    })
    .filter((report) => !requestedCategory || report.category === requestedCategory);
  mapped.sort((a, b) => String(b.uploadedAt ?? '').localeCompare(String(a.uploadedAt ?? '')));
  return mapped;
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

export async function listConsultations(userId: string, patientId?: string) {
  const doctor = await resolveDoctorForUser(userId);
  const params: unknown[] = [doctor.id];
  let where = 'c.doctor_id = $1';
  if (patientId) {
    assertUuid(patientId, 'patientId');
    params.push(patientId);
    where += ` AND c.patient_id = $${params.length}`;
  }
  const rows = await db.many(
    `SELECT c.*, u.full_name AS patient_name FROM consultations c JOIN users u ON u.id = c.patient_id WHERE ${where} ORDER BY c.consultation_date DESC`,
    params,
  );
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
  if (!body.summary?.trim()) throw badRequest('Consultation summary is required.');
  if (!body.appointmentId && !body.appointmentRef) throw badRequest('appointmentId or appointmentRef is required.');
  const appointment = body.appointmentId
    ? await db.one(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2`, [body.appointmentId, doctor.id])
    : await db.one(`SELECT * FROM appointments WHERE reference = $1 AND doctor_id = $2`, [body.appointmentRef, doctor.id]);
  if (!appointment) throw notFound('Appointment not found for this doctor.');
  if (!['CONFIRMED', 'COMPLETED'].includes(appointment.status)) {
    throw conflict('Only confirmed or completed appointments can be documented in a consultation.');
  }
  const date = body.date && isValidDateString(body.date) ? body.date : new Date().toISOString().slice(0, 10);
  const mode = canonicalMode(body.mode ?? appointment.mode);
  const created = await db.transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO consultations
         (appointment_id, appointment_ref, doctor_id, patient_id, consultation_date, date, mode, summary, notes, follow_up, prescription_ref)
       VALUES ($1,$2,$3,$4,NOW(),$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        appointment.id,
        appointment.reference,
        doctor.id,
        appointment.user_id,
        date,
        mode,
        body.summary.trim(),
        body.notes ?? '',
        body.followUp ?? '',
        body.prescriptionRef ?? null,
      ],
    );
    const wasCompleted = appointment.status === 'COMPLETED';
    await client.query(
      `UPDATE appointments SET status = 'COMPLETED', completed_at = COALESCE(completed_at, NOW()), updated_at = NOW() WHERE id = $1`,
      [appointment.id],
    );
    await client.query(
      `INSERT INTO doctor_patients (doctor_id, patient_user_id, authorization_status, last_visit_at, total_visits)
       VALUES ($1,$2,'LIMITED',NOW(),$3)
       ON CONFLICT (doctor_id, patient_user_id) DO UPDATE
         SET last_visit_at = NOW(), total_visits = doctor_patients.total_visits + $3, updated_at = NOW()`,
      [doctor.id, appointment.user_id, wasCompleted ? 0 : 1],
    );
    return inserted.rows[0];
  });
  const patient = await db.one(`SELECT full_name FROM users WHERE id = $1`, [appointment.user_id]);
  const mapped = mapConsultation({ ...created, patient_name: patient?.full_name ?? '' });
  await sendNotification('USER', appointment.user_id, {
    type: 'CONSULTATION_COMPLETED',
    category: 'REMINDER',
    title: 'Consultation summary available',
    message: `Your consultation summary from ${doctor.full_name ?? 'your doctor'} is now available.`,
    link: '/user/appointments',
  });
  await auditEvent(userId, 'DOCTOR', 'CONSULTATION_CREATED', 'consultation', created.id, 'Doctor completed a consultation.');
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
    if (!dosage) throw badRequest(`Medicine ${index + 1}: dosage is required.`);
    return {
      name,
      dosage,
      frequency: String(medicine.frequency ?? '').trim(),
      duration: String(medicine.duration ?? '').trim(),
      instructions: String(medicine.instructions ?? '').trim(),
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

export async function listPrescriptions(userId: string, patientId?: string) {
  const doctor = await resolveDoctorForUser(userId);
  const params: unknown[] = [doctor.id];
  let where = 'p.doctor_id = $1';
  if (patientId) {
    assertUuid(patientId, 'patientId');
    params.push(patientId);
    where += ` AND p.patient_id = $${params.length}`;
  }
  const rows = await db.many(`${PRESCRIPTION_SELECT} WHERE ${where} ORDER BY p.created_at DESC`, params);
  return buildPrescriptions(rows);
}

export async function createPrescription(userId: string, body: Record<string, any>) {
  const doctor = await resolveDoctorForUser(userId);
  const patientId = assertUuid(body.patientId, 'patientId');
  const patient = await db.one(`SELECT id FROM users WHERE id = $1`, [patientId]);
  if (!patient) throw notFound('Patient not found.');
  const diagnosis = String(body.diagnosis ?? '').trim();
  if (!diagnosis) throw badRequest('Diagnosis is required.');
  const medicines = validateMedicines(body.medicines);
  const status = String(body.status ?? 'DRAFT').toUpperCase();
  if (!['DRAFT', 'COMPLETED'].includes(status)) throw badRequest('status must be DRAFT or COMPLETED.');
  const date = body.date && isValidDateString(body.date) ? body.date : new Date().toISOString().slice(0, 10);
  const consultationId = body.consultationId && isUuid(body.consultationId) ? body.consultationId : null;
  if (consultationId) {
    const consultation = await db.one(`SELECT id FROM consultations WHERE id = $1 AND doctor_id = $2`, [consultationId, doctor.id]);
    if (!consultation) throw notFound('Consultation not found.');
  }
  const created = await db.transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO prescriptions
         (doctor_id, patient_id, consultation_id, consultation_ref, date, diagnosis, advice, follow_up, status, notes, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::varchar,$10, CASE WHEN $9::text = 'COMPLETED' THEN NOW() ELSE NULL END)
       RETURNING id`,
      [
        doctor.id,
        patientId,
        consultationId,
        body.consultationRef ?? null,
        date,
        diagnosis,
        String(body.advice ?? ''),
        String(body.followUp ?? ''),
        status,
        body.notes ? String(body.notes) : null,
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
  await auditEvent(userId, 'DOCTOR', 'PRESCRIPTION_CREATED', 'prescription', created, 'Doctor created a prescription.', { status });
  if (status === 'COMPLETED') {
    await sendNotification('USER', patientId, {
      type: 'PRESCRIPTION_READY',
      category: 'REMINDER',
      title: 'New prescription available',
      message: `A prescription from ${doctor.full_name ?? 'your doctor'} is available.`,
      link: '/user/appointments',
    });
  }
  return mapped;
}

export async function updatePrescription(userId: string, id: string, body: Record<string, any>) {
  const doctor = await resolveDoctorForUser(userId);
  assertUuid(id, 'prescription id');
  const existing = await db.one(`SELECT * FROM prescriptions WHERE id = $1 AND doctor_id = $2`, [id, doctor.id]);
  if (!existing) throw notFound('Prescription not found.');
  const diagnosis = body.diagnosis !== undefined ? String(body.diagnosis).trim() : existing.diagnosis;
  if (!diagnosis) throw badRequest('Diagnosis is required.');
  const medicines = body.medicines !== undefined ? validateMedicines(body.medicines) : null;
  const status = body.status !== undefined ? String(body.status).toUpperCase() : existing.status;
  if (!['DRAFT', 'COMPLETED'].includes(status)) throw badRequest('status must be DRAFT or COMPLETED.');
  const date = body.date !== undefined ? (isValidDateString(body.date) ? body.date : (() => { throw badRequest('Invalid date.'); })()) : dateOnly(existing.date);
  await db.transaction(async (client) => {
    await client.query(
      `UPDATE prescriptions SET date=$2, diagnosis=$3, advice=$4, follow_up=$5, status=$6::varchar, notes=$7,
         consultation_ref = COALESCE($8, consultation_ref),
         completed_at = CASE WHEN $6::text = 'COMPLETED' THEN COALESCE(completed_at, NOW()) ELSE NULL END,
         updated_at = NOW()
       WHERE id = $1`,
      [
        id,
        date,
        diagnosis,
        body.advice !== undefined ? String(body.advice) : existing.advice,
        body.followUp !== undefined ? String(body.followUp) : existing.follow_up,
        status,
        body.notes !== undefined ? (body.notes ? String(body.notes) : null) : existing.notes,
        body.consultationRef ?? null,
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
  const deleted = await db.one(`DELETE FROM prescriptions WHERE id = $1 AND doctor_id = $2 RETURNING id`, [id, doctor.id]);
  if (!deleted) throw notFound('Prescription not found.');
  await auditEvent(userId, 'DOCTOR', 'PRESCRIPTION_DELETED', 'prescription', id, 'Doctor deleted a prescription.');
}

export async function completePrescription(userId: string, id: string) {
  const doctor = await resolveDoctorForUser(userId);
  assertUuid(id, 'prescription id');
  const existing = await db.one(`SELECT * FROM prescriptions WHERE id = $1 AND doctor_id = $2`, [id, doctor.id]);
  if (!existing) throw notFound('Prescription not found.');
  await db.query(`UPDATE prescriptions SET status = 'COMPLETED', completed_at = COALESCE(completed_at, NOW()), updated_at = NOW() WHERE id = $1`, [id]);
  const rows = await db.many(`${PRESCRIPTION_SELECT} WHERE p.id = $1`, [id]);
  const mapped = (await buildPrescriptions(rows))[0];
  await sendNotification('USER', existing.patient_id, {
    type: 'PRESCRIPTION_READY',
    category: 'REMINDER',
    title: 'New prescription available',
    message: `A prescription from ${doctor.full_name ?? 'your doctor'} is available.`,
    link: '/user/appointments',
  });
  await auditEvent(userId, 'DOCTOR', 'PRESCRIPTION_COMPLETED', 'prescription', id, 'Doctor finalized a prescription.');
  return mapped;
}
