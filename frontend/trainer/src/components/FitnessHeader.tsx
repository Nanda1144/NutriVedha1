import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  Building2,
  CheckCheck,
  ChevronDown,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react';
import { BrandLogo, Modal, useToastStore } from '@shared';
import {
  getCurrentPartner,
  scopeMembers,
  selectUnreadNotificationCount,
  useFitnessStore,
} from '../store/useFitnessStore';
import { formatDate } from '../services/fitnessMockData';
import { Avatar, RoleBadge, VerificationBadge } from './FitnessUI';
import { RoleSwitcher, RoleSwitcherLight } from './RoleSwitcher';

interface HeaderProps {
  onOpenSidebar: () => void;
}

export const FitnessHeader: React.FC<HeaderProps> = ({ onOpenSidebar }) => {
  const navigate = useNavigate();
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const profile = getCurrentPartner(state);
  const members = scopeMembers(state);
  const notifications = state.notifications;
  const unreadCount = useFitnessStore(selectUnreadNotificationCount);
  const markNotificationRead = state.markNotificationRead;
  const markAllNotificationsRead = state.markAllNotificationsRead;

  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  const results = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return [];
    return members
      .filter(
        (member) =>
          member.name.toLowerCase().includes(query) ||
          member.referenceId.toLowerCase().includes(query) ||
          member.goal.toLowerCase().includes(query)
      )
      .slice(0, 5);
  }, [members, search]);

  const closeAll = () => {
    setSearchOpen(false);
    setNotificationsOpen(false);
    setProfileOpen(false);
  };

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeAll();
        setMobileSearchOpen(false);
      }
    };
    const handleClick = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        closeAll();
      }
    };
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClick);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClick);
    };
  }, []);

  const selectMember = (memberId: string) => {
    setSearch('');
    setSearchOpen(false);
    setMobileSearchOpen(false);
    navigate(`/members/${memberId}`);
  };

  const handleLogout = () => {
    setLogoutOpen(false);
    pushToast({
      variant: 'info',
      title: 'Demo session closed',
      message: 'This frontend demonstration has no real authentication. Returning to registration.',
    });
    navigate('/register');
  };

  const searchResults = (
    <div className="absolute left-0 right-0 top-full mt-2 rounded-lg border border-surface-border bg-white shadow-earth-lg overflow-hidden z-40">
      {results.length > 0 ? (
        <ul className="divide-y divide-surface-border">
          {results.map((member) => (
            <li key={member.id}>
              <button
                type="button"
                onClick={() => selectMember(member.id)}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-base cursor-pointer"
              >
                <Avatar initials={member.initials} size="sm" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink truncate">{member.name}</span>
                  <span className="block text-[11px] text-ink-muted">
                    {member.referenceId} - {member.goal}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-3 py-3 text-xs text-ink-muted">No member matches "{search}".</p>
      )}
    </div>
  );

  return (
    <header ref={headerRef} className="sticky top-0 z-30 bg-forest text-white border-b border-forest-dark">
      <div className="h-16 px-3 sm:px-6 flex items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="lg:hidden p-2 rounded-md text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
          aria-label="Open navigation"
        >
          <Menu className="w-5 h-5" />
        </button>

        <Link to="/dashboard" className="flex items-center gap-2 lg:hidden" aria-label="NutriVedha fitness partner dashboard">
          <BrandLogo className="h-8 w-8" />
          <span className="hidden sm:block">
            <span className="block text-xs font-display font-semibold text-white leading-tight">NutriVedha</span>
            <span className="block text-[9px] uppercase tracking-wider text-mint leading-tight">Fitness Partner</span>
          </span>
        </Link>

        <div className="hidden lg:block min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-mint">Fitness Partner Dashboard</p>
          <p className="text-sm font-medium text-white leading-tight truncate">
            {profile.role === 'GYM_OWNER' ? 'Studio operations & coaching workspace' : 'Member coaching workspace'}
          </p>
        </div>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <div className="hidden xl:block">
            <RoleSwitcher compact />
          </div>

          <button
            type="button"
            onClick={() => setMobileSearchOpen((open) => !open)}
            className="sm:hidden p-2 rounded-md text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Search members"
            aria-expanded={mobileSearchOpen}
          >
            {mobileSearchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
          </button>

          <div className="relative hidden sm:block w-44 md:w-64">
            <Search className="w-4 h-4 text-white/60 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  setSearchOpen(false);
                  navigate(`/members?search=${encodeURIComponent(search)}`);
                }
              }}
              placeholder="Search members..."
              aria-label="Search members"
              className="w-full rounded-lg border border-white/20 bg-white/10 pl-9 pr-3 py-2 text-sm text-white placeholder-white/50 focus:border-mint focus:outline-none focus:ring-1 focus:ring-mint"
            />
            {searchOpen && <div className="relative">{searchResults}</div>}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen((open) => !open);
                setProfileOpen(false);
              }}
              className="relative p-2 rounded-md text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
              aria-haspopup="menu"
              aria-expanded={notificationsOpen}
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-state-error text-white text-[9px] font-bold flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {notificationsOpen && (
              <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-lg border border-surface-border bg-white shadow-earth-lg z-40 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2.5 border-b border-surface-border">
                  <p className="text-sm font-semibold text-ink">Notifications</p>
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-teal hover:text-forest cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" /> Mark all read
                  </button>
                </div>
                <ul className="max-h-80 overflow-y-auto divide-y divide-surface-border">
                  {notifications.slice(0, 5).map((notification) => (
                    <li key={notification.id}>
                      <button
                        type="button"
                        onClick={() => {
                          markNotificationRead(notification.id);
                          setNotificationsOpen(false);
                          navigate('/notifications');
                        }}
                        className={`w-full text-left px-3 py-2.5 hover:bg-surface-base cursor-pointer ${
                          notification.read ? '' : 'bg-mint-soft/40'
                        }`}
                      >
                        <p className="text-xs font-semibold text-ink">{notification.title}</p>
                        <p className="text-[11px] text-ink-muted mt-0.5 leading-snug">{notification.message}</p>
                        <p className="text-[10px] text-ink-muted mt-1">{formatDate(notification.createdAt)}</p>
                      </button>
                    </li>
                  ))}
                </ul>
                <Link
                  to="/notifications"
                  onClick={() => setNotificationsOpen(false)}
                  className="block px-3 py-2.5 text-center text-xs font-medium text-teal border-t border-surface-border hover:bg-surface-base"
                >
                  View all notifications
                </Link>
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setProfileOpen((open) => !open);
                setNotificationsOpen(false);
              }}
              className="flex items-center gap-2 p-1 rounded-md hover:bg-white/10 cursor-pointer"
              aria-label="Open profile menu"
              aria-haspopup="menu"
              aria-expanded={profileOpen}
            >
              <Avatar initials={profile.avatar} size="sm" photoUrl={profile.photoUrl} />
              <span className="hidden xl:block text-left">
                <span className="block text-xs font-semibold text-white leading-tight">{profile.fullName}</span>
                <span className="block text-[10px] text-white/60 leading-tight">{profile.designation}</span>
              </span>
              <ChevronDown className="hidden xl:block w-3.5 h-3.5 text-white/60" />
            </button>

            {profileOpen && (
              <div className="absolute right-0 mt-2 w-72 rounded-lg border border-surface-border bg-white shadow-earth-lg z-40 overflow-hidden">
                <div className="px-3 py-3 border-b border-surface-border">
                  <p className="text-sm font-semibold text-ink">{profile.fullName}</p>
                  <p className="text-[11px] text-ink-muted truncate">{profile.email}</p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <RoleBadge role={profile.role} />
                    <VerificationBadge status={profile.verificationStatus} />
                  </div>
                  <div className="mt-2.5">
                    <RoleSwitcherLight />
                  </div>
                </div>
                <div className="py-1">
                  <Link to="/profile" onClick={() => setProfileOpen(false)} className="flex items-center gap-2 px-3 py-2 text-xs text-ink hover:bg-surface-base">
                    <UserRound className="w-3.5 h-3.5 text-teal" /> My profile
                  </Link>
                  {profile.role === 'GYM_OWNER' && (
                    <Link to="/gym-profile" onClick={() => setProfileOpen(false)} className="flex items-center gap-2 px-3 py-2 text-xs text-ink hover:bg-surface-base">
                      <Building2 className="w-3.5 h-3.5 text-teal" /> Gym profile
                    </Link>
                  )}
                  <Link to="/verification" onClick={() => setProfileOpen(false)} className="flex items-center gap-2 px-3 py-2 text-xs text-ink hover:bg-surface-base">
                    <ShieldCheck className="w-3.5 h-3.5 text-teal" /> Verification status
                  </Link>
                  <Link to="/settings" onClick={() => setProfileOpen(false)} className="flex items-center gap-2 px-3 py-2 text-xs text-ink hover:bg-surface-base">
                    <Settings className="w-3.5 h-3.5 text-teal" /> Account settings
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      setLogoutOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left text-state-error hover:bg-red-50 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Logout
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {mobileSearchOpen && (
        <div className="sm:hidden px-3 pb-3 relative">
          <Search className="w-4 h-4 text-white/60 absolute left-6 top-3" aria-hidden="true" />
          <input
            autoFocus
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                setSearchOpen(false);
                setMobileSearchOpen(false);
                navigate(`/members?search=${encodeURIComponent(search)}`);
              }
            }}
            placeholder="Search members..."
            aria-label="Search members"
            className="w-full rounded-lg border border-white/20 bg-white/10 pl-9 pr-3 py-2 text-sm text-white placeholder-white/50 focus:border-mint focus:outline-none focus:ring-1 focus:ring-mint"
          />
          {searchOpen && <div className="relative">{searchResults}</div>}
        </div>
      )}

      <Modal
        isOpen={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        title="Logout from the demo workspace?"
        description="This frontend demonstration does not use real authentication."
        maxWidth="sm"
      >
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setLogoutOpen(false)}
            className="px-3 py-2 rounded-md border border-surface-border text-xs font-medium text-ink hover:bg-surface-base cursor-pointer"
          >
            Stay
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="px-3 py-2 rounded-md bg-state-error text-white text-xs font-medium hover:bg-red-700 cursor-pointer"
          >
            Return to registration
          </button>
        </div>
      </Modal>
    </header>
  );
};
