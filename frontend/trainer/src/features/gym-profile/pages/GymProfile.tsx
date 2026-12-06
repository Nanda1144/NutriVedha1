import React, { useState } from 'react';
import { Building2, Clock, Eye, ImagePlus, MapPin, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { Button, Input, Modal, useToastStore } from '@shared';
import { useFitnessStore } from '../../../store/useFitnessStore';
import { formatDate } from '../../../services/fitnessMockData';
import {
  DemoNotice,
  Field,
  PageHeader,
  SectionHeading,
  VerificationBadge,
} from '../../../components/FitnessUI';

interface GymForm {
  name: string;
  ownerName: string;
  email: string;
  phone: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  description: string;
  facilities: string;
  equipment: string;
  trainingPrograms: string;
  openingHours: string;
  foundedYear: string;
  logo: string;
}

export const GymProfile: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const gym = useFitnessStore((state) => state.gym);
  const updateGym = useFitnessStore((state) => state.updateGym);

  const [form, setForm] = useState<GymForm>({
    name: gym.name,
    ownerName: gym.ownerName,
    email: gym.email,
    phone: gym.phone,
    addressLine: gym.addressLine,
    city: gym.city,
    state: gym.state,
    pincode: gym.pincode,
    description: gym.description,
    facilities: gym.facilities.join(', '),
    equipment: gym.equipment.join(', '),
    trainingPrograms: gym.trainingPrograms.join(', '),
    openingHours: gym.openingHours,
    foundedYear: String(gym.foundedYear),
    logo: gym.logo ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [photos, setPhotos] = useState<string[]>(gym.photos);
  const [photoInput, setPhotoInput] = useState('');
  const [facilityInput, setFacilityInput] = useState('');

  const setField = (key: keyof GymForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const facilityList = form.facilities.split(',').map((item) => item.trim()).filter(Boolean);

  const addFacility = () => {
    const value = facilityInput.trim();
    if (!value) return;
    if (facilityList.includes(value)) {
      pushToast({ variant: 'info', title: 'Facility exists', message: `${value} is already listed.` });
      return;
    }
    setField('facilities', [...facilityList, value].join(', '));
    setFacilityInput('');
  };

  const removeFacility = (value: string) => {
    setField('facilities', facilityList.filter((item) => item !== value).join(', '));
  };

  const addPhoto = () => {
    const value = photoInput.trim();
    if (!value) return;
    setPhotos((prev) => [...prev, value]);
    setPhotoInput('');
    pushToast({ variant: 'success', title: 'Photo added', message: 'The gym photo was added to the gallery.' });
  };

  const removePhoto = (value: string) => {
    setPhotos((prev) => prev.filter((item) => item !== value));
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Gym name is required.';
    if (!form.ownerName.trim()) next.ownerName = 'Owner name is required.';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) next.email = 'Enter a valid email address.';
    if (!/^[+\d][\d\s-]{7,}$/.test(form.phone)) next.phone = 'Enter a valid phone number.';
    if (!form.addressLine.trim()) next.addressLine = 'Address is required.';
    if (!/^\d{5,6}$/.test(form.pincode)) next.pincode = 'Enter a valid 5 or 6 digit pincode.';
    if (form.description.trim().length < 30) next.description = 'Add a description of at least 30 characters.';
    if (!form.openingHours.trim()) next.openingHours = 'Opening hours are required.';
    if (!form.foundedYear || Number(form.foundedYear) < 1900) next.foundedYear = 'Enter a valid year.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Check the gym profile', message: 'Some required details are missing.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      updateGym({
        name: form.name.trim(),
        ownerName: form.ownerName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        addressLine: form.addressLine.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        pincode: form.pincode.trim(),
        description: form.description.trim(),
        facilities: form.facilities.split(',').map((item) => item.trim()).filter(Boolean),
        equipment: form.equipment.split(',').map((item) => item.trim()).filter(Boolean),
        trainingPrograms: form.trainingPrograms.split(',').map((item) => item.trim()).filter(Boolean),
        openingHours: form.openingHours.trim(),
        foundedYear: Number(form.foundedYear),
        logo: form.logo.trim(),
        photos,
      });
      setSaving(false);
      pushToast({ variant: 'success', title: 'Gym profile updated', message: 'Studio details were saved.' });
    }, 450);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Gym profile"
        description="Manage the studio identity, facilities and contact details used across the fitness partner portal."
        icon={<Building2 className="w-5 h-5" />}
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" leftIcon={<Eye className="w-4 h-4" />} onClick={() => setPreviewOpen(true)}>
              Preview profile
            </Button>
            <VerificationBadge status={gym.verificationStatus} />
          </div>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="earth-card p-5 xl:col-span-2">
          <SectionHeading title="Studio details" subtitle="Shared with members and trainers in the demonstration." />
          <form onSubmit={submit} className="space-y-4 mt-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Gym name" value={form.name} onChange={(event) => setField('name', event.target.value)} error={errors.name} />
              <Input label="Owner name" value={form.ownerName} onChange={(event) => setField('ownerName', event.target.value)} error={errors.ownerName} />
              <Input label="Email" type="email" value={form.email} onChange={(event) => setField('email', event.target.value)} error={errors.email} />
              <Input label="Phone" value={form.phone} onChange={(event) => setField('phone', event.target.value)} error={errors.phone} />
              <Input label="Address line" value={form.addressLine} onChange={(event) => setField('addressLine', event.target.value)} error={errors.addressLine} />
              <div className="grid grid-cols-3 gap-3">
                <Input label="City" value={form.city} onChange={(event) => setField('city', event.target.value)} />
                <Input label="State" value={form.state} onChange={(event) => setField('state', event.target.value)} />
                <Input label="Pincode" value={form.pincode} onChange={(event) => setField('pincode', event.target.value)} error={errors.pincode} />
              </div>
              <Input label="Founded year" type="number" min={1900} max={2100} value={form.foundedYear} onChange={(event) => setField('foundedYear', event.target.value)} error={errors.foundedYear} />
              <Input label="Opening hours" value={form.openingHours} onChange={(event) => setField('openingHours', event.target.value)} error={errors.openingHours} />
            </div>
            <Input label="Gym logo URL" value={form.logo} onChange={(event) => setField('logo', event.target.value)} helperText="Optional image URL shown on the public profile." />
            <div>
              <p className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Facilities</p>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {facilityList.map((facility) => (
                  <span key={facility} className="inline-flex items-center gap-1 rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">
                    {facility}
                    <button
                      type="button"
                      onClick={() => removeFacility(facility)}
                      className="text-forest/70 hover:text-forest cursor-pointer"
                      aria-label={`Remove ${facility}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {facilityList.length === 0 && <span className="text-[11px] text-ink-muted">No facilities listed.</span>}
              </div>
              <div className="flex gap-2">
                <input
                  value={facilityInput}
                  onChange={(event) => setFacilityInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addFacility();
                    }
                  }}
                  placeholder="Add a facility"
                  aria-label="Add facility"
                  className="flex-1 rounded-md border border-surface-border bg-white px-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none"
                />
                <Button type="button" size="sm" variant="outline" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={addFacility}>Add</Button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Available equipment" value={form.equipment} onChange={(event) => setField('equipment', event.target.value)} helperText="Separate with commas." />
              <Input label="Training programs" value={form.trainingPrograms} onChange={(event) => setField('trainingPrograms', event.target.value)} helperText="Separate with commas." />
            </div>
            <div>
              <p className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Gym photographs</p>
              {photos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-2">
                  {photos.map((photo) => (
                    <div key={photo} className="relative rounded-md overflow-hidden border border-surface-border group">
                      <img src={photo} alt="Gym" className="w-full h-20 object-cover" />
                      <button
                        type="button"
                        onClick={() => removePhoto(photo)}
                        className="absolute top-1 right-1 p-1 rounded bg-white/90 text-state-error hover:bg-white cursor-pointer"
                        aria-label="Remove photo"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <input
                  value={photoInput}
                  onChange={(event) => setPhotoInput(event.target.value)}
                  placeholder="Paste an image URL"
                  aria-label="Add gym photograph URL"
                  className="flex-1 rounded-md border border-surface-border bg-white px-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none"
                />
                <Button type="button" size="sm" variant="outline" leftIcon={<ImagePlus className="w-3.5 h-3.5" />} onClick={addPhoto}>Add photo</Button>
              </div>
            </div>
            <div>
              <label htmlFor="gym-description" className="block text-xs font-semibold text-ink uppercase tracking-wider">
                Description
              </label>
              <textarea
                id="gym-description"
                rows={3}
                value={form.description}
                onChange={(event) => setField('description', event.target.value)}
                className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                  errors.description ? 'border-state-error' : 'border-surface-border focus:border-teal'
                }`}
              />
              {errors.description && <p className="text-xs text-state-error font-medium mt-1">{errors.description}</p>}
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" isLoading={saving}>Save gym profile</Button>
            </div>
          </form>
        </section>

        <div className="space-y-4">
          <section className="earth-card p-5">
            <SectionHeading title="Studio summary" subtitle="Current saved details" />
            <div className="mt-4 space-y-3">
              <Field label="Gym" value={gym.name} />
              <Field label="Owner" value={gym.ownerName} />
              <Field label="Contact" value={`${gym.phone} - ${gym.email}`} />
              <Field label="Address" value={`${gym.addressLine}, ${gym.city}, ${gym.state} ${gym.pincode}`} />
              <Field label="Opening hours" value={gym.openingHours} />
              <Field label="Founded" value={gym.foundedYear} />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {gym.facilities.map((facility) => (
                <span key={facility} className="rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">
                  {facility}
                </span>
              ))}
            </div>
          </section>

          <section className="earth-card p-5">
            <SectionHeading title="Verification" subtitle="Facility documents" />
            <div className="flex items-center gap-2 mt-3">
              <ShieldCheck className="w-4 h-4 text-teal" aria-hidden="true" />
              <VerificationBadge status={gym.verificationStatus} />
            </div>
            <p className="text-[11px] text-ink-muted mt-2">{gym.verificationRemarks}</p>
            <ul className="mt-3 space-y-2">
              {gym.documents.map((document) => (
                <li key={document.id} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-ink truncate">{document.name}</span>
                  <span className="text-ink-muted shrink-0">{formatDate(document.uploadedAt)}</span>
                </li>
              ))}
            </ul>
          </section>

          <DemoNotice compact>
            The gym profile is demonstration data. Facility documents are not actually uploaded or verified.
          </DemoNotice>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-[11px] text-ink-muted">
        <span className="inline-flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-teal" /> {gym.city}, {gym.state}</span>
        <span className="inline-flex items-center gap-1.5"><Clock className="w-3.5 h-3.5 text-teal" /> {gym.openingHours}</span>
      </div>

      <Modal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Public gym profile preview"
        description="How the studio profile appears to prospective members in this demonstration."
        maxWidth="2xl"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            {gym.logo ? (
              <img src={gym.logo} alt="" className="w-14 h-14 rounded-lg object-cover border border-surface-border" />
            ) : (
              <div className="w-14 h-14 rounded-lg bg-forest text-white flex items-center justify-center">
                <Building2 className="w-6 h-6" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-base font-display font-semibold text-ink">{gym.name}</p>
              <p className="text-[11px] text-ink-muted">{gym.addressLine}, {gym.city}, {gym.state} {gym.pincode}</p>
              <div className="mt-1.5"><VerificationBadge status={gym.verificationStatus} /></div>
            </div>
          </div>
          <p className="text-sm text-ink leading-relaxed">{gym.description}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-md bg-surface-base p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted">Contact</p>
              <p className="mt-0.5 text-ink">{gym.phone}</p>
              <p className="text-ink-muted">{gym.email}</p>
            </div>
            <div className="rounded-md bg-surface-base p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted">Opening hours</p>
              <p className="mt-0.5 text-ink">{gym.openingHours}</p>
            </div>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Facilities</p>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {gym.facilities.map((item) => (
                <span key={item} className="rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">{item}</span>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Equipment</p>
              <p className="text-xs text-ink mt-1">{gym.equipment.join(', ') || 'Not listed'}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Training programs</p>
              <p className="text-xs text-ink mt-1">{gym.trainingPrograms.join(', ') || 'Not listed'}</p>
            </div>
          </div>
          {gym.photos.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {gym.photos.map((photo) => (
                <img key={photo} src={photo} alt="Gym facility" className="w-full h-24 object-cover rounded-md border border-surface-border" />
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
