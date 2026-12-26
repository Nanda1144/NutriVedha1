import { badRequest, conflict } from '@nutrivedha/shared';

export const ADMIN_NUTRITIONIST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE'] as const;
export type AdminNutritionistStatus = (typeof ADMIN_NUTRITIONIST_STATUSES)[number];

export const ADMIN_NUTRITIONIST_TRANSITION_STATUSES = ['APPROVED', 'REJECTED', 'SUSPENDED'] as const;
export type AdminNutritionistTransitionStatus = (typeof ADMIN_NUTRITIONIST_TRANSITION_STATUSES)[number];

export const ADMIN_NUTRITIONIST_ALLOWED_TRANSITIONS: Record<
  AdminNutritionistStatus,
  readonly AdminNutritionistTransitionStatus[]
> = {
  PENDING: ['APPROVED', 'REJECTED'],
  REJECTED: ['APPROVED'],
  INACTIVE: ['APPROVED'],
  APPROVED: ['REJECTED', 'SUSPENDED'],
  SUSPENDED: ['APPROVED'],
};

export function toAdminNutritionistStatus(value: unknown): AdminNutritionistStatus {
  const raw = String(value ?? '').trim().toUpperCase();
  if (raw === 'APPROVED' || raw === 'REJECTED' || raw === 'SUSPENDED' || raw === 'INACTIVE') return raw;
  return 'PENDING';
}

export function parseAdminNutritionistTransitionStatus(value: unknown): AdminNutritionistTransitionStatus {
  const raw = String(value ?? '').trim().toUpperCase();
  if ((ADMIN_NUTRITIONIST_TRANSITION_STATUSES as readonly string[]).includes(raw)) {
    return raw as AdminNutritionistTransitionStatus;
  }
  throw badRequest('status must be one of APPROVED, REJECTED, SUSPENDED.');
}

export function canTransitionAdminNutritionistStatus(
  from: AdminNutritionistStatus,
  to: AdminNutritionistTransitionStatus,
): boolean {
  return ADMIN_NUTRITIONIST_ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertAdminNutritionistStatusTransition(
  from: AdminNutritionistStatus,
  to: AdminNutritionistTransitionStatus,
): void {
  if (!canTransitionAdminNutritionistStatus(from, to)) {
    throw conflict(`Cannot transition nutritionist verification from ${from} to ${to}.`);
  }
}

export function adminNutritionistTransitionRequiresReason(to: AdminNutritionistTransitionStatus): boolean {
  return to === 'REJECTED' || to === 'SUSPENDED';
}
