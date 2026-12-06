import React from 'react';
import { LayoutDashboard, MapPin, Truck, KeyRound } from 'lucide-react';
import { DeliveryWorkspace, WorkspaceShell, type WorkspaceNavSection } from '@shared';

const NAV_SECTIONS: WorkspaceNavSection[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'route-manifest', label: 'Route Manifest', icon: MapPin },
    ],
  },
  {
    label: 'Active Delivery',
    items: [
      { id: 'active-stop', label: 'Active Stop', icon: Truck },
      { id: 'handshake', label: 'OTP Handshake', icon: KeyRound },
    ],
  },
];

const App: React.FC = () => (
  <WorkspaceShell
    portalLabel="Delivery Portal"
    workspaceTitle="Logistics & Cold-Chain Dispatch"
    navSections={NAV_SECTIONS}
    footerNote="Meal dispatch & route workspace"
    storageKey="nutrivedha:delivery:sidebar"
  >
    <DeliveryWorkspace />
  </WorkspaceShell>
);

export default App;
