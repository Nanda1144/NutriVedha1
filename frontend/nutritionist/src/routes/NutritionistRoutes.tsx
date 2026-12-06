import React from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { SearchX } from 'lucide-react';
import { BrandLogo, Button } from '@shared';
import { NutritionistLayout } from '../components/NutritionistLayout';
import { NutritionistOverview } from '../features/dashboard';
import { NutritionistRegistration } from '../features/registration';
import { VerificationStatus } from '../features/verification';
import { NutritionistProfilePage } from '../features/profile';
import { AssignedPatients, PatientDetail } from '../features/patients';
import { DietaryProfiles } from '../features/dietary-profiles';
import { DietPlans } from '../features/diet-plans';
import { AiPlanReview } from '../features/ai-plan-review';
import { FoodDatabase } from '../features/food-database';
import { Recipes } from '../features/recipes';
import { NutritionTracking } from '../features/nutrition-tracking';
import { PatientProgress } from '../features/patient-progress';
import { Consultations } from '../features/consultations';
import { Notifications } from '../features/notifications';
import { Settings } from '../features/settings';

const PublicShell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen bg-surface-base">
    <div className="border-b border-surface-border bg-white/70">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-2">
        <BrandLogo className="h-8 w-8" />
        <div>
          <p className="font-display font-semibold text-sm text-ink leading-tight">NutriVedha</p>
          <p className="text-[10px] uppercase tracking-[0.14em] text-teal leading-tight">Nutritionist registration</p>
        </div>
        <Link to="/dashboard" className="ml-auto text-[11px] font-semibold text-forest underline underline-offset-2">
          Back to dashboard
        </Link>
      </div>
    </div>
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8">{children}</div>
  </div>
);

const NotFound: React.FC = () => (
  <div className="min-h-[60vh] flex flex-col items-center justify-center text-center">
    <div className="w-14 h-14 rounded-xl bg-surface-highlight text-forest flex items-center justify-center mb-4">
      <SearchX className="w-7 h-7" />
    </div>
    <h1 className="text-2xl font-display font-semibold text-ink">Page not found</h1>
    <p className="text-sm text-ink-muted mt-1 max-w-md">
      This nutritionist workspace route does not exist in the frontend demonstration.
    </p>
    <Link to="/dashboard" className="mt-4">
      <Button size="sm">Back to dashboard</Button>
    </Link>
  </div>
);

export const NutritionistRoutes: React.FC = () => (
  <Routes>
    <Route
      path="/register"
      element={
        <PublicShell>
          <NutritionistRegistration />
        </PublicShell>
      }
    />

    <Route element={<NutritionistLayout />}>
      <Route index element={<Navigate to="/dashboard" replace />} />
      <Route path="/dashboard" element={<NutritionistOverview />} />
      <Route path="/profile" element={<NutritionistProfilePage />} />
      <Route path="/verification" element={<VerificationStatus />} />
      <Route path="/patients" element={<AssignedPatients />} />
      <Route path="/patients/:patientId" element={<PatientDetail />} />
      <Route path="/dietary-profiles" element={<DietaryProfiles />} />
      <Route path="/diet-plans" element={<DietPlans />} />
      <Route path="/ai-plan-review" element={<AiPlanReview />} />
      <Route path="/food-database" element={<FoodDatabase />} />
      <Route path="/recipes" element={<Recipes />} />
      <Route path="/nutrition-tracking" element={<NutritionTracking />} />
      <Route path="/patient-progress" element={<PatientProgress />} />
      <Route path="/consultations" element={<Consultations />} />
      <Route path="/notifications" element={<Notifications />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="*" element={<NotFound />} />
    </Route>
  </Routes>
);
