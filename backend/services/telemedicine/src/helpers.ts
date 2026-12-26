import {
  audit,
  badRequest,
  conflict,
  db,
  notFound,
  notify,
  type NotificationRecipientType,
} from '@nutrivedha/shared';

export type DoctorRow = Record<string, any>;

export const DOCTOR_REQUIRED_DOCUMENTS = [
  'Medical Council Registration Certificate',
  'Degree Certificate (BAMS/MD)',
  'Government ID Proof',
  'Clinic Address Proof',
];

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

export type CanonicalMode = 'Video' | 'In-Clinic' | 'Chat';

export function canonicalMode(value: unknown): CanonicalMode {
  const raw = String(value ?? '').trim().toLowerCase();
  if (raw === 'in-clinic' || raw === 'in clinic' || raw === 'clinic' || raw === 'in-clinic visit' || raw === 'in-person') return 'In-Clinic';
  if (raw === 'chat' || raw === 'audio/chat' || raw === 'audio' || raw === 'audio-chat') return 'Chat';
  return 'Video';
}

export function parseConsultationMode(value: unknown): CanonicalMode {
  const raw = String(value ?? '').trim().toLowerCase().replace(/[_/-]+/g, ' ').replace(/\s+/g, ' ');
  if (['video', 'video consultation', 'video call', 'online', 'teleconsultation'].includes(raw)) return 'Video';
  if (['in person', 'in clinic', 'in clinic visit', 'clinic', 'offline', 'physical'].includes(raw)) return 'In-Clinic';
  if (['chat', 'audio chat', 'audio', 'audio video chat', 'audio consultation'].includes(raw)) return 'Chat';
  throw badRequest('consultationMode must be VIDEO, IN_PERSON, CHAT, or a supported mode.');
}

export function userMode(mode: unknown): 'Video Consultation' | 'In-Clinic Visit' | 'Audio/Chat' {
  const canonical = canonicalMode(mode);
  if (canonical === 'In-Clinic') return 'In-Clinic Visit';
  if (canonical === 'Chat') return 'Audio/Chat';
  return 'Video Consultation';
}

export function adminMode(mode: unknown): 'VIDEO' | 'CLINIC' | 'CHAT' {
  const canonical = canonicalMode(mode);
  if (canonical === 'In-Clinic') return 'CLINIC';
  if (canonical === 'Chat') return 'CHAT';
  return 'VIDEO';
}

export function userAppointmentStatus(status: unknown): 'Confirmed' | 'Pending' | 'Completed' | 'Cancelled' {
  const raw = String(status ?? '').toUpperCase();
  if (raw === 'CONFIRMED') return 'Confirmed';
  if (raw === 'COMPLETED') return 'Completed';
  if (raw === 'CANCELLED' || raw === 'REJECTED') return 'Cancelled';
  return 'Pending';
}

export function adminAppointmentStatus(status: unknown): 'PENDING' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW' {
  const raw = String(status ?? '').toUpperCase();
  if (raw === 'CONFIRMED') return 'CONFIRMED';
  if (raw === 'COMPLETED') return 'COMPLETED';
  if (raw === 'CANCELLED' || raw === 'REJECTED') return 'CANCELLED';
  if (raw === 'NO_SHOW') return 'NO_SHOW';
  return 'PENDING';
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

export function patientReference(id: string): string {
  const compact = String(id).replace(/-/g, '').slice(0, 8).toUpperCase();
  return `NV-PT-${compact}`;
}

export function normalizeTime(value: unknown): string {
  const raw = String(value ?? '').trim().toLowerCase();
  const match = raw.match(/^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(am|pm)?$/);
  if (!match) throw badRequest('Time must be in HH:MM or h:mm AM/PM format.');
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  const second = Number(match[3] ?? '0');
  const meridiem = match[4];
  if (minute > 59 || second > 59) throw badRequest('Invalid minutes in time.');
  if (meridiem) {
    if (hour < 1 || hour > 12) throw badRequest('Invalid hour in 12-hour time.');
    if (meridiem === 'pm' && hour !== 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
  }
  if (hour > 23) throw badRequest('Hour must be between 0 and 23.');
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function formatTime12(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  let hour = Number(hStr);
  const minute = mStr ?? '00';
  const meridiem = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  return `${String(hour).padStart(2, '0')}:${minute} ${meridiem}`;
}

export function normalizeDay(value: unknown): string {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const raw = String(value ?? '').trim().toLowerCase();
  const found = days.find((day) => day.toLowerCase() === raw || day.toLowerCase().slice(0, 3) === raw);
  if (!found) throw badRequest('Day must be a valid weekday.');
  return found;
}

export function dayFromDate(date: string): string {
  const parsed = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) throw badRequest('Invalid date.');
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[parsed.getUTCDay()];
}

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
}

export function appointmentTimestamp(date: string, timeSlot: string): Date {
  const normalized = normalizeTime(timeSlot);
  const dateObj = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(dateObj.getTime())) throw badRequest('Invalid appointment date.');
  const [h, m] = normalized.split(':').map(Number);
  return new Date(Date.UTC(dateObj.getUTCFullYear(), dateObj.getUTCMonth(), dateObj.getUTCDate(), h, m, 0));
}

export function generateSlots(slot: { start_time: string; end_time: string; break_start?: string | null; break_end?: string | null; slot_minutes?: number }, limit = 60): string[] {
  const step = Math.max(5, Number(slot.slot_minutes ?? 30));
  const start = toMinutes(normalizeTime(slot.start_time));
  const end = toMinutes(normalizeTime(slot.end_time));
  const breakStart = slot.break_start ? toMinutes(normalizeTime(slot.break_start)) : null;
  const breakEnd = slot.break_end ? toMinutes(normalizeTime(slot.break_end)) : null;
  const result: string[] = [];
  for (let cursor = start; cursor + step <= end && result.length < limit; cursor += step) {
    const overlapsBreak = breakStart !== null && breakEnd !== null && cursor < breakEnd && cursor + step > breakStart;
    if (!overlapsBreak) {
      const hh = String(Math.floor(cursor / 60)).padStart(2, '0');
      const mm = String(cursor % 60).padStart(2, '0');
      result.push(formatTime12(`${hh}:${mm}`));
    }
  }
  return result;
}

export function mapAvailability(row: Record<string, any>) {
  return {
    id: row.id,
    day: row.day_of_week,
    start: row.start_time,
    end: row.end_time,
    breakStart: row.break_start ?? undefined,
    breakEnd: row.break_end ?? undefined,
    mode: canonicalMode(row.mode),
    slotMinutes: Number(row.slot_minutes ?? 30),
    active: Boolean(row.is_active),
  };
}

export function mapDoctorProfile(row: Record<string, any>) {
  return {
    id: row.id,
    fullName: row.full_name ?? '',
    email: row.email ?? '',
    mobile: row.mobile ?? '',
    avatarUrl: row.avatar_url ?? '',
    specialization: row.specialization ?? '',
    qualifications: row.qualifications ?? '',
    registrationNumber: row.registration_number ?? '',
    experienceYears: Number(row.experience_years ?? 0),
    hospital: row.hospital ?? '',
    clinicAddress: row.clinic_address ?? '',
    city: row.city ?? '',
    state: row.state ?? '',
    languages: Array.isArray(row.languages) ? row.languages : [],
    bio: row.bio ?? '',
    consultationFee: Number(row.consultation_fee ?? 0),
    consultationModes: (Array.isArray(row.consultation_modes) ? row.consultation_modes : ['Video']).map(canonicalMode),
    workingHours: row.working_hours ?? '',
    council: row.council ?? '',
    yearOfRegistration: row.year_of_registration ?? '',
  };
}

export function mapDoctorVerificationStatus(status: unknown): string {
  const raw = String(status ?? 'NOT_SUBMITTED').toUpperCase();
  if (raw === 'ADDITIONAL_DOCUMENTS') return 'ADDITIONAL_DOCUMENTS_REQUIRED';
  if (raw === 'INACTIVE') return 'NOT_SUBMITTED';
  return raw;
}

export function maskDoctorForPublic(
  row: Record<string, any>,
  availability: Record<string, any>[],
  computed?: { availableDays: string[]; availableSlots: string[] },
) {
  const active = availability.filter((slot) => Boolean(slot.is_active));
  const days = Array.from(new Set(active.map((slot) => slot.day_of_week)));
  const slots: string[] = [];
  for (const slot of active) {
    for (const start of generateSlots(slot as { start_time: string; end_time: string; break_start?: string | null; break_end?: string | null; slot_minutes?: number }, 12)) {
      if (!slots.includes(start)) slots.push(start);
      if (slots.length >= 30) break;
    }
    if (slots.length >= 30) break;
  }
  return {
    id: row.id,
    name: row.full_name ?? '',
    title: row.qualifications ?? '',
    specialization: row.specialization ?? '',
    experienceYears: Number(row.experience_years ?? 0),
    registrationNumber: row.registration_number ?? '',
    consultationFeeINR: Number(row.consultation_fee ?? 0),
    rating: Number(row.rating ?? 5),
    reviewCount: Number(row.review_count ?? 0),
    languages: Array.isArray(row.languages) ? row.languages : [],
    about: row.bio ?? '',
    clinicAddress: [row.clinic_address, row.city, row.state].filter(Boolean).join(', '),
    avatarUrl: row.avatar_url ?? '',
    availableDays: computed ? computed.availableDays : days,
    availableSlots: computed ? computed.availableSlots : slots,
  };
}

export async function resolveDoctorForUser(userId: string): Promise<Record<string, any>> {
  const row = await db.one(`SELECT * FROM doctor_profiles WHERE user_id::text = $1 LIMIT 1`, [userId]);
  if (!row) throw notFound('Doctor profile not found. Complete registration first.');
  return row;
}

export async function findDoctorById(id: string): Promise<Record<string, any>> {
  if (!isUuid(id)) throw notFound('Doctor not found.');
  const row = await db.one(`SELECT * FROM doctor_profiles WHERE id = $1`, [id]);
  if (!row) throw notFound('Doctor not found.');
  return row;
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
    // Notification failures must not break clinical workflows.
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
    // Audit emission is best-effort.
  }
}

export function throwDbConflict(error: unknown, message = 'A record with these details already exists.'): never {
  if (typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505') {
    throw conflict(message);
  }
  throw error;
}
