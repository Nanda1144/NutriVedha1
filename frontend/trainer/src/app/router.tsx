import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { FitnessLayout } from '../components/FitnessLayout';
import { useFitnessStore } from '../store/useFitnessStore';
import { DashboardOverview } from '../features/dashboard';
import { GymProfile } from '../features/gym-profile';
import { FitnessProfilePage } from '../features/profile';
import { Trainers } from '../features/trainers';
import { Members, MemberDetail } from '../features/members';
import { Memberships } from '../features/memberships';
import { WorkoutPlans } from '../features/workout-plans';
import { ExerciseLibrary } from '../features/exercise-library';
import { YogaSchedules } from '../features/yoga-schedules';
import { TrainingCalendar } from '../features/training-calendar';
import { Attendance } from '../features/attendance';
import { FitnessProgress } from '../features/fitness-progress';
import { TrainingHistory } from '../features/training-history';
import { VerificationStatusPage } from '../features/verification';
import { Notifications } from '../features/notifications';
import { Settings } from '../features/settings';
import { FitnessRegistration } from '../features/registration';

const OwnerOnly: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const role = useFitnessStore((state) => state.currentRole);
  if (role !== 'GYM_OWNER') return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
};

const NotFound: React.FC = () => (
  <div className="earth-card p-10 text-center max-w-lg mx-auto mt-10">
    <div className="w-12 h-12 rounded-lg bg-surface-highlight text-forest flex items-center justify-center mx-auto mb-4">
      <Compass className="w-6 h-6" />
    </div>
    <h1 className="text-lg font-display font-semibold text-ink">Page not found</h1>
    <p className="text-sm text-ink-muted mt-1">
      This fitness partner workspace does not have a page at that address.
    </p>
  </div>
);

export const FitnessRouter: React.FC = () => (
  <Routes>
    <Route element={<FitnessLayout />}>
      <Route index element={<Navigate to="/dashboard" replace />} />
      <Route path="/dashboard" element={<DashboardOverview />} />
      <Route path="/register" element={<FitnessRegistration />} />

      <Route path="/profile" element={<FitnessProfilePage />} />
      <Route path="/verification" element={<VerificationStatusPage />} />
      <Route path="/notifications" element={<Notifications />} />
      <Route path="/settings" element={<Settings />} />

      <Route path="/members" element={<Members />} />
      <Route path="/members/:memberId" element={<MemberDetail />} />

      <Route path="/workout-plans" element={<WorkoutPlans />} />
      <Route path="/exercise-library" element={<ExerciseLibrary />} />
      <Route path="/yoga-schedules" element={<YogaSchedules />} />
      <Route path="/training-calendar" element={<TrainingCalendar />} />
      <Route path="/attendance" element={<Attendance />} />
      <Route path="/fitness-progress" element={<FitnessProgress />} />
      <Route path="/training-history" element={<TrainingHistory />} />

      <Route
        path="/gym-profile"
        element={
          <OwnerOnly>
            <GymProfile />
          </OwnerOnly>
        }
      />
      <Route
        path="/trainers"
        element={
          <OwnerOnly>
            <Trainers />
          </OwnerOnly>
        }
      />
      <Route
        path="/memberships"
        element={
          <OwnerOnly>
            <Memberships />
          </OwnerOnly>
        }
      />

      <Route path="*" element={<NotFound />} />
    </Route>
  </Routes>
);
