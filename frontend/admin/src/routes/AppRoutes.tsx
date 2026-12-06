import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AdminLayout } from '../layouts/AdminLayout';
import { AdminPrivateRoute } from './AdminPrivateRoute';
import { LoadingSpinner } from '../components/common/LoadingSpinner';

// Pages
const Login = lazy(() => import('../pages/Login').then((m) => ({ default: m.Login })));
const Dashboard = lazy(() => import('../pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const UserManagement = lazy(() => import('../pages/UserManagement').then((m) => ({ default: m.UserManagement })));
const AdministratorManagement = lazy(() => import('../pages/AdministratorManagement').then((m) => ({ default: m.AdministratorManagement })));
const RolesPermissions = lazy(() => import('../pages/RolesPermissions').then((m) => ({ default: m.RolesPermissions })));
const ContentManagement = lazy(() => import('../pages/ContentManagement').then((m) => ({ default: m.ContentManagement })));
const ProductManagement = lazy(() => import('../pages/ProductManagement').then((m) => ({ default: m.ProductManagement })));
const CategoryManagement = lazy(() => import('../pages/CategoryManagement').then((m) => ({ default: m.CategoryManagement })));
const AppointmentManagement = lazy(() => import('../pages/AppointmentManagement').then((m) => ({ default: m.AppointmentManagement })));
const OrderManagement = lazy(() => import('../pages/OrderManagement').then((m) => ({ default: m.OrderManagement })));
const NotificationManagement = lazy(() => import('../pages/NotificationManagement').then((m) => ({ default: m.NotificationManagement })));
const AnalyticsReports = lazy(() => import('../pages/AnalyticsReports').then((m) => ({ default: m.AnalyticsReports })));
const AuditLogs = lazy(() => import('../pages/AuditLogs').then((m) => ({ default: m.AuditLogs })));
const SystemMonitoring = lazy(() => import('../pages/SystemMonitoring').then((m) => ({ default: m.SystemMonitoring })));
const SystemSettings = lazy(() => import('../pages/SystemSettings').then((m) => ({ default: m.SystemSettings })));
const AppearanceSettings = lazy(() => import('../pages/AppearanceSettings').then((m) => ({ default: m.AppearanceSettings })));
const AdminProfile = lazy(() => import('../pages/AdminProfile').then((m) => ({ default: m.AdminProfile })));
const DoctorManagement = lazy(() => import('../pages/DoctorManagement').then((m) => ({ default: m.DoctorManagement })));
const NutritionistManagement = lazy(() => import('../pages/NutritionistManagement').then((m) => ({ default: m.NutritionistManagement })));
const FitnessPartnerManagement = lazy(() => import('../pages/FitnessPartnerManagement').then((m) => ({ default: m.FitnessPartnerManagement })));
const SellerManagement = lazy(() => import('../pages/SellerManagement').then((m) => ({ default: m.SellerManagement })));
const DeliveryPartnerManagement = lazy(() => import('../pages/DeliveryPartnerManagement').then((m) => ({ default: m.DeliveryPartnerManagement })));
const NotFound = lazy(() => import('../pages/NotFound').then((m) => ({ default: m.NotFound })));

const RouteLoading: React.FC = () => (
  <div className="min-h-[50vh] flex items-center justify-center">
    <LoadingSpinner size="lg" text="Loading enterprise governance console..." />
  </div>
);

export const AppRoutes: React.FC = () => {
  return (
    <Suspense fallback={<RouteLoading />}>
      <Routes>
        {/* Unauthenticated Login Route */}
        <Route path="/login" element={<Login />} />

        {/* Protected Admin Console Routes */}
        <Route
          element={
            <AdminPrivateRoute>
              <AdminLayout />
            </AdminPrivateRoute>
          }
        >
          {/* Main Control Center */}
          <Route path="/" element={<Navigate to="/admin-control" replace />} />
          <Route path="/admin-control" element={<Dashboard />} />

          {/* User Administration */}
          <Route path="/admin/users" element={<UserManagement />} />
          <Route path="/admin/administrators" element={<AdministratorManagement />} />
          <Route path="/admin/roles" element={<RolesPermissions />} />

          {/* Provider Onboarding & Governance */}
          <Route path="/admin/doctors" element={<DoctorManagement />} />
          <Route path="/admin/nutritionists" element={<NutritionistManagement />} />
          <Route path="/admin/fitness-partners" element={<FitnessPartnerManagement />} />
          <Route path="/admin/sellers" element={<SellerManagement />} />
          <Route path="/admin/delivery-partners" element={<DeliveryPartnerManagement />} />

          {/* Commerce Management */}
          <Route path="/admin/marketplace" element={<ProductManagement />} />
          <Route path="/admin/categories" element={<CategoryManagement />} />
          <Route path="/admin/appointments" element={<AppointmentManagement />} />
          <Route path="/admin/orders" element={<OrderManagement />} />

          {/* Platform Management */}
          <Route path="/admin/content" element={<ContentManagement />} />
          <Route path="/admin/notifications" element={<NotificationManagement />} />

          {/* Insights & Compliance */}
          <Route path="/admin/analytics" element={<AnalyticsReports />} />
          <Route path="/admin/audit-logs" element={<AuditLogs />} />

          {/* Infrastructure & Governance */}
          <Route path="/admin/monitoring" element={<SystemMonitoring />} />
          <Route path="/admin/settings" element={<SystemSettings />} />
          <Route path="/admin/appearance" element={<AppearanceSettings />} />

          {/* Admin Profile */}
          <Route path="/admin/profile" element={<AdminProfile />} />
        </Route>

        {/* Global Fallback */}
        <Route path="/404" element={<NotFound />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
};
