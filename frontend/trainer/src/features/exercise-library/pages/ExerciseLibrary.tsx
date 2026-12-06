import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Dumbbell, Filter, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button, EmptyState, Input, Modal, Select, useToastStore } from '@shared';
import { useFitnessStore } from '../../../store/useFitnessStore';
import type { Exercise, ExerciseCategory, FitnessLevel } from '../../../types';
import { EXERCISE_CATEGORIES, FITNESS_LEVELS } from '../../../services/fitnessMockData';
import { PageHeader } from '../../../components/FitnessUI';
import { ConfirmDialog } from '../../../components/ConfirmDialog';

interface ExerciseForm {
  name: string;
  category: ExerciseCategory;
  muscleGroups: string;
  equipment: string;
  difficulty: FitnessLevel;
  instructions: string;
  durationMinutes: string;
  caloriesPerMin: string;
}

const emptyForm: ExerciseForm = {
  name: '',
  category: 'Strength',
  muscleGroups: '',
  equipment: 'Bodyweight',
  difficulty: 'Beginner',
  instructions: '',
  durationMinutes: '10',
  caloriesPerMin: '5',
};

const PAGE_SIZE = 9;

export const ExerciseLibrary: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const exercises = useFitnessStore((state) => state.exercises);
  const addExercise = useFitnessStore((state) => state.addExercise);
  const updateExercise = useFitnessStore((state) => state.updateExercise);
  const deleteExercise = useFitnessStore((state) => state.deleteExercise);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [difficulty, setDifficulty] = useState('all');
  const [sort, setSort] = useState<'name' | 'calories' | 'duration'>('name');
  const [page, setPage] = useState(1);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Exercise | null>(null);
  const [deleting, setDeleting] = useState<Exercise | null>(null);
  const [form, setForm] = useState<ExerciseForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<Exercise | null>(null);

  useEffect(() => {
    setPage(1);
  }, [search, category, difficulty, sort]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = exercises.filter((exercise) => {
      const matchesSearch =
        !query ||
        exercise.name.toLowerCase().includes(query) ||
        exercise.muscleGroups.join(' ').toLowerCase().includes(query) ||
        exercise.equipment.toLowerCase().includes(query);
      return (
        matchesSearch &&
        (category === 'all' || exercise.category === category) &&
        (difficulty === 'all' || exercise.difficulty === difficulty)
      );
    });
    return rows.sort((a, b) => {
      if (sort === 'calories') return b.caloriesPerMin - a.caloriesPerMin;
      if (sort === 'duration') return b.durationMinutes - a.durationMinutes;
      return a.name.localeCompare(b.name);
    });
  }, [exercises, search, category, difficulty, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const setField = (key: keyof ExerciseForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value } as ExerciseForm));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setErrors({});
    setOpen(true);
  };

  const openEdit = (exercise: Exercise) => {
    setEditing(exercise);
    setForm({
      name: exercise.name,
      category: exercise.category,
      muscleGroups: exercise.muscleGroups.join(', '),
      equipment: exercise.equipment,
      difficulty: exercise.difficulty,
      instructions: exercise.instructions,
      durationMinutes: String(exercise.durationMinutes),
      caloriesPerMin: String(exercise.caloriesPerMin),
    });
    setErrors({});
    setOpen(true);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Exercise name is required.';
    if (!form.muscleGroups.trim()) next.muscleGroups = 'Add at least one muscle group.';
    if (!form.equipment.trim()) next.equipment = 'Equipment is required.';
    if (form.instructions.trim().length < 20) next.instructions = 'Add instructions of at least 20 characters.';
    if (!form.durationMinutes || Number(form.durationMinutes) < 1) next.durationMinutes = 'Enter valid duration.';
    if (!form.caloriesPerMin || Number(form.caloriesPerMin) < 0) next.caloriesPerMin = 'Enter valid calories.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Check the exercise form', message: 'Some required details are missing.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      const payload = {
        name: form.name.trim(),
        category: form.category,
        muscleGroups: form.muscleGroups.split(',').map((item) => item.trim()).filter(Boolean),
        equipment: form.equipment.trim(),
        difficulty: form.difficulty,
        instructions: form.instructions.trim(),
        durationMinutes: Number(form.durationMinutes),
        caloriesPerMin: Number(form.caloriesPerMin),
        image: form.name.slice(0, 2).toUpperCase(),
      };
      if (editing) {
        updateExercise(editing.id, payload);
        pushToast({ variant: 'success', title: 'Exercise updated', message: `${payload.name} was updated in the library.` });
      } else {
        addExercise(payload);
        pushToast({ variant: 'success', title: 'Exercise added', message: 'The new exercise is available in the plan builder.' });
      }
      setSaving(false);
      setOpen(false);
      setEditing(null);
      setForm(emptyForm);
    }, 450);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Programming"
        title="Exercise library"
        description="Browse the studio exercise catalogue and add custom movements for workout programming."
        icon={<ClipboardList className="w-5 h-5" />}
        actions={<Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>Add exercise</Button>}
      />

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by name, muscle group or equipment..."
              aria-label="Search exercises"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            aria-label="Filter by category"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All categories</option>
            {EXERCISE_CATEGORIES.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
          <select
            value={difficulty}
            onChange={(event) => setDifficulty(event.target.value)}
            aria-label="Filter by difficulty"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All levels</option>
            {FITNESS_LEVELS.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as typeof sort)}
            aria-label="Sort exercises"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="name">Name A-Z</option>
            <option value="calories">Highest calorie burn</option>
            <option value="duration">Longest duration</option>
          </select>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setCategory('all');
              setDifficulty('all');
              setSort('name');
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-surface-border bg-white px-3 py-2 text-xs font-medium text-ink-muted hover:text-forest cursor-pointer"
          >
            <Filter className="w-3.5 h-3.5" /> Clear
          </button>
        </div>
        <p className="text-[11px] text-ink-muted">{filtered.length} exercise{filtered.length === 1 ? '' : 's'} found</p>
      </div>

      {paginated.length === 0 ? (
        <EmptyState
          icon={<Dumbbell className="w-8 h-8" />}
          title="No exercises match these filters"
          description="Try clearing filters or add a custom exercise to the library."
          actionLabel="Add exercise"
          onAction={openCreate}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {paginated.map((exercise) => (
            <article key={exercise.id} className="earth-card p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-lg bg-surface-highlight text-forest flex items-center justify-center text-xs font-bold shrink-0">
                  {exercise.image}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink truncate">{exercise.name}</p>
                  <p className="text-[11px] text-ink-muted">{exercise.category} - {exercise.equipment}</p>
                </div>
                {exercise.custom && (
                  <span className="rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">Custom</span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-full bg-surface-base px-2 py-0.5 text-[10px] font-medium text-ink-muted">{exercise.difficulty}</span>
                <span className="rounded-full bg-surface-base px-2 py-0.5 text-[10px] font-medium text-ink-muted">{exercise.durationMinutes} min</span>
                <span className="rounded-full bg-surface-base px-2 py-0.5 text-[10px] font-medium text-ink-muted">{exercise.caloriesPerMin} kcal/min</span>
              </div>
              <p className="text-[11px] text-ink-muted line-clamp-2">{exercise.instructions}</p>
              <p className="text-[10px] text-ink-muted">Muscles: {exercise.muscleGroups.join(', ')}</p>
              <div className="pt-2 border-t border-surface-border flex items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setDetail(exercise)}>View details</Button>
                {exercise.custom && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEdit(exercise)}
                      className="p-1.5 rounded-md border border-surface-border text-ink-muted hover:text-forest cursor-pointer"
                      aria-label={`Edit ${exercise.name}`}
                      title="Edit custom exercise"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleting(exercise)}
                      className="p-1.5 rounded-md text-state-error hover:bg-red-50 cursor-pointer"
                      aria-label={`Delete ${exercise.name}`}
                      title="Delete custom exercise"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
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

      <Modal isOpen={open} onClose={() => { setOpen(false); setEditing(null); }} title={editing ? 'Edit exercise' : 'Add exercise'} description="Custom exercises are stored in local demonstration state." maxWidth="lg">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Input label="Exercise name" value={form.name} onChange={(event) => setField('name', event.target.value)} error={errors.name} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select label="Category" value={form.category} onChange={(event) => setField('category', event.target.value)} options={EXERCISE_CATEGORIES.map((item) => ({ value: item, label: item }))} />
            <Select label="Difficulty" value={form.difficulty} onChange={(event) => setField('difficulty', event.target.value)} options={FITNESS_LEVELS.map((item) => ({ value: item, label: item }))} />
            <Input label="Equipment" value={form.equipment} onChange={(event) => setField('equipment', event.target.value)} error={errors.equipment} />
            <Input label="Muscle groups" value={form.muscleGroups} onChange={(event) => setField('muscleGroups', event.target.value)} error={errors.muscleGroups} helperText="Separate with commas." />
            <Input label="Duration (minutes)" type="number" min={1} value={form.durationMinutes} onChange={(event) => setField('durationMinutes', event.target.value)} error={errors.durationMinutes} />
            <Input label="Calories per minute" type="number" min={0} value={form.caloriesPerMin} onChange={(event) => setField('caloriesPerMin', event.target.value)} error={errors.caloriesPerMin} />
          </div>
          <div>
            <label htmlFor="exercise-instructions" className="block text-xs font-semibold text-ink uppercase tracking-wider">Instructions</label>
            <textarea
              id="exercise-instructions"
              rows={3}
              value={form.instructions}
              onChange={(event) => setField('instructions', event.target.value)}
              className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                errors.instructions ? 'border-state-error' : 'border-surface-border focus:border-teal'
              }`}
            />
            {errors.instructions && <p className="text-xs text-state-error font-medium mt-1">{errors.instructions}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => { setOpen(false); setEditing(null); }}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>{editing ? 'Save changes' : 'Add exercise'}</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.name} description={detail ? `${detail.category} - ${detail.difficulty}` : undefined} maxWidth="lg">
        {detail && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-md bg-surface-base p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-ink-muted">Equipment</p>
                <p className="text-xs font-medium text-ink mt-0.5">{detail.equipment}</p>
              </div>
              <div className="rounded-md bg-surface-base p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-ink-muted">Duration</p>
                <p className="text-xs font-medium text-ink mt-0.5">{detail.durationMinutes} minutes</p>
              </div>
              <div className="rounded-md bg-surface-base p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-ink-muted">Calorie burn</p>
                <p className="text-xs font-medium text-ink mt-0.5">{detail.caloriesPerMin} kcal/min</p>
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Muscle groups</p>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {detail.muscleGroups.map((group) => (
                  <span key={group} className="rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">{group}</span>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Instructions</p>
              <p className="text-sm text-ink mt-1 leading-relaxed">{detail.instructions}</p>
            </div>
            <div className="flex justify-end">
              <Button size="sm" variant="outline" onClick={() => setDetail(null)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) {
            deleteExercise(deleting.id);
            pushToast({ variant: 'success', title: 'Exercise deleted', message: `${deleting.name} was removed from the library.` });
            setDeleting(null);
          }
        }}
        title="Delete custom exercise?"
        description={`${deleting?.name ?? 'This exercise'} will be removed from the demonstration library.`}
        confirmLabel="Delete exercise"
      />
    </div>
  );
};
