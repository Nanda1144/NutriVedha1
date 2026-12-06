import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Filter, Search, UserPlus, UserRound, Users } from 'lucide-react';
import { Button, EmptyState, Input, Modal, Select, useToastStore } from '@shared';
import {
  getCurrentPartner,
  scopeMembers,
  useFitnessStore,
} from '../../../store/useFitnessStore';
import type { FitnessGoal, FitnessLevel, FitnessMember, MemberStatus } from '../../../types';
import { FITNESS_GOALS, FITNESS_LEVELS, dateWithOffset, formatDate } from '../../../services/fitnessMockData';
import { Avatar, MemberStatusBadge, PageHeader } from '../../../components/FitnessUI';

interface MemberForm {
  name: string;
  age: string;
  gender: 'Male' | 'Female' | 'Other';
  goal: FitnessGoal;
  fitnessLevel: FitnessLevel;
  assignedTrainerId: string;
  membershipPlanId: string;
  status: MemberStatus;
  medicalNotes: string;
  restrictions: string;
  phone: string;
  email: string;
}

const PAGE_SIZE = 6;

const emptyForm = (trainerId: string, planId: string): MemberForm => ({
  name: '',
  age: '28',
  gender: 'Male',
  goal: 'General Fitness',
  fitnessLevel: 'Beginner',
  assignedTrainerId: trainerId,
  membershipPlanId: planId,
  status: 'Active',
  medicalNotes: '',
  restrictions: '',
  phone: '',
  email: '',
});

const statusOptions = [
  { value: 'Active', label: 'Active' },
  { value: 'Inactive', label: 'Inactive' },
  { value: 'Frozen', label: 'Frozen' },
];

export const Members: React.FC = () => {
  const [searchParams] = useSearchParams();
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const profile = getCurrentPartner(state);
  const isOwner = state.currentRole === 'GYM_OWNER';
  const members = scopeMembers(state);
  const trainers = state.trainers;
  const membershipPlans = state.membershipPlans;
  const addMember = state.addMember;
  const updateMember = state.updateMember;
  const setMemberStatus = state.setMemberStatus;

  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [goal, setGoal] = useState('all');
  const [status, setStatus] = useState('all');
  const [level, setLevel] = useState('all');
  const [trainerFilter, setTrainerFilter] = useState('all');
  const [sort, setSort] = useState<'name' | 'joined' | 'goal'>('joined');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(searchParams.get('new') === '1' && isOwner);
  const [editing, setEditing] = useState<FitnessMember | null>(null);
  const [form, setForm] = useState<MemberForm>(emptyForm(profile.linkedTrainerId ?? '', membershipPlans[0]?.id ?? ''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSearch(searchParams.get('search') ?? '');
  }, [searchParams]);

  useEffect(() => {
    setPage(1);
  }, [search, goal, status, level, trainerFilter, sort]);

  const goals = useMemo(() => Array.from(new Set(members.map((member) => member.goal))).sort(), [members]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = members.filter((member) => {
      const matchesSearch =
        !query ||
        member.name.toLowerCase().includes(query) ||
        member.referenceId.toLowerCase().includes(query) ||
        member.goal.toLowerCase().includes(query);
      return (
        matchesSearch &&
        (goal === 'all' || member.goal === goal) &&
        (status === 'all' || member.status === status) &&
        (level === 'all' || member.fitnessLevel === level) &&
        (trainerFilter === 'all' || member.assignedTrainerId === trainerFilter)
      );
    });
    return rows.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'goal') return a.goal.localeCompare(b.goal);
      return a.joinedDate < b.joinedDate ? 1 : -1;
    });
  }, [members, search, goal, status, level, trainerFilter, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm(profile.linkedTrainerId ?? trainers[0]?.id ?? '', membershipPlans[0]?.id ?? ''));
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (member: FitnessMember) => {
    setEditing(member);
    setForm({
      name: member.name,
      age: String(member.age),
      gender: member.gender,
      goal: member.goal,
      fitnessLevel: member.fitnessLevel,
      assignedTrainerId: member.assignedTrainerId,
      membershipPlanId: member.membershipPlanId,
      status: member.status,
      medicalNotes: member.medicalNotes,
      restrictions: member.restrictions.join(', '),
      phone: member.phone,
      email: member.email,
    });
    setErrors({});
    setFormOpen(true);
  };

  const setField = (key: keyof MemberForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value } as MemberForm));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Member name is required.';
    if (!form.age || Number(form.age) < 12 || Number(form.age) > 90) next.age = 'Enter a valid age (12-90).';
    if (!form.assignedTrainerId) next.assignedTrainerId = 'Select a trainer.';
    if (!form.membershipPlanId) next.membershipPlanId = 'Select a membership plan.';
    if (!/^[+\d][\d\s-]{7,}$/.test(form.phone)) next.phone = 'Enter a valid phone number.';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) next.email = 'Enter a valid email address.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Check the member form', message: 'Some required details are missing.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      const payload = {
        name: form.name.trim(),
        age: Number(form.age),
        gender: form.gender,
        goal: form.goal,
        fitnessLevel: form.fitnessLevel,
        assignedTrainerId: form.assignedTrainerId,
        membershipPlanId: form.membershipPlanId,
        status: form.status,
        medicalNotes: form.medicalNotes.trim(),
        restrictions: form.restrictions.split(',').map((item) => item.trim()).filter(Boolean),
        phone: form.phone.trim(),
        email: form.email.trim(),
      };
      if (editing) {
        updateMember(editing.id, payload);
        pushToast({ variant: 'success', title: 'Member updated', message: `${payload.name} was updated.` });
      } else {
        addMember({ ...payload, joinedDate: dateWithOffset(0) });
        pushToast({ variant: 'success', title: 'Member added', message: `${payload.name} was added to the studio roster.` });
      }
      setSaving(false);
      setFormOpen(false);
    }, 450);
  };

  const clearFilters = () => {
    setSearch('');
    setGoal('all');
    setStatus('all');
    setLevel('all');
    setTrainerFilter('all');
    setSort('joined');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={isOwner ? 'Team & members' : 'My members'}
        title={isOwner ? 'Members' : 'Assigned members'}
        description={
          isOwner
            ? 'Manage the full studio member roster, trainer assignments and membership plans.'
            : 'Members assigned to your trainer record. Other studio members are hidden in trainer mode.'
        }
        icon={<Users className="w-5 h-5" />}
        actions={isOwner ? <Button size="sm" leftIcon={<UserPlus className="w-4 h-4" />} onClick={openCreate}>Add member</Button> : undefined}
      />

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by name, reference ID or goal..."
              aria-label="Search members"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          <select
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            aria-label="Filter by goal"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All goals</option>
            {goals.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            aria-label="Filter by status"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="Frozen">Frozen</option>
          </select>
          <select
            value={level}
            onChange={(event) => setLevel(event.target.value)}
            aria-label="Filter by fitness level"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All levels</option>
            {FITNESS_LEVELS.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
          {isOwner && (
            <select
              value={trainerFilter}
              onChange={(event) => setTrainerFilter(event.target.value)}
              aria-label="Filter by trainer"
              className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
            >
              <option value="all">All trainers</option>
              {trainers.map((trainer) => (
                <option key={trainer.id} value={trainer.id}>{trainer.name}</option>
              ))}
            </select>
          )}
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as typeof sort)}
            aria-label="Sort members"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="joined">Newest joined</option>
            <option value="name">Name A-Z</option>
            <option value="goal">Goal</option>
          </select>
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1.5 rounded-md border border-surface-border bg-white px-3 py-2 text-xs font-medium text-ink-muted hover:text-forest cursor-pointer"
          >
            <Filter className="w-3.5 h-3.5" /> Clear
          </button>
        </div>
        <p className="text-[11px] text-ink-muted">{filtered.length} member{filtered.length === 1 ? '' : 's'} found</p>
      </div>

      {paginated.length === 0 ? (
        <EmptyState
          icon={<UserRound className="w-8 h-8" />}
          title="No members match these filters"
          description="Try clearing filters or searching for a different member."
          actionLabel="Clear filters"
          onAction={clearFilters}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {paginated.map((member) => (
            <article key={member.id} className="earth-card p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <Avatar initials={member.initials} />
                <div className="min-w-0 flex-1">
                  <Link to={`/members/${member.id}`} className="text-sm font-semibold text-ink hover:text-forest">
                    {member.name}
                  </Link>
                  <p className="text-[11px] text-ink-muted">{member.referenceId} - {member.age} yrs - {member.gender}</p>
                </div>
                <MemberStatusBadge status={member.status} />
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">{member.goal}</span>
                <span className="rounded-full bg-surface-base px-2 py-0.5 text-[10px] font-medium text-ink-muted">{member.fitnessLevel}</span>
              </div>
              <div className="text-[11px] text-ink-muted space-y-1">
                <p><span className="font-medium text-ink">Trainer:</span> {member.assignedTrainerName}</p>
                <p><span className="font-medium text-ink">Membership:</span> {member.membershipPlanName}</p>
                <p><span className="font-medium text-ink">Joined:</span> {formatDate(member.joinedDate)}</p>
                {member.nextSession && <p><span className="font-medium text-ink">Next session:</span> {formatDate(member.nextSession)}</p>}
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-surface-border">
                <Link to={`/members/${member.id}`} className="text-[11px] font-medium text-teal hover:text-forest inline-flex items-center gap-1">
                  View profile <ArrowRight className="w-3 h-3" />
                </Link>
                <Button size="sm" variant="outline" className="ml-auto" onClick={() => openEdit(member)}>Edit</Button>
                <select
                  value={member.status}
                  onChange={(event) => {
                    setMemberStatus(member.id, event.target.value as MemberStatus);
                    pushToast({ variant: 'info', title: 'Member status updated', message: `${member.name} is now ${event.target.value}.` });
                  }}
                  aria-label={`Change status for ${member.name}`}
                  className="rounded-md border border-surface-border bg-white px-2 py-1.5 text-[11px] text-ink focus:border-teal focus:outline-none"
                >
                  {statusOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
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
        title={editing ? 'Edit member' : 'Add member'}
        description="Member records are stored in local demonstration state."
        maxWidth="xl"
      >
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Full name" value={form.name} onChange={(event) => setField('name', event.target.value)} error={errors.name} />
            <Input label="Age" type="number" min={12} max={90} value={form.age} onChange={(event) => setField('age', event.target.value)} error={errors.age} />
            <Select label="Gender" value={form.gender} onChange={(event) => setField('gender', event.target.value)} options={[
              { value: 'Male', label: 'Male' },
              { value: 'Female', label: 'Female' },
              { value: 'Other', label: 'Other' },
            ]} />
            <Select label="Fitness goal" value={form.goal} onChange={(event) => setField('goal', event.target.value)} options={FITNESS_GOALS.map((item) => ({ value: item, label: item }))} />
            <Select label="Fitness level" value={form.fitnessLevel} onChange={(event) => setField('fitnessLevel', event.target.value)} options={FITNESS_LEVELS.map((item) => ({ value: item, label: item }))} />
            <Select label="Status" value={form.status} onChange={(event) => setField('status', event.target.value)} options={statusOptions} />
            {isOwner ? (
              <Select label="Assigned trainer" value={form.assignedTrainerId} onChange={(event) => setField('assignedTrainerId', event.target.value)} options={trainers.map((trainer) => ({ value: trainer.id, label: trainer.name }))} error={errors.assignedTrainerId} />
            ) : (
              <div>
                <p className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Assigned trainer</p>
                <p className="rounded-sm border border-surface-border bg-surface-base px-3.5 py-2.5 text-sm text-ink">
                  {trainers.find((trainer) => trainer.id === form.assignedTrainerId)?.name ?? profile.fullName}
                </p>
              </div>
            )}
            {isOwner ? (
              <Select label="Membership plan" value={form.membershipPlanId} onChange={(event) => setField('membershipPlanId', event.target.value)} options={membershipPlans.map((plan) => ({ value: plan.id, label: plan.name }))} error={errors.membershipPlanId} />
            ) : (
              <div>
                <p className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Membership plan</p>
                <p className="rounded-sm border border-surface-border bg-surface-base px-3.5 py-2.5 text-sm text-ink">
                  {membershipPlans.find((plan) => plan.id === form.membershipPlanId)?.name ?? 'No plan'}
                </p>
              </div>
            )}
            <Input label="Phone" value={form.phone} onChange={(event) => setField('phone', event.target.value)} error={errors.phone} />
            <Input label="Email" type="email" value={form.email} onChange={(event) => setField('email', event.target.value)} error={errors.email} />
          </div>
          <Input label="Medical notes" value={form.medicalNotes} onChange={(event) => setField('medicalNotes', event.target.value)} helperText="Fictional demonstration notes only." />
          <Input label="Restrictions" value={form.restrictions} onChange={(event) => setField('restrictions', event.target.value)} helperText="Separate restrictions with commas." />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>{editing ? 'Save member' : 'Add member'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
