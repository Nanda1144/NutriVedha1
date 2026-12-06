import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  ShieldCheck,
  KeyRound,
  Stethoscope,
  Apple,
  Dumbbell,
  Store,
  Truck,
  Package,
  Tags,
  CalendarClock,
  ShoppingBag,
  FileEdit,
  BellRing,
  BarChart3,
  ScrollText,
  Activity,
  Sliders,
  Palette,
  UserCheck,
  LogOut,
  X
} from 'lucide-react';
import { useAdminAuthStore } from '../../store/useAdminAuthStore';
import { BrandLogo } from '@shared';

interface AdminSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({ isOpen, onClose }) => {
  const { admin, logout, hasPermission } = useAdminAuthStore();

  const sections = [
    {
      title: 'Overview',
      items: [{ label: 'Dashboard', path: '/admin-control', icon: LayoutDashboard }],
    },
    {
      title: 'People & Providers',
      items: [
        { label: 'User Management', path: '/admin/users', icon: Users, permission: 'users:read' },
        { label: 'Administrators', path: '/admin/administrators', icon: ShieldCheck, permission: 'roles:manage' },
        { label: 'Roles & Permissions', path: '/admin/roles', icon: KeyRound, permission: 'roles:manage' },
        { label: 'Doctors', path: '/admin/doctors', icon: Stethoscope, permission: 'users:read' },
        { label: 'Nutritionists', path: '/admin/nutritionists', icon: Apple, permission: 'users:read' },
        { label: 'Fitness Partners', path: '/admin/fitness-partners', icon: Dumbbell, permission: 'users:read' },
        { label: 'Sellers', path: '/admin/sellers', icon: Store, permission: 'users:read' },
        { label: 'Delivery Partners', path: '/admin/delivery-partners', icon: Truck, permission: 'users:read' },
      ],
    },
    {
      title: 'Commerce',
      items: [
        { label: 'Products', path: '/admin/marketplace', icon: Package, permission: 'marketplace:manage' },
        { label: 'Categories', path: '/admin/categories', icon: Tags, permission: 'marketplace:manage' },
        { label: 'Appointments', path: '/admin/appointments', icon: CalendarClock, permission: 'orders:manage' },
        { label: 'Orders', path: '/admin/orders', icon: ShoppingBag, permission: 'orders:manage' },
      ],
    },
    {
      title: 'Engagement',
      items: [
        { label: 'Content Management', path: '/admin/content', icon: FileEdit, permission: 'content:write' },
        { label: 'Notifications', path: '/admin/notifications', icon: BellRing, permission: 'notifications:broadcast' },
      ],
    },
    {
      title: 'Insights & Compliance',
      items: [
        { label: 'Analytics & Reports', path: '/admin/analytics', icon: BarChart3 },
        { label: 'Audit Logs', path: '/admin/audit-logs', icon: ScrollText, permission: 'audit:read' },
      ],
    },
    {
      title: 'System',
      items: [
        { label: 'System Monitoring', path: '/admin/monitoring', icon: Activity, permission: 'system:monitor' },
        { label: 'Theme & Animations', path: '/admin/appearance', icon: Palette, permission: 'system:settings' },
        { label: 'System Settings', path: '/admin/settings', icon: Sliders, permission: 'system:settings' },
        { label: 'Admin Profile', path: '/admin/profile', icon: UserCheck },
      ],
    },
  ];

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-forest/50 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 w-64 bg-forest text-white flex flex-col transition-transform duration-300 ease-in-out lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-5 border-b border-white/10">
          <NavLink to="/admin-control" className="flex items-center gap-2.5">
            <BrandLogo className="h-9 w-9" />
            <div>
              <span className="font-display font-bold text-base tracking-tight text-white block leading-none">
                NutriVedha
              </span>
              <span className="text-[10px] uppercase font-bold tracking-widest text-mint block mt-0.5">
                Admin Console
              </span>
            </div>
          </NavLink>
          <button
            onClick={onClose}
            className="lg:hidden p-1.5 rounded-lg text-white/70 hover:bg-white/10 hover:text-white cursor-pointer transition-colors"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Sections */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {sections.map((section, idx) => {
            const visibleItems = section.items.filter(
              (item) => !item.permission || hasPermission(item.permission)
            );
            if (visibleItems.length === 0) return null;

            return (
              <div key={idx} className="space-y-1">
                <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-white/45">
                  {section.title}
                </p>
                <div className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        onClick={() => onClose()}
                        title={item.label}
                        className={({ isActive }) =>
                          `flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                            isActive
                              ? 'bg-white text-forest font-semibold shadow-earth-sm'
                              : 'text-white/80 hover:bg-white/10 hover:text-white'
                          }`
                        }
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Admin Bar */}
        <div className="p-3 border-t border-white/10 space-y-2">
          {admin && (
            <div className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg bg-white/10">
              <div className="w-8 h-8 rounded-lg bg-white text-forest flex items-center justify-center font-bold text-xs shrink-0">
                {admin.name.charAt(0)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white truncate">{admin.name}</p>
                <p className="text-[10px] text-white/60 truncate">{admin.role.replace(/_/g, ' ')}</p>
              </div>
            </div>
          )}

          <button
            onClick={() => logout()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-white/80 hover:bg-state-error/20 hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>
    </>
  );
};
