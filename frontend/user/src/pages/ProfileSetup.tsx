import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, User, Phone, CalendarDays, Droplets } from 'lucide-react';
import { Card } from '@shared';
import { Input } from '@shared';
import { Select } from '@shared';
import { Button } from '@shared';
import { useAuthStore } from '../store/useAuthStore';
import { useToastStore } from '@shared';
import { userService } from '../services/userService';
import { UserProfile } from '../types';

const BLOOD_GROUPS = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((v) => ({ value: v, label: v }));

export const ProfileSetup: React.FC = () => {
  const { user, updateUser } = useAuthStore();
  const navigate = useNavigate();
  const pushToast = useToastStore((s) => s.push);

  const [form, setForm] = useState({
    fullName: user?.fullName || '',
    phone: user?.phone || '',
    gender: 'male',
    dateOfBirth: '1996-01-01',
    bloodGroup: 'O+',
  });
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    await new Promise((r) => setTimeout(r, 600));
    updateUser({ fullName: form.fullName, phone: form.phone });
    localStorage.setItem('nv_account_profile', JSON.stringify(form));
    await userService.updateProfile({
      gender: form.gender as UserProfile['gender'],
      dateOfBirth: form.dateOfBirth,
      bloodGroup: form.bloodGroup,
    });
    setIsSaving(false);
    pushToast({ variant: 'success', title: 'Profile saved', message: 'Next, let us set up your health profile.' });
    navigate('/health-profile-setup');
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-2xl space-y-6">
        <StepHeader current={1} />
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-display font-semibold text-ink">Tell us about you</h1>
          <p className="text-sm text-ink-muted">This helps us personalise your health and wellness experience.</p>
        </div>

        <Card className="p-6 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Full Name"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                leftIcon={<User className="w-4 h-4" />}
              />
              <Input
                label="Mobile Number"
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+91 98765 43210"
                leftIcon={<Phone className="w-4 h-4" />}
              />
              <Input
                label="Email Address"
                value={user?.email || ''}
                disabled
                helperText="Verified during registration"
              />
              <Input
                label="Date of Birth"
                type="date"
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                leftIcon={<CalendarDays className="w-4 h-4" />}
              />
              <Select
                label="Gender"
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                options={[
                  { value: 'male', label: 'Male' },
                  { value: 'female', label: 'Female' },
                  { value: 'other', label: 'Other' },
                  { value: 'prefer-not-to-say', label: 'Prefer not to say' },
                ]}
              />
              <Select
                label="Blood Group"
                value={form.bloodGroup}
                onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                options={BLOOD_GROUPS}
              />
            </div>

            <div className="pt-3 flex flex-col sm:flex-row justify-between gap-3 border-t border-surface-border">
              <Button type="button" variant="ghost" size="md" onClick={() => navigate('/dashboard')}>
                Skip for now
              </Button>
              <Button type="submit" size="md" isLoading={isSaving} rightIcon={<ArrowRight className="w-4 h-4" />}>
                Continue to Health Profile
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
};

const StepHeader: React.FC<{ current: number }> = ({ current }) => (
  <div className="flex items-center justify-center gap-3">
    {[1, 2].map((step) => (
      <React.Fragment key={step}>
        <div className="flex items-center gap-2">
          <span
            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold ${
              step <= current ? 'bg-forest text-white' : 'bg-white border border-surface-border text-ink-muted'
            }`}
          >
            {step}
          </span>
          <span className={`text-xs font-medium ${step <= current ? 'text-forest' : 'text-ink-muted'}`}>
            {step === 1 ? 'Account' : 'Health'}
          </span>
        </div>
        {step === 1 && <span className="w-10 h-px bg-surface-border" />}
      </React.Fragment>
    ))}
  </div>
);

export { StepHeader };
