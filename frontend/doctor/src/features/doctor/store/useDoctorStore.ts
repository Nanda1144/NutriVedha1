import { create } from 'zustand';
import {
  AvailabilitySlot,
  ConsultationMode,
  ConsultationRecord,
  DoctorAppointment,
  DoctorNotification,
  DoctorNotificationCategory,
  DoctorPatient,
  DoctorProfile,
  DoctorRegistrationPayload,
  DoctorSettings,
  DoctorVerification,
  DoctorVerificationStatus,
  LeaveBlock,
  PatientNote,
  PatientReport,
  Prescription,
} from '../types';
import {
  MOCK_AVAILABILITY,
  MOCK_CONSULTATIONS,
  MOCK_DOCTOR_APPOINTMENTS,
  MOCK_DOCTOR_NOTIFICATIONS,
  MOCK_DOCTOR_PROFILE,
  MOCK_DOCTOR_SETTINGS,
  MOCK_DOCTOR_VERIFICATION,
  MOCK_LEAVES,
  MOCK_PATIENT_NOTES,
  MOCK_PATIENT_REPORTS,
  MOCK_PATIENTS,
  MOCK_PRESCRIPTIONS,
} from '../services/doctorMockData';

const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const now = () => new Date().toISOString();

interface DoctorState {
  profile: DoctorProfile;
  verification: DoctorVerification;
  appointments: DoctorAppointment[];
  patients: DoctorPatient[];
  patientNotes: PatientNote[];
  reports: PatientReport[];
  prescriptions: Prescription[];
  consultations: ConsultationRecord[];
  notifications: DoctorNotification[];
  availability: AvailabilitySlot[];
  leaves: LeaveBlock[];
  settings: DoctorSettings;

  updateProfile: (patch: Partial<DoctorProfile>) => void;
  submitRegistration: (payload: DoctorRegistrationPayload) => void;
  setVerificationStatus: (status: DoctorVerificationStatus, remarks?: string) => void;
  resubmitVerification: (note: string) => void;

  acceptAppointment: (id: string) => void;
  rejectAppointment: (id: string, reason: string) => void;
  proposeReschedule: (id: string, date: string, time: string, note: string) => void;
  acceptPatientReschedule: (id: string) => void;
  cancelAppointment: (id: string, reason: string) => void;
  completeAppointment: (id: string, notes?: string) => void;
  updateAppointmentNotes: (id: string, notes: string) => void;

  addAvailability: (slot: Omit<AvailabilitySlot, 'id'>) => void;
  updateAvailability: (slot: AvailabilitySlot) => void;
  removeAvailability: (id: string) => void;
  toggleAvailability: (id: string) => void;
  addLeave: (date: string, reason: string) => void;
  removeLeave: (id: string) => void;

  addPatientNote: (patientId: string, text: string) => void;

  savePrescription: (prescription: Prescription) => void;
  completePrescription: (id: string) => void;
  deletePrescription: (id: string) => void;

  completeConsultation: (
    appointmentId: string,
    summary: string,
    notes: string,
    followUp: string,
    prescriptionRef?: string,
    modeOverride?: ConsultationMode
  ) => ConsultationRecord | null;

  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  pushNotification: (title: string, message: string, category: DoctorNotificationCategory, link?: string) => void;

  updateSettings: (patch: Partial<DoctorSettings>) => void;
}

export const useDoctorStore = create<DoctorState>((set, get) => ({
  profile: MOCK_DOCTOR_PROFILE,
  verification: MOCK_DOCTOR_VERIFICATION,
  appointments: MOCK_DOCTOR_APPOINTMENTS,
  patients: MOCK_PATIENTS,
  patientNotes: MOCK_PATIENT_NOTES,
  reports: MOCK_PATIENT_REPORTS,
  prescriptions: MOCK_PRESCRIPTIONS,
  consultations: MOCK_CONSULTATIONS,
  notifications: MOCK_DOCTOR_NOTIFICATIONS,
  availability: MOCK_AVAILABILITY,
  leaves: MOCK_LEAVES,
  settings: MOCK_DOCTOR_SETTINGS,

  updateProfile: (patch) => set((state) => ({ profile: { ...state.profile, ...patch } })),

  submitRegistration: (payload) => {
    const submittedAt = now();
    const languages = payload.languages
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean);
    set((state) => ({
      profile: {
        ...state.profile,
        fullName: payload.fullName,
        email: payload.email,
        mobile: payload.mobile,
        specialization: payload.specialization,
        qualifications: payload.qualifications,
        registrationNumber: payload.registrationNumber,
        experienceYears: payload.experienceYears,
        hospital: payload.hospital,
        clinicAddress: payload.clinicAddress,
        city: payload.city,
        state: payload.state,
        languages: languages.length ? languages : state.profile.languages,
        bio: payload.bio,
        consultationFee: payload.consultationFee,
        consultationModes: payload.consultationModes.length ? payload.consultationModes : state.profile.consultationModes,
        workingHours: payload.workingHours,
      },
      verification: {
        ...state.verification,
        status: 'PENDING',
        submittedAt,
        reviewedAt: undefined,
        adminRemarks: 'Application received. The clinical governance team will review your documents.',
        missingDocuments: [],
        progress: 40,
      },
    }));
    get().pushNotification(
      'Verification submitted',
      'Your professional registration has been submitted for review.',
      'VERIFICATION_UPDATE',
      '/doctor/verification'
    );
  },

  setVerificationStatus: (status, remarks) => {
    const progressMap: Record<DoctorVerificationStatus, number> = {
      NOT_SUBMITTED: 0,
      PENDING: 40,
      UNDER_REVIEW: 65,
      APPROVED: 100,
      REJECTED: 100,
      ADDITIONAL_DOCUMENTS_REQUIRED: 55,
      SUSPENDED: 100,
    };
    set((state) => ({
      verification: {
        ...state.verification,
        status,
        progress: progressMap[status],
        adminRemarks:
          remarks ??
          (status === 'APPROVED'
            ? 'Demonstration record — credentials verified in the mock environment.'
            : state.verification.adminRemarks),
        reviewedAt: status === 'UNDER_REVIEW' || status === 'PENDING' ? undefined : now(),
        missingDocuments:
          status === 'ADDITIONAL_DOCUMENTS_REQUIRED'
            ? ['Updated state council registration certificate']
            : status === 'APPROVED'
              ? []
              : state.verification.missingDocuments,
      },
    }));
  },

  resubmitVerification: (note) => {
    set((state) => ({
      verification: {
        ...state.verification,
        status: 'UNDER_REVIEW',
        progress: 65,
        reviewedAt: undefined,
        adminRemarks: note || 'Additional documents submitted. Review is in progress.',
        missingDocuments: [],
      },
    }));
    get().pushNotification(
      'Documents resubmitted',
      'Your additional documents are now under review.',
      'VERIFICATION_UPDATE',
      '/doctor/verification'
    );
  },

  acceptAppointment: (id) => {
    set((state) => ({
      appointments: state.appointments.map((appt) =>
        appt.id === id
          ? {
              ...appt,
              status: 'CONFIRMED',
              meetingLink: appt.mode === 'Video' ? `demo://nutrivedha/consultation/${appt.id}` : undefined,
              rejectionReason: undefined,
            }
          : appt
      ),
    }));
    const appt = get().appointments.find((a) => a.id === id);
    if (appt) {
      get().pushNotification(
        'Appointment confirmed',
        `${appt.patientName}'s ${appt.mode.toLowerCase()} consultation has been confirmed.`,
        'APPOINTMENT_CONFIRMATION',
        '/doctor/appointments'
      );
    }
  },

  rejectAppointment: (id, reason) => {
    set((state) => ({
      appointments: state.appointments.map((appt) =>
        appt.id === id ? { ...appt, status: 'REJECTED', rejectionReason: reason } : appt
      ),
    }));
    const appt = get().appointments.find((a) => a.id === id);
    if (appt) {
      get().pushNotification(
        'Appointment declined',
        `${appt.patientName}'s request was declined. The reason has been shared with the patient.`,
        'APPOINTMENT_CANCELLATION',
        '/doctor/appointment-requests'
      );
    }
  },

  proposeReschedule: (id, date, time, note) => {
    set((state) => ({
      appointments: state.appointments.map((appt) =>
        appt.id === id
          ? {
              ...appt,
              status: 'RESCHEDULE_REQUESTED',
              proposedDate: date,
              proposedTime: time,
              rescheduleNote: note,
            }
          : appt
      ),
    }));
    const appt = get().appointments.find((a) => a.id === id);
    if (appt) {
      get().pushNotification(
        'Reschedule proposed',
        `A new time has been proposed for ${appt.patientName}.`,
        'RESCHEDULE_REQUEST',
        '/doctor/appointment-requests'
      );
    }
  },

  acceptPatientReschedule: (id) => {
    set((state) => ({
      appointments: state.appointments.map((appt) =>
        appt.id === id && appt.proposedDate && appt.proposedTime
          ? {
              ...appt,
              date: appt.proposedDate,
              timeSlot: appt.proposedTime,
              status: 'CONFIRMED',
              proposedDate: undefined,
              proposedTime: undefined,
              rescheduleNote: 'Reschedule accepted by doctor.',
              meetingLink: appt.mode === 'Video' ? `demo://nutrivedha/consultation/${appt.id}` : undefined,
            }
          : appt
      ),
    }));
  },

  cancelAppointment: (id, reason) => {
    const appt = get().appointments.find((a) => a.id === id);
    set((state) => ({
      appointments: state.appointments.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'CANCELLED',
              rejectionReason: reason || 'Cancelled by doctor.',
              proposedDate: undefined,
              proposedTime: undefined,
            }
          : item
      ),
    }));
    if (appt) {
      get().pushNotification(
        'Appointment cancelled',
        `${appt.patientName}'s consultation on ${appt.date} was cancelled.`,
        'APPOINTMENT_CANCELLATION',
        '/doctor/appointments'
      );
    }
  },

  completeAppointment: (id, notes) => {
    set((state) => ({
      appointments: state.appointments.map((appt) =>
        appt.id === id
          ? {
              ...appt,
              status: 'COMPLETED',
              completedAt: now(),
              notes: notes ?? appt.notes,
            }
          : appt
      ),
    }));
  },

  updateAppointmentNotes: (id, notes) => {
    set((state) => ({
      appointments: state.appointments.map((appt) => (appt.id === id ? { ...appt, notes } : appt)),
    }));
  },

  addAvailability: (slot) => {
    set((state) => ({ availability: [...state.availability, { ...slot, id: uid('slot') }] }));
  },

  updateAvailability: (slot) => {
    set((state) => ({ availability: state.availability.map((s) => (s.id === slot.id ? slot : s)) }));
  },

  removeAvailability: (id) => {
    set((state) => ({ availability: state.availability.filter((s) => s.id !== id) }));
  },

  toggleAvailability: (id) => {
    set((state) => ({
      availability: state.availability.map((s) => (s.id === id ? { ...s, active: !s.active } : s)),
    }));
  },

  addLeave: (date, reason) => {
    set((state) => ({ leaves: [...state.leaves, { id: uid('leave'), date, reason }] }));
  },

  removeLeave: (id) => {
    set((state) => ({ leaves: state.leaves.filter((l) => l.id !== id) }));
  },

  addPatientNote: (patientId, text) => {
    set((state) => ({
      patientNotes: [
        {
          id: uid('note'),
          patientId,
          date: now(),
          author: state.profile.fullName,
          text,
        },
        ...state.patientNotes,
      ],
    }));
  },

  savePrescription: (prescription) => {
    set((state) => {
      const exists = state.prescriptions.some((p) => p.id === prescription.id);
      return {
        prescriptions: exists
          ? state.prescriptions.map((p) => (p.id === prescription.id ? prescription : p))
          : [prescription, ...state.prescriptions],
      };
    });
  },

  completePrescription: (id) => {
    set((state) => ({
      prescriptions: state.prescriptions.map((p) => (p.id === id ? { ...p, status: 'COMPLETED' } : p)),
    }));
  },

  deletePrescription: (id) => {
    set((state) => ({ prescriptions: state.prescriptions.filter((p) => p.id !== id) }));
  },

  completeConsultation: (appointmentId, summary, notes, followUp, prescriptionRef, modeOverride) => {
    const appt = get().appointments.find((a) => a.id === appointmentId);
    if (!appt) return null;
    const record: ConsultationRecord = {
      id: uid('cons'),
      reference: `NV-CON-${Math.floor(80000 + Math.random() * 9000)}`,
      appointmentRef: appt.reference,
      patientId: appt.patientId,
      patientName: appt.patientName,
      patientReference: appt.patientReference,
      date: now(),
      mode: modeOverride ?? appt.mode,
      summary,
      notes,
      prescriptionRef,
      followUp,
    };
    set((state) => ({
      consultations: [record, ...state.consultations],
      appointments: state.appointments.map((a) =>
        a.id === appointmentId ? { ...a, status: 'COMPLETED', completedAt: now(), notes } : a
      ),
    }));
    get().pushNotification(
      'Consultation completed',
      `Clinical notes for ${appt.patientName} have been saved to consultation history.`,
      'APPOINTMENT_CONFIRMATION',
      '/doctor/consultation-history'
    );
    return record;
  },

  markNotificationRead: (id) => {
    set((state) => ({
      notifications: state.notifications.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    }));
  },

  markAllNotificationsRead: () => {
    set((state) => ({ notifications: state.notifications.map((n) => ({ ...n, isRead: true })) }));
  },

  pushNotification: (title, message, category, link) => {
    set((state) => ({
      notifications: [
        {
          id: uid('notif'),
          title,
          message,
          category,
          isRead: false,
          createdAt: now(),
          link,
        },
        ...state.notifications,
      ],
    }));
  },

  updateSettings: (patch) => set((state) => ({ settings: { ...state.settings, ...patch } })),
}));

export const selectAppointmentRequests = (state: DoctorState) =>
  state.appointments.filter(
    (a) => a.status === 'PENDING' || a.status === 'RESCHEDULE_REQUESTED'
  );

export const selectAppointmentRequestCount = (state: DoctorState) =>
  state.appointments.filter(
    (a) => a.status === 'PENDING' || a.status === 'RESCHEDULE_REQUESTED'
  ).length;

export const selectUnreadNotificationCount = (state: DoctorState) =>
  state.notifications.filter((n) => !n.isRead).length;
