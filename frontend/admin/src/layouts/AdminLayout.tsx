import React, { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AdminSidebar } from '../components/navigation/AdminSidebar';
import { AdminHeader } from '../components/navigation/AdminHeader';
import { useAdminNotificationStore } from '../store/useAdminNotificationStore';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { PageTransition } from '@shared';

export const AdminLayout: React.FC = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { toasts, removeToast } = useAdminNotificationStore();
  const location = useLocation();

  const toastIcons = {
    SUCCESS: <CheckCircle2 className="w-4 h-4 text-state-success" />,
    WARNING: <AlertTriangle className="w-4 h-4 text-state-warning" />,
    INFO: <Info className="w-4 h-4 text-teal" />,
    ERROR: <XCircle className="w-4 h-4 text-state-error" />,
  };

  return (
    <div className="min-h-screen bg-surface-base flex flex-col">
      {/* Admin Collapsible Sidebar */}
      <AdminSidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      {/* Main Content Pane */}
      <div className="lg:pl-64 flex flex-col flex-1 min-w-0">
        <AdminHeader onToggleSidebar={() => setSidebarOpen(true)} />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
          <AnimatePresence mode="wait">
            <PageTransition key={location.pathname}>
              <Outlet />
            </PageTransition>
          </AnimatePresence>
        </main>
      </div>

      {/* Enterprise Toast Notifications Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: 40, scale: 0.97 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, scale: 0.97 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-auto bg-white border border-surface-border rounded-sm p-3.5 shadow-earth-lg flex items-start gap-3"
            >
              <span className="shrink-0 mt-0.5">{toastIcons[toast.type]}</span>
              <p className="flex-1 text-xs text-ink font-medium leading-relaxed">{toast.message}</p>
              <button
                onClick={() => removeToast(toast.id)}
                className="p-1 rounded-sm text-ink-muted hover:text-ink cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
};
