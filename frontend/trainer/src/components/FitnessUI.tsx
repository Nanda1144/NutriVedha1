import React from 'react';
import { Badge } from '@shared';
import { Info } from 'lucide-react';
import type {
  AttendanceStatus,
  FitnessRole,
  MemberStatus,
  MembershipStatus,
  PaymentStatus,
  PlanStatus,
  ScheduleStatus,
  SessionStatus,
  TrainerStatus,
  VerificationStatus,
} from '../types';

type BadgeVariant =
  | 'vata'
  | 'pitta'
  | 'kapha'
  | 'forest'
  | 'olive'
  | 'sand'
  | 'neutral'
  | 'success'
  | 'warning'
  | 'danger';

export const Avatar: React.FC<{
  initials: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  photoUrl?: string;
}> = ({ initials, size = 'md', className = '', photoUrl }) => {
  const sizes = {
    sm: 'w-8 h-8 text-[11px]',
    md: 'w-10 h-10 text-xs',
    lg: 'w-14 h-14 text-base',
  };
  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt=""
        className={`inline-block rounded-full object-cover border border-surface-border shrink-0 ${sizes[size]} ${className}`}
      />
    );
  }
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full bg-teal-soft text-forest font-semibold border border-surface-border shrink-0 ${sizes[size]} ${className}`}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
};

interface PageHeaderProps {
  title: string;
  description: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, description, icon, actions, eyebrow }) => (
  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
    <div className="flex items-start gap-3 min-w-0">
      {icon && (
        <div className="w-11 h-11 rounded-xl bg-forest text-white flex items-center justify-center shrink-0 shadow-earth-sm">
          {icon}
        </div>
      )}
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-teal mb-1">{eyebrow}</p>
        )}
        <h1 className="text-2xl font-display font-semibold text-ink leading-tight">{title}</h1>
        <p className="text-sm text-ink-muted mt-1 max-w-2xl">{description}</p>
      </div>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon: React.ReactNode;
  tone?: 'forest' | 'teal' | 'mint' | 'warning' | 'danger';
}

export const StatCard: React.FC<StatCardProps> = ({ label, value, hint, icon, tone = 'forest' }) => {
  const tones = {
    forest: 'bg-forest text-white',
    teal: 'bg-teal text-white',
    mint: 'bg-mint-soft text-forest',
    warning: 'bg-amber-50 text-amber-700',
    danger: 'bg-red-50 text-red-700',
  };
  return (
    <div className="earth-card p-5 flex items-start gap-4">
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${tones[tone]}`}>
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink-muted">{label}</p>
        <p className="text-2xl font-display font-semibold text-ink mt-1 leading-none">{value}</p>
        {hint && <p className="text-[11px] text-ink-muted mt-1.5">{hint}</p>}
      </div>
    </div>
  );
};

interface SectionHeadingProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}

export const SectionHeading: React.FC<SectionHeadingProps> = ({ title, subtitle, action }) => (
  <div className="flex items-start justify-between gap-3">
    <div>
      <h2 className="text-lg font-display font-semibold text-ink">{title}</h2>
      {subtitle && <p className="text-xs text-ink-muted mt-0.5">{subtitle}</p>}
    </div>
    {action}
  </div>
);

export const DemoNotice: React.FC<{ children: React.ReactNode; compact?: boolean }> = ({
  children,
  compact = false,
}) => (
  <div
    className={`flex items-start gap-2.5 rounded-lg border border-mint/40 bg-mint-soft/50 text-ink ${
      compact ? 'px-3 py-2' : 'px-4 py-3'
    }`}
  >
    <Info className="w-4 h-4 text-teal shrink-0 mt-0.5" />
    <p className={`${compact ? 'text-[11px]' : 'text-xs'} leading-relaxed`}>{children}</p>
  </div>
);

export const Field: React.FC<{ label: string; value: React.ReactNode; className?: string }> = ({
  label,
  value,
  className = '',
}) => (
  <div className={className}>
    <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{label}</p>
    <div className="text-sm text-ink mt-0.5">{value}</div>
  </div>
);

export const Toggle: React.FC<{ checked: boolean; onChange: () => void; label: string }> = ({
  checked,
  onChange,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onChange}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
      checked ? 'bg-forest' : 'bg-surface-border'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

export const ProgressBar: React.FC<{
  value: number;
  max?: number;
  label?: string;
  tone?: 'forest' | 'warning' | 'danger';
}> = ({ value, max = 100, label, tone = 'forest' }) => {
  const pct = Math.max(0, Math.min(100, Math.round((value / max) * 100)));
  const tones = {
    forest: 'bg-forest',
    warning: 'bg-amber-500',
    danger: 'bg-red-500',
  };
  return (
    <div>
      {label && (
        <div className="flex items-center justify-between text-[11px] text-ink-muted mb-1">
          <span>{label}</span>
          <span className="font-semibold text-ink">{pct}%</span>
        </div>
      )}
      <div
        className="h-1.5 w-full rounded-full bg-surface-highlight overflow-hidden"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={`h-full ${tones[tone]}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

const verificationMap: Record<VerificationStatus, { label: string; variant: BadgeVariant }> = {
  NOT_SUBMITTED: { label: 'Not Submitted', variant: 'neutral' },
  PENDING: { label: 'Pending Verification', variant: 'warning' },
  UNDER_REVIEW: { label: 'Under Review', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'danger' },
  ADDITIONAL_DOCUMENTS: { label: 'Additional Documents Required', variant: 'warning' },
  SUSPENDED: { label: 'Suspended', variant: 'danger' },
};

const planMap: Record<PlanStatus, { label: string; variant: BadgeVariant }> = {
  Draft: { label: 'Draft', variant: 'neutral' },
  Active: { label: 'Active', variant: 'success' },
  Completed: { label: 'Completed', variant: 'forest' },
  Archived: { label: 'Archived', variant: 'neutral' },
};

const memberMap: Record<MemberStatus, { label: string; variant: BadgeVariant }> = {
  Active: { label: 'Active', variant: 'success' },
  Inactive: { label: 'Inactive', variant: 'neutral' },
  Frozen: { label: 'Frozen', variant: 'warning' },
};

const trainerMap: Record<TrainerStatus, { label: string; variant: BadgeVariant }> = {
  Active: { label: 'Active', variant: 'success' },
  'On Leave': { label: 'On Leave', variant: 'warning' },
  Inactive: { label: 'Inactive', variant: 'neutral' },
};

const sessionMap: Record<SessionStatus, { label: string; variant: BadgeVariant }> = {
  Scheduled: { label: 'Scheduled', variant: 'olive' },
  Completed: { label: 'Completed', variant: 'success' },
  Cancelled: { label: 'Cancelled', variant: 'danger' },
  'No Show': { label: 'No Show', variant: 'warning' },
};

const scheduleMap: Record<ScheduleStatus, { label: string; variant: BadgeVariant }> = {
  Scheduled: { label: 'Scheduled', variant: 'olive' },
  Ongoing: { label: 'Ongoing', variant: 'forest' },
  Completed: { label: 'Completed', variant: 'success' },
  Cancelled: { label: 'Cancelled', variant: 'danger' },
};

const paymentMap: Record<PaymentStatus, { label: string; variant: BadgeVariant }> = {
  Paid: { label: 'Paid', variant: 'success' },
  Pending: { label: 'Pending', variant: 'warning' },
  Overdue: { label: 'Overdue', variant: 'danger' },
};

const membershipMap: Record<MembershipStatus, { label: string; variant: BadgeVariant }> = {
  Active: { label: 'Active', variant: 'success' },
  Expired: { label: 'Expired', variant: 'neutral' },
  Frozen: { label: 'Frozen', variant: 'warning' },
  Cancelled: { label: 'Cancelled', variant: 'danger' },
};

const attendanceMap: Record<AttendanceStatus, { label: string; variant: BadgeVariant }> = {
  Present: { label: 'Present', variant: 'success' },
  Late: { label: 'Late', variant: 'warning' },
  Absent: { label: 'Absent', variant: 'danger' },
  Excused: { label: 'Excused', variant: 'neutral' },
};

const roleMap: Record<FitnessRole, { label: string; variant: BadgeVariant }> = {
  GYM_OWNER: { label: 'Gym Owner', variant: 'forest' },
  FITNESS_TRAINER: { label: 'Fitness Trainer', variant: 'olive' },
};

export const VerificationBadge: React.FC<{ status: VerificationStatus }> = ({ status }) => {
  const config = verificationMap[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

export const PlanStatusBadge: React.FC<{ status: PlanStatus }> = ({ status }) => {
  const config = planMap[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

export const MemberStatusBadge: React.FC<{ status: MemberStatus }> = ({ status }) => {
  const config = memberMap[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

export const TrainerStatusBadge: React.FC<{ status: TrainerStatus }> = ({ status }) => {
  const config = trainerMap[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

export const SessionStatusBadge: React.FC<{ status: SessionStatus }> = ({ status }) => {
  const config = sessionMap[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

export const ScheduleStatusBadge: React.FC<{ status: ScheduleStatus }> = ({ status }) => {
  const config = scheduleMap[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

export const PaymentStatusBadge: React.FC<{ status: PaymentStatus }> = ({ status }) => {
  const config = paymentMap[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

export const MembershipStatusBadge: React.FC<{ status: MembershipStatus }> = ({ status }) => {
  const config = membershipMap[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

export const AttendanceStatusBadge: React.FC<{ status: AttendanceStatus }> = ({ status }) => {
  const config = attendanceMap[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

export const RoleBadge: React.FC<{ role: FitnessRole }> = ({ role }) => {
  const config = roleMap[role];
  return <Badge variant={config.variant}>{config.label}</Badge>;
};
