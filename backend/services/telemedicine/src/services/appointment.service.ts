import { randomUUID } from 'node:crypto';
import { badRequest, conflict, db, forbidden, notFound } from '@nutrivedha/shared';
import {
  adminAppointmentStatus,
  adminMode,
  appointmentTimestamp,
  assertUuid,
  auditEvent,
  canonicalMode,
  dateOnly,
  dayFromDate,
  isUuid,
  isValidDateString,
  isoString,
  maskDoctorForPublic,
  normalizeTime,
  patientReference,
  resolveDoctorForUser,
  sendNotification,
  throwDbConflict,
  toNumber,
  userAppointmentStatus,
  userMode,
} from '../helpers.js';

const DOCTOR_PUBLIC_WHERE = `dp.verification_status = 'APPROVED' AND dp.is_available = TRUE`;

export async function listDoctors(query: {
  query?: string;
  specialization?: string;
  sort?: string;
  page: number;
  limit: number;
  offset: number;
}) {
  const params: unknown[] = [];
  const conditions: string[] = [DOCTOR_PUBLIC_WHERE];
  if (query.query?.trim()) {
    params.push(`%${query.query.trim()}%`);
    conditions.push(`(dp.full_name ILIKE $${params.length} OR dp.specialization ILIKE $${params.length})`);
  }
  if (query.specialization && query.specialization !== 'All Specializations') {
    params.push(query.specialization);
    conditions.push(`lower(dp.specialization) = lower($${params.length})`);
  }
  const where = conditions.join(' AND ');
  let order = 'dp.rating DESC, dp.review_count DESC, dp.experience_years DESC';
  const sort = String(query.sort ?? '').toLowerCase();
  if (['fee', 'fee_asc', 'fee-low', 'lowest-fee', 'fee_low'].includes(sort)) order = 'dp.consultation_fee ASC';
  else if (['fee_desc', 'fee-high', 'highest-fee'].includes(sort)) order = 'dp.consultation_fee DESC';
  else if (['experience', 'experience_desc'].includes(sort)) order = 'dp.experience_years DESC';
  else if (['rating', 'rating_desc'].includes(sort)) order = 'dp.rating DESC, dp.review_count DESC';

  const countRow = await db.one(`SELECT COUNT(*)::int AS total FROM doctor_profiles dp WHERE ${where}`, params);
  const rows = await db.many(
    `SELECT dp.*, COALESCE(json_agg(da.*) FILTER (WHERE da.id IS NOT NULL), '[]'::json) AS availability
     FROM doctor_profiles dp
     LEFT JOIN doctor_availability da ON da.doctor_id = dp.id
     WHERE ${where}
     GROUP BY dp.id
     ORDER BY ${order}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return {
    items: rows.map((row) => maskDoctorForPublic(row, Array.isArray(row.availability) ? row.availability : [])),
    total: Number(countRow?.total ?? 0),
  };
}

export async function getDoctorPublic(id: string) {
  assertUuid(id, 'doctor id');
  const row = await db.one(
    `SELECT dp.*, COALESCE(json_agg(da.*) FILTER (WHERE da.id IS NOT NULL), '[]'::json) AS availability
     FROM doctor_profiles dp
     LEFT JOIN doctor_availability da ON da.doctor_id = dp.id
     WHERE dp.id = $1 AND ${DOCTOR_PUBLIC_WHERE}
     GROUP BY dp.id`,
    [id],
  );
  if (!row) throw notFound('Doctor not found.');
  return maskDoctorForPublic(row, Array.isArray(row.availability) ? row.availability : []);
}

const JOINED_APPOINTMENT_SELECT = `
  SELECT a.*,
         dp.full_name AS doctor_name,
         dp.specialization AS doctor_specialization,
         dp.avatar_url AS doctor_avatar_url,
         dp.user_id AS doctor_user_id,
         u.full_name AS patient_name,
         u.email AS patient_email,
         u.phone AS patient_phone,
         up.avatar_url AS patient_avatar_url
  FROM appointments a
  JOIN doctor_profiles dp ON dp.id = a.doctor_id
  JOIN users u ON u.id = a.user_id
  LEFT JOIN user_profiles up ON up.user_id = u.id
`;

async function fetchJoinedAppointment(id: string) {
  const row = await db.one(`${JOINED_APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  if (!row) throw notFound('Appointment not found.');
  return row;
}

export function mapUserAppointment(row: Record<string, any>) {
  const status = userAppointmentStatus(row.status);
  return {
    id: row.id,
    userId: row.user_id,
    doctorId: row.doctor_id,
    doctorName: row.doctor_name ?? '',
    doctorSpecialization: row.doctor_specialization ?? '',
    doctorAvatarUrl: row.doctor_avatar_url ?? undefined,
    date: dateOnly(row.appointment_date),
    timeSlot: row.time_slot ?? '',
    consultationMode: userMode(row.mode),
    status,
    feePaidINR: Number(row.fee ?? 0),
    meetingLink: status === 'Confirmed' ? (row.meeting_link ?? row.meeting_url ?? undefined) : undefined,
    notes: row.notes ?? row.reason ?? undefined,
    createdAt: isoString(row.requested_at ?? row.created_at),
  };
}

export function mapDoctorAppointment(row: Record<string, any>) {
  return {
    id: row.id,
    reference: row.reference,
    patientId: row.user_id,
    patientName: row.patient_name ?? '',
    patientReference: patientReference(row.user_id ?? row.id),
    patientAvatarUrl: row.patient_avatar_url ?? undefined,
    date: dateOnly(row.appointment_date),
    timeSlot: row.time_slot ?? '',
    mode: canonicalMode(row.mode),
    reason: row.reason ?? '',
    requestedAt: isoString(row.requested_at ?? row.created_at),
    status: String(row.status ?? 'PENDING').toUpperCase(),
    fee: Number(row.fee ?? 0),
    notes: row.notes ?? undefined,
    rejectionReason: row.rejection_reason ?? undefined,
    rescheduleNote: row.reschedule_note ?? undefined,
    proposedDate: row.proposed_date ? dateOnly(row.proposed_date) : undefined,
    proposedTime: row.proposed_time ?? undefined,
    meetingLink: row.meeting_link ?? row.meeting_url ?? undefined,
    completedAt: isoString(row.completed_at),
  };
}

export function mapAdminAppointment(row: Record<string, any>) {
  return {
    id: row.id,
    reference: row.reference,
    patientName: row.patient_name ?? '',
    patientEmail: row.patient_email ?? '',
    patientMobile: row.patient_phone ?? '',
    providerName: row.doctor_name ?? '',
    providerSpecialty: row.doctor_specialization ?? '',
    mode: adminMode(row.mode),
    scheduledAt: isoString(row.appointment_time) ?? `${dateOnly(row.appointment_date)}T00:00:00.000Z`,
    durationMinutes: 30,
    fee: Number(row.fee ?? 0),
    status: adminAppointmentStatus(row.status),
    symptomsNote: row.reason ?? '',
    createdAt: isoString(row.created_at ?? row.requested_at),
    cancellationReason: row.cancellation_reason ?? row.rejection_reason ?? undefined,
    patientId: row.user_id,
    doctorId: row.doctor_id,
    date: dateOnly(row.appointment_date),
    timeSlot: row.time_slot ?? '',
  };
}

async function validateSlotForBooking(
  client: { query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }> },
  doctor: Record<string, any>,
  date: string,
  timeSlot: string,
) {
  const start = normalizeTime(timeSlot);
  const [h, m] = start.split(':').map(Number);
  const endMinutes = h * 60 + m + 30;
  const end = `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`;
  const day = dayFromDate(date);

  const allAvailability = await client.query(`SELECT * FROM doctor_availability WHERE doctor_id = $1 AND is_active = TRUE`, [doctor.id]);
  if (allAvailability.rows.length > 0) {
    const matching = allAvailability.rows.filter((slot) => String(slot.day_of_week).toLowerCase() === day.toLowerCase());
    const within = matching.find((slot) => {
      const slotStart = normalizeTime(slot.start_time);
      const slotEnd = normalizeTime(slot.end_time);
      if (start < slotStart || start >= slotEnd) return false;
      if (slot.break_start && slot.break_end) {
        const bStart = normalizeTime(slot.break_start);
        const bEnd = normalizeTime(slot.break_end);
        if (start < bEnd && end > bStart) return false;
      }
      return true;
    });
    if (!within) throw badRequest('Selected time slot is not within the doctor availability.');
  }
  const leave = await client.query(`SELECT 1 FROM doctor_leaves WHERE doctor_id = $1 AND leave_date = $2`, [doctor.id, date]);
  if (leave.rows.length) throw conflict('Doctor is on leave on the selected date.');
  const duplicate = await client.query(
    `SELECT 1 FROM appointments WHERE doctor_id = $1 AND appointment_date = $2 AND lower(time_slot) = lower($3) AND status NOT IN ('CANCELLED','REJECTED')`,
    [doctor.id, date, timeSlot.trim()],
  );
  if (duplicate.rows.length) throw conflict('This time slot is already booked.');
}

export async function bookAppointment(
  userId: string,
  body: { doctorId: string; date: string; timeSlot: string; consultationMode?: string; mode?: string; notes?: string },
) {
  assertUuid(body.doctorId, 'doctorId');
  if (!isValidDateString(body.date)) throw badRequest('date must be YYYY-MM-DD.');
  const timeSlot = String(body.timeSlot ?? '').trim();
  if (!timeSlot) throw badRequest('timeSlot is required.');
  const today = new Date().toISOString().slice(0, 10);
  if (body.date < today) throw badRequest('Appointment date cannot be in the past.');
  const slotStart = appointmentTimestamp(body.date, timeSlot);
  if (Number.isNaN(slotStart.getTime())) throw badRequest('Invalid timeSlot.');

  const doctor = await db.one(`SELECT * FROM doctor_profiles WHERE id = $1`, [body.doctorId]);
  if (!doctor) throw notFound('Doctor not found.');
  if (doctor.verification_status !== 'APPROVED' || !doctor.is_available) {
    throw badRequest('Doctor is not currently available for booking.');
  }
  const mode = canonicalMode(body.consultationMode ?? body.mode ?? 'Video');
  const notes = body.notes?.trim() || null;

  let appointmentId: string;
  try {
    appointmentId = await db.transaction(async (client) => {
      const locked = await client.query(`SELECT * FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [doctor.id]);
      const lockedDoctor = locked.rows[0];
      if (!lockedDoctor || lockedDoctor.verification_status !== 'APPROVED' || !lockedDoctor.is_available) {
        throw badRequest('Doctor is not currently available for booking.');
      }
      await validateSlotForBooking(client, lockedDoctor, body.date, timeSlot);
      const inserted = await client.query(
        `INSERT INTO appointments
           (user_id, doctor_id, appointment_date, time_slot, appointment_time, mode, consultation_type, reason, status, fee, payment_status, notes, requested_at)
         VALUES ($1,$2,$3,$4,$5,$6,$6,$7,'PENDING',$8,'PENDING',$9,NOW())
         RETURNING id`,
        [userId, lockedDoctor.id, body.date, timeSlot, slotStart, mode, notes ?? 'Consultation', lockedDoctor.consultation_fee ?? 0, notes],
      );
      const id = inserted.rows[0].id as string;
      await client.query(
        `INSERT INTO doctor_patients (doctor_id, patient_user_id, authorization_status, primary_concern)
         VALUES ($1,$2,'LIMITED',$3)
         ON CONFLICT (doctor_id, patient_user_id) DO UPDATE
           SET primary_concern = COALESCE(doctor_patients.primary_concern, EXCLUDED.primary_concern), updated_at = NOW()`,
        [lockedDoctor.id, userId, notes],
      );
      return id;
    });
  } catch (error) {
    throwDbConflict(error, 'This time slot is already booked.');
  }

  const row = await fetchJoinedAppointment(appointmentId);
  await sendNotification('DOCTOR', row.doctor_user_id ?? row.doctor_id, {
    type: 'APPOINTMENT_REQUEST',
    category: 'APPOINTMENT_REQUEST',
    title: 'New appointment request',
    message: `${row.patient_name || 'A patient'} requested an appointment on ${dateOnly(row.appointment_date)} at ${row.time_slot}.`,
    link: '/doctor/appointments',
  });
  await auditEvent(userId, 'USER', 'APPOINTMENT_BOOKED', 'appointment', appointmentId, 'User booked an appointment.');
  return mapUserAppointment(row);
}

export async function listMyAppointments(userId: string) {
  const rows = await db.many(`${JOINED_APPOINTMENT_SELECT} WHERE a.user_id = $1 ORDER BY a.appointment_date DESC, a.appointment_time DESC`, [userId]);
  return rows.map(mapUserAppointment);
}

export async function cancelMyAppointment(userId: string, id: string, reason?: string) {
  assertUuid(id, 'appointment id');
  const row = await db.transaction(async (client) => {
    const result = await client.query(`SELECT * FROM appointments WHERE id = $1 AND user_id = $2 FOR UPDATE`, [id, userId]);
    const appointment = result.rows[0];
    if (!appointment) throw notFound('Appointment not found.');
    if (!['PENDING', 'CONFIRMED'].includes(appointment.status)) {
      throw conflict('Only pending or confirmed appointments can be cancelled.');
    }
    const updated = await client.query(
      `UPDATE appointments SET status = 'CANCELLED', cancellation_reason = $2, cancelled_at = NOW(), updated_at = NOW() WHERE id = $1 RETURNING id`,
      [id, reason?.trim() || 'Cancelled by patient'],
    );
    return updated.rows[0];
  });
  const joined = await fetchJoinedAppointment(row.id);
  await sendNotification('DOCTOR', joined.doctor_user_id ?? joined.doctor_id, {
    type: 'APPOINTMENT_CANCELLATION',
    category: 'APPOINTMENT_CANCELLATION',
    title: 'Appointment cancelled',
    message: `${joined.patient_name || 'A patient'} cancelled the appointment on ${dateOnly(joined.appointment_date)} at ${joined.time_slot}.`,
    link: '/doctor/appointments',
  });
  await auditEvent(userId, 'USER', 'APPOINTMENT_CANCELLED', 'appointment', id, 'User cancelled an appointment.');
}

export async function listDoctorAppointmentRequests(userId: string, tab = 'ALL') {
  const doctor = await resolveDoctorForUser(userId);
  const normalizedTab = String(tab || 'ALL').toUpperCase();
  let statuses: string[];
  if (normalizedTab === 'PENDING') statuses = ['PENDING'];
  else if (normalizedTab === 'RESCHEDULE_REQUESTED') statuses = ['RESCHEDULE_REQUESTED'];
  else statuses = ['PENDING', 'RESCHEDULE_REQUESTED'];
  const rows = await db.many(
    `${JOINED_APPOINTMENT_SELECT} WHERE a.doctor_id = $1 AND a.status = ANY($2::text[]) ORDER BY a.requested_at DESC, a.created_at DESC`,
    [doctor.id, statuses],
  );
  return rows.map(mapDoctorAppointment);
}

async function loadDoctorAppointmentForUpdate(userId: string, id: string) {
  const doctor = await resolveDoctorForUser(userId);
  assertUuid(id, 'appointment id');
  const row = await db.one(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2`, [id, doctor.id]);
  if (!row) throw notFound('Appointment not found.');
  return { doctor, appointment: row };
}

export async function acceptDoctorAppointment(userId: string, id: string) {
  const { doctor } = await loadDoctorAppointmentForUpdate(userId, id);
  const updatedId = await db.transaction(async (client) => {
    const result = await client.query(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2 FOR UPDATE`, [id, doctor.id]);
    const appointment = result.rows[0];
    if (!appointment) throw notFound('Appointment not found.');
    if (appointment.status !== 'PENDING') throw conflict('Only pending appointment requests can be accepted.');
    const meetingLink =
      canonicalMode(appointment.mode) === 'Video'
        ? `${(process.env.TELEMEDICINE_MEETING_BASE_URL ?? 'https://meet.jit.si/nutrivedha-').replace(/\/?$/, '/')}${randomUUID().replace(/-/g, '').slice(0, 12)}`
        : null;
    await client.query(
      `UPDATE appointments SET status = 'CONFIRMED', confirmed_at = NOW(), meeting_link = $2, updated_at = NOW() WHERE id = $1`,
      [id, meetingLink],
    );
    return id;
  });
  const joined = await fetchJoinedAppointment(updatedId);
  await sendNotification('USER', joined.user_id, {
    type: 'APPOINTMENT_CONFIRMATION',
    category: 'APPOINTMENT_CONFIRMATION',
    title: 'Appointment confirmed',
    message: `Your appointment with ${joined.doctor_name} on ${dateOnly(joined.appointment_date)} at ${joined.time_slot} is confirmed.`,
    link: '/user/appointments',
  });
  await auditEvent(userId, 'DOCTOR', 'APPOINTMENT_ACCEPTED', 'appointment', id, 'Doctor accepted an appointment request.');
  return mapDoctorAppointment(joined);
}

export async function rejectDoctorAppointment(userId: string, id: string, reason: string) {
  if (!reason?.trim()) throw badRequest('Rejection reason is required.');
  const { doctor } = await loadDoctorAppointmentForUpdate(userId, id);
  const appointment = await db.one(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2`, [id, doctor.id]);
  if (!appointment) throw notFound('Appointment not found.');
  if (appointment.status !== 'PENDING') throw conflict('Only pending appointment requests can be rejected.');
  await db.query(
    `UPDATE appointments SET status = 'REJECTED', rejection_reason = $2, updated_at = NOW() WHERE id = $1`,
    [id, reason.trim()],
  );
  const joined = await fetchJoinedAppointment(id);
  await sendNotification('USER', joined.user_id, {
    type: 'APPOINTMENT_CANCELLATION',
    category: 'APPOINTMENT_CANCELLATION',
    title: 'Appointment request declined',
    message: `Your appointment request with ${joined.doctor_name} was declined: ${reason.trim()}`,
    link: '/user/appointments',
  });
  await auditEvent(userId, 'DOCTOR', 'APPOINTMENT_REJECTED', 'appointment', id, 'Doctor rejected an appointment request.', { reason });
  return mapDoctorAppointment(joined);
}

export async function proposeDoctorReschedule(
  userId: string,
  id: string,
  body: { date?: string; time?: string; timeSlot?: string; note?: string },
) {
  const date = body.date;
  const time = body.time ?? body.timeSlot;
  if (!isValidDateString(date)) throw badRequest('A valid date (YYYY-MM-DD) is required.');
  if (!time) throw badRequest('A proposed time is required.');
  const normalizedTime = normalizeTime(time);
  const { doctor } = await loadDoctorAppointmentForUpdate(userId, id);
  const appointment = await db.one(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2`, [id, doctor.id]);
  if (!appointment) throw notFound('Appointment not found.');
  if (!['PENDING', 'CONFIRMED'].includes(appointment.status)) {
    throw conflict('Only pending or confirmed appointments can be rescheduled.');
  }
  await db.query(
    `UPDATE appointments SET status = 'RESCHEDULE_REQUESTED', proposed_date = $2, proposed_time = $3, reschedule_note = $4, updated_at = NOW() WHERE id = $1`,
    [id, date, normalizedTime, body.note?.trim() || null],
  );
  const joined = await fetchJoinedAppointment(id);
  await sendNotification('USER', joined.user_id, {
    type: 'RESCHEDULE_REQUEST',
    category: 'RESCHEDULE_REQUEST',
    title: 'Reschedule requested',
    message: `${joined.doctor_name} proposed rescheduling to ${date} at ${normalizedTime}.`,
    link: '/user/appointments',
  });
  await auditEvent(userId, 'DOCTOR', 'APPOINTMENT_RESCHEDULE_PROPOSED', 'appointment', id, 'Doctor proposed a new time.');
  return mapDoctorAppointment(joined);
}

export async function acceptDoctorReschedule(userId: string, id: string) {
  const { doctor } = await loadDoctorAppointmentForUpdate(userId, id);
  const appointment = await db.one(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2`, [id, doctor.id]);
  if (!appointment) throw notFound('Appointment not found.');
  if (appointment.status !== 'RESCHEDULE_REQUESTED') throw conflict('No reschedule request is pending for this appointment.');
  const date = dateOnly(appointment.proposed_date);
  const time = appointment.proposed_time;
  if (!date || !time) throw conflict('Proposed reschedule details are missing.');
  const timestamp = appointmentTimestamp(date, time);
  try {
    await db.query(
      `UPDATE appointments SET appointment_date = $2, time_slot = $3, appointment_time = $4, status = 'CONFIRMED',
         confirmed_at = NOW(), proposed_date = NULL, proposed_time = NULL, reschedule_note = NULL, updated_at = NOW() WHERE id = $1`,
      [id, date, time, timestamp],
    );
  } catch (error) {
    throwDbConflict(error, 'The proposed time slot is already booked.');
  }
  const joined = await fetchJoinedAppointment(id);
  await sendNotification('USER', joined.user_id, {
    type: 'APPOINTMENT_CONFIRMATION',
    category: 'APPOINTMENT_CONFIRMATION',
    title: 'Reschedule confirmed',
    message: `Your appointment with ${joined.doctor_name} has been rescheduled to ${date} at ${time}.`,
    link: '/user/appointments',
  });
  await auditEvent(userId, 'DOCTOR', 'APPOINTMENT_RESCHEDULE_ACCEPTED', 'appointment', id, 'Doctor accepted the reschedule.');
  return mapDoctorAppointment(joined);
}

export async function cancelDoctorAppointment(userId: string, id: string, reason: string) {
  if (!reason?.trim()) throw badRequest('Cancellation reason is required.');
  const { doctor } = await loadDoctorAppointmentForUpdate(userId, id);
  const appointment = await db.one(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2`, [id, doctor.id]);
  if (!appointment) throw notFound('Appointment not found.');
  if (!['CONFIRMED', 'PENDING'].includes(appointment.status)) {
    throw conflict('Only confirmed or pending appointments can be cancelled.');
  }
  await db.query(
    `UPDATE appointments SET status = 'CANCELLED', cancellation_reason = $2, cancelled_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [id, reason.trim()],
  );
  const joined = await fetchJoinedAppointment(id);
  await sendNotification('USER', joined.user_id, {
    type: 'APPOINTMENT_CANCELLATION',
    category: 'APPOINTMENT_CANCELLATION',
    title: 'Appointment cancelled',
    message: `Your appointment with ${joined.doctor_name} was cancelled: ${reason.trim()}`,
    link: '/user/appointments',
  });
  await auditEvent(userId, 'DOCTOR', 'APPOINTMENT_CANCELLED_BY_DOCTOR', 'appointment', id, 'Doctor cancelled an appointment.', { reason });
  return mapDoctorAppointment(joined);
}

export async function completeDoctorAppointment(userId: string, id: string) {
  const { doctor } = await loadDoctorAppointmentForUpdate(userId, id);
  const appointment = await db.one(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2`, [id, doctor.id]);
  if (!appointment) throw notFound('Appointment not found.');
  if (appointment.status !== 'CONFIRMED') throw conflict('Only confirmed appointments can be completed.');
  await db.transaction(async (client) => {
    await client.query(`UPDATE appointments SET status = 'COMPLETED', completed_at = NOW(), updated_at = NOW() WHERE id = $1`, [id]);
    await client.query(
      `INSERT INTO doctor_patients (doctor_id, patient_user_id, authorization_status, last_visit_at, total_visits)
       VALUES ($1,$2,'LIMITED',NOW(),1)
       ON CONFLICT (doctor_id, patient_user_id) DO UPDATE
         SET last_visit_at = NOW(), total_visits = doctor_patients.total_visits + 1, updated_at = NOW()`,
      [doctor.id, appointment.user_id],
    );
  });
  const joined = await fetchJoinedAppointment(id);
  await auditEvent(userId, 'DOCTOR', 'APPOINTMENT_COMPLETED', 'appointment', id, 'Doctor completed an appointment.');
  return mapDoctorAppointment(joined);
}

export async function updateDoctorAppointmentNotes(userId: string, id: string, notes: string) {
  const { doctor } = await loadDoctorAppointmentForUpdate(userId, id);
  const updated = await db.one(
    `UPDATE appointments SET notes = $3, updated_at = NOW() WHERE id = $1 AND doctor_id = $2 RETURNING id`,
    [id, doctor.id, notes ?? ''],
  );
  if (!updated) throw notFound('Appointment not found.');
  const joined = await fetchJoinedAppointment(id);
  await auditEvent(userId, 'DOCTOR', 'APPOINTMENT_NOTES_UPDATED', 'appointment', id, 'Doctor updated appointment notes.');
  return mapDoctorAppointment(joined);
}

export async function listDoctorAppointments(userId: string, query: { tab?: string; from?: string; to?: string }) {
  const doctor = await resolveDoctorForUser(userId);
  const params: unknown[] = [doctor.id];
  const conditions: string[] = ['a.doctor_id = $1'];
  const tab = String(query.tab ?? 'ALL').toUpperCase();
  if (tab === 'TODAY') conditions.push(`a.appointment_date = CURRENT_DATE`);
  else if (tab === 'UPCOMING') conditions.push(`a.appointment_date >= CURRENT_DATE AND a.status IN ('PENDING','CONFIRMED','RESCHEDULE_REQUESTED')`);
  else if (tab === 'COMPLETED') conditions.push(`a.status = 'COMPLETED'`);
  else if (tab === 'CANCELLED') conditions.push(`a.status IN ('CANCELLED','REJECTED')`);
  else if (tab === 'MISSED') conditions.push(`a.status IN ('CONFIRMED','PENDING') AND a.appointment_date < CURRENT_DATE`);
  if (query.from) {
    if (!isValidDateString(query.from)) throw badRequest('Invalid from date.');
    params.push(query.from);
    conditions.push(`a.appointment_date >= $${params.length}`);
  }
  if (query.to) {
    if (!isValidDateString(query.to)) throw badRequest('Invalid to date.');
    params.push(query.to);
    conditions.push(`a.appointment_date <= $${params.length}`);
  }
  const rows = await db.many(
    `${JOINED_APPOINTMENT_SELECT} WHERE ${conditions.join(' AND ')} ORDER BY a.appointment_date DESC, a.appointment_time ASC`,
    params,
  );
  return rows.map(mapDoctorAppointment);
}

export async function adminListAppointments(query: {
  search?: string;
  status?: string;
  mode?: string;
  page: number;
  limit: number;
  offset: number;
}) {
  const params: unknown[] = [];
  const conditions: string[] = ['1=1'];
  if (query.search?.trim()) {
    params.push(`%${query.search.trim()}%`);
    conditions.push(
      `(a.reference ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR dp.full_name ILIKE $${params.length})`,
    );
  }
  if (query.status) {
    const status = query.status.toUpperCase();
    if (status === 'PENDING') conditions.push(`a.status IN ('PENDING','RESCHEDULE_REQUESTED')`);
    else if (status === 'CANCELLED') conditions.push(`a.status IN ('CANCELLED','REJECTED')`);
    else if (['CONFIRMED', 'COMPLETED', 'NO_SHOW'].includes(status)) {
      params.push(status);
      conditions.push(`a.status = $${params.length}`);
    } else throw badRequest('Invalid status filter.');
  }
  if (query.mode) {
    params.push(canonicalMode(query.mode));
    conditions.push(`a.mode = $${params.length}`);
  }
  const where = conditions.join(' AND ');
  const countRow = await db.one(
    `SELECT COUNT(*)::int AS total FROM appointments a JOIN users u ON u.id=a.user_id JOIN doctor_profiles dp ON dp.id=a.doctor_id WHERE ${where}`,
    params,
  );
  const rows = await db.many(
    `${JOINED_APPOINTMENT_SELECT} WHERE ${where} ORDER BY a.appointment_date DESC, a.appointment_time DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return { items: rows.map(mapAdminAppointment), total: Number(countRow?.total ?? 0) };
}

export async function adminGetAppointment(id: string) {
  assertUuid(id, 'appointment id');
  const row = await db.one(`${JOINED_APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  if (!row) throw notFound('Appointment not found.');
  return mapAdminAppointment(row);
}

export async function adminUpdateAppointmentStatus(adminId: string, id: string, body: { status: string; reason?: string }) {
  assertUuid(id, 'appointment id');
  const target = String(body.status ?? '').toUpperCase();
  const row = await db.one(`${JOINED_APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  if (!row) throw notFound('Appointment not found.');
  const current = adminAppointmentStatus(row.status);
  const allowed: Record<string, string[]> = {
    PENDING: ['CONFIRMED', 'COMPLETED', 'CANCELLED'],
    CONFIRMED: ['COMPLETED', 'CANCELLED', 'NO_SHOW'],
  };
  if (!allowed[current]?.includes(target)) {
    throw badRequest(`Cannot transition appointment from ${current} to ${target}.`);
  }
  if (target === 'CANCELLED' && !body.reason?.trim()) throw badRequest('Cancellation reason is required.');
  const sets = ['status = $2', 'updated_at = NOW()'];
  const params: unknown[] = [id, target];
  if (target === 'CONFIRMED') sets.push('confirmed_at = NOW()');
  if (target === 'COMPLETED') sets.push('completed_at = NOW()');
  if (target === 'CANCELLED') {
    params.push(body.reason!.trim());
    sets.push(`cancellation_reason = $${params.length}`, 'cancelled_at = NOW()');
  }
  if (target === 'NO_SHOW') {
    params.push(body.reason?.trim() || 'Patient did not attend');
    sets.push(`cancellation_reason = $${params.length}`);
  }
  await db.transaction(async (client) => {
    await client.query(`UPDATE appointments SET ${sets.join(', ')} WHERE id = $1`, params);
    if (target === 'COMPLETED') {
      await client.query(
        `INSERT INTO doctor_patients (doctor_id, patient_user_id, authorization_status, last_visit_at, total_visits)
         VALUES ($1,$2,'LIMITED',NOW(),1)
         ON CONFLICT (doctor_id, patient_user_id) DO UPDATE
           SET last_visit_at = NOW(), total_visits = doctor_patients.total_visits + 1, updated_at = NOW()`,
        [row.doctor_id, row.user_id],
      );
    }
  });
  const updated = await db.one(`${JOINED_APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  await sendNotification('USER', updated!.user_id, {
    type: 'APPOINTMENT_UPDATE',
    category: target === 'CANCELLED' ? 'APPOINTMENT_CANCELLATION' : 'APPOINTMENT_CONFIRMATION',
    title: `Appointment ${target.toLowerCase()}`,
    message: `Your appointment on ${dateOnly(updated!.appointment_date)} at ${updated!.time_slot} is now ${target}.`,
    link: '/user/appointments',
  });
  await sendNotification('DOCTOR', updated!.doctor_user_id ?? updated!.doctor_id, {
    type: 'APPOINTMENT_UPDATE',
    category: 'REMINDER',
    title: `Appointment ${target.toLowerCase()}`,
    message: `Appointment with ${updated!.patient_name} on ${dateOnly(updated!.appointment_date)} at ${updated!.time_slot} is now ${target}.`,
    link: '/doctor/appointments',
  });
  await auditEvent(adminId, 'ADMIN', `ADMIN_APPOINTMENT_${target}`, 'appointment', id, `Admin changed appointment status to ${target}.`, { reason: body.reason });
  return mapAdminAppointment(updated!);
}

export async function adminRescheduleAppointment(
  adminId: string,
  id: string,
  body: { date?: string; time?: string; timeSlot?: string; scheduledAt?: string; reason?: string },
) {
  assertUuid(id, 'appointment id');
  const row = await db.one(`${JOINED_APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  if (!row) throw notFound('Appointment not found.');
  let date = body.date;
  let time = body.time ?? body.timeSlot;
  if (body.scheduledAt) {
    const parsed = new Date(body.scheduledAt);
    if (Number.isNaN(parsed.getTime())) throw badRequest('Invalid scheduledAt.');
    date = parsed.toISOString().slice(0, 10);
    time = `${String(parsed.getUTCHours()).padStart(2, '0')}:${String(parsed.getUTCMinutes()).padStart(2, '0')}`;
  }
  if (!isValidDateString(date)) throw badRequest('A valid date (YYYY-MM-DD) is required.');
  if (!time) throw badRequest('A valid time is required.');
  const normalizedTime = normalizeTime(time);
  const timestamp = appointmentTimestamp(date, normalizedTime);
  try {
    await db.query(
      `UPDATE appointments SET appointment_date = $2, time_slot = $3, appointment_time = $4, status = 'CONFIRMED', confirmed_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [id, date, normalizedTime, timestamp],
    );
  } catch (error) {
    throwDbConflict(error, 'The new appointment time conflicts with an existing booking.');
  }
  const updated = await db.one(`${JOINED_APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  await sendNotification('USER', updated!.user_id, {
    type: 'APPOINTMENT_CONFIRMATION',
    category: 'RESCHEDULE_REQUEST',
    title: 'Appointment rescheduled',
    message: `Your appointment was rescheduled to ${date} at ${normalizedTime}.`,
    link: '/user/appointments',
  });
  await sendNotification('DOCTOR', updated!.doctor_user_id ?? updated!.doctor_id, {
    type: 'APPOINTMENT_CONFIRMATION',
    category: 'RESCHEDULE_REQUEST',
    title: 'Appointment rescheduled',
    message: `Appointment with ${updated!.patient_name} was rescheduled to ${date} at ${normalizedTime}.`,
    link: '/doctor/appointments',
  });
  await auditEvent(adminId, 'ADMIN', 'ADMIN_APPOINTMENT_RESCHEDULED', 'appointment', id, 'Admin rescheduled an appointment.', { date, time: normalizedTime, reason: body.reason });
  return mapAdminAppointment(updated!);
}

export async function listUpcomingForUserInternal(userId: string) {
  if (!isUuid(userId)) return [];
  const rows = await db.many(
    `${JOINED_APPOINTMENT_SELECT} WHERE a.user_id = $1 AND a.appointment_date >= CURRENT_DATE AND a.status IN ('PENDING','CONFIRMED','RESCHEDULE_REQUESTED') ORDER BY a.appointment_date ASC, a.appointment_time ASC LIMIT 10`,
    [userId],
  );
  return rows.map(mapUserAppointment);
}
