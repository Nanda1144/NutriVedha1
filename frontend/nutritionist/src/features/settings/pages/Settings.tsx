import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, ChevronRight, Lock, Palette, RotateCcw, Settings as SettingsIcon, ShieldCheck, UserRound } from 'lucide-react';
import { Badge, Button, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type { Nutritionist } from '../../../types';
import { Avatar, DemoNotice, Field, PageHeader, SectionHeading, VerificationBadge } from '../../../components/NutritionistUI';

const preferenceRows: Array<{ key: keyof Nutritionist['notificationPreferences']; label: string; description: string }> = [
  { key: 'newAssignments', label: 'New patient assignments', description: 'When a patient is newly assigned to your care list.' },
  { key: 'consultations', label: 'Consultation reminders', description: 'Upcoming sessions and follow-up reminders.' },
  { key: 'planReviews', label: 'AI plan review requests', description: 'When a generated plan needs nutritionist approval.' },
  { key: 'progressUpdates', label: 'Patient progress updates', description: 'Weekly adherence and goal completion summaries.' },
  { key: 'announcements', label: 'Platform announcements', description: 'Food database and workspace updates.' },
];

const Toggle: React.FC<{ checked: boolean; onChange: () => void; label: string }> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onChange}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
      checked ? 'bg-forest' : 'bg-surface-border'
    }`}
  >
    <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
  </button>
);

export const Settings: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const nutritionist = useNutritionistStore((state) => state.nutritionist);
  const updateNotificationPreferences = useNutritionistStore((state) => state.updateNotificationPreferences);
  const resetDemoData = useNutritionistStore((state) => state.resetDemoData);
  const [resetOpen, setResetOpen] = useState(false);

  const togglePreference = (key: keyof Nutritionist['notificationPreferences']) => {
    const next = !nutritionist.notificationPreferences[key];
    updateNotificationPreferences({ [key]: next });
    pushToast({
      variant: 'success',
      title: 'Preferences updated',
      message: `${preferenceRows.find((row) => row.key === key)?.label ?? 'Notification'} ${next ? 'enabled' : 'disabled'}.`,
    });
  };

  const confirmReset = () => {
    resetDemoData();
    setResetOpen(false);
    pushToast({ variant: 'success', title: 'Demo data reset', message: 'Local mock data was restored to its original state.' });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Manage notification preferences, verification details and the local demonstration workspace."
        icon={<SettingsIcon className="w-5 h-5" />}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 space-y-4">
          <section className="earth-card p-5">
            <SectionHeading
              title="Profile summary"
              subtitle="Your public nutritionist account details"
              action={<Link to="/profile" className="text-[11px] font-semibold text-forest underline underline-offset-2">Edit profile</Link>}
            />
            <div className="flex items-center gap-3 mt-4">
              <Avatar initials={nutritionist.avatar} size="lg" />
              <div className="min-w-0">
                <p className="text-base font-display font-semibold text-ink">{nutritionist.fullName}</p>
                <p className="text-xs text-ink-muted">{nutritionist.specialization}</p>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  <VerificationBadge status={nutritionist.verificationStatus} />
                  <Badge variant="neutral">{nutritionist.registrationNumber}</Badge>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 pt-4 border-t border-surface-border">
              <Field label="Email" value={nutritionist.email} />
              <Field label="Mobile" value={nutritionist.mobile} />
              <Field label="Clinic" value={nutritionist.clinic} />
              <Field label="Experience" value={`${nutritionist.experienceYears} years`} />
              <Field label="Languages" value={nutritionist.languages.join(', ')} />
              <Field label="Availability" value={nutritionist.availability} />
            </div>
            <div className="mt-4">
              <Link to="/profile" className="inline-flex items-center gap-1 text-xs font-semibold text-forest hover:underline">
                <UserRound className="w-3.5 h-3.5" /> Open full profile editor <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Notification preferences" subtitle="In-app alerts only; no email or SMS is connected." />
            <ul className="mt-3 divide-y divide-surface-border">
              {preferenceRows.map((row) => (
                <li key={row.key} className="flex items-center justify-between gap-4 py-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Bell className="w-4 h-4 text-teal shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="text-xs font-semibold text-ink">{row.label}</p>
                      <p className="text-[11px] text-ink-muted mt-0.5">{row.description}</p>
                    </div>
                  </div>
                  <Toggle checked={nutritionist.notificationPreferences[row.key]} onChange={() => togglePreference(row.key)} label={row.label} />
                </li>
              ))}
            </ul>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Verification" subtitle="Credential review is handled by the platform team." />
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 mt-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal" aria-hidden="true" />
                <VerificationBadge status={nutritionist.verificationStatus} />
              </div>
              <p className="text-xs text-ink-muted flex-1">{nutritionist.verificationRemarks || 'No verification remarks recorded.'}</p>
              <Link to="/verification" className="text-[11px] font-semibold text-forest underline underline-offset-2">View verification status</Link>
            </div>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Demo workspace" subtitle="Restore the local mock data to its original state." />
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 mt-3">
              <div className="flex-1">
                <p className="text-xs text-ink">Resetting replaces locally created plans, foods, notes and read states with the seeded demo data.</p>
                <p className="text-[11px] text-ink-muted mt-1">This action cannot be undone.</p>
              </div>
              <Button size="sm" variant="outline" leftIcon={<RotateCcw className="w-4 h-4" />} onClick={() => setResetOpen(true)}>Reset demo data</Button>
            </div>
          </section>
        </div>

        <div className="space-y-4">
          <section className="earth-card p-5">
            <SectionHeading title="Appearance" subtitle="Portal theme" />
            <div className="flex items-start gap-2.5 mt-3">
              <Palette className="w-4 h-4 text-teal shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-xs text-ink">Forest green clinical light theme</p>
                <p className="text-[11px] text-ink-muted mt-1">
                  This portal uses the shared NutriVedha light theme aligned with the Admin control palette.
                </p>
                <div className="flex gap-1.5 mt-3" aria-hidden="true">
                  {['#174D3A', '#286B50', '#75A987', '#F0F3EC', '#E4E8DF'].map((colour) => (
                    <span key={colour} className="w-7 h-7 rounded-md border border-surface-border" style={{ backgroundColor: colour }} />
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Privacy & data" subtitle="Frontend demonstration only" />
            <div className="flex items-start gap-2.5 mt-3">
              <Lock className="w-4 h-4 text-teal shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-2 text-[11px] text-ink-muted">
                <p>All data in this workspace is fictional mock data held in browser memory. Nothing is sent to a server.</p>
                <p>Refreshing the page restores the seeded demo data. Use the reset action to clear local edits without reloading.</p>
                <p>Patient consent and access levels are simulated and must be replaced by real access controls in production.</p>
              </div>
            </div>
          </section>

          <DemoNotice compact>
            This settings screen controls local demo preferences only. Production notification, verification and privacy
            settings require backend integration.
          </DemoNotice>
        </div>
      </div>

      <Modal isOpen={resetOpen} onClose={() => setResetOpen(false)} title="Reset demo data?" description="All local edits will be replaced with the original mock data." maxWidth="md">
        <div className="space-y-4">
          <p className="text-xs text-ink">
            This will restore the seeded nutritionist profile, patients, diet plans, AI plans, foods, recipes, logs,
            progress records, consultations and notifications.
          </p>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setResetOpen(false)}>Cancel</Button>
            <Button size="sm" variant="danger" onClick={confirmReset}>Reset demo data</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
