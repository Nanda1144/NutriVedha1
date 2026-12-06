import React, { useCallback, useEffect, useState } from 'react';
import {
  ExternalLink,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { BrandLogo } from '../brand/BrandLogo';
import { APP_URLS } from '../../config/runtime';

export interface WorkspaceNavItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
}

export interface WorkspaceNavSection {
  label: string;
  items: WorkspaceNavItem[];
}

interface WorkspaceShellProps {
  portalLabel: string;
  workspaceTitle: string;
  navSections: WorkspaceNavSection[];
  footerNote: string;
  storageKey?: string;
  children: React.ReactNode;
}

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  portalLabel,
  workspaceTitle,
  navSections,
  footerNote,
  storageKey = 'nutrivedha:workspace-sidebar',
  children,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(storageKey) === 'collapsed';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeId, setActiveId] = useState<string>(navSections[0]?.items[0]?.id ?? '');

  const toggleCollapsed = useCallback(() => {
    setCollapsed((value) => {
      const next = !value;
      try {
        localStorage.setItem(storageKey, next ? 'collapsed' : 'expanded');
      } catch {
        // localStorage may be unavailable; in-memory state still works.
      }
      return next;
    });
  }, [storageKey]);

  useEffect(() => {
    const ids = navSections.flatMap((section) => section.items.map((item) => item.id));
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => Boolean(element));

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      { rootMargin: '-80px 0px -55% 0px', threshold: [0, 1] }
    );

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [navSections]);

  const scrollToSection = (id: string) => {
    setActiveId(id);
    setMobileOpen(false);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-surface-base">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <div className="flex min-h-screen">
        <aside
          className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-forest text-white transition-all duration-200 lg:sticky lg:top-0 lg:z-30 lg:h-screen lg:translate-x-0 ${
            collapsed ? 'w-20' : 'w-64'
          } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
          aria-label={`${portalLabel} sidebar navigation`}
        >
          <div
            className={`flex items-center gap-2.5 px-4 h-16 shrink-0 border-b border-white/10 ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            <BrandLogo className="h-9 w-9" />
            {!collapsed && (
              <div className="min-w-0">
                <p className="font-display font-semibold text-sm leading-tight truncate">NutriVedha</p>
                <p className="text-[10px] uppercase tracking-[0.14em] text-mint-light leading-tight">
                  {portalLabel}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="ml-auto lg:hidden p-1.5 rounded-md hover:bg-white/10 text-white/80 cursor-pointer"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4" aria-label="Workspace sections">
            {navSections.map((section) => (
              <div key={section.label}>
                {!collapsed && (
                  <p className="px-2.5 mb-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-mint-light/80">
                    {section.label}
                  </p>
                )}
                <ul className="space-y-0.5">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeId === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => scrollToSection(item.id)}
                          title={collapsed ? item.label : undefined}
                          className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-white/15 text-white shadow-inner'
                              : 'text-white/75 hover:bg-white/10 hover:text-white'
                          } ${collapsed ? 'justify-center' : ''}`}
                        >
                          {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <div className="shrink-0 border-t border-white/10 p-2.5 space-y-2">
            {!collapsed && (
              <div className="rounded-lg bg-white/5 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-mint-light/80 mb-1">
                  Demo workspace
                </p>
                <p className="text-[10px] text-white/60 leading-snug">
                  Mock data only. No live records, payments or logistics are connected.
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={toggleCollapsed}
              className={`hidden lg:flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-white/70 hover:bg-white/10 hover:text-white cursor-pointer ${
                collapsed ? 'justify-center' : ''
              }`}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!collapsed}
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
              {!collapsed && <span>Collapse sidebar</span>}
            </button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          <header className="sticky top-0 z-30 bg-forest text-white border-b border-forest-dark">
            <div className="h-16 px-3 sm:px-6 flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-2 rounded-md text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2 min-w-0">
                <BrandLogo className="h-8 w-8 lg:hidden" />
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-mint">
                    {portalLabel}
                  </p>
                  <p className="text-sm font-medium text-white leading-tight truncate">{workspaceTitle}</p>
                </div>
              </div>

              <div className="ml-auto flex items-center gap-2">
                <span className="hidden sm:inline-flex items-center rounded-sm bg-white/10 border border-white/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-mint-light">
                  Frontend demo
                </span>
                <a
                  href={APP_URLS.user}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-sm border border-white/25 px-2.5 py-1.5 text-[11px] font-medium text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                  title="Open the NutriVedha user application"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Main site</span>
                </a>
              </div>
            </div>
          </header>

          <main className="flex-1 px-4 sm:px-6 py-6">
            <div className="max-w-7xl mx-auto">{children}</div>
          </main>

          <footer className="border-t border-surface-border bg-white/60">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-1.5">
              <p className="text-[11px] text-ink-muted">
                NutriVedha {portalLabel} — {footerNote}
              </p>
              <p className="text-[11px] text-ink-muted">Mock data only — Not medical or operational advice</p>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
};
