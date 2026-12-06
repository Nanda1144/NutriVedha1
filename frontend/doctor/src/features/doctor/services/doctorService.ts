// ============================================================================
// NutriVedha Doctor Portal — Service Contract
//
// This file defines the boundary between the doctor frontend and the future
// telemedicine / medical / notification services. No network calls are made in
// this phase. The Zustand store (`useDoctorStore`) currently fulfils the same
// contract with local mock data, so it can be swapped for a real client later
// without changing the pages.
// ============================================================================

import type {
  AvailabilitySlot,
  ConsultationRecord,
  DoctorAppointment,
  DoctorNotification,
  DoctorPatient,
  DoctorProfile,
  DoctorSettings,
  DoctorVerification,
  LeaveBlock,
  PatientNote,
  PatientReport,
  Prescription,
} from '../types';

export interface DoctorServiceContract {
  // Profile & verification
  getProfile(): Promise<DoctorProfile>;
  updateProfile(patch: Partial<DoctorProfile>): Promise<DoctorProfile>;
  getVerification(): Promise<DoctorVerification>;
  submitVerification(payload: Partial<DoctorProfile>): Promise<DoctorVerification>;
  resubmitVerification(note: string): Promise<DoctorVerification>;

  // Appointments
  listAppointments(): Promise<DoctorAppointment[]>;
  acceptAppointment(id: string): Promise<DoctorAppointment>;
  rejectAppointment(id: string, reason: string): Promise<DoctorAppointment>;
  proposeReschedule(id: string, date: string, time: string, note: string): Promise<DoctorAppointment>;
  updateAppointmentNotes(id: string, notes: string): Promise<DoctorAppointment>;

  // Availability
  listAvailability(): Promise<AvailabilitySlot[]>;
  saveAvailability(slot: AvailabilitySlot): Promise<AvailabilitySlot>;
  deleteAvailability(id: string): Promise<void>;
  listLeaves(): Promise<LeaveBlock[]>;
  addLeave(date: string, reason: string): Promise<LeaveBlock>;

  // Patients (access is enforced by the backend)
  listPatients(): Promise<DoctorPatient[]>;
  addPatientNote(patientId: string, text: string): Promise<PatientNote>;
  listPatientReports(patientId?: string): Promise<PatientReport[]>;

  // Consultations & prescriptions
  listConsultations(): Promise<ConsultationRecord[]>;
  completeConsultation(
    appointmentId: string,
    summary: string,
    notes: string,
    followUp: string,
    prescriptionRef?: string
  ): Promise<ConsultationRecord>;
  listPrescriptions(): Promise<Prescription[]>;
  savePrescription(prescription: Prescription): Promise<Prescription>;

  // Notifications & settings
  listNotifications(): Promise<DoctorNotification[]>;
  markNotificationRead(id: string): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
  getSettings(): Promise<DoctorSettings>;
  updateSettings(patch: Partial<DoctorSettings>): Promise<DoctorSettings>;
}
