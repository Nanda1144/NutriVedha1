import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BadgeCheck,
  Camera,
  CheckCircle2,
  FileCheck2,
  ShieldCheck,
  UploadCloud,
  AlertCircle,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { Select } from '@shared';
import { DemoNotice, DoctorAvatar, DoctorPageHeader, SectionHeading } from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { ConsultationMode } from '../../types';
import { SPECIALIZATIONS } from '../../services/doctorMockData';
import { readFileAsDataUrl } from '../../utils';

interface FormState {
  fullName: string;
  email: string;
  mobile: string;
  specialization: string;
  qualifications: string;
  registrationNumber: string;
  yearOfRegistration: string;
  council: string;
  experienceYears: string;
  hospital: string;
  clinicAddress: string;
  city: string;
  state: string;
  languages: string;
  bio: string;
  consultationFee: string;
  workingHours: string;
  consultationModes: ConsultationMode[];
}

const MODES: ConsultationMode[] = ['Video', 'In-Clinic', 'Chat'];

export const DoctorRegistration: React.FC = () => {
  const navigate = useNavigate();
  const profile = useDoctorStore((s) => s.profile);
  const verification = useDoctorStore((s) => s.verification);
  const submitRegistration = useDoctorStore((s) => s.submitRegistration);
  const updateProfile = useDoctorStore((s) => s.updateProfile);
  const push = useToastStore((s) => s.push);
  const photoInput = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<FormState>({
    fullName: profile.fullName,
    email: profile.email,
    mobile: profile.mobile,
    specialization: profile.specialization,
    qualifications: profile.qualifications,
    registrationNumber: profile.registrationNumber,
    yearOfRegistration: profile.yearOfRegistration,
    council: profile.council,
    experienceYears: String(profile.experienceYears),
    hospital: profile.hospital,
    clinicAddress: profile.clinicAddress,
    city: profile.city,
    state: profile.state,
    languages: profile.languages.join(', '),
    bio: profile.bio,
    consultationFee: String(profile.consultationFee),
    workingHours: profile.workingHours,
    consultationModes: profile.consultationModes,
  });

  const [uploadedDocs, setUploadedDocs] = useState<Record<string, string>>({});
  const [consentAccurate, setConsentAccurate] = useState(false);
  const [consentReview, setConsentReview] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const set = (key: keyof FormState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const toggleMode = (mode: ConsultationMode) => {
    setForm((prev) => ({
      ...prev,
      consultationModes: prev.consultationModes.includes(mode)
        ? prev.consultationModes.filter((m) => m !== mode)
        : [...prev.consultationModes, mode],
    }));
  };

  const handlePhoto = async (file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      updateProfile({ avatarUrl: dataUrl });
      push({ variant: 'success', title: 'Photograph updated', message: 'Profile photo preview updated (not uploaded anywhere).' });
    } catch {
      push({ variant: 'error', title: 'Could not read file', message: 'Please choose a valid image file.' });
    }
  };

  const handleDocument = (doc: string, file?: File) => {
    if (!file) return;
    setUploadedDocs((prev) => ({ ...prev, [doc]: file.name }));
    push({ variant: 'success', title: 'Document attached', message: `${file.name} is staged locally for this demo.` });
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (!form.fullName.trim()) next.fullName = 'Full name is required.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) next.email = 'Enter a valid email address.';
    if (form.mobile.replace(/\D/g, '').length < 10) next.mobile = 'Enter a valid 10-digit mobile number.';
    if (!form.specialization) next.specialization = 'Select a specialization.';
    if (!form.qualifications.trim()) next.qualifications = 'Qualifications are required.';
    if (!form.registrationNumber.trim()) next.registrationNumber = 'Council registration number is required.';
    if (!form.hospital.trim()) next.hospital = 'Hospital or clinic name is required.';
    if (!form.clinicAddress.trim()) next.clinicAddress = 'Clinic address is required.';
    if (!form.city.trim()) next.city = 'City is required.';
    if (!form.state.trim()) next.state = 'State is required.';
    if (!form.bio.trim() || form.bio.trim().length < 40) next.bio = 'Please write at least 40 characters about your practice.';
    if (!form.consultationFee || Number(form.consultationFee) <= 0) next.consultationFee = 'Enter a valid consultation fee.';
    if (!form.workingHours.trim()) next.workingHours = 'Working hours are required.';
    if (form.consultationModes.length === 0) next.consultationModes = 'Select at least one consultation mode.';
    if (Object.keys(uploadedDocs).length < 3) next.documents = 'Attach at least three supporting documents.';
    if (!consentAccurate || !consentReview) next.consent = 'Both declarations must be accepted.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) {
      push({ variant: 'error', title: 'Check the form', message: 'Some required details are missing or invalid.' });
      return;
    }
    setSubmitting(true);
    await new Promise((resolve) => setTimeout(resolve, 700));
    submitRegistration({
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      mobile: form.mobile.trim(),
      specialization: form.specialization,
      qualifications: form.qualifications.trim(),
      registrationNumber: form.registrationNumber.trim(),
      experienceYears: Number(form.experienceYears) || 0,
      hospital: form.hospital.trim(),
      clinicAddress: form.clinicAddress.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      languages: form.languages,
      bio: form.bio.trim(),
      consultationFee: Number(form.consultationFee),
      consultationModes: form.consultationModes,
      workingHours: form.workingHours.trim(),
      documents: Object.values(uploadedDocs),
    });
    updateProfile({
      council: form.council,
      yearOfRegistration: form.yearOfRegistration,
    });
    push({
      variant: 'success',
      title: 'Application submitted',
      message: 'Your registration is now pending verification in this demonstration environment.',
    });
    setSubmitting(false);
    navigate('/doctor/verification');
  };

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Doctor onboarding"
        title="Professional registration"
        subtitle="Submit your credentials for verification. Files are staged locally in the browser and are not uploaded to any server."
        actions={
          <Button variant="outline" size="sm" onClick={() => navigate('/doctor/verification')}>
            View status
          </Button>
        }
      />

      <div className="mb-4">
        <DemoNotice>
          This is a simulated onboarding workflow. Do not enter real medical credentials in this frontend prototype.
        </DemoNotice>
      </div>

      {verification.status === 'APPROVED' && (
        <div className="mb-4 flex items-start gap-2 rounded-sm border border-surface-border bg-white px-3 py-2 text-xs text-ink-muted">
          <ShieldCheck className="w-4 h-4 text-state-success shrink-0 mt-0.5" />
          <span>
            This demonstration profile is currently verified. Resubmitting the form will reset the mock verification status to
            <strong className="text-ink"> Pending review</strong>.
          </span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Card>
          <SectionHeading title="Professional identity" subtitle="Information shown to patients after verification" />
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-4">
            <DoctorAvatar name={profile.fullName} src={profile.avatarUrl} size="lg" />
            <div>
              <p className="text-xs font-semibold text-ink">Professional photograph</p>
              <p className="text-[11px] text-ink-muted">JPG or PNG, clear front-facing headshot.</p>
              <input
                ref={photoInput}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handlePhoto(e.target.files?.[0])}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-2"
                leftIcon={<Camera className="w-3.5 h-3.5" />}
                onClick={() => photoInput.current?.click()}
              >
                Change photograph
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input label="Full name" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} error={errors.fullName} placeholder="Dr. Full Name" />
            <Input label="Email address" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} error={errors.email} placeholder="doctor@clinic.in" />
            <Input label="Mobile number" value={form.mobile} onChange={(e) => set('mobile', e.target.value)} error={errors.mobile} placeholder="+91 ..." />
            <Select
              label="Specialization"
              value={form.specialization}
              onChange={(e) => set('specialization', e.target.value)}
              error={errors.specialization}
              options={SPECIALIZATIONS.map((s) => ({ value: s, label: s }))}
            />
            <Input label="Qualifications" value={form.qualifications} onChange={(e) => set('qualifications', e.target.value)} error={errors.qualifications} placeholder="B.A.M.S., M.D. (Ayurveda)" />
            <Input label="Council registration no." value={form.registrationNumber} onChange={(e) => set('registrationNumber', e.target.value)} error={errors.registrationNumber} placeholder="AYU-KA-..." />
            <Input label="Medical council" value={form.council} onChange={(e) => set('council', e.target.value)} placeholder="State Medical Council" />
            <Input label="Year of registration" value={form.yearOfRegistration} onChange={(e) => set('yearOfRegistration', e.target.value)} placeholder="2012" />
            <Input label="Years of experience" type="number" min={0} value={form.experienceYears} onChange={(e) => set('experienceYears', e.target.value)} />
            <Input label="Consultation fee (INR)" type="number" min={0} value={form.consultationFee} onChange={(e) => set('consultationFee', e.target.value)} error={errors.consultationFee} />
            <Input label="Hospital / clinic" value={form.hospital} onChange={(e) => set('hospital', e.target.value)} error={errors.hospital} />
            <Input label="Working hours" value={form.workingHours} onChange={(e) => set('workingHours', e.target.value)} error={errors.workingHours} placeholder="Mon–Sat · 09:00 to 18:00" />
            <Input label="Clinic address" value={form.clinicAddress} onChange={(e) => set('clinicAddress', e.target.value)} error={errors.clinicAddress} />
            <Input label="City" value={form.city} onChange={(e) => set('city', e.target.value)} error={errors.city} />
            <Input label="State" value={form.state} onChange={(e) => set('state', e.target.value)} error={errors.state} />
            <Input label="Languages" value={form.languages} onChange={(e) => set('languages', e.target.value)} helperText="Separate with commas, e.g. English, Hindi, Kannada" />
          </div>

          <div className="mt-4 space-y-1.5">
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider">Professional description</label>
            <textarea
              value={form.bio}
              onChange={(e) => set('bio', e.target.value)}
              rows={4}
              className={`w-full rounded-sm border bg-white px-3.5 py-2.5 text-sm text-ink transition-colors focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal ${
                errors.bio ? 'border-state-error' : 'border-surface-border hover:border-mint'
              }`}
              placeholder="Describe your clinical focus, approach and areas of expertise."
            />
            {errors.bio && <p className="text-xs text-state-error font-medium">{errors.bio}</p>}
          </div>

          <div className="mt-4">
            <p className="block text-xs font-semibold text-ink uppercase tracking-wider mb-2">Consultation modes</p>
            <div className="flex flex-wrap gap-2">
              {MODES.map((mode) => {
                const active = form.consultationModes.includes(mode);
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => toggleMode(mode)}
                    className={`px-3 py-1.5 rounded-sm border text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-forest text-white border-forest'
                        : 'bg-white text-ink-muted border-surface-border hover:border-mint'
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
            {errors.consultationModes && <p className="text-xs text-state-error font-medium mt-1">{errors.consultationModes}</p>}
          </div>
        </Card>

        <Card>
          <SectionHeading
            title="Supporting documents"
            subtitle="Attach clear scans. In this demo, files stay in browser memory only."
            actions={<BadgeCheck className="w-4 h-4 text-teal" />}
          />
          <div className="space-y-2">
            {verification.requiredDocuments.map((doc) => {
              const uploaded = uploadedDocs[doc];
              return (
                <div
                  key={doc}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-sm border border-surface-border p-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {uploaded ? (
                      <CheckCircle2 className="w-4 h-4 text-state-success shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-state-warning shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-ink">{doc}</p>
                      <p className="text-[11px] text-ink-muted truncate">
                        {uploaded ? uploaded : 'Not attached yet'}
                      </p>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border border-surface-border bg-white text-[11px] font-medium text-forest hover:border-teal transition-colors cursor-pointer shrink-0">
                    <UploadCloud className="w-3.5 h-3.5" />
                    {uploaded ? 'Replace' : 'Attach'}
                    <input
                      type="file"
                      className="hidden"
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={(e) => handleDocument(doc, e.target.files?.[0])}
                    />
                  </label>
                </div>
              );
            })}
          </div>
          {errors.documents && <p className="text-xs text-state-error font-medium mt-2">{errors.documents}</p>}
          <div className="mt-3 flex items-center gap-2 text-[11px] text-ink-muted">
            <FileCheck2 className="w-3.5 h-3.5 text-teal" />
            {Object.keys(uploadedDocs).length} of {verification.requiredDocuments.length} documents staged
          </div>
        </Card>

        <Card>
          <SectionHeading title="Declaration" subtitle="Required before the clinical governance review" />
          <div className="space-y-2.5">
            <label className="flex items-start gap-2.5 text-xs text-ink cursor-pointer">
              <input type="checkbox" checked={consentAccurate} onChange={(e) => setConsentAccurate(e.target.checked)} className="mt-0.5" />
              <span>I confirm that the information and documents provided are accurate and belong to me.</span>
            </label>
            <label className="flex items-start gap-2.5 text-xs text-ink cursor-pointer">
              <input type="checkbox" checked={consentReview} onChange={(e) => setConsentReview(e.target.checked)} className="mt-0.5" />
              <span>I consent to NutriVedha reviewing my credentials for platform verification.</span>
            </label>
          </div>
          {errors.consent && <p className="text-xs text-state-error font-medium mt-2">{errors.consent}</p>}
          <div className="flex flex-wrap justify-end gap-2 mt-4 pt-3 border-t border-surface-border">
            <Button type="button" variant="outline" onClick={() => navigate('/doctor/verification')}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting} leftIcon={<ShieldCheck className="w-4 h-4" />}>
              {submitting ? 'Submitting application...' : 'Submit for verification'}
            </Button>
          </div>
        </Card>
      </form>
    </div>
  );
};
