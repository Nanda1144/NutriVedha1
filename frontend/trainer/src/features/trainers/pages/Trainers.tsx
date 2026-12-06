import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BicepsFlexed, Filter, Plus, Search, Star, UserPlus, Users, X } from 'lucide-react';
import { Button, EmptyState, Input, Modal, Select, useToastStore } from '@shared';
import { useFitnessStore } from '../../../store/useFitnessStore';
import type { FitnessTrainer, TrainerStatus } from '../../../types';
import { dateWithOffset, formatDate } from '../../../services/fitnessMockData';
import { Avatar, PageHeader, TrainerStatusBadge } from '../../../components/FitnessUI';

interface TrainerForm {
  name: string;
  email: string;
  phone: string;
  specialization: string;
  experienceYears: string;
  certifications: string;
  availability: string;
  status: TrainerStatus;
  bio: string;
}

const emptyForm: TrainerForm = {
  name: '',
  email: '',
  phone: '',
  specialization: '',
  experienceYears: '1',
  certifications: '',
  availability: 'Mon-Fri, 6:00 AM - 2:00 PM',
  status: 'Active',
  bio: '',
};

const statusOptions = [
  { value: 'Active', label: 'Active' },
  { value: 'On Leave', label: 'On Leave' },
  { value: 'Inactive', label: 'Inactive' },
];

const PAGE_SIZE = 6;

export const Trainers: React.FC = () => {
  const [searchParams] = useSearchParams();
  const pushToast = useToastStore((state) => state.push);
  const trainers = useFitnessStore((state) => state.trainers);
  const members = useFitnessStore((state) => state.members);
  const addTrainer = useFitnessStore((state) => state.addTrainer);
  const updateTrainer = useFitnessStore((state) => state.updateTrainer);
  const setTrainerStatus = useFitnessStore((state) => state.setTrainerStatus);
  const assignTrainer = useFitnessStore((state) => state.assignTrainer);
  const updateMember = useFitnessStore((state) => state.updateMember);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [specialization, setSpecialization] = useState('all');
  const [sort, setSort] = useState<'name' | 'experience' | 'rating'>('name');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(searchParams.get('new') === '1');
  const [editing, setEditing] = useState<FitnessTrainer | null>(null);
  const [form, setForm] = useState<TrainerForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [assigning, setAssigning] = useState<FitnessTrainer | null>(null);
  const [assignMemberId, setAssignMemberId] = useState('');

  useEffect(() => {
    setPage(1);
  }, [search, status, specialization, sort]);

  const specializations = useMemo(
    () => Array.from(new Set(trainers.map((trainer) => trainer.specialization))).sort(),
    [trainers]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = trainers.filter((trainer) => {
      const matchesSearch =
        !query ||
        trainer.name.toLowerCase().includes(query) ||
        trainer.specialization.toLowerCase().includes(query) ||
        trainer.email.toLowerCase().includes(query);
      return (
        matchesSearch &&
        (status === 'all' || trainer.status === status) &&
        (specialization === 'all' || trainer.specialization === specialization)
      );
    });
    return rows.sort((a, b) => {
      if (sort === 'experience') return b.experienceYears - a.experienceYears;
      if (sort === 'rating') return b.rating - a.rating;
      return a.name.localeCompare(b.name);
    });
  }, [trainers, search, status, specialization, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const assignedCount = (trainerId: string) =>
    members.filter((member) => member.assignedTrainerId === trainerId).length;

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (trainer: FitnessTrainer) => {
    setEditing(trainer);
    setForm({
      name: trainer.name,
      email: trainer.email,
      phone: trainer.phone,
      specialization: trainer.specialization,
      experienceYears: String(trainer.experienceYears),
      certifications: trainer.certifications,
      availability: trainer.availability,
      status: trainer.status,
      bio: trainer.bio,
    });
    setErrors({});
    setFormOpen(true);
  };

  const setField = (key: keyof TrainerForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value } as TrainerForm));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Trainer name is required.';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) next.email = 'Enter a valid email address.';
    if (!/^[+\d][\d\s-]{7,}$/.test(form.phone)) next.phone = 'Enter a valid phone number.';
    if (!form.specialization.trim()) next.specialization = 'Specialization is required.';
    if (!form.experienceYears || Number(form.experienceYears) < 0) next.experienceYears = 'Enter valid experience.';
    if (!form.certifications.trim()) next.certifications = 'Add at least one certification.';
    if (!form.bio.trim()) next.bio = 'Add a short trainer biography.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Check the trainer form', message: 'Some required details are missing.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      const payload = {
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        specialization: form.specialization.trim(),
        experienceYears: Number(form.experienceYears),
        certifications: form.certifications.trim(),
        availability: form.availability.trim(),
        status: form.status,
        bio: form.bio.trim(),
      };
      if (editing) {
        updateTrainer(editing.id, payload);
        pushToast({ variant: 'success', title: 'Trainer updated', message: `${payload.name} was updated.` });
      } else {
        addTrainer({ ...payload, rating: 4.5, joinedDate: dateWithOffset(0) });
        pushToast({ variant: 'success', title: 'Trainer added', message: `${payload.name} joined the studio roster.` });
      }
      setSaving(false);
      setFormOpen(false);
    }, 450);
  };

  const changeStatus = (trainer: FitnessTrainer, next: TrainerStatus) => {
    setTrainerStatus(trainer.id, next);
    pushToast({ variant: 'info', title: 'Trainer status updated', message: `${trainer.name} is now ${next}.` });
  };

  const openAssign = (trainer: FitnessTrainer) => {
    setAssigning(trainer);
    const candidates = members.filter((member) => member.assignedTrainerId !== trainer.id);
    setAssignMemberId(candidates[0]?.id ?? '');
  };

  const submitAssign = (event: React.FormEvent) => {
    event.preventDefault();
    if (!assigning || !assignMemberId) {
      pushToast({ variant: 'error', title: 'No member selected', message: 'Choose a member to assign to this trainer.' });
      return;
    }
    const member = members.find((item) => item.id === assignMemberId);
    assignTrainer(assignMemberId, assigning.id);
    pushToast({ variant: 'success', title: 'Member assigned', message: `${member?.name ?? 'Member'} is now coached by ${assigning.name}.` });
    setAssigning(null);
    setAssignMemberId('');
  };

  const unassign = (memberId: string, memberName: string) => {
    updateMember(memberId, { assignedTrainerId: '', assignedTrainerName: 'Unassigned' });
    pushToast({ variant: 'info', title: 'Member unassigned', message: `${memberName} was removed from this trainer.` });
  };

  const assignedMembers = assigning
    ? members.filter((member) => member.assignedTrainerId === assigning.id)
    : [];
  const assignableMembers = assigning
    ? members.filter((member) => member.assignedTrainerId !== assigning.id)
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Team & members"
        title="Trainers"
        description="Manage the studio coaching team, their specialisations and member assignments."
        icon={<BicepsFlexed className="w-5 h-5" />}
        actions={<Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>Add trainer</Button>}
      />

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by name, specialisation or email..."
              aria-label="Search trainers"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            aria-label="Filter by status"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All statuses</option>
            <option value="Active">Active</option>
            <option value="On Leave">On Leave</option>
            <option value="Inactive">Inactive</option>
          </select>
          <select
            value={specialization}
            onChange={(event) => setSpecialization(event.target.value)}
            aria-label="Filter by specialisation"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All specialisations</option>
            {specializations.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as typeof sort)}
            aria-label="Sort trainers"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="name">Name A-Z</option>
            <option value="experience">Most experienced</option>
            <option value="rating">Highest rated</option>
          </select>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStatus('all');
              setSpecialization('all');
              setSort('name');
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-surface-border bg-white px-3 py-2 text-xs font-medium text-ink-muted hover:text-forest cursor-pointer"
          >
            <Filter className="w-3.5 h-3.5" /> Clear
          </button>
        </div>
      </div>

      {paginated.length === 0 ? (
        <EmptyState
          icon={<BicepsFlexed className="w-8 h-8" />}
          title="No trainers match these filters"
          description="Try clearing filters or search for a different trainer."
          actionLabel="Add trainer"
          onAction={openCreate}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {paginated.map((trainer) => (
            <article key={trainer.id} className="earth-card p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <Avatar initials={trainer.initials} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink truncate">{trainer.name}</p>
                  <p className="text-[11px] text-ink-muted truncate">{trainer.specialization}</p>
                </div>
                <TrainerStatusBadge status={trainer.status} />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                <span className="inline-flex items-center gap-1"><Star className="w-3 h-3 text-sand" /> {trainer.rating.toFixed(1)}</span>
                <span className="inline-flex items-center gap-1"><Users className="w-3 h-3 text-teal" /> {assignedCount(trainer.id)} members</span>
                <span>{trainer.experienceYears} yrs exp</span>
              </div>
              <p className="text-[11px] text-ink-muted line-clamp-2">{trainer.bio}</p>
              <div className="text-[11px] text-ink-muted space-y-1">
                <p><span className="font-medium text-ink">Certifications:</span> {trainer.certifications}</p>
                <p><span className="font-medium text-ink">Availability:</span> {trainer.availability}</p>
                <p><span className="font-medium text-ink">Joined:</span> {formatDate(trainer.joinedDate)}</p>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-surface-border">
                <Button size="sm" variant="outline" onClick={() => openEdit(trainer)}>Edit</Button>
                <Button size="sm" variant="outline" leftIcon={<UserPlus className="w-3.5 h-3.5" />} onClick={() => openAssign(trainer)}>Assign</Button>
                <select
                  value={trainer.status}
                  onChange={(event) => changeStatus(trainer, event.target.value as TrainerStatus)}
                  aria-label={`Change status for ${trainer.name}`}
                  className="ml-auto rounded-md border border-surface-border bg-white px-2 py-1.5 text-[11px] text-ink focus:border-teal focus:outline-none"
                >
                  <option value="Active">Active</option>
                  <option value="On Leave">On Leave</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
            </article>
          ))}
        </div>
      )}

      {filtered.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
          <p className="text-[11px] text-ink-muted">
            Showing {(safePage - 1) * PAGE_SIZE + 1}-{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
          </p>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={safePage === 1}>Previous</Button>
            {Array.from({ length: totalPages }).map((_, index) => (
              <button
                key={index}
                type="button"
                onClick={() => setPage(index + 1)}
                aria-current={safePage === index + 1 ? 'page' : undefined}
                className={`w-8 h-8 rounded-md text-xs font-medium cursor-pointer ${
                  safePage === index + 1 ? 'bg-forest text-white' : 'bg-white border border-surface-border text-ink-muted hover:text-forest'
                }`}
              >
                {index + 1}
              </button>
            ))}
            <Button size="sm" variant="outline" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={safePage === totalPages}>Next</Button>
          </div>
        </div>
      )}

      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Edit trainer' : 'Add trainer'}
        description="Trainer records are stored in local demonstration state."
        maxWidth="xl"
      >
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Full name" value={form.name} onChange={(event) => setField('name', event.target.value)} error={errors.name} />
            <Input label="Email" type="email" value={form.email} onChange={(event) => setField('email', event.target.value)} error={errors.email} />
            <Input label="Phone" value={form.phone} onChange={(event) => setField('phone', event.target.value)} error={errors.phone} />
            <Input label="Specialization" value={form.specialization} onChange={(event) => setField('specialization', event.target.value)} error={errors.specialization} />
            <Input label="Experience (years)" type="number" min={0} max={60} value={form.experienceYears} onChange={(event) => setField('experienceYears', event.target.value)} error={errors.experienceYears} />
            <Select label="Status" value={form.status} onChange={(event) => setField('status', event.target.value)} options={statusOptions} />
            <Input label="Certifications" value={form.certifications} onChange={(event) => setField('certifications', event.target.value)} error={errors.certifications} />
            <Input label="Availability" value={form.availability} onChange={(event) => setField('availability', event.target.value)} />
          </div>
          <div>
            <label htmlFor="trainer-bio" className="block text-xs font-semibold text-ink uppercase tracking-wider">Biography</label>
            <textarea
              id="trainer-bio"
              rows={3}
              value={form.bio}
              onChange={(event) => setField('bio', event.target.value)}
              className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                errors.bio ? 'border-state-error' : 'border-surface-border focus:border-teal'
              }`}
            />
            {errors.bio && <p className="text-xs text-state-error font-medium mt-1">{errors.bio}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>{editing ? 'Save trainer' : 'Add trainer'}</Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(assigning)}
        onClose={() => setAssigning(null)}
        title={assigning ? `Assign members to ${assigning.name}` : 'Assign members'}
        description="Member-trainer assignments are stored in local demonstration state."
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Current members ({assignedMembers.length})</p>
            <div className="mt-1.5 space-y-1.5">
              {assignedMembers.length === 0 && <p className="text-xs text-ink-muted">No members assigned yet.</p>}
              {assignedMembers.map((member) => (
                <div key={member.id} className="flex items-center justify-between gap-2 rounded-md border border-surface-border bg-white px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink truncate">{member.name}</p>
                    <p className="text-[10px] text-ink-muted">{member.goal} - {member.membershipPlanName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => unassign(member.id, member.name)}
                    className="inline-flex items-center gap-1 text-[11px] text-state-error hover:underline cursor-pointer"
                  >
                    <X className="w-3 h-3" /> Unassign
                  </button>
                </div>
              ))}
            </div>
          </div>
          <form onSubmit={submitAssign} className="space-y-3">
            <Select
              label="Assign a member"
              value={assignMemberId}
              onChange={(event) => setAssignMemberId(event.target.value)}
              options={assignableMembers.map((member) => ({ value: member.id, label: member.name }))}
            />
            {assignableMembers.length === 0 && (
              <p className="text-[11px] text-ink-muted">All members are already assigned to this trainer.</p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setAssigning(null)}>Close</Button>
              <Button type="submit" size="sm" leftIcon={<UserPlus className="w-4 h-4" />} disabled={assignableMembers.length === 0}>Assign member</Button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
};
