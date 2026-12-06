import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Activity,
  BicepsFlexed,
  Building2,
  CalendarDays,
  ClipboardList,
  Dumbbell,
  History,
  LayoutDashboard,
  Bell,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  TrendingUp,
  UserRound,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useFitnessStore } from '../store/useFitnessStore';
import { VerificationBadge } from './FitnessUI';
import { RoleSwitcher } from './RoleSwitcher';
import { BrandLogo } from '@shared';

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

type Item = { to: string; label: string; icon: React.ComponentType<{ className?: string }> };

const ownerSections: Array<{ label: string; items: Item[] }> = [
  {
    label: 'Workspace',
    items: [
      { to: '/dashboard', label: 'Dashboard Overview', icon: LayoutDashboard },
      { to: '/gym-profile', label: 'Gym Profile', icon: Building2 },
      { to: '/profile', label: 'My Profile', icon: UserRound },
    ],
  },
  {
    label: 'Team & members',
    items: [
      { to: '/trainers', label: 'Trainers', icon: BicepsFlexed },
      { to: '/members', label: 'Members', icon: Users },
      { to: '/memberships', label: 'Memberships', icon: Wallet },
    ],
  },
  {
    label: 'Programming',
    items: [
      { to: '/workout-plans', label: 'Workout Plans', icon: Dumbbell },
      { to: '/exercise-library', label: 'Exercise Library', icon: ClipboardList },
      { to: '/yoga-schedules', label: 'Yoga & Schedules', icon: Activity },
      { to: '/training-calendar', label: 'Training Calendar', icon: CalendarDays },
    ],
  },
  {
    label: 'Tracking',
    items: [
      { to: '/attendance', label: 'Attendance', icon: ClipboardList },
      { to: '/fitness-progress', label: 'Fitness Progress', icon: TrendingUp },
      { to: '/training-history', label: 'Training History', icon: History },
    ],
  },
  {
    label: 'Account',
    items: [
      { to: '/verification', label: 'Verification', icon: ShieldCheck },
      { to: '/notifications', label: 'Notifications', icon: Bell },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const trainerSections: Array<{ label: string; items: Item[] }> = [
  {
    label: 'Workspace',
    items: [
      { to: '/dashboard', label: 'Dashboard Overview', icon: LayoutDashboard },
      { to: '/profile', label: 'My Profile', icon: UserRound },
    ],
  },
  {
    label: 'Members',
    items: [{ to: '/members', label: 'Assigned Members', icon: Users }],
  },
  {
    label: 'Programming',
    items: [
      { to: '/workout-plans', label: 'Workout Plans', icon: Dumbbell },
      { to: '/exercise-library', label: 'Exercise Library', icon: ClipboardList },
      { to: '/yoga-schedules', label: 'Yoga & Schedules', icon: Activity },
      { to: '/training-calendar', label: 'Training Calendar', icon: CalendarDays },
    ],
  },
  {
    label: 'Tracking',
    items: [
      { to: '/attendance', label: 'Attendance', icon: ClipboardList },
      { to: '/fitness-progress', label: 'Fitness Progress', icon: TrendingUp },
      { to: '/training-history', label: 'Training History', icon: History },
    ],
  },
  {
    label: 'Account',
    items: [
      { to: '/verification', label: 'Verification', icon: ShieldCheck },
      { to: '/notifications', label: 'Notifications', icon: Bell },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const FitnessSidebar: React.FC<SidebarProps> = ({
  collapsed,
  onToggle,
  mobileOpen,
  onCloseMobile,
}) => {
  const currentRole = useFitnessStore((state) => state.currentRole);
  const profile = useFitnessStore((state) => state.profiles[state.currentRole]);
  const sections = currentRole === 'GYM_OWNER' ? ownerSections : trainerSections;

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-forest text-white transition-all duration-200 lg:sticky lg:top-0 lg:z-30 lg:h-screen lg:translate-x-0 ${
          collapsed ? 'w-20' : 'w-64'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
        aria-label="Fitness partner sidebar navigation"
      >
        <div
          className={`flex items-center gap-2.5 px-4 h-16 shrink-0 border-b border-white/10 ${
            collapsed ? 'justify-center' : ''
          }`}
        >
          <BrandLogo className="h-9 w-9" />
          {!collapsed && (
            <div className="min-w-0">
              <p className="font-display font-semibold text-sm leading-tight truncate">NutriVedha</p>
              <p className="text-[10px] uppercase tracking-[0.14em] text-mint-light leading-tight">
                Fitness Partner
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={onCloseMobile}
            className="ml-auto lg:hidden p-1.5 rounded-md hover:bg-white/10 text-white/80 cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4" aria-label="Primary">
          {sections.map((section) => (
            <div key={section.label}>
              {!collapsed && (
                <p className="px-2.5 mb-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-mint-light/80">
                  {section.label}
                </p>
              )}
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        onClick={onCloseMobile}
                        title={collapsed ? item.label : undefined}
                        className={({ isActive }) =>
                          `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                            isActive
                              ? 'bg-white/15 text-white shadow-inner'
                              : 'text-white/75 hover:bg-white/10 hover:text-white'
                          } ${collapsed ? 'justify-center' : ''}`
                        }
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-white/10 p-2.5 space-y-2">
          {!collapsed && (
            <>
              <div className="rounded-lg bg-white/5 p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-mint-light/80 mb-1.5">Viewing as</p>
                <RoleSwitcher compact />
                <p className="text-[10px] text-white/60 mt-2 leading-snug">
                  {currentRole === 'GYM_OWNER'
                    ? 'Owner mode shows all trainers, members and studio data.'
                    : 'Trainer mode is limited to your assigned members.'}
                </p>
              </div>
              <div className="rounded-lg bg-white/5 p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-mint-light/80 mb-1.5">Verification</p>
                <VerificationBadge status={profile.verificationStatus} />
              </div>
            </>
          )}
          <button
            type="button"
            onClick={onToggle}
            className={`hidden lg:flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-white/70 hover:bg-white/10 hover:text-white cursor-pointer ${
              collapsed ? 'justify-center' : ''
            }`}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            {!collapsed && <span>Collapse sidebar</span>}
          </button>
        </div>
      </aside>
    </>
  );
};
