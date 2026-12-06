import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  Building2,
  Camera,
  Clock3,
  Eye,
  IndianRupee,
  Languages,
  MapPin,
  Pencil,
  Save,
  Stethoscope,
  X,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { Select } from '@shared';
import { Modal } from '@shared';
import { Badge } from '@shared';
import {
  DemoNotice,
  DetailRow,
  DoctorAvatar,
  DoctorPageHeader,
  SectionHeading,
  VerificationStatusBadge,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { APP_URLS } from '@shared/config/runtime';
import { ConsultationMode } from '../../types';
import { SPECIALIZATIONS, formatCurrency } from '../../services/doctorMockData';
import { readFileAsDataUrl } from '../../utils';

const MODES: ConsultationMode[] = ['Video', 'In-Clinic', 'Chat'];

interface EditState {
  fullName: string;
  mobile: string;
  email: string;
  specialization: string;
  qualifications: string;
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

export const DoctorProfilePage: React.FC = () => {
  const profile = useDoctorStore((s) => s.profile);
  const verification = useDoctorStore((s) => s.verification);
  const updateProfile = useDoctorStore((s) => s.updateProfile);
  const push = useToastStore((s) => s.push);

  const [editing, setEditing] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const photoInput = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<EditState>({
    fullName: profile.fullName,
    mobile: profile.mobile,
    email: profile.email,
    specialization: profile.specialization,
    qualifications: profile.qualifications,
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

  const set = (key: keyof EditState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const startEditing = () => {
    setForm({
      fullName: profile.fullName,
      mobile: profile.mobile,
      email: profile.email,
      specialization: profile.specialization,
      qualifications: profile.qualifications,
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
    setEditing(true);
  };

  const handlePhoto = async (file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      updateProfile({ avatarUrl: dataUrl });
      push({ variant: 'success', title: 'Photograph updated', message: 'Preview updated locally in the browser.' });
    } catch {
      push({ variant: 'error', title: 'Could not read image', message: 'Choose a valid JPG or PNG file.' });
    }
  };

  const handleSave = () => {
    const next: Record<string, string> = {};
    if (!form.fullName.trim()) next.fullName = 'Full name is required.';
    if (!form.mobile.trim()) next.mobile = 'Mobile number is required.';
    if (!form.bio.trim() || form.bio.trim().length < 40) next.bio = 'Write at least 40 characters.';
    if (!form.consultationFee || Number(form.consultationFee) <= 0) next.consultationFee = 'Enter a valid fee.';
    if (form.consultationModes.length === 0) next.consultationModes = 'Select at least one mode.';
    if (Object.keys(next).length) {
      setErrors(next);
      push({ variant: 'error', title: 'Could not save', message: 'Please fix the highlighted fields.' });
      return;
    }
    updateProfile({
      fullName: form.fullName.trim(),
      mobile: form.mobile.trim(),
      email: form.email.trim(),
      specialization: form.specialization,
      qualifications: form.qualifications.trim(),
      experienceYears: Number(form.experienceYears) || 0,
      hospital: form.hospital.trim(),
      clinicAddress: form.clinicAddress.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      languages: form.languages.split(',').map((l) => l.trim()).filter(Boolean),
      bio: form.bio.trim(),
      consultationFee: Number(form.consultationFee),
      workingHours: form.workingHours.trim(),
      consultationModes: form.consultationModes,
    });
    setEditing(false);
    push({ variant: 'success', title: 'Profile updated', message: 'Your professional profile changes were saved in this demo.' });
  };

  const toggleMode = (mode: ConsultationMode) => {
    setForm((prev) => ({
      ...prev,
      consultationModes: prev.consultationModes.includes(mode)
        ? prev.consultationModes.filter((m) => m !== mode)
        : [...prev.consultationModes, mode],
    }));
  };

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Professional profile"
        title="My profile"
        subtitle="Manage the professional details patients see after verification."
        actions={
          <>
            <Button variant="outline" size="sm" leftIcon={<Eye className="w-3.5 h-3.5" />} onClick={() => setPreviewOpen(true)}>
              Preview public profile
            </Button>
            {editing ? (
              <>
                <Button variant="outline" size="sm" leftIcon={<X className="w-3.5 h-3.5" />} onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button size="sm" leftIcon={<Save className="w-3.5 h-3.5" />} onClick={handleSave}>
                  Save changes
                </Button>
              </>
            ) : (
              <Button size="sm" leftIcon={<Pencil className="w-3.5 h-3.5" />} onClick={startEditing}>
                Edit profile
              </Button>
            )}
          </>
        }
      />

      <div className="mb-4">
        <DemoNotice>
          Profile changes are stored in browser memory only. Verification badges reflect the mock verification status.
        </DemoNotice>
      </div>

      <Card className="mb-4">
        <div className="flex flex-col sm:flex-row items-start gap-4">
          <div className="relative">
            <DoctorAvatar name={profile.fullName} src={profile.avatarUrl} size="lg" />
            <button
              onClick={() => photoInput.current?.click()}
              className="absolute -bottom-1 -right-1 p-1.5 rounded-full bg-forest text-white border-2 border-white hover:bg-forest-hover transition-colors cursor-pointer"
              aria-label="Change profile photograph"
            >
              <Camera className="w-3 h-3" />
            </button>
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handlePhoto(e.target.files?.[0])}
            />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-display font-semibold text-ink">{profile.fullName}</h2>
              {verification.status === 'APPROVED' && (
                <Badge variant="success" size="sm">
                  <BadgeCheck className="w-3 h-3 mr-1" /> Verified (demo)
                </Badge>
              )}
              <VerificationStatusBadge status={verification.status} />
            </div>
            <p className="text-sm text-teal font-medium mt-0.5">{profile.specialization}</p>
            <p className="text-xs text-ink-muted mt-1">{profile.qualifications}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-ink-muted">
              <span className="flex items-center gap-1"><Building2 className="w-3.5 h-3.5" /> {profile.hospital}</span>
              <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {profile.clinicAddress}, {profile.city}</span>
              <span className="flex items-center gap-1"><Clock3 className="w-3.5 h-3.5" /> {profile.workingHours}</span>
            </div>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-1 gap-2 w-full sm:w-auto">
            <div className="rounded-sm bg-surface-base border border-surface-border px-3 py-2 text-center sm:text-left">
              <p className="text-[10px] uppercase tracking-wider font-semibold text-ink-muted">Experience</p>
              <p className="text-sm font-semibold text-ink">{profile.experienceYears} yrs</p>
            </div>
            <div className="rounded-sm bg-surface-base border border-surface-border px-3 py-2 text-center sm:text-left">
              <p className="text-[10px] uppercase tracking-wider font-semibold text-ink-muted">Consultation</p>
              <p className="text-sm font-semibold text-ink">{formatCurrency(profile.consultationFee)}</p>
            </div>
            <div className="rounded-sm bg-surface-base border border-surface-border px-3 py-2 text-center sm:text-left">
              <p className="text-[10px] uppercase tracking-wider font-semibold text-ink-muted">Modes</p>
              <p className="text-sm font-semibold text-ink">{profile.consultationModes.length}</p>
            </div>
          </div>
        </div>
      </Card>

      {editing ? (
        <Card>
          <SectionHeading title="Edit professional details" subtitle="Required fields are validated before saving" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input label="Full name" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} error={errors.fullName} />
            <Input label="Email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
            <Input label="Mobile" value={form.mobile} onChange={(e) => set('mobile', e.target.value)} error={errors.mobile} />
            <Select
              label="Specialization"
              value={form.specialization}
              onChange={(e) => set('specialization', e.target.value)}
              options={SPECIALIZATIONS.map((s) => ({ value: s, label: s }))}
            />
            <Input label="Qualifications" value={form.qualifications} onChange={(e) => set('qualifications', e.target.value)} />
            <Input label="Experience (years)" type="number" min={0} value={form.experienceYears} onChange={(e) => set('experienceYears', e.target.value)} />
            <Input label="Hospital / clinic" value={form.hospital} onChange={(e) => set('hospital', e.target.value)} />
            <Input label="Clinic address" value={form.clinicAddress} onChange={(e) => set('clinicAddress', e.target.value)} />
            <Input label="City" value={form.city} onChange={(e) => set('city', e.target.value)} />
            <Input label="State" value={form.state} onChange={(e) => set('state', e.target.value)} />
            <Input label="Languages" value={form.languages} onChange={(e) => set('languages', e.target.value)} helperText="Comma separated" />
            <Input label="Consultation fee (INR)" type="number" min={0} value={form.consultationFee} onChange={(e) => set('consultationFee', e.target.value)} error={errors.consultationFee} />
            <Input label="Working hours" value={form.workingHours} onChange={(e) => set('workingHours', e.target.value)} />
          </div>
          <div className="mt-4">
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Professional description</label>
            <textarea
              value={form.bio}
              onChange={(e) => set('bio', e.target.value)}
              rows={4}
              className={`w-full rounded-sm border bg-white px-3.5 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal ${
                errors.bio ? 'border-state-error' : 'border-surface-border'
              }`}
            />
            {errors.bio && <p className="text-xs text-state-error font-medium mt-1">{errors.bio}</p>}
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
                      active ? 'bg-forest text-white border-forest' : 'bg-white text-ink-muted border-surface-border hover:border-mint'
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
            {errors.consultationModes && <p className="text-xs text-state-error font-medium mt-1">{errors.consultationModes}</p>}
          </div>
          <div className="flex justify-end gap-2 mt-4 pt-3 border-t border-surface-border">
            <Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
            <Button leftIcon={<Save className="w-4 h-4" />} onClick={handleSave}>Save changes</Button>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <Card className="xl:col-span-2">
            <SectionHeading title="About my practice" subtitle="Patient-facing professional summary" />
            <p className="text-sm text-ink-muted leading-relaxed">{profile.bio}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 mt-4">
              <div>
                <DetailRow label="Registration no." value={profile.registrationNumber} />
                <DetailRow label="Registered year" value={profile.yearOfRegistration} />
                <DetailRow label="Medical council" value={profile.council} />
                <DetailRow label="Languages" value={profile.languages.join(', ')} />
              </div>
              <div>
                <DetailRow label="Hospital" value={profile.hospital} />
                <DetailRow label="Clinic" value={`${profile.clinicAddress}, ${profile.city}`} />
                <DetailRow label="Working hours" value={profile.workingHours} />
                <DetailRow label="Consultation fee" value={formatCurrency(profile.consultationFee)} />
              </div>
            </div>
          </Card>

          <div className="space-y-4">
            <Card>
              <SectionHeading title="Consultation modes" />
              <div className="flex flex-wrap gap-1.5">
                {profile.consultationModes.map((mode) => (
                  <Badge key={mode} variant="olive" size="sm">{mode}</Badge>
                ))}
              </div>
              <div className="mt-3 space-y-1.5 text-xs text-ink-muted">
                <p className="flex items-center gap-1.5"><Languages className="w-3.5 h-3.5" /> {profile.languages.join(' · ')}</p>
                <p className="flex items-center gap-1.5"><Stethoscope className="w-3.5 h-3.5" /> {profile.specialization}</p>
                <p className="flex items-center gap-1.5"><IndianRupee className="w-3.5 h-3.5" /> {formatCurrency(profile.consultationFee)} per consultation</p>
              </div>
            </Card>

            <Card>
              <SectionHeading title="Verification" subtitle="Badge visibility rule" />
              <div className="flex items-center gap-2">
                <VerificationStatusBadge status={verification.status} />
                {verification.status === 'APPROVED' && (
                  <span className="text-[11px] text-state-success flex items-center gap-1">
                    <BadgeCheck className="w-3.5 h-3.5" /> Badge shown
                  </span>
                )}
              </div>
              <p className="text-[11px] text-ink-muted mt-2">
                The verified badge appears on the public profile only when the mock verification status is approved.
              </p>
              <Link to="/doctor/verification" className="inline-block mt-3 text-[11px] font-medium text-teal hover:underline">
                View verification details
              </Link>
            </Card>

            <Card>
              <SectionHeading title="Documents" subtitle="Credential records" />
              <div className="space-y-2">
                {verification.requiredDocuments.slice(0, 4).map((doc) => (
                  <div key={doc} className="flex items-start gap-2 text-[11px] text-ink-muted">
                    <BadgeCheck className="w-3.5 h-3.5 text-teal shrink-0 mt-0.5" />
                    <span>{doc}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      <Modal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Public profile preview"
        description="Approximate patient-facing presentation (demonstration only)."
        maxWidth="2xl"
      >
        <div className="rounded-sm border border-surface-border overflow-hidden">
          <div className="bg-forest px-5 py-4 text-white">
            <div className="flex items-start gap-3">
              <DoctorAvatar name={profile.fullName} src={profile.avatarUrl} size="lg" />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg font-display font-semibold text-white">{profile.fullName}</h3>
                  {verification.status === 'APPROVED' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-white/15 text-[10px] font-semibold text-white border border-white/20">
                      <BadgeCheck className="w-3 h-3" /> Verified (demo)
                    </span>
                  )}
                </div>
                <p className="text-xs text-mint mt-0.5">{profile.specialization}</p>
                <p className="text-[11px] text-white/75 mt-0.5">{profile.qualifications}</p>
              </div>
            </div>
          </div>
          <div className="bg-white p-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center mb-4">
              <div className="rounded-sm bg-surface-base border border-surface-border p-2">
                <p className="text-[10px] text-ink-muted">Experience</p>
                <p className="text-sm font-semibold text-ink">{profile.experienceYears} yrs</p>
              </div>
              <div className="rounded-sm bg-surface-base border border-surface-border p-2">
                <p className="text-[10px] text-ink-muted">Fee</p>
                <p className="text-sm font-semibold text-ink">{formatCurrency(profile.consultationFee)}</p>
              </div>
              <div className="rounded-sm bg-surface-base border border-surface-border p-2">
                <p className="text-[10px] text-ink-muted">Languages</p>
                <p className="text-sm font-semibold text-ink">{profile.languages.length}</p>
              </div>
              <div className="rounded-sm bg-surface-base border border-surface-border p-2">
                <p className="text-[10px] text-ink-muted">Modes</p>
                <p className="text-sm font-semibold text-ink">{profile.consultationModes.length}</p>
              </div>
            </div>
            <p className="text-xs text-ink-muted leading-relaxed">{profile.bio}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 mt-3">
              <DetailRow label="Hospital" value={profile.hospital} />
              <DetailRow label="Clinic" value={`${profile.clinicAddress}, ${profile.city}`} />
              <DetailRow label="Working hours" value={profile.workingHours} />
              <DetailRow label="Registration" value={profile.registrationNumber} />
            </div>
            <div className="flex flex-wrap gap-2 mt-3">
              {profile.consultationModes.map((mode) => <Badge key={mode} variant="olive" size="sm">{mode}</Badge>)}
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setPreviewOpen(false)}>Close preview</Button>
              <a href={`${APP_URLS.user}/doctors/doc_001`} target="_blank" rel="noopener noreferrer">
                <Button>Open patient-facing listing</Button>
              </a>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
