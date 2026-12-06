import React, { useState } from 'react';
import {
  Bell,
  Clock3,
  Eye,
  Lock,
  Save,
  Settings as SettingsIcon,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { Select } from '@shared';
import { Badge } from '@shared';
import { DemoNotice, DoctorPageHeader, SectionHeading } from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { SPECIALIZATIONS } from '../../services/doctorMockData';
import { ConsultationMode } from '../../types';

type SettingsTab = 'PROFILE' | 'ACCOUNT' | 'NOTIFICATIONS' | 'CONSULTATION' | 'AVAILABILITY' | 'PRIVACY';

const TABS: { key: SettingsTab; label: string; icon: React.ElementType }[] = [
  { key: 'PROFILE', label: 'Personal profile', icon: UserRound },
  { key: 'ACCOUNT', label: 'Account & password', icon: Lock },
  { key: 'NOTIFICATIONS', label: 'Notifications', icon: Bell },
  { key: 'CONSULTATION', label: 'Consultation', icon: Stethoscope },
  { key: 'AVAILABILITY', label: 'Availability', icon: Clock3 },
  { key: 'PRIVACY', label: 'Privacy & access', icon: ShieldCheck },
];

const Toggle: React.FC<{ checked: boolean; onChange: (value: boolean) => void; label: string; description?: string }> = ({
  checked,
  onChange,
  label,
  description,
}) => (
  <div className="flex items-start justify-between gap-4 py-3 border-b border-surface-border last:border-0">
    <div className="min-w-0">
      <p className="text-xs font-semibold text-ink">{label}</p>
      {description && <p className="text-[11px] text-ink-muted mt-0.5">{description}</p>}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative w-10 h-5 rounded-full transition-colors shrink-0 cursor-pointer ${checked ? 'bg-forest' : 'bg-surface-border'}`}
    >
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-earth-sm transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  </div>
);

export const Settings: React.FC = () => {
  const profile = useDoctorStore((s) => s.profile);
  const settings = useDoctorStore((s) => s.settings);
  const verification = useDoctorStore((s) => s.verification);
  const updateProfile = useDoctorStore((s) => s.updateProfile);
  const updateSettings = useDoctorStore((s) => s.updateSettings);
  const push = useToastStore((s) => s.push);

  const [tab, setTab] = useState<SettingsTab>('PROFILE');
  const [profileForm, setProfileForm] = useState({
    fullName: profile.fullName,
    email: profile.email,
    mobile: profile.mobile,
    specialization: profile.specialization,
    qualifications: profile.qualifications,
    hospital: profile.hospital,
    clinicAddress: profile.clinicAddress,
    city: profile.city,
    state: profile.state,
    bio: profile.bio,
    consultationFee: String(profile.consultationFee),
    languages: profile.languages.join(', '),
    workingHours: profile.workingHours,
  });
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [password, setPassword] = useState({ current: '', next: '', confirm: '' });
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});
  const [localSettings, setLocalSettings] = useState(settings);
  const [slotInput, setSlotInput] = useState(String(settings.slotDurationMinutes));
  const [bufferInput, setBufferInput] = useState(String(settings.bufferMinutes));

  const setProfileField = (key: keyof typeof profileForm, value: string) => {
    setProfileForm((prev) => ({ ...prev, [key]: value }));
    setProfileErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const saveProfile = () => {
    const errors: Record<string, string> = {};
    if (!profileForm.fullName.trim()) errors.fullName = 'Full name is required.';
    if (!profileForm.email.trim()) errors.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profileForm.email)) errors.email = 'Enter a valid email address.';
    if (!profileForm.mobile.trim()) errors.mobile = 'Mobile number is required.';
    if (Number.isNaN(Number(profileForm.consultationFee)) || Number(profileForm.consultationFee) < 0) {
      errors.consultationFee = 'Enter a valid consultation fee.';
    }
    setProfileErrors(errors);
    if (Object.keys(errors).length > 0) return;
    updateProfile({
      fullName: profileForm.fullName.trim(),
      email: profileForm.email.trim(),
      mobile: profileForm.mobile.trim(),
      specialization: profileForm.specialization,
      qualifications: profileForm.qualifications.trim(),
      hospital: profileForm.hospital.trim(),
      clinicAddress: profileForm.clinicAddress.trim(),
      city: profileForm.city.trim(),
      state: profileForm.state.trim(),
      bio: profileForm.bio.trim(),
      consultationFee: Number(profileForm.consultationFee),
      languages: profileForm.languages.split(',').map((l) => l.trim()).filter(Boolean),
      workingHours: profileForm.workingHours.trim(),
    });
    push({ variant: 'success', title: 'Profile updated', message: 'Your personal profile details were saved locally.' });
  };

  const savePassword = () => {
    const errors: Record<string, string> = {};
    if (!password.current) errors.current = 'Enter your current password.';
    if (password.next.length < 8) errors.next = 'Use at least 8 characters.';
    if (password.next !== password.confirm) errors.confirm = 'Passwords do not match.';
    setPasswordErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setPassword({ current: '', next: '', confirm: '' });
    push({
      variant: 'info',
      title: 'Password change simulated',
      message: 'This prototype does not transmit or store passwords. Connect the auth service to enable real changes.',
    });
  };

  const saveSettings = (patch: Partial<typeof settings>, message: string) => {
    updateSettings(patch);
    setLocalSettings((prev) => ({ ...prev, ...patch }));
    push({ variant: 'success', title: 'Preferences saved', message });
  };

  const handleSlotInput = (value: string) => {
    setSlotInput(value);
    const parsed = Number(value);
    if (value !== '' && !Number.isNaN(parsed) && parsed > 0) {
      updateSettings({ slotDurationMinutes: parsed });
      setLocalSettings((prev) => ({ ...prev, slotDurationMinutes: parsed }));
    }
  };

  const handleBufferInput = (value: string) => {
    setBufferInput(value);
    const parsed = Number(value);
    if (value !== '' && !Number.isNaN(parsed) && parsed >= 0) {
      updateSettings({ bufferMinutes: parsed });
      setLocalSettings((prev) => ({ ...prev, bufferMinutes: parsed }));
    }
  };

  const consultationModes: { value: ConsultationMode; label: string }[] = [
    { value: 'Video', label: 'Video consultation' },
    { value: 'In-Clinic', label: 'In-clinic visit' },
    { value: 'Chat', label: 'Chat consultation' },
  ];

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Workspace controls"
        title="Settings"
        subtitle="Manage your profile, account security, notifications, consultation defaults and patient access preferences."
        actions={<Badge variant={verification.status === 'APPROVED' ? 'success' : 'warning'} size="sm">{verification.status === 'APPROVED' ? 'Demonstration verified' : 'Verification pending'}</Badge>}
      />

      <div className="mb-4">
        <DemoNotice>Settings are stored in browser memory only. No credentials or preferences are sent to a backend.</DemoNotice>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-4">
        <Card className="h-fit">
          <div className="flex flex-col gap-0.5">
            {TABS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  onClick={() => setTab(item.key)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-sm text-xs font-medium text-left transition-colors cursor-pointer ${
                    tab === item.key ? 'bg-forest text-white' : 'text-ink-muted hover:bg-surface-base hover:text-forest'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${tab === item.key ? 'text-white' : 'text-teal'}`} />
                  {item.label}
                </button>
              );
            })}
          </div>
        </Card>

        <div className="space-y-4">
          {tab === 'PROFILE' && (
            <Card>
              <SectionHeading title="Personal profile settings" subtitle="Shown on your public doctor profile after verification" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input label="Full name" value={profileForm.fullName} onChange={(e) => setProfileField('fullName', e.target.value)} error={profileErrors.fullName} />
                <Input label="Email address" type="email" value={profileForm.email} onChange={(e) => setProfileField('email', e.target.value)} error={profileErrors.email} />
                <Input label="Mobile number" value={profileForm.mobile} onChange={(e) => setProfileField('mobile', e.target.value)} error={profileErrors.mobile} />
                <Select
                  label="Specialization"
                  value={profileForm.specialization}
                  onChange={(e) => setProfileField('specialization', e.target.value)}
                  options={SPECIALIZATIONS.map((s) => ({ value: s, label: s }))}
                />
                <Input label="Qualifications" value={profileForm.qualifications} onChange={(e) => setProfileField('qualifications', e.target.value)} />
                <Input label="Consultation fee (INR)" type="number" value={profileForm.consultationFee} onChange={(e) => setProfileField('consultationFee', e.target.value)} error={profileErrors.consultationFee} />
                <Input label="Hospital / clinic" value={profileForm.hospital} onChange={(e) => setProfileField('hospital', e.target.value)} />
                <Input label="Clinic address" value={profileForm.clinicAddress} onChange={(e) => setProfileField('clinicAddress', e.target.value)} />
                <Input label="City" value={profileForm.city} onChange={(e) => setProfileField('city', e.target.value)} />
                <Input label="State" value={profileForm.state} onChange={(e) => setProfileField('state', e.target.value)} />
                <Input label="Languages (comma separated)" value={profileForm.languages} onChange={(e) => setProfileField('languages', e.target.value)} />
                <Input label="Working hours" value={profileForm.workingHours} onChange={(e) => setProfileField('workingHours', e.target.value)} />
              </div>
              <div className="mt-3">
                <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Professional biography</label>
                <textarea
                  value={profileForm.bio}
                  onChange={(e) => setProfileField('bio', e.target.value)}
                  rows={4}
                  className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
                />
              </div>
              <div className="flex justify-end mt-4 pt-3 border-t border-surface-border">
                <Button onClick={saveProfile} leftIcon={<Save className="w-4 h-4" />}>Save profile</Button>
              </div>
            </Card>
          )}

          {tab === 'ACCOUNT' && (
            <div className="space-y-4">
              <Card>
                <SectionHeading title="Account information" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-sm border border-surface-border p-3">
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-ink-muted">Doctor ID</p>
                    <p className="font-medium text-ink mt-0.5">{profile.id}</p>
                  </div>
                  <div className="rounded-sm border border-surface-border p-3">
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-ink-muted">Medical registration</p>
                    <p className="font-medium text-ink mt-0.5">{profile.registrationNumber}</p>
                  </div>
                  <div className="rounded-sm border border-surface-border p-3">
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-ink-muted">Council</p>
                    <p className="font-medium text-ink mt-0.5">{profile.council}</p>
                  </div>
                  <div className="rounded-sm border border-surface-border p-3">
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-ink-muted">Registered since</p>
                    <p className="font-medium text-ink mt-0.5">{profile.yearOfRegistration}</p>
                  </div>
                </div>
              </Card>
              <Card>
                <SectionHeading title="Password settings" subtitle="UI demonstration only — no password is stored or transmitted" />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <Input label="Current password" type="password" value={password.current} onChange={(e) => setPassword((p) => ({ ...p, current: e.target.value }))} error={passwordErrors.current} />
                  <Input label="New password" type="password" value={password.next} onChange={(e) => setPassword((p) => ({ ...p, next: e.target.value }))} error={passwordErrors.next} />
                  <Input label="Confirm new password" type="password" value={password.confirm} onChange={(e) => setPassword((p) => ({ ...p, confirm: e.target.value }))} error={passwordErrors.confirm} />
                </div>
                <div className="flex justify-end mt-4 pt-3 border-t border-surface-border">
                  <Button onClick={savePassword} leftIcon={<Lock className="w-4 h-4" />}>Update password</Button>
                </div>
              </Card>
            </div>
          )}

          {tab === 'NOTIFICATIONS' && (
            <Card>
              <SectionHeading title="Notification preferences" subtitle="Choose how NutriVedha keeps you informed" />
              <Toggle label="Email notifications" description="Appointment and verification updates by email." checked={localSettings.emailNotifications} onChange={(v) => saveSettings({ emailNotifications: v }, 'Email notification preference updated.')} />
              <Toggle label="SMS notifications" description="Time-sensitive alerts on your registered mobile number." checked={localSettings.smsNotifications} onChange={(v) => saveSettings({ smsNotifications: v }, 'SMS notification preference updated.')} />
              <Toggle label="Push notifications" description="In-browser alerts while the doctor portal is open." checked={localSettings.pushNotifications} onChange={(v) => saveSettings({ pushNotifications: v }, 'Push notification preference updated.')} />
              <Toggle label="Appointment reminders" description="Remind me before confirmed consultations begin." checked={localSettings.appointmentReminders} onChange={(v) => saveSettings({ appointmentReminders: v }, 'Reminder preference updated.')} />
            </Card>
          )}

          {tab === 'CONSULTATION' && (
            <Card>
              <SectionHeading title="Consultation preferences" subtitle="Defaults applied when creating new availability and appointments" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Select
                  label="Default consultation mode"
                  value={localSettings.defaultMode}
                  onChange={(e) => saveSettings({ defaultMode: e.target.value as ConsultationMode }, 'Default consultation mode updated.')}
                  options={consultationModes}
                />
                <Input
                  label="Default slot duration (minutes)"
                  type="number"
                  min={5}
                  value={slotInput}
                  onChange={(e) => handleSlotInput(e.target.value)}
                  onBlur={() => { if (!slotInput || Number(slotInput) <= 0) setSlotInput(String(localSettings.slotDurationMinutes)); }}
                />
                <Input
                  label="Buffer between appointments (minutes)"
                  type="number"
                  min={0}
                  value={bufferInput}
                  onChange={(e) => handleBufferInput(e.target.value)}
                  onBlur={() => { if (bufferInput === '' || Number(bufferInput) < 0) setBufferInput(String(localSettings.bufferMinutes)); }}
                />
                <Select
                  label="Show consultation fee on profile"
                  value={localSettings.showFee ? 'yes' : 'no'}
                  onChange={(e) => saveSettings({ showFee: e.target.value === 'yes' }, 'Fee visibility updated.')}
                  options={[{ value: 'yes', label: 'Show fee publicly' }, { value: 'no', label: 'Hide fee' }]}
                />
              </div>
              <div className="mt-2">
                <Toggle label="Auto-accept appointment requests" description="Automatically confirm new requests that match your availability." checked={localSettings.autoAcceptAppointments} onChange={(v) => saveSettings({ autoAcceptAppointments: v }, 'Auto-accept preference updated.')} />
              </div>
            </Card>
          )}

          {tab === 'AVAILABILITY' && (
            <Card>
              <SectionHeading title="Availability preferences" subtitle="These defaults complement your weekly schedule" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input label="Standard working hours" value={profileForm.workingHours} onChange={(e) => setProfileField('workingHours', e.target.value)} helperText="Example: Mon–Sat · 09:00 to 18:00" />
                <Input
                  label="Slot duration (minutes)"
                  type="number"
                  min={5}
                  value={slotInput}
                  onChange={(e) => handleSlotInput(e.target.value)}
                  onBlur={() => { if (!slotInput || Number(slotInput) <= 0) setSlotInput(String(localSettings.slotDurationMinutes)); }}
                />
                <Input
                  label="Buffer time (minutes)"
                  type="number"
                  min={0}
                  value={bufferInput}
                  onChange={(e) => handleBufferInput(e.target.value)}
                  onBlur={() => { if (bufferInput === '' || Number(bufferInput) < 0) setBufferInput(String(localSettings.bufferMinutes)); }}
                />
                <Select
                  label="Default mode for new slots"
                  value={localSettings.defaultMode}
                  onChange={(e) => saveSettings({ defaultMode: e.target.value as ConsultationMode }, 'Default slot mode updated.')}
                  options={consultationModes}
                />
              </div>
              <div className="mt-3 rounded-sm border border-surface-border bg-surface-base p-3 text-[11px] text-ink-muted">
                Manage exact days, breaks and leave in <strong className="text-ink">Availability &amp; Schedule</strong>. Changes here only set defaults.
              </div>
              <div className="flex justify-end mt-4 pt-3 border-t border-surface-border">
                <Button onClick={() => saveProfile()} leftIcon={<Save className="w-4 h-4" />}>Save working hours</Button>
              </div>
            </Card>
          )}

          {tab === 'PRIVACY' && (
            <Card>
              <SectionHeading title="Privacy & access" subtitle="Control what patients and the platform can see" />
              <Toggle label="Share profile publicly" description="Allow patients to discover your profile in the doctor directory." checked={localSettings.shareProfilePublicly} onChange={(v) => saveSettings({ shareProfilePublicly: v }, 'Profile visibility updated.')} />
              <Toggle label="Allow authorised patient reports" description="Receive reports only when a patient grants consent or a care relationship exists." checked={localSettings.allowPatientReports} onChange={(v) => saveSettings({ allowPatientReports: v }, 'Patient report preference updated.')} />
              <Toggle label="Show consultation fee" description="Display your consultation fee on your public profile." checked={localSettings.showFee} onChange={(v) => saveSettings({ showFee: v }, 'Fee visibility updated.')} />

              <div className="mt-4 rounded-sm border border-surface-border bg-surface-base p-3">
                <div className="flex items-start gap-2">
                  <Eye className="w-4 h-4 text-teal shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-ink">Patient data access</p>
                    <p className="text-[11px] text-ink-muted mt-0.5 leading-relaxed">
                      Patient health information is available only when the patient has authorised access or an appropriate care relationship exists. This prototype does not expose every platform user to every doctor.
                    </p>
                  </div>
                </div>
              </div>
              <div className="mt-3 rounded-sm border border-surface-border bg-surface-base p-3">
                <div className="flex items-start gap-2">
                  <SettingsIcon className="w-4 h-4 text-teal shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-ink">Account security</p>
                    <p className="text-[11px] text-ink-muted mt-0.5 leading-relaxed">
                      Session handling, consent enforcement and audit logging are backend responsibilities and are not implemented in this frontend demonstration.
                    </p>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};
