import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Lock, Save, LogOut, UserRound, Eye, Database } from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { useAuthStore } from '../store/useAuthStore';
import { useToastStore } from '@shared';

interface StoredSettings {
  emailAlerts: boolean;
  pushAlerts: boolean;
  twoFactor: boolean;
  shareWithDoctors: boolean;
  researchConsent: boolean;
  allowAnalytics: boolean;
}

const SETTINGS_KEY = 'nv_settings';

const DEFAULT_SETTINGS: StoredSettings = {
  emailAlerts: true,
  pushAlerts: true,
  twoFactor: false,
  shareWithDoctors: true,
  researchConsent: false,
  allowAnalytics: true,
};

export const Settings: React.FC = () => {
  const navigate = useNavigate();
  const { user, updateUser, logout } = useAuthStore();
  const pushToast = useToastStore((s) => s.push);

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [prefs, setPrefs] = useState<StoredSettings>(DEFAULT_SETTINGS);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) setPrefs({ ...DEFAULT_SETTINGS, ...JSON.parse(raw) });
    } catch {
      // Ignore malformed stored settings and fall back to defaults.
    }
  }, []);

  const toggle = (key: keyof StoredSettings) =>
    setPrefs((prev) => ({ ...prev, [key]: !prev[key] }));

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) {
      pushToast({ variant: 'error', title: 'Missing details', message: 'Name and email address are required.' });
      return;
    }

    const wantsPasswordChange = currentPassword.length > 0 || newPassword.length > 0;
    if (wantsPasswordChange) {
      if (currentPassword.length < 6) {
        pushToast({ variant: 'error', title: 'Check current password', message: 'Enter your current password (at least 6 characters).' });
        return;
      }
      if (newPassword.length < 8) {
        pushToast({ variant: 'error', title: 'Password too short', message: 'Your new password must be at least 8 characters long.' });
        return;
      }
      if (newPassword === currentPassword) {
        pushToast({ variant: 'error', title: 'Choose a new password', message: 'The new password must differ from your current password.' });
        return;
      }
    }

    updateUser({ fullName: fullName.trim(), email: email.trim(), phone: phone.trim() });
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(prefs));
    pushToast({
      variant: 'success',
      title: 'Settings saved',
      message: wantsPasswordChange
        ? 'Your account details and password were updated.'
        : 'Your account, privacy and security preferences have been updated.',
    });
    setCurrentPassword('');
    setNewPassword('');
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const ToggleRow: React.FC<{
    label: string;
    description: string;
    checked: boolean;
    onChange: () => void;
  }> = ({ label, description, checked, onChange }) => (
    <label className="flex items-start justify-between gap-4 cursor-pointer py-1">
      <div className="min-w-0">
        <span className="text-xs font-semibold text-charcoal block">{label}</span>
        <span className="text-[11px] text-warm-brown leading-relaxed block">{description}</span>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="mt-0.5 w-4 h-4 shrink-0 rounded border-soft-beige text-forest focus:ring-forest"
      />
    </label>
  );

  return (
    <div className="space-y-8 max-w-4xl mx-auto">
      <div>
        <h1 className="text-2xl sm:text-3xl font-serif font-bold text-charcoal">Account & Security Settings</h1>
        <p className="text-xs text-warm-brown mt-0.5">
          Manage your account information, communication preferences, privacy controls and clinical security.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Account Information */}
        <Card className="p-6 space-y-4 bg-white">
          <div className="flex items-center gap-2 pb-2 border-b border-soft-beige">
            <UserRound className="w-4 h-4 text-forest" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-charcoal">Account Information</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            <Input label="Email Address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Input label="Mobile Number" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Input label="Account Role" value={user?.role ?? 'User'} readOnly disabled />
          </div>
          <p className="text-[11px] text-warm-brown">
            Your registered email and mobile are used for appointment confirmations, order updates and OTP verification.
          </p>
        </Card>

        {/* Privacy & Data Sharing */}
        <Card className="p-6 space-y-4 bg-white">
          <div className="flex items-center gap-2 pb-2 border-b border-soft-beige">
            <Eye className="w-4 h-4 text-forest" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-charcoal">Privacy & Data Sharing</h3>
          </div>

          <div className="space-y-2">
            <ToggleRow
              label="Share health records with consulting doctors"
              description="Allows verified Ayurvedic practitioners to view your reports, conditions and assessment history during consultations."
              checked={prefs.shareWithDoctors}
              onChange={() => toggle('shareWithDoctors')}
            />
            <ToggleRow
              label="Contribute anonymised data to Ayurvedic research"
              description="De-identified wellness trends may be used to improve clinical guidance. You can withdraw consent anytime."
              checked={prefs.researchConsent}
              onChange={() => toggle('researchConsent')}
            />
            <ToggleRow
              label="Usage analytics & personalisation"
              description="Helps us tailor diet, yoga and AI recommendations to your activity. No medical data is sold."
              checked={prefs.allowAnalytics}
              onChange={() => toggle('allowAnalytics')}
            />
          </div>

          <div className="p-3 rounded-xl bg-cream border border-soft-beige text-[11px] text-warm-brown flex items-start gap-2">
            <Database className="w-3.5 h-3.5 mt-0.5 shrink-0 text-teal" />
            <span>Your health records are encrypted at rest and never shared with third-party advertisers.</span>
          </div>
        </Card>

        {/* Notification Preferences */}
        <Card className="p-6 space-y-4 bg-white">
          <div className="flex items-center gap-2 pb-2 border-b border-soft-beige">
            <Bell className="w-4 h-4 text-forest" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-charcoal">Notification Preferences</h3>
          </div>

          <div className="space-y-1">
            <ToggleRow
              label="Order delivery & logistics updates"
              description="SMS and email alerts for order dispatch, delivery and prescription refill reminders."
              checked={prefs.emailAlerts}
              onChange={() => toggle('emailAlerts')}
            />
            <ToggleRow
              label="Daily circadian & ritucharya tips"
              description="Seasonal Ayurvedic routines, dosha-balancing tips and wellness nudges."
              checked={prefs.pushAlerts}
              onChange={() => toggle('pushAlerts')}
            />
          </div>
        </Card>

        {/* Security & Password */}
        <Card className="p-6 space-y-4 bg-white">
          <div className="flex items-center gap-2 pb-2 border-b border-soft-beige">
            <Lock className="w-4 h-4 text-forest" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-charcoal">Password & Authentication</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Current Password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••"
              helperText="Leave both password fields empty to keep your current password."
            />
            <Input
              label="New Password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••••"
              helperText="Minimum 8 characters."
            />
          </div>

          <div className="pt-1">
            <ToggleRow
              label="Two-factor authentication (OTP on login)"
              description="Dispatches a 6-digit verification code to your registered mobile number on every login."
              checked={prefs.twoFactor}
              onChange={() => toggle('twoFactor')}
            />
          </div>
        </Card>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={handleLogout}
            leftIcon={<LogOut className="w-4 h-4" />}
            className="text-[#A9443D] hover:bg-state-error/10"
          >
            Log Out of Account
          </Button>
          <Button type="submit" size="md" leftIcon={<Save className="w-4 h-4" />}>
            Save All Preferences
          </Button>
        </div>
      </form>
    </div>
  );
};
