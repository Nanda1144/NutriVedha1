import React from 'react';
import { ProviderManagement } from '../components/governance/ProviderManagement';

export const DoctorManagement: React.FC = () => (
  <ProviderManagement
    kind="DOCTOR"
    title="Doctor Management"
    subtitle="Verify Ayurvedic vaidyas, review medical registrations, and control who may consult patients on the platform."
    entityLabel="Doctor"
    specialtyLabel="Specialty"
  />
);
