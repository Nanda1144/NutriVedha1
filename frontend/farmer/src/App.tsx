import React from 'react';
import { LayoutDashboard, Sprout, FileText, FlaskConical, Wallet } from 'lucide-react';
import { WorkspaceShell, type WorkspaceNavSection } from '@shared';
import { FarmerWorkspace } from './pages/Workspace';

const NAV_SECTIONS: WorkspaceNavSection[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'harvest-lots', label: 'Harvest Lots', icon: Sprout },
    ],
  },
  {
    label: 'Quality & Settlement',
    items: [
      { id: 'lot-dossier', label: 'Lot Dossier', icon: FileText },
      { id: 'lab-purity', label: 'Lab & Purity', icon: FlaskConical },
      { id: 'payout', label: 'Cooperative Payout', icon: Wallet },
    ],
  },
];

const App: React.FC = () => (
  <WorkspaceShell
    portalLabel="Farmer Portal"
    workspaceTitle="Organic Cultivator Hub"
    navSections={NAV_SECTIONS}
    footerNote="Seasonal produce & supply workspace"
    storageKey="nutrivedha:farmer:sidebar"
  >
    <FarmerWorkspace />
  </WorkspaceShell>
);

export default App;
