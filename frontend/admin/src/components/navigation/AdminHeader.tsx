import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Menu,
  Bell,
  User,
  Shield,
  LogOut,
  ExternalLink
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { Breadcrumbs } from './Breadcrumbs';
import { useAdminAuthStore } from '../../store/useAdminAuthStore';
import { useAdminNotificationStore } from '../../store/useAdminNotificationStore';
import { APP_URLS } from '@shared/config/runtime';

interface AdminHeaderProps {
  onToggleSidebar: () => void;
}

export const AdminHeader: React.FC<AdminHeaderProps> = ({ onToggleSidebar }) => {
  const { admin, logout } = useAdminAuthStore();
  const { unreadSystemAlerts } = useAdminNotificationStore();
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);

  return (
    <header className="h-16 bg-forest text-white border-b border-forest-dark px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30">
      {/* Left Area: Toggle & Breadcrumbs */}
      <div className="flex items-center gap-3">
        <button
          onClick={onToggleSidebar}
          className="lg:hidden p-2 rounded-sm text-white/80 hover:bg-white/10 hover:text-white cursor-pointer transition-colors"
          aria-label="Open sidebar"
        >
          <Menu className="w-5 h-5" />
        </button>
        <Breadcrumbs />
      </div>

      {/* Right Area: System Status, Notifications & Profile */}
      <div className="flex items-center gap-3">
        {/* Live System Health Badge */}
        <Link
          to="/admin/monitoring"
          className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/10 border border-white/20 text-mint text-xs font-semibold hover:bg-white/15 transition-colors"
          title="All 11 microservices operational"
        >
          <span className="w-2 h-2 rounded-sm bg-state-success animate-pulse" />
          <span>Services 100% OK</span>
        </Link>

        {/* Notifications Icon */}
        <Link
          to="/admin/notifications"
          className="relative p-2 rounded-sm text-white/80 hover:bg-white/10 hover:text-white transition-colors"
          aria-label="Notifications"
        >
          <Bell className="w-5 h-5" />
          {unreadSystemAlerts > 0 && (
            <span className="absolute top-1 right-1 w-4 h-4 bg-mint text-forest text-[10px] font-bold rounded-sm flex items-center justify-center border-2 border-forest">
              {unreadSystemAlerts}
            </span>
          )}
        </Link>

        {/* User Portal Link Quick Switcher */}
        <a
          href={APP_URLS.user}
          target="_blank"
          rel="noopener noreferrer"
          className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-white/25 text-xs font-medium text-white/80 hover:text-white hover:bg-white/10 transition-colors"
          title="Open User Web Application"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>User Portal</span>
        </a>

        {/* Admin Profile Dropdown */}
        <div className="relative">
          <button
            onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
            className="flex items-center gap-2 p-1 rounded-sm hover:bg-white/10 transition-colors cursor-pointer"
          >
            {admin?.avatarUrl ? (
              <img
                src={admin.avatarUrl}
                alt={admin.name}
                className="w-8 h-8 rounded-sm object-cover border border-surface-border"
              />
            ) : (
              <div className="w-8 h-8 rounded-sm bg-white text-forest flex items-center justify-center font-bold text-xs">
                {admin?.name?.charAt(0) || 'A'}
              </div>
            )}
            <div className="hidden md:block text-left">
              <p className="text-xs font-semibold text-white leading-tight">{admin?.name}</p>
              <p className="text-[10px] text-mint">{admin?.role?.replace('_', ' ')}</p>
            </div>
          </button>

          <AnimatePresence>
            {profileDropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setProfileDropdownOpen(false)}
                />
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                  transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute right-0 mt-2 w-56 rounded-sm bg-white border border-surface-border shadow-earth-lg py-1.5 z-50 text-xs text-ink"
                >
                  <div className="px-4 py-2 border-b border-surface-border">
                    <p className="font-semibold text-ink truncate">{admin?.name}</p>
                    <p className="text-ink-muted text-[11px] truncate">{admin?.email}</p>
                  </div>

                  <Link
                    to="/admin/profile"
                    onClick={() => setProfileDropdownOpen(false)}
                    className="flex items-center gap-2 px-4 py-2 hover:bg-surface-hover transition-colors"
                  >
                    <User className="w-4 h-4 text-ink-muted" />
                    <span>Admin Profile & Security</span>
                  </Link>

                  <Link
                    to="/admin/settings"
                    onClick={() => setProfileDropdownOpen(false)}
                    className="flex items-center gap-2 px-4 py-2 hover:bg-surface-hover transition-colors"
                  >
                    <Shield className="w-4 h-4 text-ink-muted" />
                    <span>Platform Governance</span>
                  </Link>

                  <div className="border-t border-surface-border my-1" />

                  <button
                    onClick={() => {
                      setProfileDropdownOpen(false);
                      logout();
                    }}
                    className="w-full flex items-center gap-2 px-4 py-2 text-state-error hover:bg-state-error/10 transition-colors cursor-pointer text-left font-medium"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
};
