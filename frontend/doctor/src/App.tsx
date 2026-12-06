import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { DoctorRoutes, DoctorRegistrationPublic } from './features/doctor';
import { DoctorLogin } from './pages/DoctorLogin';
import { useAuthStore } from './store/useAuthStore';

const RequireDoctorAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const location = useLocation();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
};

const LoginRoute: React.FC = () => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  if (isAuthenticated) {
    return <Navigate to="/doctor" replace />;
  }
  return <DoctorLogin />;
};

const App: React.FC = () => (
  <BrowserRouter>
    <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route path="/register" element={<DoctorRegistrationPublic />} />
      <Route
        path="/doctor/*"
        element={
          <RequireDoctorAuth>
            <DoctorRoutes />
          </RequireDoctorAuth>
        }
      />
      <Route path="/" element={<Navigate to="/doctor" replace />} />
      <Route path="*" element={<Navigate to="/doctor" replace />} />
    </Routes>
  </BrowserRouter>
);

export default App;
