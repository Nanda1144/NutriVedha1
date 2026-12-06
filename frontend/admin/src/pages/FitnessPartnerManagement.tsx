import React from 'react';
import { ProviderManagement } from '../components/governance/ProviderManagement';

export const FitnessPartnerManagement: React.FC = () => (
  <ProviderManagement
    kind="FITNESS_PARTNER"
    title="Fitness Partner Management"
    subtitle="Onboard yoga acharyas and fitness coaches, verify certifications, and oversee session quality."
    entityLabel="Fitness Partner"
    specialtyLabel="Training Focus"
  />
);
