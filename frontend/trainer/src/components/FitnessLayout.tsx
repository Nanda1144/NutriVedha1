import React, { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { ToastContainer } from '@shared';
import { FitnessSidebar } from './FitnessSidebar';
import { FitnessHeader } from './FitnessHeader';

export const FitnessLayout: React.FC = () => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nutrivedha:fitness:sidebar') === 'collapsed';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      const next = !value;
      try {
        localStorage.setItem('nutrivedha:fitness:sidebar', next ? 'collapsed' : 'expanded');
      } catch {
        // localStorage may be unavailable; in-memory state still works.
      }
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-surface-base">
      <div className="flex min-h-screen">
        <FitnessSidebar
          collapsed={collapsed}
          onToggle={toggleCollapsed}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />
        <div className="flex-1 min-w-0 flex flex-col">
          <FitnessHeader onOpenSidebar={() => setMobileOpen(true)} />
          <main className="flex-1 px-4 sm:px-6 py-6">
            <div className="max-w-7xl mx-auto">
              <Outlet />
            </div>
          </main>
          <footer className="border-t border-surface-border bg-white/60">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-1.5">
              <p className="text-[11px] text-ink-muted">
                NutriVedha Fitness Partner Portal - Frontend demonstration workspace
              </p>
              <p className="text-[11px] text-ink-muted">Mock data only - Not medical or training advice</p>
            </div>
          </footer>
        </div>
      </div>
      <ToastContainer />
    </div>
  );
};
