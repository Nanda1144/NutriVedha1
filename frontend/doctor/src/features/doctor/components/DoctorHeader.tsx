import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Menu,
  PanelLeft,
  Search,
  Bell,
  ChevronDown,
  LogOut,
  UserRound,
  BadgeCheck,
  Settings,
  CalendarDays,
  Stethoscope,
  History,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { BrandLogo } from '@shared';
import { useDoctorStore, selectUnreadNotificationCount } from '../store/useDoctorStore';
import { useAuthStore } from '../../../store/useAuthStore';
import { DoctorAvatar, VerificationStatusBadge } from './DoctorUI';
import { formatDateTime } from '../services/doctorMockData';

interface DoctorHeaderProps {
  onToggleSidebar: () => void;
  onToggleCollapse: () => void;
  collapsed: boolean;
}

export const DoctorHeader: React.FC<DoctorHeaderProps> = ({ onToggleSidebar, onToggleCollapse, collapsed }) => {
  const navigate = useNavigate();
  const { logout } = useAuthStore();
  const profile = useDoctorStore((s) => s.profile);
  const verification = useDoctorStore((s) => s.verification);
  const patients = useDoctorStore((s) => s.patients);
  const notifications = useDoctorStore((s) => s.notifications);
  const markNotificationRead = useDoctorStore((s) => s.markNotificationRead);
  const markAllNotificationsRead = useDoctorStore((s) => s.markAllNotificationsRead);
  const unreadCount = useDoctorStore(selectUnreadNotificationCount);

  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const results = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return [];
    return patients
      .filter(
        (p) =>
          p.fullName.toLowerCase().includes(query) ||
          p.reference.toLowerCase().includes(query) ||
          p.phone.includes(query) ||
          p.email.toLowerCase().includes(query)
      )
      .slice(0, 5);
  }, [patients, search]);

  const closeAll = () => {
    setSearchOpen(false);
    setNotificationsOpen(false);
    setProfileOpen(false);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setNotificationsOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = search.trim();
    if (!query) return;
    setSearchOpen(false);
    navigate(`/doctor/patients?q=${encodeURIComponent(query)}`);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <>
      {(notificationsOpen || profileOpen) && (
        <div className="fixed inset-0 z-20" onClick={closeAll} aria-hidden="true" />
      )}
      <header className="sticky top-0 z-30 h-16 bg-forest text-white border-b border-forest-dark shadow-earth-sm px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <button
          onClick={onToggleSidebar}
          className="p-1.5 rounded-sm text-white/80 hover:bg-white/10 hover:text-white lg:hidden cursor-pointer"
          aria-label="Toggle navigation drawer"
        >
          <Menu className="w-5 h-5" />
        </button>
        <Link to="/doctor" className="lg:hidden flex items-center gap-1.5 shrink-0" aria-label="NutriVedha Doctor Dashboard">
          <BrandLogo className="h-7 w-7" />
          <span className="hidden sm:block">
            <span className="block text-xs font-display font-semibold text-white leading-tight">NutriVedha</span>
            <span className="block text-[9px] uppercase tracking-wider text-mint leading-tight">Doctor Dashboard</span>
          </span>
        </Link>
        <button
          onClick={onToggleCollapse}
          className="hidden lg:inline-flex p-1.5 rounded-sm text-white/70 hover:bg-white/10 hover:text-white cursor-pointer"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <div className="hidden xl:flex items-center gap-2 text-xs text-white/60 ml-1">
          <Stethoscope className="w-3.5 h-3.5 text-mint" />
          <span className="font-medium text-white">Doctor Dashboard</span>
          <span className="text-white/30">/</span>
          <span>Clinical workspace</span>
        </div>

        <div className="relative w-full max-w-xs sm:max-w-sm ml-1">
          <form onSubmit={handleSearchSubmit}>
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-white/60" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => {
                setSearchOpen(true);
                setNotificationsOpen(false);
                setProfileOpen(false);
              }}
              placeholder="Search patients by name, ID or phone..."
              className="w-full bg-white/10 rounded-sm border border-white/20 pl-9 pr-8 py-2 text-xs text-white placeholder-white/50 focus:outline-none focus:border-mint focus:ring-1 focus:ring-mint transition-colors"
              aria-label="Search patients"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSearchOpen(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/60 hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          <AnimatePresence>
            {searchOpen && search.trim() && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.15 }}
                className="absolute left-0 right-0 mt-1.5 bg-white rounded-sm border border-surface-border shadow-earth-lg p-2 z-50 min-w-[280px]"
              >
                <p className="px-2 pb-1.5 text-[10px] uppercase tracking-wider font-semibold text-ink-muted">
                  Patient records
                </p>
                {results.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-ink-muted">No patient matched “{search.trim()}”.</p>
                ) : (
                  <div className="space-y-0.5">
                    {results.map((patient) => (
                      <button
                        key={patient.id}
                        onClick={() => {
                          closeAll();
                          setSearch('');
                          navigate(`/doctor/patients?patient=${patient.id}`);
                        }}
                        className="w-full flex items-center gap-2.5 p-2 rounded-sm hover:bg-surface-highlight text-left cursor-pointer"
                      >
                        <DoctorAvatar name={patient.fullName} src={patient.avatarUrl} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium text-ink truncate">{patient.fullName}</span>
                          <span className="block text-[10px] text-ink-muted truncate">
                            {patient.reference} · {patient.age} yrs · {patient.city}
                          </span>
                        </span>
                        {!patient.authorized && (
                          <span className="text-[9px] font-semibold text-state-warning shrink-0">Limited access</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => {
                    setSearchOpen(false);
                    navigate(`/doctor/patients?q=${encodeURIComponent(search.trim())}`);
                  }}
                  className="w-full mt-1 pt-2 border-t border-surface-border text-[11px] font-medium text-teal hover:underline text-center cursor-pointer"
                >
                  View all matching patients
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <Link
          to="/doctor/appointment-requests"
          className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-white/10 border border-white/20 text-[11px] font-medium text-white hover:bg-white/15 hover:border-white/30 transition-colors"
        >
          <CalendarDays className="w-3.5 h-3.5 text-mint" />
          Requests
        </Link>

        <div className="relative">
          <button
            onClick={() => {
              setNotificationsOpen(!notificationsOpen);
              setProfileOpen(false);
              setSearchOpen(false);
            }}
            className="relative p-2 rounded-sm bg-white/10 border border-white/20 text-white hover:bg-white/15 transition-colors cursor-pointer"
            aria-label="Notifications"
            aria-haspopup="menu"
            aria-expanded={notificationsOpen}
          >
            <Bell className="w-4 h-4 text-white" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-state-warning text-white text-[9px] font-bold flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          <AnimatePresence>
            {notificationsOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 mt-1.5 w-80 sm:w-96 bg-white rounded-sm border border-surface-border shadow-earth-lg p-4 z-50"
              >
                <div className="flex items-center justify-between pb-3 border-b border-surface-border">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-ink">Clinical notifications</span>
                    {unreadCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-sm bg-surface-highlight text-[10px] text-forest font-bold">
                        {unreadCount} new
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      onClick={markAllNotificationsRead}
                      className="text-xs text-teal hover:underline font-medium cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                </div>

                <div className="divide-y divide-surface-border/60 max-h-72 overflow-y-auto my-2">
                  {notifications.slice(0, 5).map((n) => (
                    <button
                      key={n.id}
                      onClick={() => {
                        markNotificationRead(n.id);
                        setNotificationsOpen(false);
                        if (n.link) navigate(n.link);
                      }}
                      className={`w-full text-left p-2.5 rounded-sm transition-colors cursor-pointer ${
                        n.isRead ? 'opacity-70 hover:bg-surface-base' : 'bg-surface-highlight/40 hover:bg-surface-highlight/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-ink">{n.title}</p>
                        {!n.isRead && <span className="w-1.5 h-1.5 rounded-full bg-teal shrink-0" />}
                      </div>
                      <p className="text-xs text-ink-muted line-clamp-2 mt-0.5">{n.message}</p>
                      <p className="text-[10px] text-ink-muted mt-1">{formatDateTime(n.createdAt)}</p>
                    </button>
                  ))}
                </div>

                <Link
                  to="/doctor/notifications"
                  onClick={() => setNotificationsOpen(false)}
                  className="block text-center text-xs font-medium text-teal hover:underline pt-2 border-t border-surface-border"
                >
                  View all notifications
                </Link>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="relative">
          <button
            onClick={() => {
              setProfileOpen(!profileOpen);
              setNotificationsOpen(false);
              setSearchOpen(false);
            }}
            className="flex items-center gap-2 p-1.5 pl-2 rounded-sm bg-white/10 border border-white/20 hover:bg-white/15 transition-colors cursor-pointer"
            aria-haspopup="menu"
            aria-expanded={profileOpen}
            aria-label="Open doctor profile menu"
          >
            <DoctorAvatar name={profile.fullName} src={profile.avatarUrl} size="sm" />
            <span className="hidden sm:block text-left">
              <span className="block text-[11px] font-semibold text-white max-w-[120px] truncate">{profile.fullName}</span>
              <span className="block text-[9px] text-white/60 max-w-[120px] truncate">{profile.specialization}</span>
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-white/60" />
          </button>

          <AnimatePresence>
            {profileOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 mt-1.5 w-64 bg-white rounded-sm border border-surface-border shadow-earth-lg p-2 z-50"
              >
                <div className="px-3 py-2 border-b border-surface-border mb-1">
                  <p className="text-sm font-semibold text-ink">{profile.fullName}</p>
                  <p className="text-[11px] text-ink-muted truncate">{profile.email}</p>
                  <div className="mt-1.5">
                    <VerificationStatusBadge status={verification.status} />
                  </div>
                </div>
                <Link
                  to="/doctor/profile"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-sm text-xs text-ink hover:bg-surface-base transition-colors"
                >
                  <UserRound className="w-4 h-4 text-ink-muted" />
                  My Profile
                </Link>
                <Link
                  to="/doctor/verification"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-sm text-xs text-ink hover:bg-surface-base transition-colors"
                >
                  <BadgeCheck className="w-4 h-4 text-ink-muted" />
                  Verification Status
                </Link>
                <Link
                  to="/doctor/consultation-history"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-sm text-xs text-ink hover:bg-surface-base transition-colors"
                >
                  <History className="w-4 h-4 text-ink-muted" />
                  Consultation History
                </Link>
                <Link
                  to="/doctor/settings"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-sm text-xs text-ink hover:bg-surface-base transition-colors"
                >
                  <Settings className="w-4 h-4 text-ink-muted" />
                  Settings
                </Link>
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-sm text-xs text-state-error hover:bg-red-50 transition-colors mt-1 border-t border-surface-border cursor-pointer"
                >
                  <LogOut className="w-4 h-4 text-state-error" />
                  Sign Out
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
      </header>
    </>
  );
};
