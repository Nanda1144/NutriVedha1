import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Activity,
  Apple,
  Bell,
  ClipboardList,
  CookingPot,
  History,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserRound,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { BrandLogo } from '@shared';
import { useNutritionistStore } from '../store/useNutritionistStore';
import { VerificationBadge } from './NutritionistUI';

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const sections = [
  {
    label: 'Workspace',
    items: [
      { to: '/dashboard', label: 'Dashboard Overview', icon: LayoutDashboard },
      { to: '/profile', label: 'My Profile', icon: UserRound },
      { to: '/verification', label: 'Verification Status', icon: ShieldCheck },
    ],
  },
  {
    label: 'Patient care',
    items: [
      { to: '/patients', label: 'Assigned Patients', icon: Users },
      { to: '/dietary-profiles', label: 'Dietary Profiles', icon: ClipboardList },
    ],
  },
  {
    label: 'Nutrition planning',
    items: [
      { to: '/diet-plans', label: 'Diet Plan Management', icon: UtensilsCrossed },
      { to: '/ai-plan-review', label: 'AI Diet Plan Review', icon: Sparkles },
    ],
  },
  {
    label: 'Food library',
    items: [
      { to: '/food-database', label: 'Food & Nutrition Database', icon: Apple },
      { to: '/recipes', label: 'Recipe Recommendations', icon: CookingPot },
    ],
  },
  {
    label: 'Monitoring',
    items: [
      { to: '/nutrition-tracking', label: 'Nutritional Tracking', icon: Activity },
      { to: '/patient-progress', label: 'Patient Progress', icon: TrendingUp },
      { to: '/consultations', label: 'Consultation History', icon: History },
    ],
  },
  {
    label: 'Account',
    items: [
      { to: '/notifications', label: 'Notifications', icon: Bell },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const NutritionistSidebar: React.FC<SidebarProps> = ({
  collapsed,
  onToggle,
  mobileOpen,
  onCloseMobile,
}) => {
  const verificationStatus = useNutritionistStore((state) => state.nutritionist.verificationStatus);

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
        aria-label="Nutritionist sidebar navigation"
      >
        <div className={`flex items-center gap-2.5 px-4 h-16 shrink-0 border-b border-white/10 ${collapsed ? 'justify-center' : ''}`}>
          <BrandLogo className="h-9 w-9" />
          {!collapsed && (
            <div className="min-w-0">
              <p className="font-display font-semibold text-sm leading-tight truncate">NutriVedha</p>
              <p className="text-[10px] uppercase tracking-[0.14em] text-mint-light leading-tight">Nutritionist</p>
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
            <div className="rounded-lg bg-white/5 p-2.5">
              <p className="text-[10px] uppercase tracking-wider text-mint-light/80 mb-1.5">Verification</p>
              <VerificationBadge status={verificationStatus} />
              <p className="text-[10px] text-white/60 mt-2 leading-snug">
                Demonstration workspace. Mock data only.
              </p>
            </div>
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
