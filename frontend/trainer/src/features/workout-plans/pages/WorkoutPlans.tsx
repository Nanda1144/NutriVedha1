import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Copy, Dumbbell, Eye, Filter, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button, EmptyState, Modal, useToastStore } from '@shared';
import {
  getCurrentPartner,
  scopeMembers,
  scopeWorkoutPlans,
  useFitnessStore,
} from '../../../store/useFitnessStore';
import type { PlanStatus, WorkoutPlan } from '../../../types';
import { formatDate } from '../../../services/fitnessMockData';
import {
  PageHeader,
  PlanStatusBadge,
} from '../../../components/FitnessUI';
import { WorkoutPlanEditor } from '../../../components/WorkoutPlanEditor';
import { ConfirmDialog } from '../../../components/ConfirmDialog';

const PAGE_SIZE = 6;

const exerciseCount = (plan: WorkoutPlan) =>
  plan.days.reduce((total, day) => total + day.exercises.length, 0);

export const WorkoutPlans: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const profile = getCurrentPartner(state);
  const isOwner = state.currentRole === 'GYM_OWNER';
  const plans = scopeWorkoutPlans(state);
  const members = scopeMembers(state);
  const setWorkoutPlanStatus = state.setWorkoutPlanStatus;
  const deleteWorkoutPlan = state.deleteWorkoutPlan;
  const addWorkoutPlan = state.addWorkoutPlan;

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [memberFilter, setMemberFilter] = useState('all');
  const [sort, setSort] = useState<'updated' | 'name' | 'member'>('updated');
  const [page, setPage] = useState(1);

  const [editorOpen, setEditorOpen] = useState(searchParams.get('new') === '1');
  const [editing, setEditing] = useState<WorkoutPlan | null>(null);
  const [deleting, setDeleting] = useState<WorkoutPlan | null>(null);
  const [previewing, setPreviewing] = useState<WorkoutPlan | null>(null);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    setPage(1);
  }, [search, status, memberFilter, sort]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = plans.filter((plan) => {
      const matchesSearch =
        !query ||
        plan.name.toLowerCase().includes(query) ||
        plan.memberName.toLowerCase().includes(query) ||
        plan.trainerName.toLowerCase().includes(query) ||
        plan.goal.toLowerCase().includes(query);
      return (
        matchesSearch &&
        (status === 'all' || plan.status === status) &&
        (memberFilter === 'all' || plan.memberId === memberFilter)
      );
    });
    return rows.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'member') return a.memberName.localeCompare(b.memberName);
      return a.updatedAt < b.updatedAt ? 1 : -1;
    });
  }, [plans, search, status, memberFilter, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openCreate = () => {
    setEditing(null);
    setEditorOpen(true);
  };

  const openEdit = (plan: WorkoutPlan) => {
    setEditing(plan);
    setEditorOpen(true);
  };

  const duplicatePlan = (plan: WorkoutPlan) => {
    const copy = addWorkoutPlan({
      name: `${plan.name} (copy)`,
      memberId: plan.memberId,
      memberName: plan.memberName,
      trainerId: plan.trainerId,
      trainerName: plan.trainerName,
      goal: plan.goal,
      level: plan.level,
      status: 'Draft',
      durationWeeks: plan.durationWeeks,
      daysPerWeek: plan.daysPerWeek,
      days: JSON.parse(JSON.stringify(plan.days)),
      notes: plan.notes,
    });
    pushToast({
      variant: 'success',
      title: 'Plan duplicated',
      message: `${copy.name} was saved as a draft for ${plan.memberName}.`,
    });
  };

  const clearFilters = () => {
    setSearch('');
    setStatus('all');
    setMemberFilter('all');
    setSort('updated');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Programming"
        title="Workout plans"
        description={
          isOwner
            ? 'Create and manage coach-led workout programmes for studio members.'
            : 'Build and review workout programmes for your assigned members.'
        }
        icon={<Dumbbell className="w-5 h-5" />}
        actions={<Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>Create plan</Button>}
      />

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by plan, member, trainer or goal..."
              aria-label="Search workout plans"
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
            <option value="Draft">Draft</option>
            <option value="Active">Active</option>
            <option value="Completed">Completed</option>
            <option value="Archived">Archived</option>
          </select>
          <select
            value={memberFilter}
            onChange={(event) => setMemberFilter(event.target.value)}
            aria-label="Filter by member"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All members</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>{member.name}</option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as typeof sort)}
            aria-label="Sort workout plans"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="updated">Recently updated</option>
            <option value="name">Plan name A-Z</option>
            <option value="member">Member A-Z</option>
          </select>
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1.5 rounded-md border border-surface-border bg-white px-3 py-2 text-xs font-medium text-ink-muted hover:text-forest cursor-pointer"
          >
            <Filter className="w-3.5 h-3.5" /> Clear
          </button>
        </div>
        <p className="text-[11px] text-ink-muted">{filtered.length} plan{filtered.length === 1 ? '' : 's'} found</p>
      </div>

      {paginated.length === 0 ? (
        <EmptyState
          icon={<Dumbbell className="w-8 h-8" />}
          title="No workout plans match these filters"
          description="Create a new plan or clear the filters to see existing programmes."
          actionLabel="Create plan"
          onAction={openCreate}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {paginated.map((plan) => (
            <article key={plan.id} className="earth-card p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink truncate">{plan.name}</p>
                  <p className="text-[11px] text-ink-muted truncate">{plan.memberName} - {plan.trainerName}</p>
                </div>
                <PlanStatusBadge status={plan.status} />
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">{plan.goal}</span>
                <span className="rounded-full bg-surface-base px-2 py-0.5 text-[10px] font-medium text-ink-muted">{plan.level}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-md bg-surface-base py-2">
                  <p className="text-base font-display font-semibold text-ink">{plan.durationWeeks}</p>
                  <p className="text-[10px] text-ink-muted">weeks</p>
                </div>
                <div className="rounded-md bg-surface-base py-2">
                  <p className="text-base font-display font-semibold text-ink">{plan.daysPerWeek}</p>
                  <p className="text-[10px] text-ink-muted">days/week</p>
                </div>
                <div className="rounded-md bg-surface-base py-2">
                  <p className="text-base font-display font-semibold text-ink">{exerciseCount(plan)}</p>
                  <p className="text-[10px] text-ink-muted">exercises</p>
                </div>
              </div>
              <p className="text-[11px] text-ink-muted line-clamp-2">{plan.notes || 'No plan notes recorded.'}</p>
              <p className="text-[10px] text-ink-muted">Updated {formatDate(plan.updatedAt)}</p>
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-surface-border">
                <Button size="sm" variant="outline" leftIcon={<Pencil className="w-3.5 h-3.5" />} onClick={() => openEdit(plan)}>Edit</Button>
                <button
                  type="button"
                  onClick={() => setPreviewing(plan)}
                  className="p-1.5 rounded-md border border-surface-border text-ink-muted hover:text-forest cursor-pointer"
                  aria-label={`Preview ${plan.name}`}
                  title="Weekly preview"
                >
                  <Eye className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => duplicatePlan(plan)}
                  className="p-1.5 rounded-md border border-surface-border text-ink-muted hover:text-forest cursor-pointer"
                  aria-label={`Duplicate ${plan.name}`}
                  title="Duplicate plan"
                >
                  <Copy className="w-4 h-4" />
                </button>
                <select
                  value={plan.status}
                  onChange={(event) => setWorkoutPlanStatus(plan.id, event.target.value as PlanStatus)}
                  aria-label={`Change status for ${plan.name}`}
                  className="rounded-md border border-surface-border bg-white px-2 py-1.5 text-[11px] text-ink focus:border-teal focus:outline-none"
                >
                  <option value="Draft">Draft</option>
                  <option value="Active">Active</option>
                  <option value="Completed">Completed</option>
                  <option value="Archived">Archived</option>
                </select>
                <button
                  type="button"
                  onClick={() => setDeleting(plan)}
                  className="ml-auto p-1.5 rounded-md text-state-error hover:bg-red-50 cursor-pointer"
                  aria-label={`Delete ${plan.name}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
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

      <WorkoutPlanEditor
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        plan={editing}
        members={members}
        trainers={state.trainers}
        exercises={state.exercises}
        defaultTrainerId={isOwner ? state.trainers[0]?.id : profile.linkedTrainerId}
        lockTrainer={!isOwner}
      />

      <ConfirmDialog
        isOpen={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) {
            deleteWorkoutPlan(deleting.id);
            setDeleting(null);
          }
        }}
        title="Delete workout plan?"
        description={`${deleting?.name ?? 'This plan'} will be removed from the demonstration data.`}
        confirmLabel="Delete plan"
      />

      <Modal
        isOpen={Boolean(previewing)}
        onClose={() => setPreviewing(null)}
        title={previewing ? `Weekly preview - ${previewing.name}` : 'Weekly preview'}
        description="Read-only day-by-day view of the workout programme."
        maxWidth="2xl"
      >
        {previewing && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              <span className="rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">{previewing.goal}</span>
              <span className="rounded-full bg-surface-base px-2 py-0.5 text-[10px] font-medium text-ink-muted">{previewing.level}</span>
              <PlanStatusBadge status={previewing.status} />
            </div>
            <p className="text-xs text-ink-muted">
              {previewing.memberName} - {previewing.daysPerWeek} days/week over {previewing.durationWeeks} weeks
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {previewing.days.map((day) => (
                <div key={day.id} className="rounded-lg border border-surface-border bg-surface-base/40 p-3">
                  <p className="text-xs font-semibold text-ink">{day.day}</p>
                  <p className="text-[10px] text-ink-muted mb-2">{day.focus || 'Training day'}</p>
                  {day.exercises.length === 0 ? (
                    <p className="text-[11px] text-ink-muted">No exercises assigned.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {day.exercises.map((exercise) => (
                        <li key={exercise.id} className="rounded-md bg-white border border-surface-border px-2.5 py-1.5">
                          <p className="text-[11px] font-medium text-ink">{exercise.exerciseName}</p>
                          <p className="text-[10px] text-ink-muted">
                            {exercise.sets} sets x {exercise.reps} - rest {exercise.restSeconds}s
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
            {previewing.notes && <p className="text-[11px] text-ink-muted">{previewing.notes}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
};
