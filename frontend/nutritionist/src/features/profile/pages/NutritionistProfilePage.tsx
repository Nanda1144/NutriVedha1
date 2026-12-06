import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, FileText, Mail, MapPin, Pencil, Save, ShieldCheck, UserRound } from 'lucide-react';
import { Badge, Button, Input, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import { formatDate } from '../../../services/nutritionistMockData';
import { Avatar, PageHeader, SectionHeading, VerificationBadge } from '../../../components/NutritionistUI';

export const NutritionistProfilePage: React.FC = () => {
  const navigate = useNavigate();
  const pushToast = useToastStore((state) => state.push);
  const nutritionist = useNutritionistStore((state) => state.nutritionist);
  const patients = useNutritionistStore((state) => state.patients);
  const dietPlans = useNutritionistStore((state) => state.dietPlans);
  const updateProfile = useNutritionistStore((state) => state.updateProfile);

  const [form, setForm] = useState({
    fullName: nutritionist.fullName,
    email: nutritionist.email,
    mobile: nutritionist.mobile,
    specialization: nutritionist.specialization,
    qualifications: nutritionist.qualifications,
    certifications: nutritionist.certifications,
    registrationNumber: nutritionist.registrationNumber,
    experienceYears: String(nutritionist.experienceYears),
    clinic: nutritionist.clinic,
    languages: nutritionist.languages.join(', '),
    bio: nutritionist.bio,
    availability: nutritionist.availability,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const isApproved = nutritionist.verificationStatus === 'APPROVED';
  const activePlans = dietPlans.filter((plan) => plan.status === 'Active').length;

  const setField = (key: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.fullName.trim()) next.fullName = 'Full name is required.';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) next.email = 'Enter a valid email address.';
    if (!/^[+\d][\d\s-]{7,}$/.test(form.mobile)) next.mobile = 'Enter a valid mobile number.';
    if (!form.specialization.trim()) next.specialization = 'Specialization is required.';
    if (!form.qualifications.trim()) next.qualifications = 'Qualifications are required.';
    if (!form.registrationNumber.trim()) next.registrationNumber = 'Registration number is required.';
    if (form.experienceYears === '' || Number(form.experienceYears) < 0) next.experienceYears = 'Enter valid experience.';
    if (!form.clinic.trim()) next.clinic = 'Clinic details are required.';
    if (!form.languages.trim()) next.languages = 'Add at least one language.';
    if (form.bio.trim().length < 40) next.bio = 'Biography must be at least 40 characters.';
    return next;
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    const next = validate();
    if (Object.keys(next).length > 0) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Please review the profile', message: 'Some required fields need attention.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      updateProfile({
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        mobile: form.mobile.trim(),
        specialization: form.specialization.trim(),
        qualifications: form.qualifications.trim(),
        certifications: form.certifications.trim(),
        registrationNumber: form.registrationNumber.trim(),
        experienceYears: Number(form.experienceYears),
        clinic: form.clinic.trim(),
        languages: form.languages.split(',').map((item) => item.trim()).filter(Boolean),
        bio: form.bio.trim(),
        availability: form.availability.trim(),
      });
      setSaving(false);
      pushToast({ variant: 'success', title: 'Profile updated', message: 'Your professional profile changes were saved locally.' });
    }, 600);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="My profile"
        description="Manage the professional profile patients and administrators see."
        icon={<UserRound className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" leftIcon={<Eye className="w-4 h-4" />} onClick={() => setPreviewOpen(true)}>
              Visibility preview
            </Button>
            <Button size="sm" variant="outline" onClick={() => navigate('/registration')}>Update registration</Button>
          </div>
        }
      />

      <section className="earth-card overflow-hidden">
        <div className="h-24 bg-forest" />
        <div className="px-5 pb-5 -mt-10">
          <div className="flex flex-col sm:flex-row sm:items-end gap-4">
            {nutritionist.photoUrl ? (
              <img
                src={nutritionist.photoUrl}
                alt={nutritionist.fullName}
                className="w-20 h-20 rounded-full object-cover border-4 border-white shadow-earth-md"
              />
            ) : (
              <div className="p-1 rounded-full bg-white shadow-earth-md">
                <Avatar initials={nutritionist.avatar} size="lg" className="w-20 h-20 text-xl" />
              </div>
            )}
            <div className="flex-1 min-w-0 pb-1">
              <h2 className="text-xl font-display font-semibold text-ink">{nutritionist.fullName}</h2>
              <p className="text-sm text-ink-muted">{nutritionist.specialization}</p>
              <div className="flex flex-wrap items-center gap-2 mt-2">
                {isApproved ? (
                  <Badge variant="success">
                    <ShieldCheck className="w-3 h-3 mr-1" /> Verified nutritionist (demo)
                  </Badge>
                ) : (
                  <VerificationBadge status={nutritionist.verificationStatus} />
                )}
                <Badge variant="neutral">{nutritionist.experienceYears} years experience</Badge>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 pb-1">
              <div className="text-center px-3">
                <p className="text-lg font-display font-semibold text-ink">{patients.length}</p>
                <p className="text-[10px] text-ink-muted">Patients</p>
              </div>
              <div className="text-center px-3 border-x border-surface-border">
                <p className="text-lg font-display font-semibold text-ink">{activePlans}</p>
                <p className="text-[10px] text-ink-muted">Active plans</p>
              </div>
              <div className="text-center px-3">
                <p className="text-lg font-display font-semibold text-ink">{dietPlans.length}</p>
                <p className="text-[10px] text-ink-muted">Total plans</p>
              </div>
            </div>
          </div>
          <p className="text-sm text-ink-muted mt-4 max-w-3xl leading-relaxed">{nutritionist.bio}</p>
          <div className="flex flex-wrap gap-4 mt-4 text-[11px] text-ink-muted">
            <span className="inline-flex items-center gap-1.5"><Mail className="w-3.5 h-3.5 text-teal" /> {nutritionist.email}</span>
            <span className="inline-flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-teal" /> {nutritionist.clinic}</span>
            <span className="inline-flex items-center gap-1.5"><Pencil className="w-3.5 h-3.5 text-teal" /> {nutritionist.availability}</span>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <form onSubmit={handleSave} className="xl:col-span-2 earth-card p-5 space-y-4">
          <SectionHeading title="Edit professional details" subtitle="Changes are saved to local mock state." />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Full name" name="fullName" value={form.fullName} onChange={(event) => setField('fullName', event.target.value)} error={errors.fullName} />
            <Input label="Email address" name="email" type="email" value={form.email} onChange={(event) => setField('email', event.target.value)} error={errors.email} />
            <Input label="Mobile number" name="mobile" value={form.mobile} onChange={(event) => setField('mobile', event.target.value)} error={errors.mobile} />
            <Input label="Specialization" name="specialization" value={form.specialization} onChange={(event) => setField('specialization', event.target.value)} error={errors.specialization} />
            <Input label="Qualifications" name="qualifications" value={form.qualifications} onChange={(event) => setField('qualifications', event.target.value)} error={errors.qualifications} />
            <Input label="Certifications" name="certifications" value={form.certifications} onChange={(event) => setField('certifications', event.target.value)} />
            <Input label="Registration number" name="registrationNumber" value={form.registrationNumber} onChange={(event) => setField('registrationNumber', event.target.value)} error={errors.registrationNumber} />
            <Input label="Years of experience" name="experienceYears" type="number" min={0} max={60} value={form.experienceYears} onChange={(event) => setField('experienceYears', event.target.value)} error={errors.experienceYears} />
            <Input label="Clinic or organization" name="clinic" value={form.clinic} onChange={(event) => setField('clinic', event.target.value)} error={errors.clinic} />
            <Input label="Consultation languages" name="languages" value={form.languages} onChange={(event) => setField('languages', event.target.value)} error={errors.languages} helperText="Separate with commas." />
            <Input label="Availability" name="availability" value={form.availability} onChange={(event) => setField('availability', event.target.value)} />
          </div>
          <div>
            <label htmlFor="profile-bio" className="block text-xs font-semibold text-ink uppercase tracking-wider">Professional biography</label>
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
            <Button type="submit" leftIcon={<Save className="w-4 h-4" />} isLoading={saving}>Save profile</Button>
          </div>
        </form>

        <div className="space-y-6">
          <section className="earth-card p-5">
            <SectionHeading title="Credentials" subtitle="Verified professional information." />
            <dl className="mt-3 space-y-3 text-xs">
              {[
                ['Registration number', nutritionist.registrationNumber],
                ['Qualifications', nutritionist.qualifications],
                ['Certifications', nutritionist.certifications],
                ['Languages', nutritionist.languages.join(', ')],
                ['Clinic', nutritionist.clinic],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">{label}</dt>
                  <dd className="text-ink mt-0.5 leading-relaxed">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Documents" subtitle="Mock verification files." />
            <ul className="mt-3 space-y-2">
              {nutritionist.documents.map((document) => (
                <li key={document.id} className="flex items-start gap-2 text-xs">
                  <FileText className="w-3.5 h-3.5 text-teal mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-ink font-medium truncate">{document.name}</p>
                    <p className="text-[10px] text-ink-muted">{document.type} Â· {formatDate(document.uploadedAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
            <Button size="sm" variant="outline" className="mt-3" onClick={() => navigate('/verification')}>
              Manage verification
            </Button>
          </section>
        </div>
      </div>

      <Modal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Public profile preview"
        description="How your profile appears to assigned patients in the demonstration."
        maxWidth="md"
      >
        <div className="rounded-xl border border-surface-border overflow-hidden">
          <div className="h-16 bg-forest" />
          <div className="px-4 pb-4 -mt-8">
            {nutritionist.photoUrl ? (
              <img src={nutritionist.photoUrl} alt={nutritionist.fullName} className="w-16 h-16 rounded-full object-cover border-4 border-white" />
            ) : (
              <div className="inline-block p-1 rounded-full bg-white">
                <Avatar initials={nutritionist.avatar} size="lg" />
              </div>
            )}
            <p className="text-base font-display font-semibold text-ink mt-2">{nutritionist.fullName}</p>
            <p className="text-xs text-ink-muted">{nutritionist.specialization}</p>
            <div className="mt-2">
              {isApproved ? (
                <Badge variant="success">
                  <ShieldCheck className="w-3 h-3 mr-1" /> Verified nutritionist (demo)
                </Badge>
              ) : (
                <p className="text-[11px] text-amber-700">Verification badge hidden until approved.</p>
              )}
            </div>
            <p className="text-xs text-ink-muted mt-3 leading-relaxed">{nutritionist.bio}</p>
            <p className="text-[11px] text-ink-muted mt-3">{nutritionist.experienceYears} years experience Â· {nutritionist.languages.join(', ')}</p>
          </div>
        </div>
      </Modal>
    </div>
  );
};

