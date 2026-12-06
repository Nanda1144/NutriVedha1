import React from 'react';
import { NavLink } from 'react-router-dom';

export interface ModuleTab {
  label: string;
  to: string;
}

interface ModuleTabsProps {
  tabs: ModuleTab[];
  end?: boolean;
}

export const ModuleTabs: React.FC<ModuleTabsProps> = ({ tabs }) => {
  return (
    <div className="border-b border-surface-border overflow-x-auto">
      <nav className="flex gap-1 min-w-max" aria-label="Module navigation">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end
            className={({ isActive }) =>
              `px-3.5 py-2.5 text-xs font-semibold rounded-t-md border-b-2 transition-colors whitespace-nowrap ${
                isActive
                  ? 'border-forest text-forest bg-surface-highlight'
                  : 'border-transparent text-ink-muted hover:text-forest hover:bg-surface-highlight/60'
              }`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
};
