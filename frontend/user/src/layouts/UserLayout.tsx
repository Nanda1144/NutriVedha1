import React, { useState, useEffect } from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { UserSidebar } from '../components/navigation/UserSidebar';
import { UserHeader } from '../components/navigation/UserHeader';
import { BotMessageSquare, Sparkles } from 'lucide-react';
import { useNotificationStore } from '../store/useNotificationStore';
import { PageTransition } from '@shared';
import { ToastContainer } from '@shared';

export const UserLayout: React.FC = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const fetchNotifications = useNotificationStore((state) => state.fetchNotifications);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  return (
    <div className="min-h-screen bg-surface-base flex flex-col">
      {/* Sidebar */}
      <UserSidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      {/* Main Content Area */}
      <div className="lg:pl-64 flex flex-col flex-1 min-w-0">
        <UserHeader onToggleSidebar={() => setSidebarOpen(true)} />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
          <PageTransition key={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>

      {/* Floating AI Health Assistant Quick Trigger — Crisp Unslop Geometry */}
      <Link
        to="/ai-health/assistant"
        className="fixed bottom-6 right-6 z-40 p-3 bg-forest text-white rounded-sm shadow-earth-md hover:bg-forest-hover active:scale-95 transition-all flex items-center gap-2 group border border-surface-border cursor-pointer"
        title="Open Vaidya AI Assistant"
      >
        <BotMessageSquare className="w-4 h-4 text-mint" />
        <span className="max-w-0 overflow-hidden whitespace-nowrap group-hover:max-w-xs transition-all duration-200 text-xs font-medium">
          Ask Vaidya AI
        </span>
        <Sparkles className="w-3.5 h-3.5 text-mint" />
      </Link>

      <ToastContainer />
    </div>
  );
};
