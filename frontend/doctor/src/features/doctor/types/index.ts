// ============================================================================
// NutriVedha Doctor Portal Domain Types
// Frontend demonstration models only — not connected to a live backend.
// ============================================================================

export type DoctorVerificationStatus =
  | 'NOT_SUBMITTED'
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'ADDITIONAL_DOCUMENTS_REQUIRED'
  | 'SUSPENDED';

export type ConsultationMode = 'Video' | 'In-Clinic' | 'Chat';

export type DoctorAppointmentStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'RESCHEDULE_REQUESTED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'COMPLETED';

export type ReportAccessStatus = 'GRANTED' | 'DENIED' | 'EXPIRED';

export type ReportCategory =
  | 'Blood Test'
  | 'Medical Prescription'
  | 'Scan Report'
  | 'Diagnostic Report'
  | 'General Health Report';

export type PrescriptionStatus = 'DRAFT' | 'COMPLETED';

export type DoctorNotificationCategory =
  | 'APPOINTMENT_REQUEST'
  | 'APPOINTMENT_CONFIRMATION'
  | 'APPOINTMENT_CANCELLATION'
  | 'RESCHEDULE_REQUEST'
  | 'REMINDER'
  | 'ADMIN_ANNOUNCEMENT'
  | 'VERIFICATION_UPDATE';

export interface DoctorProfile {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  avatarUrl?: string;
  specialization: string;
  qualifications: string;
  registrationNumber: string;
  experienceYears: number;
  hospital: string;
  clinicAddress: string;
  city: string;
  state: string;
  languages: string[];
  bio: string;
  consultationFee: number;
  consultationModes: ConsultationMode[];
  workingHours: string;
  council: string;
  yearOfRegistration: string;
}

export interface DoctorVerification {
  status: DoctorVerificationStatus;
  submittedAt?: string;
  reviewedAt?: string;
  adminRemarks?: string;
  requiredDocuments: string[];
  missingDocuments?: string[];
  progress: number;
}

export interface DoctorRegistrationPayload {
  fullName: string;
  email: string;
  mobile: string;
  specialization: string;
  qualifications: string;
  registrationNumber: string;
  experienceYears: number;
  hospital: string;
  clinicAddress: string;
  city: string;
  state: string;
  languages: string;
  bio: string;
  consultationFee: number;
  consultationModes: ConsultationMode[];
  workingHours: string;
  documents: string[];
}

export interface DoctorAppointment {
  id: string;
  reference: string;
  patientId: string;
  patientName: string;
  patientReference: string;
  patientAvatarUrl?: string;
  date: string;
  timeSlot: string;
  mode: ConsultationMode;
  reason: string;
  requestedAt: string;
  status: DoctorAppointmentStatus;
  fee: number;
  notes?: string;
  rejectionReason?: string;
  rescheduleNote?: string;
  proposedDate?: string;
  proposedTime?: string;
  meetingLink?: string;
  completedAt?: string;
}

export interface DoctorPatient {
  id: string;
  reference: string;
  fullName: string;
  age: number;
  gender: 'Female' | 'Male' | 'Other';
  avatarUrl?: string;
  city: string;
  phone: string;
  email: string;
  dosha?: string;
  bloodGroup?: string;
  allergies: string[];
  conditions: string[];
  authorized: boolean;
  authorizationNote?: string;
  lastVisit?: string;
  totalVisits: number;
  primaryConcern: string;
}

export interface PatientNote {
  id: string;
  patientId: string;
  date: string;
  text: string;
  author: string;
}

export interface PatientReport {
  id: string;
  patientId: string;
  patientName: string;
  patientReference: string;
  title: string;
  category: ReportCategory;
  uploadedAt: string;
  reportDate: string;
  accessStatus: ReportAccessStatus;
  accessNote?: string;
  fileName: string;
  fileType: 'pdf' | 'image';
  previewSnippet: string;
  notes?: string;
}

export interface MedicineRow {
  id: string;
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export interface Prescription {
  id: string;
  reference: string;
  patientId: string;
  patientName: string;
  patientReference: string;
  consultationRef?: string;
  date: string;
  diagnosis: string;
  medicines: MedicineRow[];
  advice: string;
  followUp: string;
  status: PrescriptionStatus;
  notes?: string;
}

export interface ConsultationRecord {
  id: string;
  reference: string;
  appointmentRef: string;
  patientId: string;
  patientName: string;
  patientReference: string;
  date: string;
  mode: ConsultationMode;
  summary: string;
  notes: string;
  prescriptionRef?: string;
  followUp: string;
}

export interface DoctorNotification {
  id: string;
  title: string;
  message: string;
  category: DoctorNotificationCategory;
  isRead: boolean;
  createdAt: string;
  link?: string;
}

export interface AvailabilitySlot {
  id: string;
  day: string;
  start: string;
  end: string;
  breakStart?: string;
  breakEnd?: string;
  mode: ConsultationMode;
  slotMinutes: number;
  active: boolean;
}

export interface LeaveBlock {
  id: string;
  date: string;
  reason: string;
}

export interface DoctorSettings {
  emailNotifications: boolean;
  smsNotifications: boolean;
  pushNotifications: boolean;
  appointmentReminders: boolean;
  autoAcceptAppointments: boolean;
  defaultMode: ConsultationMode;
  slotDurationMinutes: number;
  bufferMinutes: number;
  shareProfilePublicly: boolean;
  allowPatientReports: boolean;
  showFee: boolean;
}
