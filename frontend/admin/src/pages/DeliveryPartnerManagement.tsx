import React from 'react';
import { ProviderManagement } from '../components/governance/ProviderManagement';

export const DeliveryPartnerManagement: React.FC = () => (
  <ProviderManagement
    kind="DELIVERY_PARTNER"
    title="Delivery Partner Management"
    subtitle="Approve last-mile riders and cold-chain fleets, review service zones, and manage dispatch compliance."
    entityLabel="Delivery Partner"
    specialtyLabel="Vehicle / Zones"
  />
);
