import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Mail, MapPin, Phone, ShieldCheck, UserRound } from 'lucide-react';
import { Button, Input, useToastStore } from '@shared';
import { getCurrentPartner, useFitnessStore } from '../../../store/useFitnessStore';
import { Avatar, DemoNotice, Field, PageHeader, RoleBadge, SectionHeading, VerificationBadge } from '../../../components/FitnessUI';

interface ProfileForm {
  fullName: string;
  email: string;
  mobile: string;
  designation: string;
  languages: string;
  bio: string;
}

export const FitnessProfilePage: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const profile = getCurrentPartner(state);
  const updatePartner = state.updatePartner;

  const linkedTrainer = profile.linkedTrainerId
    ? state.trainers.find((trainer) => trainer.id === profile.linkedTrainerId)
    : undefined;

  const [form, setForm] = useState<ProfileForm>({
    fullName: profile.fullName,
    email: profile.email,
    mobile: profile.mobile,
    designation: profile.designation,
    languages: profile.languages.join(', '),
    bio: profile.bio,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const setField = (key: keyof ProfileForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!form.fullName.trim()) next.fullName = 'Full name is required.';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) next.email = 'Enter a valid email address.';
    if (!/^[+\d][\d\s-]{7,}$/.test(form.mobile)) next.mobile = 'Enter a valid mobile number.';
    if (!form.designation.trim()) next.designation = 'Designation is required.';
    if (!form.languages.trim()) next.languages = 'Add at least one language.';
    if (form.bio.trim().length < 30) next.bio = 'Add a short biography of at least 30 characters.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Check your profile', message: 'Some required details are missing.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      updatePartner(profile.role, {
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        mobile: form.mobile.trim(),
        designation: form.designation.trim(),
        languages: form.languages.split(',').map((item) => item.trim()).filter(Boolean),
        bio: form.bio.trim(),
      });
      setSaving(false);
      pushToast({ variant: 'success', title: 'Profile updated', message: 'Your partner profile was saved.' });
    }, 450);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="My profile"
        description="Manage your partner profile details as they appear across the fitness workspace."
        icon={<UserRound className="w-5 h-5" />}
        actions={<Link to="/verification"><Button size="sm" variant="outline" leftIcon={<ShieldCheck className="w-4 h-4" />}>Verification</Button></Link>}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="earth-card p-5 xl:col-span-1">
          <div className="flex flex-col items-center text-center">
            <Avatar initials={profile.avatar} size="lg" />
            <p className="mt-3 text-base font-display font-semibold text-ink">{profile.fullName}</p>
            <p className="text-xs text-ink-muted">{profile.designation}</p>
            <div className="flex flex-wrap justify-center gap-1.5 mt-2">
              <RoleBadge role={profile.role} />
              <VerificationBadge status={profile.verificationStatus} />
            </div>
          </div>
          <div className="mt-4 pt-4 border-t border-surface-border space-y-2.5 text-xs text-ink-muted">
            <p className="flex items-center gap-2"><Mail className="w-3.5 h-3.5 text-teal" /> {profile.email}</p>
            <p className="flex items-center gap-2"><Phone className="w-3.5 h-3.5 text-teal" /> {profile.mobile}</p>
            <p className="flex items-center gap-2">
              <MapPin className="w-3.5 h-3.5 text-teal" /> {state.gym.city}, {state.gym.state}
            </p>
          </div>
          {linkedTrainer && (
            <div className="mt-4 rounded-lg bg-surface-base border border-surface-border p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted mb-1">Linked trainer record</p>
              <p className="text-xs font-semibold text-ink">{linkedTrainer.name}</p>
              <p className="text-[11px] text-ink-muted">{linkedTrainer.specialization}</p>
              <p className="text-[11px] text-ink-muted mt-1">
                {state.members.filter((member) => member.assignedTrainerId === linkedTrainer.id).length} assigned members
              </p>
            </div>
          )}
        </section>

        <section className="earth-card p-5 xl:col-span-2">
          <SectionHeading title="Edit profile" subtitle="Changes are saved to local demonstration state." />
          <form onSubmit={submit} className="space-y-4 mt-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Full name" value={form.fullName} onChange={(event) => setField('fullName', event.target.value)} error={errors.fullName} />
              <Input label="Email address" type="email" value={form.email} onChange={(event) => setField('email', event.target.value)} error={errors.email} />
              <Input label="Mobile number" value={form.mobile} onChange={(event) => setField('mobile', event.target.value)} error={errors.mobile} />
              <Input label="Designation" value={form.designation} onChange={(event) => setField('designation', event.target.value)} error={errors.designation} />
              <Input label="Languages" value={form.languages} onChange={(event) => setField('languages', event.target.value)} error={errors.languages} helperText="Separate languages with commas." />
            </div>
            <div>
              <label htmlFor="profile-bio" className="block text-xs font-semibold text-ink uppercase tracking-wider">
                Biography
              </label>
              <textarea
                id="profile-bio"
                rows={4}
                value={form.bio}
                onChange={(event) => setField('bio', event.target.value)}
                className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                  errors.bio ? 'border-state-error' : 'border-surface-border focus:border-teal'
                }`}
              />
              {errors.bio && <p className="text-xs text-state-error font-medium mt-1">{errors.bio}</p>}
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" isLoading={saving}>Save profile</Button>
            </div>
          </form>
        </section>
      </div>

      <section className="earth-card p-5">
        <SectionHeading
          title="Role permissions"
          subtitle="What this partner role can access in the demonstration."
          action={<Link to="/settings" className="text-[11px] font-semibold text-forest underline underline-offset-2">Settings</Link>}
        />
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field
            label="Current role"
            value={profile.role === 'GYM_OWNER' ? 'Gym Owner - full studio access' : 'Fitness Trainer - assigned members only'}
          />
          <Field
            label="Member visibility"
            value={
              profile.role === 'GYM_OWNER'
                ? 'All members, trainers, memberships and studio data'
                : 'Only members assigned to your trainer record'
            }
          />
        </div>
        <div className="mt-3">
          <DemoNotice compact>
            Role switching is available from the sidebar or header. Switching roles changes the visible data set but does
            not represent real authentication.
          </DemoNotice>
        </div>
      </section>

      <p className="flex items-center gap-1.5 text-[11px] text-ink-muted">
        <ClipboardList className="w-3.5 h-3.5 text-teal" /> Profile details are fictional demonstration data.
      </p>
    </div>
  );
};
