import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Menu,
  Search,
  Bell,
  ShoppingCart,
  LogOut,
  User as UserIcon,
  ShieldCheck,
  ChevronDown,
  Settings,
  Stethoscope,
  Dumbbell,
  Sprout,
  Truck,
  HeartPulse,
  Layers
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuthStore } from '../../store/useAuthStore';
import { useCartStore } from '../../store/useCartStore';
import { useNotificationStore } from '../../store/useNotificationStore';

interface UserHeaderProps {
  onToggleSidebar: () => void;
}

const ROLE_WORKSPACES = [
  { id: 'patient', label: 'Patient Companion', path: '/dashboard', icon: HeartPulse, roleTag: 'Personal' },
  { id: 'doctor', label: 'Vaidya Clinical Desk', path: '/portal/doctor', icon: Stethoscope, roleTag: 'Ayurvedic MD' },
  { id: 'trainer', label: 'Yoga & Movement Studio', path: '/portal/trainer', icon: Dumbbell, roleTag: 'Dinacharya Coach' },
  { id: 'farmer', label: 'Organic Cultivator Hub', path: '/portal/farmer', icon: Sprout, roleTag: 'NPOP Certified' },
  { id: 'delivery', label: 'Logistics & Dispatch', path: '/portal/delivery', icon: Truck, roleTag: 'Cold-Chain' },
];

export const UserHeader: React.FC<UserHeaderProps> = ({ onToggleSidebar }) => {
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [notificationDropdownOpen, setNotificationDropdownOpen] = useState(false);
  const [workspaceDropdownOpen, setWorkspaceDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuthStore();
  const totalCartItems = useCartStore((state) => state.getTotalItems());
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotificationStore();

  const currentWorkspace = ROLE_WORKSPACES.find(w => location.pathname.startsWith(w.path)) || ROLE_WORKSPACES[0];

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <header className="sticky top-0 z-30 h-16 bg-forest border-b border-forest-dark shadow-earth-sm px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 text-white">
      {/* Left: Mobile Toggle & Quick Search */}
      <div className="flex items-center gap-3 flex-1 max-w-lg">
        <button
          onClick={onToggleSidebar}
          className="p-1.5 rounded-sm text-white hover:bg-white/10 lg:hidden cursor-pointer"
          aria-label="Toggle navigation drawer"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Global Search Input */}
        <form onSubmit={handleSearchSubmit} className="relative w-full max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-mint-light" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search herbs, recipes, doctors, foods..."
            className="w-full bg-white/10 rounded-sm border border-white/15 pl-9 pr-3 py-1.5 text-xs text-white placeholder-white/60 focus:outline-none focus:border-mint-light transition-colors"
          />
        </form>
      </div>

      {/* Right Action Icons & Role Switcher */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Role Workspace Switcher */}
        <div className="relative">
          <button
            onClick={() => {
              setWorkspaceDropdownOpen(!workspaceDropdownOpen);
              setProfileDropdownOpen(false);
              setNotificationDropdownOpen(false);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-sm bg-white/10 border border-white/15 hover:border-mint-light text-white text-xs font-medium transition-colors shadow-earth-sm cursor-pointer"
            title="Switch Workspace View"
          >
            <currentWorkspace.icon className="w-3.5 h-3.5 text-mint-light" />
            <span className="hidden md:inline font-semibold text-white">{currentWorkspace.label}</span>
            <span className="hidden sm:inline md:hidden font-semibold text-white">{currentWorkspace.roleTag}</span>
            <ChevronDown className="w-3 h-3 text-mint-light" />
          </button>

          <AnimatePresence>
            {workspaceDropdownOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 mt-1.5 w-72 bg-white rounded-sm border border-surface-border shadow-earth-lg p-1.5 z-50"
              >
                <div className="px-2.5 py-2 border-b border-surface-border mb-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Layers className="w-3.5 h-3.5 text-teal" />
                    <span>Platform Role Workspaces</span>
                  </div>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    Experience NutriVedha from each practitioner & partner perspective
                  </p>
                </div>

                <div className="space-y-0.5">
                  {ROLE_WORKSPACES.map((workspace) => {
                    const Icon = workspace.icon;
                    const isActive = currentWorkspace.id === workspace.id;
                    return (
                      <button
                        key={workspace.id}
                        onClick={() => {
                          setWorkspaceDropdownOpen(false);
                          navigate(workspace.path);
                        }}
                        className={`w-full flex items-center justify-between p-2 rounded-sm text-xs transition-colors text-left cursor-pointer ${
                          isActive
                            ? 'bg-surface-highlight text-forest font-semibold'
                            : 'text-ink hover:bg-surface-base'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <div className={`p-1 rounded-sm ${isActive ? 'bg-forest text-white' : 'bg-surface-base text-teal'}`}>
                            <Icon className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <p className="font-medium text-ink">{workspace.label}</p>
                            <p className="text-[10px] text-ink-muted">{workspace.roleTag}</p>
                          </div>
                        </div>
                        {isActive && (
                          <span className="w-1.5 h-1.5 rounded-none bg-teal" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Cart Button */}
        <Link
          to="/cart"
          className="relative p-2 rounded-sm bg-white/10 border border-white/15 hover:bg-white/20 transition-colors shadow-earth-sm cursor-pointer"
          aria-label="Shopping Cart"
        >
          <ShoppingCart className="w-4 h-4 text-white" />
          {totalCartItems > 0 && (
            <span className="absolute -top-1 -right-1 w-4 h-4 bg-mint text-forest text-[10px] font-bold rounded-sm flex items-center justify-center shadow-earth-sm">
              {totalCartItems}
            </span>
          )}
        </Link>

        {/* Notifications Dropdown */}
        <div className="relative">
          <button
            onClick={() => {
              setNotificationDropdownOpen(!notificationDropdownOpen);
              setProfileDropdownOpen(false);
              setWorkspaceDropdownOpen(false);
            }}
            className="relative p-2 rounded-sm bg-white/10 border border-white/15 hover:bg-white/20 transition-colors shadow-earth-sm cursor-pointer"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4 text-white" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-state-warning rounded-none" />
            )}
          </button>

          <AnimatePresence>
            {notificationDropdownOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 mt-1.5 w-80 sm:w-96 bg-white rounded-sm border border-surface-border shadow-earth-lg p-4 z-50"
              >
                <div className="flex items-center justify-between pb-3 border-b border-surface-border">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-ink">Notifications</span>
                    {unreadCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-sm bg-surface-highlight text-[10px] text-forest font-bold">
                        {unreadCount} new
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      onClick={() => markAllAsRead()}
                      className="text-xs text-teal hover:underline font-medium cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                </div>

                <div className="divide-y divide-surface-border/60 max-h-72 overflow-y-auto my-2">
                  {notifications.slice(0, 4).map((n) => (
                    <div
                      key={n.id}
                      onClick={() => markAsRead(n.id)}
                      className={`p-2.5 rounded-sm transition-colors cursor-pointer ${
                        n.isRead ? 'opacity-70 hover:bg-surface-base' : 'bg-surface-highlight/40 hover:bg-surface-highlight/70'
                      }`}
                    >
                      <p className="text-xs font-semibold text-ink">{n.title}</p>
                      <p className="text-xs text-ink-muted line-clamp-2 mt-0.5">{n.message}</p>
                    </div>
                  ))}
                </div>

                <Link
                  to="/notifications"
                  onClick={() => setNotificationDropdownOpen(false)}
                  className="block text-center text-xs font-medium text-teal hover:underline pt-2 border-t border-surface-border"
                >
                  View all notifications →
                </Link>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* User Profile Pill & Dropdown */}
        <div className="relative">
          <button
            onClick={() => {
              setProfileDropdownOpen(!profileDropdownOpen);
              setNotificationDropdownOpen(false);
              setWorkspaceDropdownOpen(false);
            }}
            className="flex items-center gap-2 p-1.5 pl-2 rounded-sm bg-white/10 border border-white/15 hover:bg-white/20 transition-colors shadow-earth-sm cursor-pointer"
          >
            <div className="w-6 h-6 rounded-sm bg-white text-forest text-xs font-display font-semibold flex items-center justify-center">
              {user?.fullName?.charAt(0) || 'U'}
            </div>
            <span className="hidden sm:inline text-xs font-medium text-white max-w-[90px] truncate">
              {user?.fullName?.split(' ')[0] || 'User'}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-mint-light" />
          </button>

          <AnimatePresence>
            {profileDropdownOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 mt-1.5 w-56 bg-white rounded-sm border border-surface-border shadow-earth-lg p-2 z-50"
              >
                <div className="px-3 py-2 border-b border-surface-border mb-1">
                  <p className="text-sm font-semibold text-ink">{user?.fullName}</p>
                  <p className="text-[11px] text-ink-muted truncate">{user?.email}</p>
                  <div className="flex items-center gap-1 mt-1 text-[11px] text-teal font-medium">
                    <ShieldCheck className="w-3 h-3 text-teal" />
                    <span>Authenticated Member</span>
                  </div>
                </div>

                <Link
                  to="/profile"
                  onClick={() => setProfileDropdownOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-sm text-xs text-ink hover:bg-surface-base transition-colors"
                >
                  <UserIcon className="w-4 h-4 text-ink-muted" />
                  <span>My Profile</span>
                </Link>
                <Link
                  to="/settings"
                  onClick={() => setProfileDropdownOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-sm text-xs text-ink hover:bg-surface-base transition-colors"
                >
                  <Settings className="w-4 h-4 text-ink-muted" />
                  <span>Account Settings</span>
                </Link>

                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-sm text-xs text-state-error hover:bg-red-50 transition-colors mt-1 border-t border-surface-border cursor-pointer"
                >
                  <LogOut className="w-4 h-4 text-state-error" />
                  <span>Sign Out</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
};
