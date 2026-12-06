import React from 'react';
import { ProviderManagement } from '../components/governance/ProviderManagement';

export const NutritionistManagement: React.FC = () => (
  <ProviderManagement
    kind="NUTRITIONIST"
    title="Nutritionist Management"
    subtitle="Approve clinical nutritionists, audit their credentials, and govern Prakriti-based diet counselling access."
    entityLabel="Nutritionist"
    specialtyLabel="Specialisation"
  />
);
