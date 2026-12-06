import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarClock,
  CalendarDays,
  Video,
  History,
  Users,
  FileHeart,
  UserRound,
  BadgeCheck,
  Clock,
  ClipboardList,
  Bell,
  Settings,
  X,
  LogOut,
  ChevronLeft,
} from 'lucide-react';
import { useDoctorStore, selectAppointmentRequestCount, selectUnreadNotificationCount } from '../store/useDoctorStore';
import { useAuthStore } from '../../../store/useAuthStore';
import { BrandLogo } from '@shared';

interface DoctorSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const DoctorSidebar: React.FC<DoctorSidebarProps> = ({ isOpen, onClose, collapsed, onToggleCollapse }) => {
  const navigate = useNavigate();
  const { logout } = useAuthStore();
  const profile = useDoctorStore((s) => s.profile);
  const verification = useDoctorStore((s) => s.verification);
  const requestCount = useDoctorStore(selectAppointmentRequestCount);
  const unreadCount = useDoctorStore(selectUnreadNotificationCount);

  const sections = [
    {
      title: 'Clinical',
      links: [
        { label: 'Dashboard Overview', path: '/doctor', icon: LayoutDashboard, end: true },
        { label: 'Appointment Requests', path: '/doctor/appointment-requests', icon: CalendarClock, badge: requestCount },
        { label: 'My Appointments', path: '/doctor/appointments', icon: CalendarDays },
        { label: 'Online Consultations', path: '/doctor/consultations', icon: Video },
        { label: 'Consultation History', path: '/doctor/consultation-history', icon: History },
      ],
    },
    {
      title: 'Patients',
      links: [
        { label: 'Patients', path: '/doctor/patients', icon: Users },
        { label: 'Patient Health Reports', path: '/doctor/patient-reports', icon: FileHeart },
      ],
    },
    {
      title: 'Practice',
      links: [
        { label: 'My Profile', path: '/doctor/profile', icon: UserRound },
        { label: 'Verification Status', path: '/doctor/verification', icon: BadgeCheck },
        { label: 'Availability & Schedule', path: '/doctor/availability', icon: Clock },
        { label: 'Prescriptions', path: '/doctor/prescriptions', icon: ClipboardList },
      ],
    },
    {
      title: 'Account',
      links: [
        { label: 'Notifications', path: '/doctor/notifications', icon: Bell, badge: unreadCount },
        { label: 'Settings', path: '/doctor/settings', icon: Settings },
      ],
    },
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const widthClass = collapsed ? 'lg:w-20' : 'lg:w-64';

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-forest/40 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 w-64 ${widthClass} bg-forest text-white border-r border-forest-hover flex flex-col transition-all duration-200 ease-in-out lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className={`h-16 px-4 flex items-center border-b border-white/10 ${collapsed ? 'lg:justify-center' : 'justify-between'}`}>
          <NavLink to="/doctor" className="flex items-center gap-2.5 min-w-0" title="NutriVedha Doctor Portal">
            <BrandLogo className="h-9 w-9" />
            <div className={`min-w-0 ${collapsed ? 'lg:hidden' : ''}`}>
              <span className="block text-base font-display font-semibold tracking-tight text-white">NutriVedha</span>
              <span className="block text-[9px] uppercase tracking-wider text-mint font-medium">Doctor Portal</span>
            </div>
          </NavLink>
          <button
            onClick={onClose}
            className="p-1 rounded-sm text-white/80 hover:bg-white/10 lg:hidden cursor-pointer"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 py-4 space-y-4">
          {sections.map((section) => (
            <div key={section.title} className="space-y-0.5">
              <p className={`px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-mint/70 ${collapsed ? 'lg:hidden' : ''}`}>
                {section.title}
              </p>
              {section.links.map((link) => {
                const Icon = link.icon;
                return (
                  <NavLink
                    key={link.path}
                    to={link.path}
                    end={link.end}
                    title={collapsed ? link.label : undefined}
                    onClick={() => {
                      if (window.innerWidth < 1024) onClose();
                    }}
                    className={({ isActive }) =>
                      `flex items-center rounded-md text-xs font-medium transition-colors ${
                        collapsed ? 'lg:justify-center lg:px-0 px-2.5' : 'justify-between px-2.5'
                      } py-2 ${
                        isActive
                          ? 'bg-white text-forest font-semibold shadow-earth-sm'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className={`flex items-center gap-2.5 min-w-0 ${collapsed ? 'lg:gap-0' : ''}`}>
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-forest' : 'text-mint'}`} />
                          <span className={collapsed ? 'lg:hidden' : ''}>{link.label}</span>
                        </span>
                        {link.badge !== undefined && link.badge > 0 && (
                          <span
                            className={`min-w-[18px] h-[18px] px-1.5 inline-flex items-center justify-center text-[10px] rounded-full font-bold ${
                              isActive ? 'bg-forest text-white' : 'bg-mint text-forest'
                            } ${collapsed ? 'lg:hidden' : ''}`}
                          >
                            {link.badge}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-white/10">
          <div className={`flex items-center gap-2.5 ${collapsed ? 'lg:justify-center' : ''}`}>
            <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center text-xs font-semibold shrink-0">
              {profile.fullName.replace(/^Dr\.?\s*/i, '').charAt(0).toUpperCase()}
            </div>
            <div className={`flex-1 min-w-0 ${collapsed ? 'lg:hidden' : ''}`}>
              <p className="text-xs font-semibold text-white truncate">{profile.fullName}</p>
              <p className="text-[10px] text-mint truncate">
                {verification.status === 'APPROVED' ? 'Demonstration verified' : 'Verification pending'}
              </p>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className={`p-1.5 rounded-sm text-white/70 hover:bg-white/10 hover:text-white cursor-pointer ${collapsed ? 'lg:hidden' : ''}`}
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={onToggleCollapse}
            className="hidden lg:flex w-full items-center justify-center gap-1.5 mt-3 py-1.5 rounded-sm text-[10px] font-medium text-mint/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <ChevronLeft className={`w-3.5 h-3.5 transition-transform ${collapsed ? 'rotate-180' : ''}`} />
            <span className={collapsed ? 'hidden' : ''}>Collapse menu</span>
          </button>
        </div>
      </aside>
    </>
  );
};
