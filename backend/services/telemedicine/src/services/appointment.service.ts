import { randomUUID } from 'node:crypto';
import { AppError, badRequest, conflict, db, forbidden, notFound } from '@nutrivedha/shared';
import { config } from '../config/env.js';
import {
  adminAppointmentStatus,
  adminMode,
  appointmentTimestamp,
  assertUuid,
  auditEvent,
  canonicalMode,
  dateOnly,
  dayFromDate,
  formatTime12,
  isUuid,
  isValidDateString,
  isoString,
  maskDoctorForPublic,
  normalizeTime,
  parseConsultationMode,
  patientReference,
  resolveDoctorForUser,
  sendNotification,
  throwDbConflict,
  toNumber,
  userAppointmentStatus,
  userMode,
} from '../helpers.js';

const DOCTOR_PUBLIC_WHERE = `dp.verification_status = 'APPROVED' AND dp.is_available = TRUE`;
const PUBLIC_HORIZON_DAYS = 7;
const PUBLIC_ACTIVE_STATUSES = `('PENDING','CONFIRMED','RESCHEDULE_REQUESTED')`;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const DOCTOR_BOOKABLE_EXISTS = `EXISTS (
  SELECT 1
    FROM generate_series(0, ${PUBLIC_HORIZON_DAYS - 1}) AS horizon(day_offset)
    JOIN doctor_availability da
      ON da.doctor_id = dp.id
     AND da.is_active = TRUE
     AND lower(da.day_of_week) = lower(CASE EXTRACT(DOW FROM (CURRENT_DATE + horizon.day_offset))::int
           WHEN 0 THEN 'Sunday' WHEN 1 THEN 'Monday' WHEN 2 THEN 'Tuesday'
           WHEN 3 THEN 'Wednesday' WHEN 4 THEN 'Thursday' WHEN 5 THEN 'Friday'
           ELSE 'Saturday' END)
    JOIN LATERAL generate_series(
      0,
      (EXTRACT(EPOCH FROM (da.end_time::time - da.start_time::time)) / 60 / GREATEST(da.slot_minutes, 5))::int - 1
    ) AS slot_index(value) ON TRUE
   WHERE NOT EXISTS (
           SELECT 1 FROM doctor_leaves dl
            WHERE dl.doctor_id = dp.id AND dl.leave_date = CURRENT_DATE + horizon.day_offset
         )
     AND (da.start_time::time + (slot_index.value * GREATEST(da.slot_minutes, 5)) * INTERVAL '1 minute')
           + (GREATEST(da.slot_minutes, 5) * INTERVAL '1 minute') <= da.end_time::time
     AND NOT (
           da.break_start IS NOT NULL AND da.break_end IS NOT NULL
           AND (da.start_time::time + (slot_index.value * GREATEST(da.slot_minutes, 5)) * INTERVAL '1 minute') < da.break_end::time
           AND (da.start_time::time + (slot_index.value * GREATEST(da.slot_minutes, 5)) * INTERVAL '1 minute')
                 + (GREATEST(da.slot_minutes, 5) * INTERVAL '1 minute') > da.break_start::time
         )
     AND NOT EXISTS (
           SELECT 1 FROM appointments a
            WHERE a.doctor_id = dp.id
              AND a.appointment_date = CURRENT_DATE + horizon.day_offset
              AND a.status IN ${PUBLIC_ACTIVE_STATUSES}
              AND COALESCE(
                    to_char(a.appointment_time AT TIME ZONE 'UTC', 'HH24:MI'),
                    a.time_slot
                  ) = to_char(
                da.start_time::time + (slot_index.value * GREATEST(da.slot_minutes, 5)) * INTERVAL '1 minute',
                'HH24:MI'
              )
         )
)`;

function clockMinutes(value: unknown): number {
  const match = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

function clockLabel(minutes: number): string {
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return formatTime12(`${hh}:${mm}`);
}

function publicHorizonDates(): { key: string; day: string }[] {
  const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  return Array.from({ length: PUBLIC_HORIZON_DAYS }, (_, offset) => {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() + offset);
    return { key: date.toISOString().slice(0, 10), day: WEEKDAYS[date.getUTCDay()] };
  });
}

function computePublicAvailability(
  availability: Record<string, any>[],
  leaveDates: Set<string>,
  bookedSlots: Set<string>,
) {
  const active = availability.filter((slot) => Boolean(slot.is_active));
  const availableDays = new Set<string>();
  const availableSlots = new Map<string, number>();
  for (const date of publicHorizonDates()) {
    if (leaveDates.has(date.key)) continue;
    let dayAvailable = false;
    for (const slot of active) {
      if (String(slot.day_of_week ?? '').toLowerCase() !== date.day.toLowerCase()) continue;
      const step = Math.min(240, Math.max(5, Math.trunc(Number(slot.slot_minutes ?? 30)) || 30));
      const start = clockMinutes(slot.start_time);
      const end = clockMinutes(slot.end_time);
      const breakStart = slot.break_start ? clockMinutes(slot.break_start) : null;
      const breakEnd = slot.break_end ? clockMinutes(slot.break_end) : null;
      for (let cursor = start; cursor + step <= end; cursor += step) {
        if (breakStart !== null && breakEnd !== null && cursor < breakEnd && cursor + step > breakStart) continue;
        const hhmm = `${String(Math.floor(cursor / 60)).padStart(2, '0')}:${String(cursor % 60).padStart(2, '0')}`;
        if (bookedSlots.has(`${date.key}|${hhmm}`)) continue;
        dayAvailable = true;
        const label = clockLabel(cursor);
        if (!availableSlots.has(label)) availableSlots.set(label, cursor);
      }
    }
    if (dayAvailable) availableDays.add(date.day);
  }
  return {
    availableDays: WEEKDAY_ORDER.filter((day) => availableDays.has(day)),
    availableSlots: Array.from(availableSlots.entries())
      .sort((a, b) => a[1] - b[1])
      .slice(0, 30)
      .map(([label]) => label),
  };
}

async function availabilityForDoctors(rows: Record<string, any>[]) {
  const availabilityByDoctor = new Map<string, Record<string, any>[]>();
  for (const row of rows) {
    availabilityByDoctor.set(row.id, Array.isArray(row.availability) ? row.availability : []);
  }
  const doctorIds = rows.map((row) => row.id);
  if (!doctorIds.length) return new Map<string, { availableDays: string[]; availableSlots: string[] }>();

  const [leaves, appointments] = await Promise.all([
    db.many<{ doctor_id: string; leave_date: string | Date }>(
      `SELECT doctor_id, leave_date FROM doctor_leaves
        WHERE doctor_id = ANY($1::uuid[])
          AND leave_date BETWEEN CURRENT_DATE AND CURRENT_DATE + ${PUBLIC_HORIZON_DAYS - 1}`,
      [doctorIds],
    ),
    db.many<{ doctor_id: string; appointment_date: string | Date; time_slot: string }>(
      `SELECT doctor_id, appointment_date,
              COALESCE(to_char(appointment_time AT TIME ZONE 'UTC', 'HH24:MI'), time_slot) AS time_slot
         FROM appointments
        WHERE doctor_id = ANY($1::uuid[])
          AND appointment_date BETWEEN CURRENT_DATE AND CURRENT_DATE + ${PUBLIC_HORIZON_DAYS - 1}
          AND status IN ${PUBLIC_ACTIVE_STATUSES}`,
      [doctorIds],
    ),
  ]);
  const leavesByDoctor = new Map<string, Set<string>>();
  for (const leave of leaves) {
    const key = dateOnly(leave.leave_date);
    if (!leavesByDoctor.has(leave.doctor_id)) leavesByDoctor.set(leave.doctor_id, new Set());
    leavesByDoctor.get(leave.doctor_id)!.add(key);
  }
  const bookingsByDoctor = new Map<string, Set<string>>();
  for (const appointment of appointments) {
    const key = `${dateOnly(appointment.appointment_date)}|${String(appointment.time_slot ?? '').slice(0, 5)}`;
    if (!bookingsByDoctor.has(appointment.doctor_id)) bookingsByDoctor.set(appointment.doctor_id, new Set());
    bookingsByDoctor.get(appointment.doctor_id)!.add(key);
  }
  const result = new Map<string, { availableDays: string[]; availableSlots: string[] }>();
  for (const [doctorId, availability] of availabilityByDoctor) {
    result.set(
      doctorId,
      computePublicAvailability(
        availability,
        leavesByDoctor.get(doctorId) ?? new Set(),
        bookingsByDoctor.get(doctorId) ?? new Set(),
      ),
    );
  }
  return result;
}

export async function listDoctors(query: {
  query?: string;
  specialization?: string;
  sort?: string;
  page: number;
  limit: number;
  offset: number;
}) {
  const params: unknown[] = [];
  const conditions: string[] = [DOCTOR_PUBLIC_WHERE, DOCTOR_BOOKABLE_EXISTS];
  if (query.query?.trim()) {
    params.push(`%${query.query.trim()}%`);
    conditions.push(`(dp.full_name ILIKE $${params.length} OR dp.specialization ILIKE $${params.length})`);
  }
  if (query.specialization && query.specialization !== 'All Specializations') {
    params.push(query.specialization);
    conditions.push(`lower(dp.specialization) = lower($${params.length})`);
  }
  const where = conditions.join(' AND ');
  let order = 'dp.rating DESC, dp.review_count DESC, dp.experience_years DESC, dp.full_name ASC';
  const sort = String(query.sort ?? '').toLowerCase();
  if (['fee', 'fee_asc', 'fee-low', 'lowest-fee', 'fee_low'].includes(sort)) order = 'dp.consultation_fee ASC, dp.full_name ASC';
  else if (['fee_desc', 'fee-high', 'highest-fee'].includes(sort)) order = 'dp.consultation_fee DESC, dp.full_name ASC';
  else if (['experience', 'experience_desc'].includes(sort)) order = 'dp.experience_years DESC, dp.full_name ASC';
  else if (['rating', 'rating_desc'].includes(sort)) order = 'dp.rating DESC, dp.review_count DESC, dp.full_name ASC';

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
  const availability = await availabilityForDoctors(rows);
  return {
    items: rows.map((row) =>
      maskDoctorForPublic(
        row,
        Array.isArray(row.availability) ? row.availability : [],
        availability.get(row.id),
      ),
    ),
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
  const availability = await availabilityForDoctors([row]);
  return maskDoctorForPublic(
    row,
    Array.isArray(row.availability) ? row.availability : [],
    availability.get(row.id),
  );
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
         up.avatar_url AS patient_avatar_url,
         COALESCE((
           SELECT da.slot_minutes
           FROM doctor_availability da
           WHERE da.doctor_id = a.doctor_id
             AND da.is_active = TRUE
             AND lower(da.day_of_week) = lower(CASE EXTRACT(DOW FROM a.appointment_date)::int
               WHEN 0 THEN 'Sunday' WHEN 1 THEN 'Monday' WHEN 2 THEN 'Tuesday'
               WHEN 3 THEN 'Wednesday' WHEN 4 THEN 'Thursday' WHEN 5 THEN 'Friday'
               ELSE 'Saturday' END)
           ORDER BY da.start_time ASC
           LIMIT 1
         ), ds.slot_duration_minutes, 30) AS slot_minutes
  FROM appointments a
  JOIN doctor_profiles dp ON dp.id = a.doctor_id
  JOIN users u ON u.id = a.user_id
  LEFT JOIN user_profiles up ON up.user_id = u.id
  LEFT JOIN doctor_settings ds ON ds.doctor_id = a.doctor_id
`;

async function fetchJoinedAppointment(id: string) {
  const row = await db.one(`${JOINED_APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  if (!row) throw notFound('Appointment not found.');
  return row;
}

function validMeetingLink(value: unknown): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(String(value).trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    if (!url.hostname) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function createVideoMeetingLink(): string {
  if (!config.meetingBaseUrl) {
    throw new AppError(503, 'VIDEO_PROVIDER_UNAVAILABLE', 'Video consultation provider is not configured.');
  }
  let base: URL;
  try {
    base = new URL(config.meetingBaseUrl);
  } catch {
    throw new AppError(503, 'VIDEO_PROVIDER_UNAVAILABLE', 'Video consultation provider configuration is invalid.');
  }
  if (!['https:', 'http:'].includes(base.protocol) || !base.hostname || base.search || base.hash) {
    throw new AppError(503, 'VIDEO_PROVIDER_UNAVAILABLE', 'Video consultation provider configuration is invalid.');
  }
  const token = randomUUID().replace(/-/g, '').slice(0, 16);
  const link = validMeetingLink(`${config.meetingBaseUrl}${token}`);
  if (!link) {
    throw new AppError(503, 'VIDEO_PROVIDER_UNAVAILABLE', 'Video consultation provider configuration is invalid.');
  }
  return link;
}

function appointmentStartTime(appointment: Record<string, any>): string {
  if (appointment.appointment_time) {
    const parsed = appointment.appointment_time instanceof Date
      ? appointment.appointment_time
      : new Date(String(appointment.appointment_time));
    if (!Number.isNaN(parsed.getTime())) {
      const hours = String(parsed.getUTCHours()).padStart(2, '0');
      const minutes = String(parsed.getUTCMinutes()).padStart(2, '0');
      return `${hours}:${minutes}`;
    }
  }
  const firstPart = String(appointment.time_slot ?? '').trim().split(/\s*(?:-|–|—|\bto\b)\s*/i)[0];
  return normalizeTime(firstPart);
}

function parseRequestedSlot(value: unknown): { start: string; end?: string; label: string } {
  const raw = String(value ?? '').trim();
  if (!raw) throw badRequest('timeSlot is required.');
  if (raw.length > 60) throw badRequest('timeSlot is too long.');
  const parts = raw.split(/\s*(?:-|–|—|\bto\b)\s*/i).filter(Boolean);
  if (parts.length === 1) return { start: normalizeTime(parts[0]), label: raw };
  if (parts.length === 2) {
    const start = normalizeTime(parts[0]);
    const end = normalizeTime(parts[1]);
    if (minutesOfDay(end) <= minutesOfDay(start)) {
      throw badRequest('The timeSlot range end must be after its start.');
    }
    return { start, end, label: raw };
  }
  throw badRequest('timeSlot must be a time or a start-end time range.');
}

function activeAppointmentStatuses(): string[] {
  return ['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED'];
}

function resolveStatusFilter(raw: unknown): string[] | null {
  const key = String(raw ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!key || key === 'ALL') return null;
  if (['UPCOMING', 'NEXT', 'SCHEDULED'].includes(key)) return activeAppointmentStatuses();
  if (['PAST', 'HISTORY'].includes(key)) return ['COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW'];
  if (['PENDING', 'REQUESTED', 'RESCHEDULE_REQUESTED'].includes(key)) return ['PENDING', 'RESCHEDULE_REQUESTED'];
  if (key === 'CONFIRMED') return ['CONFIRMED'];
  if (key === 'COMPLETED') return ['COMPLETED'];
  if (['CANCELLED', 'CANCELED'].includes(key)) return ['CANCELLED', 'REJECTED'];
  if (key === 'REJECTED') return ['REJECTED'];
  if (key === 'NO_SHOW' || key === 'MISSED') return ['NO_SHOW'];
  throw badRequest(`Unsupported appointment filter: ${String(raw)}`);
}

function intersectStatusFilters(current: string[] | null, next: string[] | null): string[] | null {
  if (!next) return current;
  if (!current) return next;
  const filtered = current.filter((status) => next.includes(status));
  return filtered;
}

export function mapUserAppointment(row: Record<string, any>) {
  const status = userAppointmentStatus(row.status);
  const meetingLink = status === 'Confirmed' ? validMeetingLink(row.meeting_link ?? row.meeting_url) : undefined;
  return {
    id: row.id,
    reference: row.reference ?? undefined,
    userId: row.user_id,
    doctorId: row.doctor_id,
    doctorName: row.doctor_name ?? '',
    doctorSpecialization: row.doctor_specialization ?? '',
    doctorAvatarUrl: row.doctor_avatar_url ?? '',
    date: dateOnly(row.appointment_date),
    timeSlot: row.time_slot ?? '',
    consultationMode: userMode(row.mode),
    status,
    feePaidINR: Number(row.fee ?? 0),
    meetingLink,
    notes: row.notes ?? row.reason ?? undefined,
    cancelledAt: row.cancelled_at ? isoString(row.cancelled_at) : undefined,
    cancellationReason: row.cancelled_at ? (row.cancellation_reason ?? undefined) : undefined,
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
    meetingLink: validMeetingLink(row.meeting_link ?? row.meeting_url),
    confirmedAt: isoString(row.confirmed_at),
    rejectedAt: isoString(row.rejected_at),
    completedAt: isoString(row.completed_at),
    updatedAt: isoString(row.updated_at),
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
    durationMinutes: Number(row.slot_minutes ?? 30),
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

function minutesOfDay(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function normalizeSlotMinutes(value: unknown): number {
  const step = Number(value ?? 30);
  if (!Number.isFinite(step)) return 30;
  const whole = Math.trunc(step);
  return whole >= 5 && whole <= 240 ? whole : 30;
}

async function validateSlotForBooking(
  client: { query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }> },
  doctor: Record<string, any>,
  date: string,
  timeSlot: string,
  excludeAppointmentId?: string,
  requestedEnd?: string,
) {
  const start = normalizeTime(timeSlot);
  const startMinute = minutesOfDay(start);
  const day = dayFromDate(date);

  const dayAvailability = await client.query(
    `SELECT * FROM doctor_availability
     WHERE doctor_id = $1 AND is_active = TRUE AND lower(day_of_week) = lower($2)
     ORDER BY start_time ASC`,
    [doctor.id, day],
  );
  if (dayAvailability.rows.length === 0) {
    throw badRequest('Doctor has no availability configured for the selected day.');
  }

  const within = dayAvailability.rows.find((slot) => {
    const slotStart = normalizeTime(slot.start_time);
    const slotEnd = normalizeTime(slot.end_time);
    const slotStartMinute = minutesOfDay(slotStart);
    const slotEndMinute = minutesOfDay(slotEnd);
    const step = normalizeSlotMinutes(slot.slot_minutes);

    if (startMinute < slotStartMinute || startMinute >= slotEndMinute) return false;
    if ((startMinute - slotStartMinute) % step !== 0) return false;
    if (startMinute + step > slotEndMinute) return false;

    if (slot.break_start && slot.break_end) {
      const breakStartMinute = minutesOfDay(normalizeTime(slot.break_start));
      const breakEndMinute = minutesOfDay(normalizeTime(slot.break_end));
      if (startMinute < breakEndMinute && startMinute + step > breakStartMinute) return false;
    }
    return true;
  });
  if (!within) throw badRequest('Selected time slot is not aligned with the doctor availability.');
  const durationMinutes = normalizeSlotMinutes(within.slot_minutes);
  if (requestedEnd && minutesOfDay(requestedEnd) !== startMinute + durationMinutes) {
    throw badRequest('Selected time slot range does not match the doctor availability duration.');
  }

  const leave = await client.query(`SELECT 1 FROM doctor_leaves WHERE doctor_id = $1 AND leave_date = $2`, [doctor.id, date]);
  if (leave.rows.length) throw conflict('Doctor is on leave on the selected date.');

  const slotStartTimestamp = appointmentTimestamp(date, start);
  const slotEndTimestamp = new Date(slotStartTimestamp.getTime() + durationMinutes * 60_000);
  const overlapParams: unknown[] = [
    doctor.id,
    date,
    slotStartTimestamp.toISOString(),
    slotEndTimestamp.toISOString(),
  ];
  let excludeClause = '';
  if (excludeAppointmentId) {
    overlapParams.push(excludeAppointmentId);
    excludeClause = `AND a.id <> $${overlapParams.length}::uuid`;
  }
  const overlapping = await client.query(
    `SELECT 1 FROM (
       SELECT a.id,
              a.appointment_time,
              a.appointment_time + (COALESCE(
                (SELECT da.slot_minutes
                 FROM doctor_availability da
                 WHERE da.doctor_id = a.doctor_id
                   AND da.is_active = TRUE
                   AND lower(da.day_of_week) = lower(CASE EXTRACT(DOW FROM a.appointment_date)::int
                     WHEN 0 THEN 'Sunday' WHEN 1 THEN 'Monday' WHEN 2 THEN 'Tuesday'
                     WHEN 3 THEN 'Wednesday' WHEN 4 THEN 'Thursday' WHEN 5 THEN 'Friday'
                     ELSE 'Saturday' END)
                 ORDER BY da.start_time ASC
                 LIMIT 1), ds.slot_duration_minutes, 30)::int * INTERVAL '1 minute') AS ends_at
       FROM appointments a
       LEFT JOIN doctor_settings ds ON ds.doctor_id = a.doctor_id
       WHERE a.doctor_id = $1 AND a.appointment_date = $2
         AND a.status IN ('PENDING','CONFIRMED','RESCHEDULE_REQUESTED')
         ${excludeClause}
     ) existing
     WHERE existing.appointment_time < $4::timestamptz
       AND existing.ends_at > $3::timestamptz
       LIMIT 1`,
    overlapParams,
  );
  if (overlapping.rows.length) throw conflict('This time slot overlaps an existing appointment.');
}

export async function bookAppointment(
  userId: string,
  body: { doctorId: string; date: string; timeSlot: string; consultationMode?: string; mode?: string; notes?: string },
) {
  assertUuid(body.doctorId, 'doctorId');
  if (!isValidDateString(body.date)) throw badRequest('date must be YYYY-MM-DD.');
  const requestedSlot = parseRequestedSlot(body.timeSlot);
  const timeSlot = requestedSlot.label;
  const today = new Date().toISOString().slice(0, 10);
  if (body.date < today) throw badRequest('Appointment date cannot be in the past.');
  const slotStart = appointmentTimestamp(body.date, requestedSlot.start);
  if (Number.isNaN(slotStart.getTime())) throw badRequest('Invalid timeSlot.');
  const mode = parseConsultationMode(body.consultationMode ?? body.mode ?? 'Video');
  const notes = body.notes?.trim() || null;
  const reference = `APT-${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;

  const doctor = await db.one(`SELECT * FROM doctor_profiles WHERE id = $1`, [body.doctorId]);
  if (!doctor) throw notFound('Doctor not found.');
  if (doctor.verification_status !== 'APPROVED' || !doctor.is_available) {
    throw badRequest('Doctor is not currently available for booking.');
  }

  let appointmentId: string;
  try {
    appointmentId = await db.transaction(async (client) => {
      const locked = await client.query(`SELECT * FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [doctor.id]);
      const lockedDoctor = locked.rows[0];
      if (!lockedDoctor || lockedDoctor.verification_status !== 'APPROVED' || !lockedDoctor.is_available) {
        throw badRequest('Doctor is not currently available for booking.');
      }
      await validateSlotForBooking(client, lockedDoctor, body.date, requestedSlot.start, undefined, requestedSlot.end);
      const inserted = await client.query(
        `INSERT INTO appointments
           (reference, user_id, doctor_id, appointment_date, time_slot, appointment_time, mode, consultation_type,
            reason, status, fee, payment_status, notes, requested_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,'PENDING',$9,'PENDING',$10,NOW())
         RETURNING id`,
        [
          reference,
          userId,
          lockedDoctor.id,
          body.date,
          timeSlot,
          slotStart,
          mode,
          notes ?? 'Consultation',
          lockedDoctor.consultation_fee ?? 0,
          notes,
        ],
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
    metadata: { appointmentId, reference, date: dateOnly(row.appointment_date), timeSlot: row.time_slot },
  });
  await auditEvent(userId, 'USER', 'APPOINTMENT_BOOKED', 'appointment', appointmentId, 'User booked an appointment.', {
    reference,
    doctorId: row.doctor_id,
    date: dateOnly(row.appointment_date),
    timeSlot: row.time_slot,
    mode,
    fee: Number(row.fee ?? 0),
  });
  return mapUserAppointment(row);
}

export async function listMyAppointments(
  userId: string,
  options: {
    status?: unknown;
    tab?: unknown;
    filter?: unknown;
    sort?: unknown;
    from?: unknown;
    to?: unknown;
    page?: number;
    limit?: number;
    offset?: number;
  } = {},
) {
  const params: unknown[] = [userId];
  const conditions: string[] = ['a.user_id = $1'];
  let statuses: string[] | null = null;
  for (const raw of [options.status, options.filter, options.tab]) {
    if (raw === undefined || raw === null || raw === '') continue;
    statuses = intersectStatusFilters(statuses, resolveStatusFilter(raw));
  }
  if (statuses && statuses.length === 0) return { items: [], total: 0 };
  if (statuses) {
    params.push(statuses);
    conditions.push(`a.status = ANY($${params.length}::text[])`);
  }
  if (options.from !== undefined && options.from !== null && options.from !== '') {
    if (!isValidDateString(options.from)) throw badRequest('from must be YYYY-MM-DD.');
    params.push(options.from);
    conditions.push(`a.appointment_date >= $${params.length}::date`);
  }
  if (options.to !== undefined && options.to !== null && options.to !== '') {
    if (!isValidDateString(options.to)) throw badRequest('to must be YYYY-MM-DD.');
    params.push(options.to);
    conditions.push(`a.appointment_date <= $${params.length}::date`);
  }
  const where = conditions.join(' AND ');
  const sort = String(options.sort ?? '').trim().toLowerCase();
  let order = `CASE WHEN a.status IN ('PENDING','CONFIRMED','RESCHEDULE_REQUESTED') THEN 0 ELSE 1 END,
    CASE WHEN a.status IN ('PENDING','CONFIRMED','RESCHEDULE_REQUESTED') THEN a.appointment_date END ASC NULLS LAST,
    CASE WHEN a.status IN ('PENDING','CONFIRMED','RESCHEDULE_REQUESTED') THEN a.appointment_time END ASC NULLS LAST,
    a.appointment_date DESC, a.appointment_time DESC, a.created_at DESC`;
  if (['upcoming', 'nearest', 'nearest_upcoming', 'date_asc', 'appointment_date_asc', 'asc'].includes(sort)) {
    order = 'a.appointment_date ASC, a.appointment_time ASC, a.created_at ASC';
  } else if (['date_desc', 'appointment_date_desc', 'scheduled_desc'].includes(sort)) {
    order = 'a.appointment_date DESC, a.appointment_time DESC, a.created_at DESC';
  } else if (['newest', 'recent', 'created', 'created_desc', 'createdat_desc'].includes(sort)) {
    order = 'COALESCE(a.requested_at, a.created_at) DESC, a.created_at DESC';
  } else if (['oldest', 'created_asc', 'createdat_asc'].includes(sort)) {
    order = 'COALESCE(a.requested_at, a.created_at) ASC, a.created_at ASC';
  }

  const countRow = await db.one(
    `SELECT COUNT(*)::int AS total FROM appointments a WHERE ${where}`,
    params,
  );
  const limit = Math.max(1, Number(options.limit ?? 20));
  const offset = Math.max(0, Number(options.offset ?? 0));
  const rows = await db.many(
    `${JOINED_APPOINTMENT_SELECT}
      WHERE ${where}
      ORDER BY ${order}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  return { items: rows.map(mapUserAppointment), total: Number(countRow?.total ?? 0) };
}

export async function cancelMyAppointment(userId: string, id: string, reason?: string) {
  assertUuid(id, 'appointment id');
  const cancellationReason = reason?.trim() || 'Cancelled by patient';
  await db.transaction(async (client) => {
    const result = await client.query(`SELECT * FROM appointments WHERE id = $1 AND user_id = $2 FOR UPDATE`, [id, userId]);
    const appointment = result.rows[0];
    if (!appointment) throw notFound('Appointment not found.');
    if (!['PENDING', 'CONFIRMED'].includes(appointment.status)) {
      throw conflict('Only pending or confirmed appointments can be cancelled.');
    }
    await client.query(
      `UPDATE appointments
          SET status = 'CANCELLED', cancellation_reason = $2, cancelled_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND user_id = $3 AND status IN ('PENDING','CONFIRMED')`,
      [id, cancellationReason, userId],
    );
  });
  const joined = await fetchJoinedAppointment(id);
  await sendNotification('DOCTOR', joined.doctor_user_id ?? joined.doctor_id, {
    type: 'APPOINTMENT_CANCELLATION',
    category: 'APPOINTMENT_CANCELLATION',
    title: 'Appointment cancelled',
    message: `${joined.patient_name || 'A patient'} cancelled the appointment on ${dateOnly(joined.appointment_date)} at ${joined.time_slot}.`,
    link: '/doctor/appointments',
    metadata: { appointmentId: id, reference: joined.reference, reason: cancellationReason },
  });
  await auditEvent(userId, 'USER', 'APPOINTMENT_CANCELLED', 'appointment', id, 'User cancelled an appointment.', {
    reference: joined.reference,
    reason: cancellationReason,
  });
  return mapUserAppointment(joined);
}

export async function listDoctorAppointmentRequests(userId: string, tab = 'ALL') {
  const doctor = await resolveDoctorForUser(userId);
  const normalizedTab = String(tab || 'ALL').trim().toUpperCase().replace(/[\s-]+/g, '_');
  let statuses: string[];
  if (normalizedTab === 'ALL') statuses = ['PENDING', 'RESCHEDULE_REQUESTED'];
  else if (normalizedTab === 'PENDING') statuses = ['PENDING'];
  else if (normalizedTab === 'RESCHEDULE_REQUESTED') statuses = ['RESCHEDULE_REQUESTED'];
  else throw badRequest(`Unsupported appointment request tab: ${String(tab)}`);
  const rows = await db.many(
    `${JOINED_APPOINTMENT_SELECT}
      WHERE a.doctor_id = $1 AND a.status = ANY($2::text[])
      ORDER BY COALESCE(a.requested_at, a.created_at) DESC, a.created_at DESC, a.id DESC`,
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
  const doctor = await resolveDoctorForUser(userId);
  assertUuid(id, 'appointment id');
  await db.transaction(async (client) => {
    await client.query(`SELECT id FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [doctor.id]);
    const result = await client.query(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2 FOR UPDATE`, [id, doctor.id]);
    const appointment = result.rows[0];
    if (!appointment) throw notFound('Appointment not found.');
    if (appointment.status !== 'PENDING') throw conflict('Only pending appointment requests can be accepted.');
    const appointmentDate = dateOnly(appointment.appointment_date);
    if (!isValidDateString(appointmentDate)) throw conflict('Appointment date is invalid.');
    const startTime = appointmentStartTime(appointment);
    await validateSlotForBooking(client, doctor, appointmentDate, startTime, id);
    const meetingLink = canonicalMode(appointment.mode) === 'Video' ? createVideoMeetingLink() : null;
    await client.query(
      `UPDATE appointments
          SET status = 'CONFIRMED', confirmed_at = NOW(), meeting_link = $3, updated_at = NOW()
        WHERE id = $1 AND doctor_id = $2 AND status = 'PENDING'`,
      [id, doctor.id, meetingLink],
    );
  });
  const joined = await fetchJoinedAppointment(id);
  await sendNotification('USER', joined.user_id, {
    type: 'APPOINTMENT_CONFIRMATION',
    category: 'APPOINTMENT_CONFIRMATION',
    title: 'Appointment confirmed',
    message: `Your appointment with ${joined.doctor_name} on ${dateOnly(joined.appointment_date)} at ${joined.time_slot} is confirmed.`,
    link: '/user/appointments',
    metadata: { appointmentId: id, reference: joined.reference, date: dateOnly(joined.appointment_date), timeSlot: joined.time_slot },
  });
  await auditEvent(userId, 'DOCTOR', 'APPOINTMENT_ACCEPTED', 'appointment', id, 'Doctor accepted an appointment request.', {
    reference: joined.reference,
    date: dateOnly(joined.appointment_date),
    timeSlot: joined.time_slot,
    mode: canonicalMode(joined.mode),
  });
  return mapDoctorAppointment(joined);
}

export async function rejectDoctorAppointment(userId: string, id: string, reason: string) {
  const rejectionReason = typeof reason === 'string' ? reason.trim() : '';
  if (!rejectionReason) throw badRequest('Rejection reason is required.');
  const doctor = await resolveDoctorForUser(userId);
  assertUuid(id, 'appointment id');
  await db.transaction(async (client) => {
    await client.query(`SELECT id FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [doctor.id]);
    const result = await client.query(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2 FOR UPDATE`, [id, doctor.id]);
    const appointment = result.rows[0];
    if (!appointment) throw notFound('Appointment not found.');
    if (appointment.status !== 'PENDING') throw conflict('Only pending appointment requests can be rejected.');
    await client.query(
      `UPDATE appointments
          SET status = 'REJECTED', rejection_reason = $3, rejected_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND doctor_id = $2 AND status = 'PENDING'`,
      [id, doctor.id, rejectionReason],
    );
  });
  const joined = await fetchJoinedAppointment(id);
  await sendNotification('USER', joined.user_id, {
    type: 'APPOINTMENT_CANCELLATION',
    category: 'APPOINTMENT_CANCELLATION',
    title: 'Appointment request declined',
    message: `Your appointment request with ${joined.doctor_name} was declined: ${rejectionReason}`,
    link: '/user/appointments',
    metadata: { appointmentId: id, reference: joined.reference, reason: rejectionReason },
  });
  await auditEvent(userId, 'DOCTOR', 'APPOINTMENT_REJECTED', 'appointment', id, 'Doctor rejected an appointment request.', {
    reason: rejectionReason,
    reference: joined.reference,
  });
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
  await db.transaction(async (client) => {
    const result = await client.query(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2 FOR UPDATE`, [id, doctor.id]);
    const appointment = result.rows[0];
    if (!appointment) throw notFound('Appointment not found.');
    if (!['PENDING', 'CONFIRMED'].includes(appointment.status)) {
      throw conflict('Only pending or confirmed appointments can be rescheduled.');
    }
    await validateSlotForBooking(client, doctor, date, normalizedTime, id);
    await client.query(
      `UPDATE appointments SET status = 'RESCHEDULE_REQUESTED', proposed_date = $2, proposed_time = $3, reschedule_note = $4, updated_at = NOW() WHERE id = $1`,
      [id, date, normalizedTime, body.note?.trim() || null],
    );
  });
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
  try {
    await db.transaction(async (client) => {
      const result = await client.query(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2 FOR UPDATE`, [id, doctor.id]);
      const appointment = result.rows[0];
      if (!appointment) throw notFound('Appointment not found.');
      if (appointment.status !== 'RESCHEDULE_REQUESTED') {
        throw conflict('No reschedule request is pending for this appointment.');
      }
      const date = dateOnly(appointment.proposed_date);
      const time = appointment.proposed_time;
      if (!date || !time) throw conflict('Proposed reschedule details are missing.');
      const normalizedTime = normalizeTime(time);
      await validateSlotForBooking(client, doctor, date, normalizedTime, id);
      const timestamp = appointmentTimestamp(date, normalizedTime);
      await client.query(
        `UPDATE appointments SET appointment_date = $2, time_slot = $3, appointment_time = $4, status = 'CONFIRMED',
           confirmed_at = NOW(), proposed_date = NULL, proposed_time = NULL, reschedule_note = NULL, updated_at = NOW() WHERE id = $1`,
        [id, date, normalizedTime, timestamp],
      );
    });
  } catch (error) {
    throwDbConflict(error, 'The proposed time slot is already booked.');
  }
  const joined = await fetchJoinedAppointment(id);
  const date = dateOnly(joined.appointment_date);
  const time = joined.time_slot;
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
  await db.transaction(async (client) => {
    const result = await client.query(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2 FOR UPDATE`, [id, doctor.id]);
    const appointment = result.rows[0];
    if (!appointment) throw notFound('Appointment not found.');
    if (!['CONFIRMED', 'PENDING'].includes(appointment.status)) {
      throw conflict('Only confirmed or pending appointments can be cancelled.');
    }
    const updated = await client.query(
      `UPDATE appointments SET status = 'CANCELLED', cancellation_reason = $2, cancelled_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND doctor_id = $3 AND status IN ('CONFIRMED', 'PENDING') RETURNING id`,
      [id, reason.trim(), doctor.id],
    );
    if (!updated.rows.length) throw conflict('Appointment status changed; please retry.');
  });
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
  await db.transaction(async (client) => {
    const result = await client.query(`SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2 FOR UPDATE`, [id, doctor.id]);
    const appointment = result.rows[0];
    if (!appointment) throw notFound('Appointment not found.');
    if (appointment.status !== 'CONFIRMED') throw conflict('Only confirmed appointments can be completed.');
    const updated = await client.query(
      `UPDATE appointments SET status = 'COMPLETED', completed_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND doctor_id = $2 AND status = 'CONFIRMED' RETURNING id`,
      [id, doctor.id],
    );
    if (!updated.rows.length) throw conflict('Appointment status changed; please retry.');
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
  const normalizedNotes = typeof notes === 'string' ? notes.trim() : '';
  if (normalizedNotes.length > 5000) throw badRequest('notes must be at most 5000 characters.');
  const updated = await db.one(
    `UPDATE appointments SET notes = $3, updated_at = NOW() WHERE id = $1 AND doctor_id = $2 RETURNING id`,
    [id, doctor.id, normalizedNotes],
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
  const tab = String(query.tab ?? '').trim().toUpperCase() || 'ALL';
  if (!['ALL', 'TODAY', 'UPCOMING', 'COMPLETED', 'CANCELLED', 'MISSED'].includes(tab)) {
    throw badRequest(`Unsupported appointment tab: ${String(query.tab)}`);
  }
  const today = new Date().toISOString().slice(0, 10);
  if (['TODAY', 'UPCOMING', 'MISSED'].includes(tab)) {
    params.push(today);
  }
  const todayParam = `$${params.length}::date`;
  if (tab === 'TODAY') conditions.push(`a.appointment_date = ${todayParam}`);
  else if (tab === 'UPCOMING') conditions.push(`a.appointment_date > ${todayParam} AND a.status IN ('PENDING','CONFIRMED','RESCHEDULE_REQUESTED')`);
  else if (tab === 'COMPLETED') conditions.push(`a.status = 'COMPLETED'`);
  else if (tab === 'CANCELLED') conditions.push(`a.status IN ('CANCELLED','REJECTED')`);
  else if (tab === 'MISSED') conditions.push(`(a.status = 'NO_SHOW' OR a.status = 'CONFIRMED') AND a.appointment_date < ${todayParam}`);

  const from = typeof query.from === 'string' && query.from.trim() ? query.from.trim() : undefined;
  const to = typeof query.to === 'string' && query.to.trim() ? query.to.trim() : undefined;
  if (from && !isValidDateString(from)) throw badRequest('Invalid from date.');
  if (to && !isValidDateString(to)) throw badRequest('Invalid to date.');
  if (from && to && from > to) throw badRequest('from must be on or before to.');
  if (from) {
    params.push(from);
    conditions.push(`a.appointment_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`a.appointment_date <= $${params.length}::date`);
  }
  const rows = await db.many(
    `${JOINED_APPOINTMENT_SELECT} WHERE ${conditions.join(' AND ')} ORDER BY a.appointment_date DESC, a.appointment_time ASC, a.id ASC`,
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
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) {
    params.push(`%${search}%`);
    conditions.push(
      `(a.reference ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR u.phone ILIKE $${params.length} OR dp.full_name ILIKE $${params.length})`,
    );
  }
  if (typeof query.status === 'string' && query.status.trim()) {
    const status = query.status.trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (status === 'ALL') {
      // No status restriction.
    } else if (['PENDING', 'REQUESTED'].includes(status)) {
      conditions.push(`a.status IN ('PENDING','RESCHEDULE_REQUESTED')`);
    } else if (status === 'RESCHEDULE_REQUESTED') {
      params.push('RESCHEDULE_REQUESTED');
      conditions.push(`a.status = $${params.length}`);
    } else if (['CANCELLED', 'CANCELED'].includes(status)) {
      conditions.push(`a.status IN ('CANCELLED','REJECTED')`);
    } else if (status === 'REJECTED') {
      params.push('REJECTED');
      conditions.push(`a.status = $${params.length}`);
    } else if (['CONFIRMED', 'COMPLETED', 'NO_SHOW', 'MISSED'].includes(status)) {
      params.push(status === 'MISSED' ? 'NO_SHOW' : status);
      conditions.push(`a.status = $${params.length}`);
    } else {
      throw badRequest('Invalid status filter.');
    }
  }
  if (typeof query.mode === 'string' && query.mode.trim()) {
    const canonical = parseConsultationMode(query.mode);
    params.push(canonical);
    const placeholder = `$${params.length}`;
    conditions.push(
      `(CASE
         WHEN lower(trim(a.mode)) IN ('in-clinic','in clinic','in clinic visit','clinic','in-person','in person','in_person','offline','physical') THEN 'In-Clinic'
         WHEN lower(trim(a.mode)) IN ('chat','audio/chat','audio','audio-chat','audio chat','audio video chat','audio consultation') THEN 'Chat'
         ELSE 'Video'
       END) = ${placeholder}`,
    );
  }
  const where = conditions.join(' AND ');
  const countRow = await db.one(
    `SELECT COUNT(*)::int AS total FROM appointments a JOIN users u ON u.id=a.user_id JOIN doctor_profiles dp ON dp.id=a.doctor_id WHERE ${where}`,
    params,
  );
  const rows = await db.many(
    `${JOINED_APPOINTMENT_SELECT} WHERE ${where} ORDER BY a.appointment_date DESC, a.appointment_time DESC, a.created_at DESC, a.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return { items: rows.map(mapAdminAppointment), total: Number(countRow?.total ?? 0) };
}

export async function adminGetAppointment(id: string) {
  if (!isUuid(id)) throw notFound('Appointment not found.');
  const row = await db.one(`${JOINED_APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  if (!row) throw notFound('Appointment not found.');
  return mapAdminAppointment(row);
}

const ADMIN_APPOINTMENT_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'RESCHEDULE_REQUESTED',
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
  'NO_SHOW',
];

const ADMIN_APPOINTMENT_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'COMPLETED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'CANCELLED', 'NO_SHOW'],
};

function adminAppointmentStatusLabel(status: string): string {
  return status.toLowerCase().replace(/_/g, ' ');
}

export async function adminUpdateAppointmentStatus(adminId: string, id: string, body: { status: string; reason?: string }) {
  if (!isUuid(id)) throw notFound('Appointment not found.');
  const target = String(body.status ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (!ADMIN_APPOINTMENT_STATUSES.includes(target)) {
    throw badRequest(`Unsupported appointment status: ${String(body.status ?? '')}`);
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const transition = await db.transaction(async (client) => {
    const existing = await client.query(`SELECT * FROM appointments WHERE id = $1 FOR UPDATE`, [id]);
    const appointment = existing.rows[0];
    if (!appointment) throw notFound('Appointment not found.');
    const current = adminAppointmentStatus(appointment.status);
    if (!ADMIN_APPOINTMENT_TRANSITIONS[current]?.includes(target)) {
      throw conflict(`Cannot transition appointment from ${current} to ${target}.`);
    }
    if (target === 'CANCELLED' && !reason) {
      throw badRequest('Cancellation reason is required.');
    }
    const sets = ['status = $2', 'updated_at = NOW()'];
    const params: unknown[] = [id, target];
    if (target === 'CONFIRMED') sets.push('confirmed_at = NOW()');
    if (target === 'COMPLETED') sets.push('completed_at = NOW()', 'confirmed_at = COALESCE(confirmed_at, NOW())');
    if (target === 'CANCELLED') {
      params.push(reason);
      sets.push(`cancellation_reason = $${params.length}`, 'cancelled_at = NOW()');
    }
    if (target === 'NO_SHOW') {
      params.push(reason || 'Patient did not attend');
      sets.push(`cancellation_reason = $${params.length}`);
    }
    const statusPlaceholder = `$${params.length + 1}`;
    const updatedResult = await client.query(
      `UPDATE appointments SET ${sets.join(', ')} WHERE id = $1 AND status = ${statusPlaceholder} RETURNING id`,
      [...params, appointment.status],
    );
    if (!updatedResult.rows.length) {
      throw conflict('The appointment changed while it was being updated.');
    }
    if (target === 'COMPLETED') {
      await client.query(
        `INSERT INTO doctor_patients (doctor_id, patient_user_id, authorization_status, last_visit_at, total_visits)
         VALUES ($1,$2,'LIMITED',NOW(),1)
         ON CONFLICT (doctor_id, patient_user_id) DO UPDATE
           SET last_visit_at = NOW(), total_visits = doctor_patients.total_visits + 1, updated_at = NOW()`,
        [appointment.doctor_id, appointment.user_id],
      );
    }
    return { previousStatus: current, rawPreviousStatus: appointment.status };
  });
  const updated = await db.one(`${JOINED_APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  if (!updated) throw notFound('Appointment not found.');
  const statusLabel = adminAppointmentStatusLabel(target);
  const notificationMetadata = {
    appointmentId: id,
    reference: updated.reference,
    status: target,
    date: dateOnly(updated.appointment_date),
    timeSlot: updated.time_slot,
    reason: reason || undefined,
  };
  await sendNotification('USER', updated.user_id, {
    type: 'APPOINTMENT_UPDATE',
    category: target === 'CANCELLED' ? 'APPOINTMENT_CANCELLATION' : 'APPOINTMENT_CONFIRMATION',
    title: `Appointment ${statusLabel}`,
    message: `Your appointment on ${dateOnly(updated.appointment_date)} at ${updated.time_slot} is now ${target}.`,
    link: '/user/appointments',
    metadata: notificationMetadata,
  });
  await sendNotification('DOCTOR', updated.doctor_user_id ?? updated.doctor_id, {
    type: 'APPOINTMENT_UPDATE',
    category: target === 'CANCELLED' ? 'APPOINTMENT_CANCELLATION' : 'REMINDER',
    title: `Appointment ${statusLabel}`,
    message: `Appointment with ${updated.patient_name} on ${dateOnly(updated.appointment_date)} at ${updated.time_slot} is now ${target}.`,
    link: '/doctor/appointments',
    metadata: notificationMetadata,
  });
  await auditEvent(
    adminId,
    'ADMIN',
    `ADMIN_APPOINTMENT_${target}`,
    'appointment',
    id,
    `Admin changed appointment status to ${target}.`,
    {
      previousStatus: transition.previousStatus,
      newStatus: target,
      reference: updated.reference,
      date: dateOnly(updated.appointment_date),
      timeSlot: updated.time_slot,
      reason: reason || undefined,
    },
  );
  return mapAdminAppointment(updated);
}

export async function adminRescheduleAppointment(
  adminId: string,
  id: string,
  body: { date?: string; time?: string; timeSlot?: string; scheduledAt?: string; reason?: string },
) {
  if (!isUuid(id)) throw notFound('Appointment not found.');
  let date = body.date;
  let time = body.time ?? body.timeSlot;
  if (body.scheduledAt !== undefined && body.scheduledAt !== null && String(body.scheduledAt).trim()) {
    const parsed = new Date(String(body.scheduledAt).trim());
    if (Number.isNaN(parsed.getTime())) throw badRequest('Invalid scheduledAt.');
    date = parsed.toISOString().slice(0, 10);
    time = `${String(parsed.getUTCHours()).padStart(2, '0')}:${String(parsed.getUTCMinutes()).padStart(2, '0')}`;
  }
  if (!isValidDateString(date)) throw badRequest('A valid date (YYYY-MM-DD) is required.');
  const today = new Date().toISOString().slice(0, 10);
  if (date < today) throw badRequest('Appointment date cannot be in the past.');
  const rawTime = time === undefined || time === null ? '' : String(time).trim();
  if (!rawTime) throw badRequest('A valid time is required.');
  const normalizedTime = normalizeTime(rawTime);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  let previous: { date: string; time: string; status: string };
  try {
    previous = await db.transaction(async (client) => {
      const existing = await client.query(`SELECT * FROM appointments WHERE id = $1 FOR UPDATE`, [id]);
      const appointment = existing.rows[0];
      if (!appointment) throw notFound('Appointment not found.');
      if (!['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED'].includes(appointment.status)) {
        throw conflict('Only pending, confirmed, or reschedule-requested appointments can be rescheduled.');
      }
      const doctorResult = await client.query(`SELECT * FROM doctor_profiles WHERE id = $1 FOR UPDATE`, [
        appointment.doctor_id,
      ]);
      const doctor = doctorResult.rows[0];
      if (!doctor) throw notFound('Doctor not found.');
      if (doctor.verification_status !== 'APPROVED' || !doctor.is_available) {
        throw badRequest('Doctor is not currently available for booking.');
      }
      await validateSlotForBooking(client, doctor, date, normalizedTime, id);
      const timestamp = appointmentTimestamp(date, normalizedTime);
      const updatedResult = await client.query(
        `UPDATE appointments
            SET appointment_date = $2,
                time_slot = $3,
                appointment_time = $4,
                status = 'CONFIRMED',
                confirmed_at = NOW(),
                proposed_date = NULL,
                proposed_time = NULL,
                reschedule_note = NULL,
                updated_at = NOW()
          WHERE id = $1
          RETURNING id`,
        [id, date, normalizedTime, timestamp],
      );
      if (!updatedResult.rows.length) throw notFound('Appointment not found.');
      return {
        date: dateOnly(appointment.appointment_date),
        time: appointment.time_slot ?? '',
        status: adminAppointmentStatus(appointment.status),
      };
    });
  } catch (error) {
    throwDbConflict(error, 'The new appointment time conflicts with an existing booking.');
  }
  const updated = await db.one(`${JOINED_APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  if (!updated) throw notFound('Appointment not found.');
  const notificationMetadata = {
    appointmentId: id,
    reference: updated.reference,
    status: 'CONFIRMED',
    date,
    time: normalizedTime,
    previousDate: previous.date,
    previousTime: previous.time,
    reason: reason || undefined,
  };
  await sendNotification('USER', updated.user_id, {
    type: 'APPOINTMENT_CONFIRMATION',
    category: 'RESCHEDULE_REQUEST',
    title: 'Appointment rescheduled',
    message: `Your appointment was rescheduled to ${date} at ${normalizedTime}.`,
    link: '/user/appointments',
    metadata: notificationMetadata,
  });
  await sendNotification('DOCTOR', updated.doctor_user_id ?? updated.doctor_id, {
    type: 'APPOINTMENT_CONFIRMATION',
    category: 'RESCHEDULE_REQUEST',
    title: 'Appointment rescheduled',
    message: `Appointment with ${updated.patient_name} was rescheduled to ${date} at ${normalizedTime}.`,
    link: '/doctor/appointments',
    metadata: notificationMetadata,
  });
  await auditEvent(
    adminId,
    'ADMIN',
    'ADMIN_APPOINTMENT_RESCHEDULED',
    'appointment',
    id,
    'Admin rescheduled an appointment.',
    {
      previousDate: previous.date,
      previousTime: previous.time,
      previousStatus: previous.status,
      date,
      time: normalizedTime,
      status: 'CONFIRMED',
      reference: updated.reference,
      reason: reason || undefined,
    },
  );
  return mapAdminAppointment(updated);
}

export async function listUpcomingForUserInternal(userId: string) {
  if (!isUuid(userId)) return [];
  const rows = await db.many(
    `${JOINED_APPOINTMENT_SELECT} WHERE a.user_id = $1 AND a.appointment_date >= CURRENT_DATE AND a.status IN ('PENDING','CONFIRMED','RESCHEDULE_REQUESTED') ORDER BY a.appointment_date ASC, a.appointment_time ASC LIMIT 10`,
    [userId],
  );
  return rows.map(mapUserAppointment);
}
