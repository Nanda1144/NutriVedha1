import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BadgeCheck, FileText, ImagePlus, Upload, X } from 'lucide-react';
import { Button, Input, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import { Avatar, DemoNotice, PageHeader, SectionHeading } from '../../../components/NutritionistUI';

interface RegistrationForm {
  fullName: string;
  email: string;
  mobile: string;
  specialization: string;
  qualifications: string;
  certifications: string;
  registrationNumber: string;
  experienceYears: string;
  clinic: string;
  languages: string;
  bio: string;
}

interface PendingDocument {
  name: string;
  type: string;
}

export const NutritionistRegistration: React.FC = () => {
  const navigate = useNavigate();
  const pushToast = useToastStore((state) => state.push);
  const nutritionist = useNutritionistStore((state) => state.nutritionist);
  const updateProfile = useNutritionistStore((state) => state.updateProfile);
  const setVerificationStatus = useNutritionistStore((state) => state.setVerificationStatus);
  const addVerificationDocument = useNutritionistStore((state) => state.addVerificationDocument);

  const [form, setForm] = useState<RegistrationForm>({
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
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<string | undefined>(nutritionist.photoUrl);
  const [photoName, setPhotoName] = useState('');
  const [supportingDocs, setSupportingDocs] = useState<PendingDocument[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const setField = (key: keyof RegistrationForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const handlePhoto = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast({ variant: 'error', title: 'Invalid photograph', message: 'Please choose a JPG, PNG or WebP image.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPhoto(typeof reader.result === 'string' ? reader.result : undefined);
      setPhotoName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleDocuments = (files: FileList | null) => {
    if (!files) return;
    const next = Array.from(files).map((file) => ({
      name: file.name,
      type: file.name.toLowerCase().endsWith('.pdf') ? 'PDF document' : 'Supporting document',
    }));
    setSupportingDocs((prev) => [...prev, ...next]);
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.fullName.trim()) next.fullName = 'Full name is required.';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) next.email = 'Enter a valid email address.';
    if (!/^[+\d][\d\s-]{7,}$/.test(form.mobile)) next.mobile = 'Enter a valid mobile number.';
    if (!form.specialization.trim()) next.specialization = 'Professional specialization is required.';
    if (!form.qualifications.trim()) next.qualifications = 'Educational qualifications are required.';
    if (!form.certifications.trim()) next.certifications = 'Nutrition or dietetics certifications are required.';
    if (!form.registrationNumber.trim()) next.registrationNumber = 'Registration or professional ID is required.';
    if (form.experienceYears === '' || Number(form.experienceYears) < 0) next.experienceYears = 'Enter valid years of experience.';
    if (!form.clinic.trim()) next.clinic = 'Clinic or organization details are required.';
    if (!form.languages.trim()) next.languages = 'Add at least one consultation language.';
    if (form.bio.trim().length < 40) next.bio = 'Add a professional biography of at least 40 characters.';
    return next;
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      pushToast({ variant: 'error', title: 'Please review the form', message: 'Some required details are missing.' });
      return;
    }

    setSubmitting(true);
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
        photoUrl: photo,
      });
      supportingDocs.forEach((document) =>
        addVerificationDocument({ name: document.name, type: document.type, status: 'Submitted' })
      );
      setVerificationStatus(
        'PENDING',
        'Registration details updated in this demonstration. Awaiting mock administrator review.'
      );
      setSubmitting(false);
      pushToast({
        variant: 'success',
        title: 'Registration submitted',
        message: 'Your details are ready for mock verification review.',
      });
      navigate('/verification');
    }, 700);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Onboarding"
        title="Nutritionist registration"
        description="Complete your professional profile for clinical nutrition review. This demonstration does not upload documents to a server."
        icon={<BadgeCheck className="w-5 h-5" />}
        actions={<Button variant="outline" size="sm" onClick={() => navigate('/verification')}>View verification</Button>}
      />

      <div className="rounded-lg border border-mint/40 bg-mint-soft/40 px-4 py-3">
        <p className="text-xs text-ink leading-relaxed">
          <span className="font-semibold">Frontend demonstration:</span> fields validate locally and the submitted
          values update mock state only. No real identity verification or document storage occurs.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        <section className="earth-card p-5 space-y-4">
          <SectionHeading title="Personal details" subtitle="How patients and administrators will identify you." />
          <div className="flex flex-col sm:flex-row items-start gap-5">
            <div className="flex flex-col items-center gap-2">
              {photo ? (
                <img src={photo} alt="Profile photograph preview" className="w-20 h-20 rounded-full object-cover border border-surface-border" />
              ) : (
                <Avatar initials={nutritionist.avatar} size="lg" />
              )}
              <label className="inline-flex items-center gap-1.5 rounded-md border border-surface-border bg-white px-2.5 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-base cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5 text-teal" /> Profile photograph
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(event) => handlePhoto(event.target.files?.[0])}
                />
              </label>
              {photoName && <p className="text-[10px] text-ink-muted max-w-[10rem] truncate">{photoName}</p>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 w-full">
              <Input label="Full name" name="fullName" value={form.fullName} onChange={(event) => setField('fullName', event.target.value)} error={errors.fullName} />
              <Input label="Email address" name="email" type="email" value={form.email} onChange={(event) => setField('email', event.target.value)} error={errors.email} />
              <Input label="Mobile number" name="mobile" value={form.mobile} onChange={(event) => setField('mobile', event.target.value)} error={errors.mobile} />
              <Input label="Consultation languages" name="languages" value={form.languages} onChange={(event) => setField('languages', event.target.value)} error={errors.languages} helperText="Separate languages with commas." />
            </div>
          </div>
        </section>

        <section className="earth-card p-5 space-y-4">
          <SectionHeading title="Professional credentials" subtitle="Clinical specialization, education and registration." />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Professional specialization" name="specialization" value={form.specialization} onChange={(event) => setField('specialization', event.target.value)} error={errors.specialization} />
            <Input label="Years of experience" name="experienceYears" type="number" min={0} max={60} value={form.experienceYears} onChange={(event) => setField('experienceYears', event.target.value)} error={errors.experienceYears} />
            <Input label="Educational qualifications" name="qualifications" value={form.qualifications} onChange={(event) => setField('qualifications', event.target.value)} error={errors.qualifications} />
            <Input label="Nutrition or dietetics certifications" name="certifications" value={form.certifications} onChange={(event) => setField('certifications', event.target.value)} error={errors.certifications} />
            <Input label="Registration or professional ID" name="registrationNumber" value={form.registrationNumber} onChange={(event) => setField('registrationNumber', event.target.value)} error={errors.registrationNumber} />
            <Input label="Clinic or organization" name="clinic" value={form.clinic} onChange={(event) => setField('clinic', event.target.value)} error={errors.clinic} />
          </div>
        </section>

        <section className="earth-card p-5 space-y-4">
          <SectionHeading title="Professional biography" subtitle="A short summary shown on your nutritionist profile." />
          <div>
            <label htmlFor="bio" className="block text-xs font-semibold text-ink uppercase tracking-wider">
              Biography
            </label>
            <textarea
              id="bio"
              rows={4}
              value={form.bio}
              onChange={(event) => setField('bio', event.target.value)}
              className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                errors.bio ? 'border-state-error' : 'border-surface-border focus:border-teal'
              }`}
              placeholder="Describe your clinical focus, approach and patient population."
            />
            {errors.bio && <p className="text-xs text-state-error font-medium mt-1">{errors.bio}</p>}
          </div>
        </section>

        <section className="earth-card p-5 space-y-4">
          <SectionHeading title="Supporting documents" subtitle="Mock upload only — files are not transmitted." />
          <label className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-dashed border-surface-border bg-surface-base/60 px-4 py-4 cursor-pointer hover:border-mint">
            <span className="flex items-center gap-2.5">
              <Upload className="w-4 h-4 text-teal" />
              <span>
                <span className="block text-sm font-medium text-ink">Upload supporting documents</span>
                <span className="block text-[11px] text-ink-muted">Certificates, registration proof or identity documents.</span>
              </span>
            </span>
            <span className="text-[11px] font-medium text-teal">Choose files</span>
            <input type="file" multiple className="sr-only" onChange={(event) => handleDocuments(event.target.files)} />
          </label>

          {supportingDocs.length > 0 && (
            <ul className="divide-y divide-surface-border rounded-lg border border-surface-border overflow-hidden">
              {supportingDocs.map((document, index) => (
                <li key={`${document.name}-${index}`} className="flex items-center gap-2 px-3 py-2.5 bg-white">
                  <FileText className="w-4 h-4 text-teal shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-ink truncate">{document.name}</p>
                    <p className="text-[10px] text-ink-muted">{document.type}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSupportingDocs((prev) => prev.filter((_, i) => i !== index))}
                    className="p-1.5 rounded-md text-state-error hover:bg-red-50 cursor-pointer"
                    aria-label={`Remove ${document.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <DemoNotice compact>
            Files listed here are stored in local component state only. Refreshing the page resets them.
          </DemoNotice>
        </section>

        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <p className="text-[11px] text-ink-muted">
            Submitting updates the mock verification status to “Pending Verification”.
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => navigate('/dashboard')}>Cancel</Button>
            <Button type="submit" isLoading={submitting}>Submit for verification</Button>
          </div>
        </div>
      </form>
    </div>
  );
};
