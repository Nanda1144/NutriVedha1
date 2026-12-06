import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BadgeCheck, FileText, ImagePlus, Upload, X } from 'lucide-react';
import { Button, Input, Select, useToastStore } from '@shared';
import { useFitnessStore } from '../../../store/useFitnessStore';
import type { FitnessRole } from '../../../types';
import { Avatar, DemoNotice, PageHeader, SectionHeading } from '../../../components/FitnessUI';

interface RegistrationForm {
  fullName: string;
  email: string;
  mobile: string;
  designation: string;
  languages: string;
  bio: string;
  gymName: string;
  gymAddress: string;
  gymCity: string;
  gymContact: string;
  gymHours: string;
  gymFacilities: string;
  gymEquipment: string;
  gymTrainingPrograms: string;
  gymLogo: string;
  trainerExperience: string;
  trainerSpecializations: string;
  trainerCertifications: string;
  trainerModes: string;
  trainerFees: string;
  trainerAvailability: string;
}

interface PendingDocument {
  name: string;
  type: string;
}

const roleOptions = [
  { value: 'GYM_OWNER', label: 'Gym Owner' },
  { value: 'FITNESS_TRAINER', label: 'Fitness Trainer' },
];

export const FitnessRegistration: React.FC = () => {
  const navigate = useNavigate();
  const pushToast = useToastStore((state) => state.push);
  const currentRole = useFitnessStore((state) => state.currentRole);
  const profiles = useFitnessStore((state) => state.profiles);
  const gym = useFitnessStore((state) => state.gym);
  const updateGym = useFitnessStore((state) => state.updateGym);
  const switchRole = useFitnessStore((state) => state.switchRole);
  const updatePartner = useFitnessStore((state) => state.updatePartner);
  const setVerificationStatus = useFitnessStore((state) => state.setVerificationStatus);
  const addVerificationDocument = useFitnessStore((state) => state.addVerificationDocument);

  const [role, setRole] = useState<FitnessRole>(currentRole);
  const source = profiles[role];

  const [form, setForm] = useState<RegistrationForm>({
    fullName: source.fullName,
    email: source.email,
    mobile: source.mobile,
    designation: source.designation,
    languages: source.languages.join(', '),
    bio: source.bio,
    gymName: gym.name,
    gymAddress: `${gym.addressLine}, ${gym.city}`,
    gymCity: gym.city,
    gymContact: gym.phone,
    gymHours: gym.openingHours,
    gymFacilities: gym.facilities.join(', '),
    gymEquipment: gym.equipment.join(', '),
    gymTrainingPrograms: gym.trainingPrograms.join(', '),
    gymLogo: gym.logo ?? '',
    trainerExperience: String(source.experienceYears ?? 0),
    trainerSpecializations: (source.specializations ?? []).join(', '),
    trainerCertifications: source.certifications ?? '',
    trainerModes: (source.trainingModes ?? []).join(', '),
    trainerFees: source.trainingFees ?? '',
    trainerAvailability: source.availability ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<string | undefined>(source.photoUrl);
  const [photoName, setPhotoName] = useState('');
  const [docs, setDocs] = useState<PendingDocument[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const setField = (key: keyof RegistrationForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const changeRole = (next: FitnessRole) => {
    setRole(next);
    const profile = profiles[next];
    setForm((prev) => ({
      ...prev,
      fullName: profile.fullName,
      email: profile.email,
      mobile: profile.mobile,
      designation: profile.designation,
      languages: profile.languages.join(', '),
      bio: profile.bio,
      trainerExperience: String(profile.experienceYears ?? 0),
      trainerSpecializations: (profile.specializations ?? []).join(', '),
      trainerCertifications: profile.certifications ?? '',
      trainerModes: (profile.trainingModes ?? []).join(', '),
      trainerFees: profile.trainingFees ?? '',
      trainerAvailability: profile.availability ?? '',
    }));
    setPhoto(profile.photoUrl);
    setPhotoName('');
    setErrors({});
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
    setDocs((prev) => [...prev, ...next]);
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.fullName.trim()) next.fullName = 'Full name is required.';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) next.email = 'Enter a valid email address.';
    if (!/^[+\d][\d\s-]{7,}$/.test(form.mobile)) next.mobile = 'Enter a valid mobile number.';
    if (!form.designation.trim()) next.designation = 'Professional designation is required.';
    if (!form.languages.trim()) next.languages = 'Add at least one language.';
    if (form.bio.trim().length < 40) next.bio = 'Add a professional biography of at least 40 characters.';
    if (role === 'GYM_OWNER') {
      if (!form.gymName.trim()) next.gymName = 'Gym name is required.';
      if (!form.gymAddress.trim()) next.gymAddress = 'Gym address is required.';
      if (!form.gymContact.trim()) next.gymContact = 'Add a gym contact number.';
      if (!form.gymHours.trim()) next.gymHours = 'Add operating hours.';
      if (!form.gymFacilities.trim()) next.gymFacilities = 'List at least one facility.';
    } else {
      if (!form.trainerExperience || Number(form.trainerExperience) < 0) {
        next.trainerExperience = 'Enter years of experience.';
      }
      if (!form.trainerSpecializations.trim()) next.trainerSpecializations = 'Add at least one specialization.';
      if (!form.trainerCertifications.trim()) next.trainerCertifications = 'List your certifications.';
      if (!form.trainerModes.trim()) next.trainerModes = 'Select at least one training mode.';
    }
    return next;
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const next = validate();
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Please review the form', message: 'Some required details are missing.' });
      return;
    }
    setSubmitting(true);
    window.setTimeout(() => {
      const profilePatch: Parameters<typeof updatePartner>[1] = {
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        mobile: form.mobile.trim(),
        designation: form.designation.trim(),
        languages: form.languages.split(',').map((item) => item.trim()).filter(Boolean),
        bio: form.bio.trim(),
        photoUrl: photo,
      };
      if (role === 'FITNESS_TRAINER') {
        profilePatch.experienceYears = form.trainerExperience ? Number(form.trainerExperience) : undefined;
        profilePatch.specializations = form.trainerSpecializations.split(',').map((item) => item.trim()).filter(Boolean);
        profilePatch.certifications = form.trainerCertifications.trim();
        profilePatch.trainingModes = form.trainerModes.split(',').map((item) => item.trim()).filter(Boolean);
        profilePatch.trainingFees = form.trainerFees.trim();
        profilePatch.availability = form.trainerAvailability.trim();
      }
      updatePartner(role, profilePatch);
      if (role === 'GYM_OWNER') {
        updateGym({
          name: form.gymName.trim(),
          addressLine: form.gymAddress.trim(),
          city: form.gymCity.trim(),
          phone: form.gymContact.trim(),
          openingHours: form.gymHours.trim(),
          facilities: form.gymFacilities.split(',').map((item) => item.trim()).filter(Boolean),
          equipment: form.gymEquipment.split(',').map((item) => item.trim()).filter(Boolean),
          trainingPrograms: form.gymTrainingPrograms.split(',').map((item) => item.trim()).filter(Boolean),
          logo: form.gymLogo.trim(),
        });
      }
      docs.forEach((document) =>
        addVerificationDocument(role, { name: document.name, type: document.type, status: 'Submitted' })
      );
      setVerificationStatus(
        role,
        'PENDING',
        'Registration details submitted in this demonstration. Awaiting mock administrator review.'
      );
      switchRole(role);
      setSubmitting(false);
      pushToast({
        variant: 'success',
        title: 'Registration submitted',
        message: 'Your partner details are ready for mock verification review.',
      });
      navigate('/verification');
    }, 700);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Onboarding"
        title="Fitness partner registration"
        description="Complete your partner profile for gym or trainer verification. No documents are uploaded to a server in this demo."
        icon={<BadgeCheck className="w-5 h-5" />}
        actions={<Button variant="outline" size="sm" onClick={() => navigate('/verification')}>View verification</Button>}
      />

      <div className="rounded-lg border border-mint/40 bg-mint-soft/40 px-4 py-3">
        <p className="text-xs text-ink leading-relaxed">
          <span className="font-semibold">Frontend demonstration:</span> fields validate locally and submitting updates
          mock state only. No real identity verification or document storage occurs.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        <section className="earth-card p-5 space-y-4">
          <SectionHeading title="Partner role" subtitle="Choose how you will operate within the fitness partner portal." />
          <Select
            label="I am registering as"
            value={role}
            onChange={(event) => changeRole(event.target.value as FitnessRole)}
            options={roleOptions}
          />
          {role === 'FITNESS_TRAINER' && (
            <p className="text-[11px] text-ink-muted">
              Trainer accounts only see members assigned to them. The gym owner manages trainer assignments.
            </p>
          )}
        </section>

        <section className="earth-card p-5 space-y-4">
          <SectionHeading title="Partner details" subtitle="How members and administrators will identify you." />
          <div className="flex flex-col sm:flex-row items-start gap-5">
            <div className="flex flex-col items-center gap-2">
              {photo ? (
                <img src={photo} alt="Profile photograph preview" className="w-20 h-20 rounded-full object-cover border border-surface-border" />
              ) : (
                <Avatar initials={source.avatar} size="lg" />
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
              <Input label="Full name" value={form.fullName} onChange={(event) => setField('fullName', event.target.value)} error={errors.fullName} />
              <Input label="Email address" type="email" value={form.email} onChange={(event) => setField('email', event.target.value)} error={errors.email} />
              <Input label="Mobile number" value={form.mobile} onChange={(event) => setField('mobile', event.target.value)} error={errors.mobile} />
              <Input label="Designation" value={form.designation} onChange={(event) => setField('designation', event.target.value)} error={errors.designation} />
              <Input label="Languages" value={form.languages} onChange={(event) => setField('languages', event.target.value)} error={errors.languages} helperText="Separate languages with commas." />
            </div>
          </div>
        </section>

        <section className="earth-card p-5 space-y-4">
          <SectionHeading title="Professional biography" subtitle="A short summary shown on your partner profile." />
          <div>
            <label htmlFor="partner-bio" className="block text-xs font-semibold text-ink uppercase tracking-wider">
              Biography
            </label>
            <textarea
              id="partner-bio"
              rows={4}
              value={form.bio}
              onChange={(event) => setField('bio', event.target.value)}
              className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                errors.bio ? 'border-state-error' : 'border-surface-border focus:border-teal'
              }`}
              placeholder="Describe your coaching approach, facility or member population."
            />
            {errors.bio && <p className="text-xs text-state-error font-medium mt-1">{errors.bio}</p>}
          </div>
        </section>

        {role === 'GYM_OWNER' ? (
          <section className="earth-card p-5 space-y-4">
            <SectionHeading title="Gym details" subtitle="Facility information shown on the public gym profile." />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Gym name" value={form.gymName} onChange={(event) => setField('gymName', event.target.value)} error={errors.gymName} />
              <Input label="Contact number" value={form.gymContact} onChange={(event) => setField('gymContact', event.target.value)} error={errors.gymContact} />
              <Input label="City" value={form.gymCity} onChange={(event) => setField('gymCity', event.target.value)} />
              <Input label="Gym logo URL" value={form.gymLogo} onChange={(event) => setField('gymLogo', event.target.value)} helperText="Optional image URL for the gym logo." />
            </div>
            <Input label="Gym address" value={form.gymAddress} onChange={(event) => setField('gymAddress', event.target.value)} error={errors.gymAddress} />
            <Input label="Operating hours" value={form.gymHours} onChange={(event) => setField('gymHours', event.target.value)} error={errors.gymHours} />
            <Input label="Facilities" value={form.gymFacilities} onChange={(event) => setField('gymFacilities', event.target.value)} error={errors.gymFacilities} helperText="Separate facilities with commas." />
            <Input label="Available equipment" value={form.gymEquipment} onChange={(event) => setField('gymEquipment', event.target.value)} helperText="Separate equipment items with commas." />
            <Input label="Training programs" value={form.gymTrainingPrograms} onChange={(event) => setField('gymTrainingPrograms', event.target.value)} helperText="Separate programs with commas." />
          </section>
        ) : (
          <section className="earth-card p-5 space-y-4">
            <SectionHeading title="Trainer professional details" subtitle="Qualifications and availability for independent trainers." />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Years of experience" type="number" min={0} value={form.trainerExperience} onChange={(event) => setField('trainerExperience', event.target.value)} error={errors.trainerExperience} />
              <Input label="Training fees" value={form.trainerFees} onChange={(event) => setField('trainerFees', event.target.value)} helperText="e.g. INR 1,200 / session." />
            </div>
            <Input label="Specializations" value={form.trainerSpecializations} onChange={(event) => setField('trainerSpecializations', event.target.value)} error={errors.trainerSpecializations} helperText="Separate specializations with commas." />
            <Input label="Certifications" value={form.trainerCertifications} onChange={(event) => setField('trainerCertifications', event.target.value)} error={errors.trainerCertifications} />
            <Input label="Training modes" value={form.trainerModes} onChange={(event) => setField('trainerModes', event.target.value)} error={errors.trainerModes} helperText="e.g. Online, Offline, Group, One-to-one." />
            <Input label="Availability" value={form.trainerAvailability} onChange={(event) => setField('trainerAvailability', event.target.value)} helperText="Days and time window." />
          </section>
        )}

        <section className="earth-card p-5 space-y-4">
          <SectionHeading title="Supporting documents" subtitle="Mock upload only - files are not transmitted." />
          <label className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-dashed border-surface-border bg-surface-base/60 px-4 py-4 cursor-pointer hover:border-mint">
            <span className="flex items-center gap-2.5">
              <Upload className="w-4 h-4 text-teal" />
              <span>
                <span className="block text-sm font-medium text-ink">Upload supporting documents</span>
                <span className="block text-[11px] text-ink-muted">Certifications, business registration or identity documents.</span>
              </span>
            </span>
            <span className="text-[11px] font-medium text-teal">Choose files</span>
            <input type="file" multiple className="sr-only" onChange={(event) => handleDocuments(event.target.files)} />
          </label>

          {docs.length > 0 && (
            <ul className="divide-y divide-surface-border rounded-lg border border-surface-border overflow-hidden">
              {docs.map((document, index) => (
                <li key={`${document.name}-${index}`} className="flex items-center gap-2 px-3 py-2.5 bg-white">
                  <FileText className="w-4 h-4 text-teal shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-ink truncate">{document.name}</p>
                    <p className="text-[10px] text-ink-muted">{document.type}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDocs((prev) => prev.filter((_, i) => i !== index))}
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
          <p className="text-[11px] text-ink-muted">Submitting sets the mock verification status to "Pending Verification".</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => navigate('/dashboard')}>Cancel</Button>
            <Button type="submit" isLoading={submitting}>Submit for verification</Button>
          </div>
        </div>
      </form>
    </div>
  );
};
