import React, { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { DoctorSidebar } from '../components/DoctorSidebar';
import { DoctorHeader } from '../components/DoctorHeader';
import { PageTransition } from '@shared';
import { ToastContainer } from '@shared';

export const DoctorLayout: React.FC = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();

  return (
    <div className="min-h-screen bg-surface-base flex flex-col">
      <DoctorSidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((v) => !v)}
      />

      <div className={`${collapsed ? 'lg:pl-20' : 'lg:pl-64'} flex flex-col flex-1 min-w-0 transition-[padding] duration-200`}>
        <DoctorHeader
          onToggleSidebar={() => setSidebarOpen(true)}
          onToggleCollapse={() => setCollapsed((v) => !v)}
          collapsed={collapsed}
        />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
          <PageTransition key={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>

      <ToastContainer />
    </div>
  );
};
