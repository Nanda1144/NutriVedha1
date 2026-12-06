import React from 'react';
import { ProviderManagement } from '../components/governance/ProviderManagement';

export const SellerManagement: React.FC = () => (
  <ProviderManagement
    kind="SELLER"
    title="Seller Management"
    subtitle="Vet farm co-operatives and herbal brands, set commission tiers, and enforce organic certification."
    entityLabel="Seller"
    specialtyLabel="Business Type"
  />
);
