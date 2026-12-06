import React, { Suspense, lazy } from 'react';
import { Routes, Route } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';
import { UserLayout } from '../layouts/UserLayout';
import { PrivateRoute } from './PrivateRoute';
import { LoadingSpinner } from '@shared';

// Public Pages
const Home = lazy(() => import('../pages/Home').then(m => ({ default: m.Home })));
const About = lazy(() => import('../pages/About').then(m => ({ default: m.About })));
const Services = lazy(() => import('../pages/Services').then(m => ({ default: m.Services })));
const Developers = lazy(() => import('../pages/Developers').then(m => ({ default: m.Developers })));
const Contact = lazy(() => import('../pages/Contact').then(m => ({ default: m.Contact })));
const Login = lazy(() => import('../pages/Login').then(m => ({ default: m.Login })));
const Signup = lazy(() => import('../pages/Signup').then(m => ({ default: m.Signup })));
const ForgotPassword = lazy(() => import('../pages/ForgotPassword').then(m => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import('../pages/ResetPassword').then(m => ({ default: m.ResetPassword })));
const ProfileSetup = lazy(() => import('../pages/ProfileSetup').then(m => ({ default: m.ProfileSetup })));
const HealthProfileSetup = lazy(() => import('../pages/HealthProfileSetup').then(m => ({ default: m.HealthProfileSetup })));

// Protected User Pages
const Dashboard = lazy(() => import('../pages/Dashboard').then(m => ({ default: m.Dashboard })));
const Profile = lazy(() => import('../pages/Profile').then(m => ({ default: m.Profile })));

// My Health
const MyHealth = lazy(() => import('../pages/MyHealth').then(m => ({ default: m.MyHealth })));
const HealthReports = lazy(() => import('../pages/HealthReports').then(m => ({ default: m.HealthReports })));
const HealthHistory = lazy(() => import('../pages/HealthHistory').then(m => ({ default: m.HealthHistory })));

// AI Healthcare
const AiHealthcare = lazy(() => import('../pages/AiHealthcare').then(m => ({ default: m.AiHealthcare })));
const HealthScan = lazy(() => import('../pages/HealthScan').then(m => ({ default: m.HealthScan })));
const SymptomAssessment = lazy(() => import('../pages/SymptomAssessment').then(m => ({ default: m.SymptomAssessment })));
const AiAssistant = lazy(() => import('../pages/AiAssistant').then(m => ({ default: m.AiAssistant })));
const SignLanguageAi = lazy(() => import('../pages/SignLanguageAi').then(m => ({ default: m.SignLanguageAi })));

// Nutrition
const NutritionHub = lazy(() => import('../pages/NutritionHub').then(m => ({ default: m.NutritionHub })));
const DietPlanner = lazy(() => import('../pages/DietPlanner').then(m => ({ default: m.DietPlanner })));
const RecipeGenerator = lazy(() => import('../pages/RecipeGenerator').then(m => ({ default: m.RecipeGenerator })));
const FoodIntelligence = lazy(() => import('../pages/FoodIntelligence').then(m => ({ default: m.FoodIntelligence })));
const NutritionTracker = lazy(() => import('../pages/NutritionTracker').then(m => ({ default: m.NutritionTracker })));

// Fitness
const FitnessYoga = lazy(() => import('../pages/FitnessYoga').then(m => ({ default: m.FitnessYoga })));

// Clinical
const Doctors = lazy(() => import('../pages/Doctors').then(m => ({ default: m.Doctors })));
const DoctorProfile = lazy(() => import('../pages/DoctorProfile').then(m => ({ default: m.DoctorProfile })));
const Appointments = lazy(() => import('../pages/Appointments').then(m => ({ default: m.Appointments })));
const Telemedicine = lazy(() => import('../pages/Telemedicine').then(m => ({ default: m.Telemedicine })));

// Marketplace
const Marketplace = lazy(() => import('../pages/Marketplace').then(m => ({ default: m.Marketplace })));
const Cart = lazy(() => import('../pages/Cart').then(m => ({ default: m.Cart })));
const Checkout = lazy(() => import('../pages/Checkout').then(m => ({ default: m.Checkout })));
const Orders = lazy(() => import('../pages/Orders').then(m => ({ default: m.Orders })));
const DeliveryTracking = lazy(() => import('../pages/DeliveryTracking').then(m => ({ default: m.DeliveryTracking })));
const SavedItems = lazy(() => import('../pages/SavedItems').then(m => ({ default: m.SavedItems })));
const Notifications = lazy(() => import('../pages/Notifications').then(m => ({ default: m.Notifications })));
const GlobalSearch = lazy(() => import('../pages/GlobalSearch').then(m => ({ default: m.GlobalSearch })));
const Settings = lazy(() => import('../pages/Settings').then(m => ({ default: m.Settings })));

// Dedicated Platform Role Workspaces (preserved, not part of the primary user nav)
const DoctorWorkspace = lazy(() => import('../pages/portals/DoctorWorkspace').then(m => ({ default: m.DoctorWorkspace })));
const TrainerWorkspace = lazy(() => import('../pages/portals/TrainerWorkspace').then(m => ({ default: m.TrainerWorkspace })));
const FarmerWorkspace = lazy(() => import('../pages/portals/FarmerWorkspace').then(m => ({ default: m.FarmerWorkspace })));
const DeliveryWorkspace = lazy(() => import('@shared').then(m => ({ default: m.DeliveryWorkspace })));

const NotFound = lazy(() => import('../pages/NotFound').then(m => ({ default: m.NotFound })));

const RouteLoading: React.FC = () => (
  <div className="min-h-[50vh] flex items-center justify-center">
    <LoadingSpinner message="Loading your wellness space..." />
  </div>
);

export const AppRoutes: React.FC = () => {
  return (
    <Suspense fallback={<RouteLoading />}>
      <Routes>
        {/* Public Website Layout */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/about" element={<About />} />
          <Route path="/services" element={<Services />} />
          <Route path="/developers" element={<Developers />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/profile-setup" element={<ProfileSetup />} />
          <Route path="/health-profile-setup" element={<HealthProfileSetup />} />
        </Route>

        {/* Protected Authenticated User Dashboard Layout */}
        <Route
          element={
            <PrivateRoute>
              <UserLayout />
            </PrivateRoute>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />

          {/* My Health */}
          <Route path="/health" element={<MyHealth />} />
          <Route path="/health/reports" element={<HealthReports />} />
          <Route path="/health/history" element={<HealthHistory />} />
          <Route path="/profile" element={<Profile />} />

          {/* AI Healthcare */}
          <Route path="/ai-health" element={<AiHealthcare />} />
          <Route path="/ai-health/symptoms" element={<SymptomAssessment />} />
          <Route path="/ai-health/screening" element={<HealthScan />} />
          <Route path="/ai-health/assistant" element={<AiAssistant />} />

          {/* Nutrition */}
          <Route path="/nutrition" element={<NutritionHub />} />
          <Route path="/nutrition/planner" element={<DietPlanner />} />
          <Route path="/nutrition/recipes" element={<RecipeGenerator />} />
          <Route path="/nutrition/food-analysis" element={<FoodIntelligence />} />
          <Route path="/nutrition/tracker" element={<NutritionTracker />} />

          {/* Fitness & Yoga */}
          <Route path="/fitness" element={<FitnessYoga />} />

          {/* Clinical */}
          <Route path="/doctors" element={<Doctors />} />
          <Route path="/doctors/:id" element={<DoctorProfile />} />
          <Route path="/appointments" element={<Appointments />} />
          <Route path="/telemedicine" element={<Telemedicine />} />

          {/* Marketplace & Orders */}
          <Route path="/marketplace" element={<Marketplace />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/orders/:id/track" element={<DeliveryTracking />} />
          <Route path="/saved" element={<SavedItems />} />

          {/* Account */}
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/search" element={<GlobalSearch />} />
          <Route path="/settings" element={<Settings />} />

          {/* Backwards-compatible feature deep links */}
          <Route path="/scan" element={<HealthScan />} />
          <Route path="/reports" element={<HealthReports />} />
          <Route path="/diet" element={<DietPlanner />} />
          <Route path="/recipes" element={<RecipeGenerator />} />
          <Route path="/food-intel" element={<FoodIntelligence />} />
          <Route path="/ai-assistant" element={<AiAssistant />} />
          <Route path="/sign-ai" element={<SignLanguageAi />} />

          {/* Role Portal Routes (preserved) */}
          <Route path="/portal/doctor" element={<DoctorWorkspace />} />
          <Route path="/portal/trainer" element={<TrainerWorkspace />} />
          <Route path="/portal/farmer" element={<FarmerWorkspace />} />
          <Route path="/portal/delivery" element={<DeliveryWorkspace />} />
        </Route>

        {/* Global Fallbacks */}
        <Route path="/404" element={<NotFound />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
};
