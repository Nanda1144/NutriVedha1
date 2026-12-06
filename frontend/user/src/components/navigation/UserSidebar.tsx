import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  HeartPulse,
  BrainCircuit,
  UtensilsCrossed,
  Dumbbell,
  Stethoscope,
  CalendarDays,
  Store,
  PackageCheck,
  User,
  Bookmark,
  ShoppingCart,
  Bell,
  Settings,
  X,
} from 'lucide-react';
import { BrandLogo } from '@shared';
import { useCartStore } from '../../store/useCartStore';
import { useNotificationStore } from '../../store/useNotificationStore';
import { useAuthStore } from '../../store/useAuthStore';

interface UserSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export const UserSidebar: React.FC<UserSidebarProps> = ({ isOpen, onClose }) => {
  const totalCartItems = useCartStore((state) => state.getTotalItems());
  const unreadNotifications = useNotificationStore((state) => state.unreadCount);
  const { user } = useAuthStore();

  const sections = [
    {
      title: 'Overview',
      links: [
        { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
        { label: 'My Health', path: '/health', icon: HeartPulse },
      ],
    },
    {
      title: 'Care & Wellness',
      links: [
        { label: 'AI Healthcare', path: '/ai-health', icon: BrainCircuit },
        { label: 'Nutrition', path: '/nutrition', icon: UtensilsCrossed },
        { label: 'Fitness & Yoga', path: '/fitness', icon: Dumbbell },
      ],
    },
    {
      title: 'Clinical',
      links: [
        { label: 'Find Doctors', path: '/doctors', icon: Stethoscope },
        { label: 'Appointments', path: '/appointments', icon: CalendarDays },
      ],
    },
    {
      title: 'Shop',
      links: [
        { label: 'Marketplace', path: '/marketplace', icon: Store },
        { label: 'My Orders', path: '/orders', icon: PackageCheck },
      ],
    },
    {
      title: 'Account',
      links: [
        { label: 'My Profile', path: '/profile', icon: User },
        { label: 'My Cart', path: '/cart', icon: ShoppingCart, badge: totalCartItems > 0 ? totalCartItems : undefined },
        { label: 'Saved Items', path: '/saved', icon: Bookmark },
        { label: 'Notifications', path: '/notifications', icon: Bell, badge: unreadNotifications > 0 ? unreadNotifications : undefined },
        { label: 'Settings', path: '/settings', icon: Settings },
      ],
    },
  ];

  const initials = (user?.fullName || 'User')
    .split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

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
        className={`fixed top-0 bottom-0 left-0 z-50 w-64 bg-forest border-r border-forest-dark flex flex-col transition-transform duration-200 ease-in-out lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 bg-forest-dark text-white">
          <NavLink to="/dashboard" className="flex items-center gap-2.5">
            <BrandLogo className="h-9 w-9" />
            <div>
              <span className="text-base font-display font-semibold tracking-tight text-white">NutriVedha</span>
              <span className="block text-[9px] uppercase tracking-wider text-mint-light font-medium">Health &amp; Wellness</span>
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

        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-4">
          {sections.map((section) => (
            <div key={section.title} className="space-y-0.5">
              <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-mint-light/80">
                {section.title}
              </p>
              {section.links.map((link) => {
                const Icon = link.icon;
                return (
                  <NavLink
                    key={link.path}
                    to={link.path}
                    onClick={() => {
                      if (window.innerWidth < 1024) onClose();
                    }}
                    className={({ isActive }) =>
                      `flex items-center justify-between px-2.5 py-2 rounded-md text-xs font-medium transition-colors ${
                        isActive
                          ? 'bg-white text-forest font-semibold shadow-earth-sm'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                      }`
                    }
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0 opacity-90" />
                      <span>{link.label}</span>
                    </div>
                    {link.badge !== undefined && (
                      <span className="min-w-[18px] h-[18px] px-1.5 inline-flex items-center justify-center text-[10px] rounded-full bg-mint text-forest font-bold">
                        {link.badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-white/10 bg-forest-dark">
          <NavLink
            to="/profile"
            className="flex items-center gap-2.5 p-2 rounded-lg bg-white/10 border border-white/15 hover:border-mint-light transition-colors"
          >
            <div className="w-8 h-8 rounded-lg bg-mint text-forest flex items-center justify-center text-xs font-semibold font-display">
              {initials}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-white truncate">{user?.fullName || 'NutriVedha Member'}</p>
              <p className="text-[10px] text-mint-light font-medium truncate">View health profile</p>
            </div>
          </NavLink>
        </div>
      </aside>
    </>
  );
};
