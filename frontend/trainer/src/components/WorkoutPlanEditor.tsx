import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Dumbbell, Plus, Trash2 } from 'lucide-react';
import { Button, Input, Modal, Select, useToastStore } from '@shared';
import { useFitnessStore } from '../store/useFitnessStore';
import { FITNESS_GOALS, FITNESS_LEVELS, WEEK_DAYS, newId } from '../services/fitnessMockData';
import type {
  Exercise,
  FitnessLevel,
  FitnessMember,
  FitnessTrainer,
  FitnessGoal,
  PlanStatus,
  WorkoutDay,
  WorkoutExercise,
  WorkoutPlan,
} from '../types';

interface WorkoutPlanEditorProps {
  isOpen: boolean;
  onClose: () => void;
  plan?: WorkoutPlan | null;
  members: FitnessMember[];
  trainers: FitnessTrainer[];
  exercises: Exercise[];
  defaultTrainerId?: string;
  lockTrainer?: boolean;
}

interface FormState {
  name: string;
  memberId: string;
  trainerId: string;
  goal: FitnessGoal;
  level: FitnessLevel;
  status: PlanStatus;
  durationWeeks: string;
  daysPerWeek: string;
  notes: string;
  days: WorkoutDay[];
}

const buildForm = (
  plan: WorkoutPlan | null | undefined,
  defaultTrainerId: string,
  members: FitnessMember[]
): FormState => {
  if (plan) {
    return {
      name: plan.name,
      memberId: plan.memberId,
      trainerId: plan.trainerId,
      goal: plan.goal,
      level: plan.level,
      status: plan.status,
      durationWeeks: String(plan.durationWeeks),
      daysPerWeek: String(plan.daysPerWeek),
      notes: plan.notes,
      days: JSON.parse(JSON.stringify(plan.days)) as WorkoutDay[],
    };
  }
  return {
    name: '',
    memberId: members[0]?.id ?? '',
    trainerId: defaultTrainerId,
    goal: 'General Fitness',
    level: 'Beginner',
    status: 'Draft',
    durationWeeks: '8',
    daysPerWeek: '3',
    notes: '',
    days: [
      {
        id: newId('wday'),
        day: 'Monday',
        focus: 'Full body',
        exercises: [],
      },
    ],
  };
};

export const WorkoutPlanEditor: React.FC<WorkoutPlanEditorProps> = ({
  isOpen,
  onClose,
  plan,
  members,
  trainers,
  exercises,
  defaultTrainerId,
  lockTrainer = false,
}) => {
  const pushToast = useToastStore((state) => state.push);
  const addWorkoutPlan = useFitnessStore((state) => state.addWorkoutPlan);
  const updateWorkoutPlan = useFitnessStore((state) => state.updateWorkoutPlan);

  const [form, setForm] = useState<FormState>(() =>
    buildForm(plan, defaultTrainerId ?? '', members)
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [activeDay, setActiveDay] = useState<string>('');
  const [addSelect, setAddSelect] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    const next = buildForm(plan, defaultTrainerId ?? trainers[0]?.id ?? '', members);
    setForm(next);
    setActiveDay(next.days[0]?.id ?? '');
    setErrors({});
    setAddSelect({});
  }, [isOpen, plan, defaultTrainerId, members, trainers]);

  const memberOptions = members.map((member) => ({
    value: member.id,
    label: `${member.name} (${member.referenceId})`,
  }));
  const trainerOptions = trainers.map((trainer) => ({ value: trainer.id, label: trainer.name }));
  const exerciseOptions = useMemo(
    () => exercises.map((exercise) => ({ value: exercise.id, label: `${exercise.name} - ${exercise.category}` })),
    [exercises]
  );

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const updateDay = (dayId: string, patch: Partial<WorkoutDay>) => {
    setForm((prev) => ({
      ...prev,
      days: prev.days.map((day) => (day.id === dayId ? { ...day, ...patch } : day)),
    }));
  };

  const addDay = () => {
    const day: WorkoutDay = {
      id: newId('wday'),
      day: WEEK_DAYS[form.days.length % WEEK_DAYS.length],
      focus: 'Training day',
      exercises: [],
    };
    setForm((prev) => ({ ...prev, days: [...prev.days, day] }));
    setActiveDay(day.id);
  };

  const removeDay = (dayId: string) => {
    setForm((prev) => {
      const days = prev.days.filter((day) => day.id !== dayId);
      return { ...prev, days };
    });
    setActiveDay((current) => (current === dayId ? '' : current));
  };

  const addExerciseToDay = (dayId: string) => {
    const exerciseId = addSelect[dayId];
    const exercise = exercises.find((item) => item.id === exerciseId);
    if (!exercise) {
      pushToast({ variant: 'info', title: 'Choose an exercise', message: 'Select an exercise from the library first.' });
      return;
    }
    const item: WorkoutExercise = {
      id: newId('wex'),
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      sets: 3,
      reps: '10-12',
      restSeconds: 60,
      durationMinutes: exercise.durationMinutes,
      notes: '',
    };
    updateDay(dayId, {
      exercises: [
        ...(form.days.find((day) => day.id === dayId)?.exercises ?? []),
        item,
      ],
    });
    setAddSelect((prev) => ({ ...prev, [dayId]: '' }));
  };

  const updateExercise = (dayId: string, exerciseId: string, patch: Partial<WorkoutExercise>) => {
    setForm((prev) => ({
      ...prev,
      days: prev.days.map((day) =>
        day.id === dayId
          ? {
              ...day,
              exercises: day.exercises.map((item) =>
                item.id === exerciseId ? { ...item, ...patch } : item
              ),
            }
          : day
      ),
    }));
  };

  const removeExercise = (dayId: string, exerciseId: string) => {
    setForm((prev) => ({
      ...prev,
      days: prev.days.map((day) =>
        day.id === dayId
          ? { ...day, exercises: day.exercises.filter((item) => item.id !== exerciseId) }
          : day
      ),
    }));
  };

  const moveExercise = (dayId: string, exerciseId: string, direction: -1 | 1) => {
    setForm((prev) => ({
      ...prev,
      days: prev.days.map((day) => {
        if (day.id !== dayId) return day;
        const index = day.exercises.findIndex((item) => item.id === exerciseId);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= day.exercises.length) return day;
        const exercises = [...day.exercises];
        [exercises[index], exercises[target]] = [exercises[target], exercises[index]];
        return { ...day, exercises };
      }),
    }));
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Plan name is required.';
    if (!form.memberId) next.memberId = 'Select a member.';
    if (!form.trainerId) next.trainerId = 'Select a trainer.';
    if (!form.durationWeeks || Number(form.durationWeeks) < 1) next.durationWeeks = 'Enter valid weeks.';
    if (!form.daysPerWeek || Number(form.daysPerWeek) < 1) next.daysPerWeek = 'Enter valid days per week.';
    if (!form.days.length || !form.days.some((day) => day.exercises.length > 0)) {
      next.days = 'Add at least one training day with an exercise.';
    }
    return next;
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next = validate();
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Check the workout plan', message: 'Some required details are missing.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      const member = members.find((item) => item.id === form.memberId);
      const trainer = trainers.find((item) => item.id === form.trainerId);
      const payload = {
        name: form.name.trim(),
        memberId: form.memberId,
        memberName: member?.name ?? 'Member',
        trainerId: form.trainerId,
        trainerName: trainer?.name ?? 'Trainer',
        goal: form.goal,
        level: form.level,
        status: form.status,
        durationWeeks: Number(form.durationWeeks),
        daysPerWeek: Number(form.daysPerWeek),
        days: form.days,
        notes: form.notes.trim(),
      };
      if (plan) {
        updateWorkoutPlan(plan.id, payload);
        pushToast({ variant: 'success', title: 'Workout plan updated', message: `${payload.name} was saved.` });
      } else {
        addWorkoutPlan(payload);
        pushToast({ variant: 'success', title: 'Workout plan created', message: `${payload.name} was added to plans.` });
      }
      setSaving(false);
      onClose();
    }, 450);
  };

  const currentDay = form.days.find((day) => day.id === activeDay) ?? form.days[0];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={plan ? 'Edit workout plan' : 'Create workout plan'}
      description="Build a day-by-day programme from the exercise library. Saved to local demo state."
      maxWidth="2xl"
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Plan name"
            value={form.name}
            onChange={(event) => setField('name', event.target.value)}
            error={errors.name}
            placeholder="e.g. Fat loss conditioning"
          />
          <Select
            label="Member"
            value={form.memberId}
            onChange={(event) => setField('memberId', event.target.value)}
            options={memberOptions.length ? memberOptions : [{ value: '', label: 'No members available' }]}
            error={errors.memberId}
          />
          {lockTrainer ? (
            <div>
              <p className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Trainer</p>
              <p className="rounded-sm border border-surface-border bg-surface-base px-3.5 py-2.5 text-sm text-ink">
                {trainers.find((item) => item.id === form.trainerId)?.name ?? 'You'}
              </p>
            </div>
          ) : (
            <Select
              label="Trainer"
              value={form.trainerId}
              onChange={(event) => setField('trainerId', event.target.value)}
              options={trainerOptions}
              error={errors.trainerId}
            />
          )}
          <Select
            label="Goal"
            value={form.goal}
            onChange={(event) => setField('goal', event.target.value as FitnessGoal)}
            options={FITNESS_GOALS.map((goal) => ({ value: goal, label: goal }))}
          />
          <Select
            label="Level"
            value={form.level}
            onChange={(event) => setField('level', event.target.value as FitnessLevel)}
            options={FITNESS_LEVELS.map((level) => ({ value: level, label: level }))}
          />
          <Select
            label="Status"
            value={form.status}
            onChange={(event) => setField('status', event.target.value as PlanStatus)}
            options={['Draft', 'Active', 'Completed', 'Archived'].map((status) => ({ value: status, label: status }))}
          />
          <Input
            label="Duration (weeks)"
            type="number"
            min={1}
            max={52}
            value={form.durationWeeks}
            onChange={(event) => setField('durationWeeks', event.target.value)}
            error={errors.durationWeeks}
          />
          <Input
            label="Days per week"
            type="number"
            min={1}
            max={7}
            value={form.daysPerWeek}
            onChange={(event) => setField('daysPerWeek', event.target.value)}
            error={errors.daysPerWeek}
          />
        </div>

        <div>
          <label htmlFor="plan-notes" className="block text-xs font-semibold text-ink uppercase tracking-wider">
            Plan notes
          </label>
          <textarea
            id="plan-notes"
            rows={2}
            value={form.notes}
            onChange={(event) => setField('notes', event.target.value)}
            className="mt-1.5 w-full rounded-md border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            placeholder="Progression notes, cautions or coach instructions."
          />
        </div>

        <div className="rounded-lg border border-surface-border overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 bg-surface-base border-b border-surface-border">
            <div className="flex items-center gap-2">
              <Dumbbell className="w-4 h-4 text-teal" aria-hidden="true" />
              <p className="text-xs font-semibold text-ink">Training days</p>
            </div>
            <Button type="button" size="sm" variant="outline" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={addDay}>
              Add day
            </Button>
          </div>

          <div className="flex flex-wrap gap-1.5 px-3 pt-3">
            {form.days.map((day) => (
              <button
                key={day.id}
                type="button"
                onClick={() => setActiveDay(day.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                  currentDay?.id === day.id
                    ? 'bg-forest text-white'
                    : 'bg-surface-base text-ink-muted hover:text-forest'
                }`}
              >
                {day.day}
              </button>
            ))}
            {form.days.length === 0 && (
              <p className="text-[11px] text-ink-muted">No training days added yet.</p>
            )}
          </div>

          {currentDay && (
            <div className="p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  label="Day"
                  value={currentDay.day}
                  onChange={(event) => updateDay(currentDay.id, { day: event.target.value })}
                  options={WEEK_DAYS.map((day) => ({ value: day, label: day }))}
                />
                <Input
                  label="Focus"
                  value={currentDay.focus}
                  onChange={(event) => updateDay(currentDay.id, { focus: event.target.value })}
                  placeholder="e.g. Push / Pull / Legs"
                />
              </div>

              <ul className="space-y-2">
                {currentDay.exercises.map((item, index) => (
                  <li key={item.id} className="rounded-md border border-surface-border bg-white p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-ink">
                        <span className="text-ink-muted mr-1.5">{index + 1}.</span>
                        {item.exerciseName}
                      </p>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => moveExercise(currentDay.id, item.id, -1)}
                          disabled={index === 0}
                          className="p-1 rounded text-ink-muted hover:bg-surface-base disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                          aria-label={`Move ${item.exerciseName} up`}
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveExercise(currentDay.id, item.id, 1)}
                          disabled={index === currentDay.exercises.length - 1}
                          className="p-1 rounded text-ink-muted hover:bg-surface-base disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                          aria-label={`Move ${item.exerciseName} down`}
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeExercise(currentDay.id, item.id)}
                          className="p-1 rounded text-state-error hover:bg-red-50 cursor-pointer"
                          aria-label={`Remove ${item.exerciseName}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
                      <label className="text-[10px] text-ink-muted">
                        Sets
                        <input
                          type="number"
                          min={1}
                          value={item.sets}
                          onChange={(event) =>
                            updateExercise(currentDay.id, item.id, { sets: Number(event.target.value) || 1 })
                          }
                          className="mt-1 w-full rounded border border-surface-border px-2 py-1 text-xs text-ink focus:border-teal focus:outline-none"
                        />
                      </label>
                      <label className="text-[10px] text-ink-muted">
                        Reps
                        <input
                          value={item.reps}
                          onChange={(event) => updateExercise(currentDay.id, item.id, { reps: event.target.value })}
                          className="mt-1 w-full rounded border border-surface-border px-2 py-1 text-xs text-ink focus:border-teal focus:outline-none"
                        />
                      </label>
                      <label className="text-[10px] text-ink-muted">
                        Rest (sec)
                        <input
                          type="number"
                          min={0}
                          value={item.restSeconds}
                          onChange={(event) =>
                            updateExercise(currentDay.id, item.id, {
                              restSeconds: Number(event.target.value) || 0,
                            })
                          }
                          className="mt-1 w-full rounded border border-surface-border px-2 py-1 text-xs text-ink focus:border-teal focus:outline-none"
                        />
                      </label>
                      <label className="text-[10px] text-ink-muted">
                        Duration (min)
                        <input
                          type="number"
                          min={0}
                          value={item.durationMinutes}
                          onChange={(event) =>
                            updateExercise(currentDay.id, item.id, {
                              durationMinutes: Number(event.target.value) || 0,
                            })
                          }
                          className="mt-1 w-full rounded border border-surface-border px-2 py-1 text-xs text-ink focus:border-teal focus:outline-none"
                        />
                      </label>
                    </div>
                  </li>
                ))}
                {currentDay.exercises.length === 0 && (
                  <p className="text-[11px] text-ink-muted">No exercises in this day yet.</p>
                )}
              </ul>

              <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
                <div className="flex-1">
                  <Select
                    label="Add exercise from library"
                    value={addSelect[currentDay.id] ?? ''}
                    onChange={(event) =>
                      setAddSelect((prev) => ({ ...prev, [currentDay.id]: event.target.value }))
                    }
                    options={[{ value: '', label: 'Select an exercise' }, ...exerciseOptions]}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => addExerciseToDay(currentDay.id)}
                >
                  Add
                </Button>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                  onClick={() => removeDay(currentDay.id)}
                >
                  Remove this day
                </Button>
              </div>
            </div>
          )}
        </div>
        {errors.days && <p className="text-xs text-state-error font-medium">{errors.days}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" isLoading={saving}>
            {plan ? 'Save plan' : 'Create plan'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
