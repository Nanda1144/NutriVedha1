import { badRequest, conflict } from '@nutrivedha/shared';

export const ADMIN_DOCTOR_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE'] as const;
export type AdminDoctorStatus = (typeof ADMIN_DOCTOR_STATUSES)[number];

export const ADMIN_DOCTOR_TRANSITION_STATUSES = ['APPROVED', 'REJECTED', 'SUSPENDED'] as const;
export type AdminDoctorTransitionStatus = (typeof ADMIN_DOCTOR_TRANSITION_STATUSES)[number];

export const ADMIN_DOCTOR_ALLOWED_TRANSITIONS: Record<AdminDoctorStatus, readonly AdminDoctorTransitionStatus[]> = {
  PENDING: ['APPROVED', 'REJECTED'],
  REJECTED: ['APPROVED'],
  INACTIVE: ['APPROVED'],
  APPROVED: ['REJECTED', 'SUSPENDED'],
  SUSPENDED: ['APPROVED'],
};

export function toAdminDoctorStatus(value: unknown): AdminDoctorStatus {
  const raw = String(value ?? '').trim().toUpperCase();
  if (raw === 'APPROVED' || raw === 'REJECTED' || raw === 'SUSPENDED' || raw === 'INACTIVE') return raw;
  return 'PENDING';
}

export function parseAdminDoctorTransitionStatus(value: unknown): AdminDoctorTransitionStatus {
  const raw = String(value ?? '').trim().toUpperCase();
  if ((ADMIN_DOCTOR_TRANSITION_STATUSES as readonly string[]).includes(raw)) {
    return raw as AdminDoctorTransitionStatus;
  }
  throw badRequest('status must be one of APPROVED, REJECTED, SUSPENDED.');
}

export function canTransitionAdminDoctorStatus(
  from: AdminDoctorStatus,
  to: AdminDoctorTransitionStatus,
): boolean {
  return ADMIN_DOCTOR_ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertAdminDoctorStatusTransition(
  from: AdminDoctorStatus,
  to: AdminDoctorTransitionStatus,
): void {
  if (!canTransitionAdminDoctorStatus(from, to)) {
    throw conflict(`Cannot transition doctor verification from ${from} to ${to}.`);
  }
}

export function adminDoctorTransitionRequiresReason(to: AdminDoctorTransitionStatus): boolean {
  return to === 'REJECTED' || to === 'SUSPENDED';
}
