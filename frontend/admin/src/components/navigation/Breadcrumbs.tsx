import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';

export const Breadcrumbs: React.FC = () => {
  const location = useLocation();
  const pathnames = location.pathname.split('/').filter((x) => x);

  const routeNameMap: Record<string, string> = {
    admin: 'Admin',
    'admin-control': 'Dashboard',
    users: 'User Management',
    administrators: 'Administrators',
    roles: 'Roles & Permissions',
    doctors: 'Doctor Management',
    nutritionists: 'Nutritionist Management',
    'fitness-partners': 'Fitness Partner Management',
    sellers: 'Seller Management',
    'delivery-partners': 'Delivery Partner Management',
    content: 'Content Management',
    marketplace: 'Product Management',
    categories: 'Category Management',
    appointments: 'Appointment Management',
    orders: 'Order Management',
    notifications: 'Notification Management',
    analytics: 'Analytics & Reports',
    'audit-logs': 'Audit Logs',
    monitoring: 'System Monitoring',
    appearance: 'Theme & Animations',
    settings: 'System Settings',
    profile: 'Admin Profile',
  };

  return (
    <nav className="flex items-center text-xs text-white/70" aria-label="Breadcrumb">
      <Link to="/admin-control" className="hover:text-white flex items-center gap-1 transition-colors">
        <Home className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Overview</span>
      </Link>

      {pathnames.map((segment, index) => {
        const to = `/${pathnames.slice(0, index + 1).join('/')}`;
        const isLast = index === pathnames.length - 1;
        const displayName = routeNameMap[segment] || segment.replace(/-/g, ' ');

        return (
          <React.Fragment key={to}>
            <ChevronRight className="w-3.5 h-3.5 mx-1.5 text-white/40" />
            {isLast ? (
              <span className="font-semibold text-white capitalize">{displayName}</span>
            ) : (
              <Link to={to} className="hover:text-white capitalize transition-colors">
                {displayName}
              </Link>
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );
};
