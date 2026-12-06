import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, LogOut, RotateCcw, Save, Settings as SettingsIcon, ShieldCheck, Target, UserRound } from 'lucide-react';
import { Button, Input, useToastStore } from '@shared';
import {
  getCurrentPartner,
  useFitnessStore,
} from '../../../store/useFitnessStore';
import type { NotificationPreferences } from '../../../types';
import { PageHeader, SectionHeading, Toggle } from '../../../components/FitnessUI';
import { RoleSwitcherLight } from '../../../components/RoleSwitcher';
import { ConfirmDialog } from '../../../components/ConfirmDialog';

const TRAINING_FOCUS = [
  'Strength & conditioning',
  'Weight loss',
  'Yoga & mobility',
  'Rehabilitation',
  'Endurance',
  'Functional fitness',
];

interface AccountForm {
  fullName: string;
  email: string;
  mobile: string;
  designation: string;
  bio: string;
}

interface PasswordForm {
  current: string;
  next: string;
  confirm: string;
}

const preferenceLabels: Record<keyof NotificationPreferences, { label: string; description: string }> = {
  newAssignments: { label: 'New member assignments', description: 'Notify when a member is assigned to you.' },
  sessions: { label: 'Session reminders', description: 'Remind about upcoming training sessions.' },
  membershipRenewals: { label: 'Membership renewals', description: 'Alerts for memberships nearing expiry.' },
  progressUpdates: { label: 'Progress updates', description: 'Updates when member assessments are recorded.' },
  announcements: { label: 'Studio announcements', description: 'General gym and team announcements.' },
};

export const Settings: React.FC = () => {
  const navigate = useNavigate();
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const currentRole = state.currentRole;
  const profile = getCurrentPartner(state);
  const updatePartner = state.updatePartner;
  const updateNotificationPreferences = state.updateNotificationPreferences;
  const resetDemoData = state.resetDemoData;

  const [form, setForm] = useState<AccountForm>({
    fullName: profile.fullName,
    email: profile.email,
    mobile: profile.mobile,
    designation: profile.designation,
    bio: profile.bio,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);

  const [trainingPrefs, setTrainingPrefs] = useState<string[]>(profile.trainingPreferences ?? []);
  const [availability, setAvailability] = useState(profile.availability ?? '');
  const [privacy, setPrivacy] = useState(
    profile.privacy ?? { publicProfile: true, showProgress: true, allowDirectContact: true }
  );
  const [password, setPassword] = useState<PasswordForm>({ current: '', next: '', confirm: '' });
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setForm({
      fullName: profile.fullName,
      email: profile.email,
      mobile: profile.mobile,
      designation: profile.designation,
      bio: profile.bio,
    });
    setErrors({});
    setTrainingPrefs(profile.trainingPreferences ?? []);
    setAvailability(profile.availability ?? '');
    setPrivacy(profile.privacy ?? { publicProfile: true, showProgress: true, allowDirectContact: true });
    setPassword({ current: '', next: '', confirm: '' });
    setPasswordErrors({});
  }, [currentRole, profile.fullName, profile.email, profile.mobile, profile.designation, profile.bio, profile.trainingPreferences, profile.availability, profile.privacy]);

  const setField = (key: keyof AccountForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const saveAccount = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!form.fullName.trim()) next.fullName = 'Full name is required.';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) next.email = 'Enter a valid email address.';
    if (form.mobile.replace(/\D/g, '').length < 10) next.mobile = 'Enter a valid mobile number.';
    if (!form.designation.trim()) next.designation = 'Designation is required.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Profile not saved', message: 'Please review the highlighted fields.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      updatePartner(currentRole, {
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        mobile: form.mobile.trim(),
        designation: form.designation.trim(),
        bio: form.bio.trim(),
      });
      setSaving(false);
      pushToast({ variant: 'success', title: 'Profile updated', message: 'Your account details were saved.' });
    }, 400);
  };

  const togglePreference = (key: keyof NotificationPreferences) => {
    updateNotificationPreferences(currentRole, { [key]: !profile.notificationPreferences[key] });
  };

  const toggleTrainingPref = (value: string) => {
    setTrainingPrefs((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    );
  };

  const saveTraining = () => {
    updatePartner(currentRole, { trainingPreferences: trainingPrefs, availability: availability.trim() });
    pushToast({ variant: 'success', title: 'Training preferences saved', message: 'Your coaching focus and availability were updated.' });
  };

  const savePrivacy = () => {
    updatePartner(currentRole, { privacy });
    pushToast({ variant: 'success', title: 'Privacy settings saved', message: 'Your visibility preferences were updated.' });
  };

  const savePassword = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!password.current.trim()) next.current = 'Enter your current password.';
    if (password.next.length < 8) next.next = 'New password must be at least 8 characters.';
    if (password.next && password.next === password.current) next.next = 'Choose a password different from the current one.';
    if (password.confirm !== password.next) next.confirm = 'Passwords do not match.';
    if (Object.keys(next).length) {
      setPasswordErrors(next);
      pushToast({ variant: 'error', title: 'Password not updated', message: 'Please review the highlighted fields.' });
      return;
    }
    pushToast({
      variant: 'success',
      title: 'Password form validated',
      message: 'This demo has no authentication backend, so no password is stored or changed.',
    });
    setPassword({ current: '', next: '', confirm: '' });
    setPasswordErrors({});
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Update your partner account, notification preferences and demo workspace controls."
        icon={<SettingsIcon className="w-5 h-5" />}
      />

      <div className="earth-card p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div>
            <p className="text-sm font-semibold text-ink">Active role</p>
            <p className="text-[11px] text-ink-muted">Switch between owner and trainer workspaces. Data stays in local state.</p>
          </div>
          <div className="sm:ml-auto">
            <RoleSwitcherLight />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="earth-card p-5 xl:col-span-2">
          <SectionHeading title="Account details" subtitle={`Signed in as ${profile.fullName}`} action={<UserRound className="w-4 h-4 text-teal" />} />
          <form onSubmit={saveAccount} className="space-y-4 mt-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Full name" value={form.fullName} onChange={(event) => setField('fullName', event.target.value)} error={errors.fullName} />
              <Input label="Designation" value={form.designation} onChange={(event) => setField('designation', event.target.value)} error={errors.designation} />
              <Input label="Email" type="email" value={form.email} onChange={(event) => setField('email', event.target.value)} error={errors.email} />
              <Input label="Mobile" value={form.mobile} onChange={(event) => setField('mobile', event.target.value)} error={errors.mobile} />
            </div>
            <div>
              <label htmlFor="account-bio" className="block text-xs font-semibold text-ink uppercase tracking-wider">Bio</label>
              <textarea
                id="account-bio"
                rows={3}
                value={form.bio}
                onChange={(event) => setField('bio', event.target.value)}
                className="mt-1.5 w-full rounded-md border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" leftIcon={<Save className="w-4 h-4" />} isLoading={saving}>Save changes</Button>
            </div>
          </form>
        </div>

        <div className="space-y-4">
          <div className="earth-card p-5">
            <SectionHeading title="Verification" subtitle="Account review status" action={<ShieldCheck className="w-4 h-4 text-teal" />} />
            <div className="mt-3 rounded-md bg-surface-base p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted">Current status</p>
              <p className="text-sm font-semibold text-ink mt-0.5">{profile.verificationStatus.replace(/_/g, ' ')}</p>
              {profile.verificationRemarks && <p className="text-[11px] text-ink-muted mt-1">{profile.verificationRemarks}</p>}
            </div>
            <p className="text-[11px] text-ink-muted mt-3">Open the verification page from the sidebar to manage documents.</p>
          </div>

          <div className="earth-card p-5">
            <SectionHeading title="Workspace controls" subtitle="Demo data only" />
            <div className="space-y-2 mt-3">
              <Button size="sm" variant="outline" className="w-full justify-start" leftIcon={<RotateCcw className="w-4 h-4" />} onClick={() => setResetOpen(true)}>
                Reset demo data
              </Button>
              <Button size="sm" variant="outline" className="w-full justify-start" leftIcon={<LogOut className="w-4 h-4" />} onClick={() => setLogoutOpen(true)}>
                Sign out (demo)
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="earth-card p-5">
        <SectionHeading title="Notification preferences" subtitle="Choose which updates appear in your inbox" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
          {(Object.keys(preferenceLabels) as Array<keyof NotificationPreferences>).map((key) => (
            <div key={key} className="rounded-md border border-surface-border bg-white p-3 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-ink">{preferenceLabels[key].label}</p>
                <p className="text-[11px] text-ink-muted mt-0.5">{preferenceLabels[key].description}</p>
              </div>
              <Toggle checked={profile.notificationPreferences[key]} onChange={() => togglePreference(key)} label={preferenceLabels[key].label} />
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="earth-card p-5">
          <SectionHeading title="Training preferences" subtitle="Focus areas and availability shown to the studio" action={<Target className="w-4 h-4 text-teal" />} />
          <div className="flex flex-wrap gap-1.5 mt-3">
            {TRAINING_FOCUS.map((value) => {
              const active = trainingPrefs.includes(value);
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => toggleTrainingPref(value)}
                  aria-pressed={active}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer border ${
                    active
                      ? 'bg-forest text-white border-forest'
                      : 'bg-white text-ink-muted border-surface-border hover:text-forest'
                  }`}
                >
                  {value}
                </button>
              );
            })}
          </div>
          <div className="mt-3">
            <Input
              label="Availability"
              value={availability}
              onChange={(event) => setAvailability(event.target.value)}
              helperText="Days and time window, e.g. Mon-Sat, 6 AM - 2 PM."
            />
          </div>
          <div className="flex justify-end mt-3">
            <Button size="sm" leftIcon={<Save className="w-4 h-4" />} onClick={saveTraining}>Save preferences</Button>
          </div>
        </div>

        <div className="earth-card p-5">
          <SectionHeading title="Privacy settings" subtitle="Control what other members can see" action={<ShieldCheck className="w-4 h-4 text-teal" />} />
          <div className="space-y-3 mt-3">
            {([
              ['publicProfile', 'Public partner profile', 'Allow members to view your professional profile.'],
              ['showProgress', 'Share progress highlights', 'Show member progress highlights to the studio team.'],
              ['allowDirectContact', 'Allow direct contact', 'Let members contact you through the platform.'],
            ] as const).map(([key, label, description]) => (
              <div key={key} className="rounded-md border border-surface-border bg-white p-3 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-ink">{label}</p>
                  <p className="text-[11px] text-ink-muted mt-0.5">{description}</p>
                </div>
                <Toggle
                  checked={privacy[key]}
                  onChange={() => setPrivacy((prev) => ({ ...prev, [key]: !prev[key] }))}
                  label={label}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end mt-3">
            <Button size="sm" leftIcon={<Save className="w-4 h-4" />} onClick={savePrivacy}>Save privacy</Button>
          </div>
        </div>
      </div>

      <div className="earth-card p-5">
        <SectionHeading title="Password settings" subtitle="Frontend demonstration - no password is stored" action={<Lock className="w-4 h-4 text-teal" />} />
        <form onSubmit={savePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4" noValidate>
          <Input
            label="Current password"
            type="password"
            value={password.current}
            onChange={(event) => {
              setPassword((prev) => ({ ...prev, current: event.target.value }));
              setPasswordErrors((prev) => ({ ...prev, current: '' }));
            }}
            error={passwordErrors.current}
          />
          <Input
            label="New password"
            type="password"
            value={password.next}
            onChange={(event) => {
              setPassword((prev) => ({ ...prev, next: event.target.value }));
              setPasswordErrors((prev) => ({ ...prev, next: '' }));
            }}
            error={passwordErrors.next}
            helperText="Minimum 8 characters."
          />
          <Input
            label="Confirm new password"
            type="password"
            value={password.confirm}
            onChange={(event) => {
              setPassword((prev) => ({ ...prev, confirm: event.target.value }));
              setPasswordErrors((prev) => ({ ...prev, confirm: '' }));
            }}
            error={passwordErrors.confirm}
          />
          <div className="sm:col-span-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-[11px] text-ink-muted">Validated locally only. No password is transmitted or saved.</p>
            <Button type="submit" size="sm" leftIcon={<Lock className="w-4 h-4" />}>Update password</Button>
          </div>
        </form>
      </div>

      <ConfirmDialog
        isOpen={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => {
          resetDemoData();
          setResetOpen(false);
          pushToast({ variant: 'success', title: 'Demo data reset', message: 'All fitness partner records were restored to defaults.' });
        }}
        title="Reset demo data?"
        description="All local changes to members, plans, sessions and memberships will be replaced with the seeded demonstration data."
        confirmLabel="Reset data"
      />

      <ConfirmDialog
        isOpen={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        onConfirm={() => {
          setLogoutOpen(false);
          pushToast({ variant: 'info', title: 'Signed out (demo)', message: 'Authentication is simulated. Returning to registration.' });
          navigate('/register');
        }}
        title="Sign out?"
        description="This is a frontend demonstration. Signing out returns you to the partner registration screen."
        confirmLabel="Sign out"
      />
    </div>
  );
};
