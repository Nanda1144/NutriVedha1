import React from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { DoctorLayout } from '../layouts/DoctorLayout';
import { DoctorOverview } from '../dashboard';
import { DoctorProfilePage } from '../profile';
import { VerificationStatus } from '../verification';
import { DoctorRegistration } from '../registration';
import { Availability } from '../availability';
import { AppointmentRequests } from '../appointment-requests';
import { MyAppointments } from '../appointments';
import { Patients } from '../patients';
import { PatientReports } from '../health-reports';
import { OnlineConsultations } from '../consultations';
import { Prescriptions } from '../prescriptions';
import { ConsultationHistory } from '../consultation-history';
import { Notifications } from '../notifications';
import { Settings } from '../settings';
import { BrandLogo, ToastContainer } from '@shared';

export const DoctorRoutes: React.FC = () => (
  <Routes>
    <Route element={<DoctorLayout />}>
      <Route index element={<DoctorOverview />} />
      <Route path="profile" element={<DoctorProfilePage />} />
      <Route path="verification" element={<VerificationStatus />} />
      <Route path="registration" element={<DoctorRegistration />} />
      <Route path="availability" element={<Availability />} />
      <Route path="appointment-requests" element={<AppointmentRequests />} />
      <Route path="appointments" element={<MyAppointments />} />
      <Route path="patients" element={<Patients />} />
      <Route path="patient-reports" element={<PatientReports />} />
      <Route path="consultations" element={<OnlineConsultations />} />
      <Route path="prescriptions" element={<Prescriptions />} />
      <Route path="consultation-history" element={<ConsultationHistory />} />
      <Route path="notifications" element={<Notifications />} />
      <Route path="settings" element={<Settings />} />
      <Route path="*" element={<Navigate to="/doctor" replace />} />
    </Route>
  </Routes>
);

export const DoctorRegistrationPublic: React.FC = () => (
  <div className="min-h-screen bg-surface-base">
    <header className="bg-forest text-white">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2.5">
          <BrandLogo className="h-9 w-9" />
          <span>
            <span className="block text-base font-display font-semibold tracking-tight">NutriVedha</span>
            <span className="block text-[9px] uppercase tracking-wider text-mint font-medium">Doctor onboarding</span>
          </span>
        </Link>
        <Link to="/login" className="text-xs font-medium text-mint hover:text-white transition-colors">
          Already registered? Sign in
        </Link>
      </div>
    </header>
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8">
      <DoctorRegistration />
    </div>
    <ToastContainer />
  </div>
);
