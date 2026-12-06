import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, Dumbbell, Flame, Pencil, Plus, Search, Star } from 'lucide-react';
import { Button, EmptyState, Input, Modal, Select, useToastStore } from '@shared';
import {
  getCurrentPartner,
  scopeMembers,
  scopeTrainingHistory,
  useFitnessStore,
} from '../../../store/useFitnessStore';
import type { SessionStatus, SessionType, TrainingHistoryRecord } from '../../../types';
import { SESSION_TYPES, dateWithOffset, formatDate } from '../../../services/fitnessMockData';
import { PageHeader, SessionStatusBadge, StatCard } from '../../../components/FitnessUI';

const PAGE_SIZE = 8;

interface HistoryForm {
  memberId: string;
  trainerId: string;
  date: string;
  sessionType: SessionType;
  durationMinutes: string;
  exercisesCompleted: string;
  totalExercises: string;
  caloriesBurned: string;
  rating: string;
  status: SessionStatus;
  notes: string;
}

export const TrainingHistory: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const members = scopeMembers(state);
  const records = scopeTrainingHistory(state);
  const addTrainingHistory = state.addTrainingHistory;
  const updateTrainingHistory = state.updateTrainingHistory;
  const profile = getCurrentPartner(state);
  const isOwner = state.currentRole === 'GYM_OWNER';

  const [search, setSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  const [trainerFilter, setTrainerFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState<HistoryForm>({
    memberId: members[0]?.id ?? '',
    trainerId: isOwner ? state.trainers[0]?.id ?? '' : profile.linkedTrainerId ?? '',
    date: dateWithOffset(0),
    sessionType: 'Workout',
    durationMinutes: '60',
    exercisesCompleted: '6',
    totalExercises: '8',
    caloriesBurned: '400',
    rating: '5',
    status: 'Completed',
    notes: '',
  });

  useEffect(() => {
    setPage(1);
  }, [search, memberFilter, trainerFilter, typeFilter, dateFilter]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = records.filter((record) => {
      const matchesSearch =
        !query ||
        record.memberName.toLowerCase().includes(query) ||
        record.trainerName.toLowerCase().includes(query) ||
        record.notes.toLowerCase().includes(query);
      return (
        matchesSearch &&
        (memberFilter === 'all' || record.memberId === memberFilter) &&
        (trainerFilter === 'all' || record.trainerId === trainerFilter) &&
        (typeFilter === 'all' || record.sessionType === typeFilter) &&
        (!dateFilter || record.date === dateFilter)
      );
    });
    return rows.sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [records, search, memberFilter, trainerFilter, typeFilter, dateFilter]);

  const totalSessions = records.length;
  const totalCalories = records.reduce((sum, record) => sum + record.caloriesBurned, 0);
  const completion = records.length
    ? Math.round(
        (records.reduce((sum, record) => sum + record.exercisesCompleted / Math.max(1, record.totalExercises), 0) /
          records.length) *
          100
      )
    : 0;
  const averageRating = records.length
    ? (records.reduce((sum, record) => sum + record.rating, 0) / records.length).toFixed(1)
    : '0.0';

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const setField = (key: keyof HistoryForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const resetForm = () => {
    setEditingId(null);
    setForm({
      memberId: members[0]?.id ?? '',
      trainerId: isOwner ? state.trainers[0]?.id ?? '' : profile.linkedTrainerId ?? '',
      date: dateWithOffset(0),
      sessionType: 'Workout',
      durationMinutes: '60',
      exercisesCompleted: '6',
      totalExercises: '8',
      caloriesBurned: '400',
      rating: '5',
      status: 'Completed',
      notes: '',
    });
    setErrors({});
  };

  const openEdit = (record: TrainingHistoryRecord) => {
    setEditingId(record.id);
    setForm({
      memberId: record.memberId,
      trainerId: record.trainerId,
      date: record.date,
      sessionType: record.sessionType,
      durationMinutes: String(record.durationMinutes),
      exercisesCompleted: String(record.exercisesCompleted),
      totalExercises: String(record.totalExercises),
      caloriesBurned: String(record.caloriesBurned),
      rating: String(record.rating),
      status: record.status,
      notes: record.notes,
    });
    setErrors({});
    setOpen(true);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const member = members.find((item) => item.id === form.memberId);
    const trainer = state.trainers.find((item) => item.id === form.trainerId);
    if (!member) next.memberId = 'Select a member.';
    if (!trainer) next.trainerId = 'Select a trainer.';
    if (!form.date) next.date = 'Select a session date.';
    if (!form.durationMinutes || Number(form.durationMinutes) < 1) next.durationMinutes = 'Enter duration.';
    if (form.exercisesCompleted === '' || Number(form.exercisesCompleted) < 0) next.exercisesCompleted = 'Enter completed count.';
    if (!form.totalExercises || Number(form.totalExercises) < 1) next.totalExercises = 'Enter total exercises.';
    if (Number(form.exercisesCompleted) > Number(form.totalExercises)) next.exercisesCompleted = 'Cannot exceed total exercises.';
    if (!form.caloriesBurned || Number(form.caloriesBurned) < 0) next.caloriesBurned = 'Enter calories burned.';
    if (!form.rating || Number(form.rating) < 1 || Number(form.rating) > 5) next.rating = 'Rating must be 1-5.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'History not saved', message: 'Please review the highlighted fields.' });
      return;
    }
    if (!member || !trainer) return;
    setSaving(true);
    window.setTimeout(() => {
      const payload = {
        memberId: member.id,
        memberName: member.name,
        trainerId: trainer.id,
        trainerName: trainer.name,
        date: form.date,
        sessionType: form.sessionType,
        durationMinutes: Number(form.durationMinutes),
        exercisesCompleted: Number(form.exercisesCompleted),
        totalExercises: Number(form.totalExercises),
        caloriesBurned: Number(form.caloriesBurned),
        rating: Number(form.rating),
        status: form.status,
        notes: form.notes.trim(),
      };
      if (editingId) {
        updateTrainingHistory(editingId, payload);
        pushToast({ variant: 'success', title: 'Session updated', message: `Training history updated for ${member.name}.` });
      } else {
        addTrainingHistory(payload);
        pushToast({ variant: 'success', title: 'Session logged', message: `Training history recorded for ${member.name}.` });
      }
      setSaving(false);
      setOpen(false);
      resetForm();
    }, 420);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Members"
        title="Training history"
        description="A chronological record of completed sessions, exercise completion and coach ratings."
        icon={<ClipboardCheck className="w-5 h-5" />}
        actions={<Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={() => { resetForm(); setOpen(true); }} disabled={members.length === 0}>Log session</Button>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Sessions logged" value={totalSessions} hint="All recorded history" icon={<Dumbbell className="w-5 h-5" />} tone="forest" />
        <StatCard label="Calories burned" value={totalCalories.toLocaleString()} hint="Aggregate across sessions" icon={<Flame className="w-5 h-5" />} tone="warning" />
        <StatCard label="Exercise completion" value={`${completion}%`} hint="Average completion rate" icon={<ClipboardCheck className="w-5 h-5" />} tone="teal" />
        <StatCard label="Average rating" value={`${averageRating}/5`} hint="Coach session rating" icon={<Star className="w-5 h-5" />} tone="mint" />
      </div>

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search member, trainer or notes..."
              aria-label="Search training history"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          <select value={memberFilter} onChange={(event) => setMemberFilter(event.target.value)} aria-label="Filter by member" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="all">All members</option>
            {members.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          {isOwner && (
            <select value={trainerFilter} onChange={(event) => setTrainerFilter(event.target.value)} aria-label="Filter by trainer" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
              <option value="all">All trainers</option>
              {state.trainers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          )}
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Filter by session type" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="all">All session types</option>
            {SESSION_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <input type="date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} max={dateWithOffset(0)} aria-label="Filter by date" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none" />
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setMemberFilter('all');
              setTrainerFilter('all');
              setTypeFilter('all');
              setDateFilter('');
            }}
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs font-medium text-ink-muted hover:text-forest cursor-pointer"
          >
            Clear
          </button>
        </div>
        <p className="text-[11px] text-ink-muted">{filtered.length} record{filtered.length === 1 ? '' : 's'} found</p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="w-8 h-8" />}
          title="No training history matches these filters"
          description="Log a session or clear the filters to view prior training records."
          actionLabel="Log session"
          onAction={() => { resetForm(); setOpen(true); }}
        />
      ) : (
        <div className="earth-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-surface-base text-[10px] uppercase tracking-wider text-ink-muted">
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Member</th>
                  <th className="px-4 py-3 font-semibold">Trainer</th>
                  <th className="px-4 py-3 font-semibold">Session</th>
                  <th className="px-4 py-3 font-semibold">Completion</th>
                  <th className="px-4 py-3 font-semibold">Calories</th>
                  <th className="px-4 py-3 font-semibold">Rating</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Update</th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((record: TrainingHistoryRecord) => (
                  <tr key={record.id} className="border-t border-surface-border/70">
                    <td className="px-4 py-3 text-xs text-ink-muted whitespace-nowrap">{formatDate(record.date)}</td>
                    <td className="px-4 py-3 text-xs font-medium text-ink">{record.memberName}</td>
                    <td className="px-4 py-3 text-xs text-ink-muted">{record.trainerName}</td>
                    <td className="px-4 py-3 text-xs text-ink-muted">
                      <p>{record.sessionType}</p>
                      <p className="text-[10px]">{record.durationMinutes} min</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-muted">
                      {record.exercisesCompleted}/{record.totalExercises}
                      <span className="block text-[10px]">{Math.round((record.exercisesCompleted / Math.max(1, record.totalExercises)) * 100)}%</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-muted">{record.caloriesBurned} kcal</td>
                    <td className="px-4 py-3 text-xs text-ink-muted">{record.rating}/5</td>
                    <td className="px-4 py-3"><SessionStatusBadge status={record.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="outline" leftIcon={<Pencil className="w-3.5 h-3.5" />} onClick={() => openEdit(record)}>
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-surface-border">
              <p className="text-[11px] text-ink-muted">
                Showing {(safePage - 1) * PAGE_SIZE + 1}-{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
              </p>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={safePage === 1}>Previous</Button>
                <span className="text-xs text-ink-muted px-2">{safePage} / {totalPages}</span>
                <Button size="sm" variant="outline" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={safePage === totalPages}>Next</Button>
              </div>
            </div>
          )}
        </div>
      )}

      <Modal isOpen={open} onClose={() => { setOpen(false); resetForm(); }} title={editingId ? 'Update training session' : 'Log training session'} description="Session history is stored in local demonstration state." maxWidth="xl">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select label="Member" value={form.memberId} onChange={(event) => setField('memberId', event.target.value)} options={members.map((item) => ({ value: item.id, label: item.name }))} error={errors.memberId} />
            <Select
              label="Trainer"
              value={form.trainerId}
              onChange={(event) => setField('trainerId', event.target.value)}
              options={state.trainers.map((item) => ({ value: item.id, label: item.name }))}
              error={errors.trainerId}
              disabled={!isOwner}
            />
            <Input label="Session date" type="date" value={form.date} max={dateWithOffset(0)} onChange={(event) => setField('date', event.target.value)} error={errors.date} />
            <Select label="Session type" value={form.sessionType} onChange={(event) => setField('sessionType', event.target.value as SessionType)} options={SESSION_TYPES.map((item) => ({ value: item, label: item }))} />
            <Input label="Duration (minutes)" type="number" min={1} value={form.durationMinutes} onChange={(event) => setField('durationMinutes', event.target.value)} error={errors.durationMinutes} />
            <Input label="Calories burned" type="number" min={0} value={form.caloriesBurned} onChange={(event) => setField('caloriesBurned', event.target.value)} error={errors.caloriesBurned} />
            <Input label="Exercises completed" type="number" min={0} value={form.exercisesCompleted} onChange={(event) => setField('exercisesCompleted', event.target.value)} error={errors.exercisesCompleted} />
            <Input label="Total exercises" type="number" min={1} value={form.totalExercises} onChange={(event) => setField('totalExercises', event.target.value)} error={errors.totalExercises} />
            <Select label="Rating" value={form.rating} onChange={(event) => setField('rating', event.target.value)} options={[1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `${value} star${value === 1 ? '' : 's'}` }))} error={errors.rating} />
            <Select label="Session status" value={form.status} onChange={(event) => setField('status', event.target.value as SessionStatus)} options={['Scheduled', 'Completed', 'Cancelled', 'No Show'].map((value) => ({ value, label: value }))} />
          </div>
          <div>
            <label htmlFor="history-notes" className="block text-xs font-semibold text-ink uppercase tracking-wider">Session notes</label>
            <textarea
              id="history-notes"
              rows={2}
              value={form.notes}
              onChange={(event) => setField('notes', event.target.value)}
              className="mt-1.5 w-full rounded-md border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => { setOpen(false); resetForm(); }}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>{editingId ? 'Save changes' : 'Log session'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
