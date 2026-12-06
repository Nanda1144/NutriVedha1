import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, UserCog } from 'lucide-react';
import { useToastStore } from '@shared';
import { useFitnessStore } from '../store/useFitnessStore';
import type { FitnessRole } from '../types';

const roles: Array<{ key: FitnessRole; label: string; short: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'GYM_OWNER', label: 'Gym Owner', short: 'Owner', icon: Building2 },
  { key: 'FITNESS_TRAINER', label: 'Fitness Trainer', short: 'Trainer', icon: UserCog },
];

export const RoleSwitcher: React.FC<{ compact?: boolean; className?: string }> = ({
  compact = false,
  className = '',
}) => {
  const navigate = useNavigate();
  const currentRole = useFitnessStore((state) => state.currentRole);
  const switchRole = useFitnessStore((state) => state.switchRole);
  const pushToast = useToastStore((state) => state.push);

  const handleSwitch = (role: FitnessRole) => {
    if (role === currentRole) return;
    switchRole(role);
    pushToast({
      variant: 'info',
      title: 'Role switched',
      message:
        role === 'GYM_OWNER'
          ? 'Viewing the workspace as gym owner. All members are visible.'
          : 'Viewing the workspace as fitness trainer. Only assigned members are visible.',
    });
    navigate('/dashboard');
  };

  return (
    <div
      className={`inline-flex rounded-lg border border-white/15 bg-white/5 p-0.5 ${className}`}
      role="group"
      aria-label="Switch fitness partner role"
    >
      {roles.map((role) => {
        const Icon = role.icon;
        const active = currentRole === role.key;
        return (
          <button
            key={role.key}
            type="button"
            onClick={() => handleSwitch(role.key)}
            aria-pressed={active}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
              active ? 'bg-white text-forest shadow-sm' : 'text-white/75 hover:text-white'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {compact ? role.short : role.label}
          </button>
        );
      })}
    </div>
  );
};

export const RoleSwitcherLight: React.FC<{ className?: string }> = ({ className = '' }) => {
  const navigate = useNavigate();
  const currentRole = useFitnessStore((state) => state.currentRole);
  const switchRole = useFitnessStore((state) => state.switchRole);
  const pushToast = useToastStore((state) => state.push);

  const handleSwitch = (role: FitnessRole) => {
    if (role === currentRole) return;
    switchRole(role);
    pushToast({
      variant: 'info',
      title: 'Role switched',
      message:
        role === 'GYM_OWNER'
          ? 'Viewing the workspace as gym owner. All members are visible.'
          : 'Viewing the workspace as fitness trainer. Only assigned members are visible.',
    });
    navigate('/dashboard');
  };

  return (
    <div
      className={`inline-flex rounded-lg border border-surface-border bg-surface-base p-0.5 ${className}`}
      role="group"
      aria-label="Switch fitness partner role"
    >
      {roles.map((role) => {
        const Icon = role.icon;
        const active = currentRole === role.key;
        return (
          <button
            key={role.key}
            type="button"
            onClick={() => handleSwitch(role.key)}
            aria-pressed={active}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
              active ? 'bg-forest text-white shadow-sm' : 'text-ink-muted hover:text-forest'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {role.label}
          </button>
        );
      })}
    </div>
  );
};
