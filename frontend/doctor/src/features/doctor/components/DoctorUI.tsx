import React from 'react';
import { LucideIcon } from 'lucide-react';
import { Badge } from '@shared';
import { Button } from '@shared';
import { Modal } from '@shared';
import { DoctorAppointmentStatus, DoctorVerificationStatus, PrescriptionStatus, ReportAccessStatus } from '../types';

interface DoctorPageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  eyebrow?: string;
}

export const DoctorPageHeader: React.FC<DoctorPageHeaderProps> = ({ title, subtitle, actions, eyebrow }) => (
  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-6">
    <div>
      {eyebrow && (
        <p className="text-[11px] uppercase tracking-wider font-semibold text-teal mb-1">{eyebrow}</p>
      )}
      <h1 className="text-xl sm:text-2xl font-display font-semibold text-ink tracking-tight">{title}</h1>
      {subtitle && <p className="text-sm text-ink-muted mt-1 max-w-2xl">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

interface DoctorStatCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  hint?: string;
  tone?: 'forest' | 'teal' | 'mint' | 'amber' | 'red';
  onClick?: () => void;
}

export const DoctorStatCard: React.FC<DoctorStatCardProps> = ({ label, value, icon: Icon, hint, tone = 'forest', onClick }) => {
  const toneStyles: Record<string, string> = {
    forest: 'bg-forest/10 text-forest',
    teal: 'bg-teal/10 text-teal',
    mint: 'bg-mint/20 text-forest',
    amber: 'bg-amber-50 text-state-warning',
    red: 'bg-red-50 text-state-error',
  };
  const Component: any = onClick ? 'button' : 'div';
  return (
    <Component
      onClick={onClick}
      className={`earth-card p-4 text-left w-full ${onClick ? 'earth-card-hover cursor-pointer' : ''}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-ink-muted">{label}</p>
          <p className="text-2xl font-display font-semibold text-ink mt-1">{value}</p>
          {hint && <p className="text-[11px] text-ink-muted mt-1 truncate">{hint}</p>}
        </div>
        <span className={`p-2 rounded-sm shrink-0 ${toneStyles[tone]}`}>
          <Icon className="w-4 h-4" />
        </span>
      </div>
    </Component>
  );
};

export const AppointmentStatusBadge: React.FC<{ status: DoctorAppointmentStatus }> = ({ status }) => {
  const map: Record<DoctorAppointmentStatus, { label: string; variant: 'success' | 'warning' | 'danger' | 'neutral' | 'olive' | 'forest' }> = {
    PENDING: { label: 'Pending', variant: 'warning' },
    CONFIRMED: { label: 'Confirmed', variant: 'success' },
    RESCHEDULE_REQUESTED: { label: 'Reschedule requested', variant: 'warning' },
    REJECTED: { label: 'Rejected', variant: 'danger' },
    CANCELLED: { label: 'Cancelled', variant: 'neutral' },
    COMPLETED: { label: 'Completed', variant: 'forest' },
  };
  const item = map[status];
  return <Badge variant={item.variant} size="sm">{item.label}</Badge>;
};

export const VerificationStatusBadge: React.FC<{ status: DoctorVerificationStatus }> = ({ status }) => {
  const map: Record<DoctorVerificationStatus, { label: string; variant: 'success' | 'warning' | 'danger' | 'neutral' | 'olive' | 'forest' }> = {
    NOT_SUBMITTED: { label: 'Not submitted', variant: 'neutral' },
    PENDING: { label: 'Pending review', variant: 'warning' },
    UNDER_REVIEW: { label: 'Under review', variant: 'olive' },
    APPROVED: { label: 'Verified', variant: 'success' },
    REJECTED: { label: 'Rejected', variant: 'danger' },
    ADDITIONAL_DOCUMENTS_REQUIRED: { label: 'Documents required', variant: 'warning' },
    SUSPENDED: { label: 'Suspended', variant: 'danger' },
  };
  const item = map[status];
  return <Badge variant={item.variant} size="sm">{item.label}</Badge>;
};

export const ReportAccessBadge: React.FC<{ status: ReportAccessStatus }> = ({ status }) => {
  const map: Record<ReportAccessStatus, { label: string; variant: 'success' | 'warning' | 'danger' }> = {
    GRANTED: { label: 'Access granted', variant: 'success' },
    DENIED: { label: 'Access denied', variant: 'danger' },
    EXPIRED: { label: 'Consent expired', variant: 'warning' },
  };
  const item = map[status];
  return <Badge variant={item.variant} size="sm">{item.label}</Badge>;
};

export const PrescriptionStatusBadge: React.FC<{ status: PrescriptionStatus }> = ({ status }) => (
  <Badge variant={status === 'COMPLETED' ? 'success' : 'warning'} size="sm">
    {status === 'COMPLETED' ? 'Completed' : 'Draft'}
  </Badge>
);

export const DoctorAvatar: React.FC<{ name: string; src?: string; size?: 'sm' | 'md' | 'lg' }> = ({ name, src, size = 'md' }) => {
  const sizes = {
    sm: 'w-8 h-8 text-xs',
    md: 'w-10 h-10 text-sm',
    lg: 'w-16 h-16 text-lg',
  };
  if (src) {
    return <img src={src} alt={name} className={`${sizes[size]} rounded-full object-cover border border-surface-border shrink-0`} />;
  }
  const initials = name
    .replace(/^Dr\.?\s*/i, '')
    .split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <div className={`${sizes[size]} rounded-full bg-forest text-white font-display font-semibold flex items-center justify-center shrink-0`}>
      {initials || 'DR'}
    </div>
  );
};

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary',
  onConfirm,
  onCancel,
  children,
}) => (
  <Modal isOpen={isOpen} onClose={onCancel} title={title} description={description} maxWidth="md">
    {children && <div className="mb-4">{children}</div>}
    <div className="flex justify-end gap-2">
      <Button variant="outline" onClick={onCancel}>{cancelLabel}</Button>
      <Button variant={variant} onClick={onConfirm}>{confirmLabel}</Button>
    </div>
  </Modal>
);

export const DetailRow: React.FC<{ label: string; value: React.ReactNode; className?: string }> = ({ label, value, className = '' }) => (
  <div className={`flex items-start justify-between gap-4 py-2 border-b border-surface-border/70 last:border-0 ${className}`}>
    <span className="text-xs text-ink-muted shrink-0">{label}</span>
    <span className="text-xs font-medium text-ink text-right">{value || '—'}</span>
  </div>
);

export const SectionHeading: React.FC<{ title: string; subtitle?: string; actions?: React.ReactNode }> = ({ title, subtitle, actions }) => (
  <div className="flex items-start justify-between gap-3 mb-3">
    <div>
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {subtitle && <p className="text-xs text-ink-muted mt-0.5">{subtitle}</p>}
    </div>
    {actions}
  </div>
);

export const DemoNotice: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex items-start gap-2 rounded-sm border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
    <span className="font-semibold shrink-0">Demo</span>
    <span>{children}</span>
  </div>
);
