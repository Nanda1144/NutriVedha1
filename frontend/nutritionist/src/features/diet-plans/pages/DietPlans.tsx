import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ClipboardList,
  Copy,
  Eye,
  FilePlus2,
  Pencil,
  Printer,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { Badge, Button, EmptyState, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type {
  DailyTargets,
  DietaryPreference,
  DietPlan,
  MealMap,
  NutritionGoal,
  PlanStatus,
} from '../../../types';
import {
  emptyMeals,
  formatDate,
  MEAL_SLOTS,
  sumMeals,
} from '../../../services/nutritionistMockData';
import { MealPlanEditor } from '../../../components/MealPlanEditor';
import {
  Avatar,
  DemoNotice,
  PageHeader,
  PlanStatusBadge,
  SectionHeading,
  StatCard,
} from '../../../components/NutritionistUI';
import { printDietPlan } from '../../../utils';

type PlanDraft = Omit<DietPlan, 'id' | 'createdAt' | 'updatedAt'>;

const defaultTargets = (): DailyTargets => ({
  calories: 1800,
  protein: 75,
  carbs: 210,
  fat: 52,
  fibre: 32,
  waterLitres: 2.5,
});

const emptyDraft = (): PlanDraft => ({
  patientId: '',
  patientName: '',
  goal: 'Weight Loss',
  status: 'Draft',
  preferences: ['Vegetarian'],
  targets: defaultTargets(),
  mealTimings: {
    breakfast: '08:00',
    midMorning: '11:00',
    lunch: '13:30',
    eveningSnack: '17:00',
    dinner: '20:00',
  },
  meals: emptyMeals(),
  notes: '',
});

const DIET_PREFERENCES: DietaryPreference[] = [
  'Vegetarian',
  'Vegan',
  'Non-Vegetarian',
  'Eggetarian',
  'Pescatarian',
  'Jain',
];

const GOALS: NutritionGoal[] = [
  'Weight Loss',
  'Weight Gain',
  'Muscle Gain',
  'Healthy Eating',
  'Balanced Nutrition',
  'Condition Support',
];

const inputClass =
  'w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal';

export const DietPlans: React.FC = () => {
  const [searchParams] = useSearchParams();
  const pushToast = useToastStore((state) => state.push);
  const plans = useNutritionistStore((state) => state.dietPlans);
  const patients = useNutritionistStore((state) => state.patients);
  const foods = useNutritionistStore((state) => state.foods);
  const addDietPlan = useNutritionistStore((state) => state.addDietPlan);
  const updateDietPlan = useNutritionistStore((state) => state.updateDietPlan);
  const deleteDietPlan = useNutritionistStore((state) => state.deleteDietPlan);
  const setDietPlanStatus = useNutritionistStore((state) => state.setDietPlanStatus);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PlanStatus>('all');
  const [patientFilter, setPatientFilter] = useState(searchParams.get('patient') ?? 'all');
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PlanDraft>(emptyDraft());
  const [draftError, setDraftError] = useState('');
  const [saving, setSaving] = useState(false);
  const [previewPlan, setPreviewPlan] = useState<DietPlan | null>(null);
  const [previewMode, setPreviewMode] = useState<'daily' | 'weekly'>('daily');
  const [deletePlan, setDeletePlan] = useState<DietPlan | null>(null);

  const requestedPatient = searchParams.get('patient');
  const shouldOpenNew = searchParams.get('new') === '1';

  useEffect(() => {
    if (shouldOpenNew) {
      openCreate(requestedPatient ?? undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patientOptions = useMemo(
    () => patients.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [patients]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return plans.filter((plan) => {
      const matchesSearch =
        !query ||
        plan.patientName.toLowerCase().includes(query) ||
        plan.id.toLowerCase().includes(query) ||
        plan.goal.toLowerCase().includes(query);
      return (
        matchesSearch &&
        (statusFilter === 'all' || plan.status === statusFilter) &&
        (patientFilter === 'all' || plan.patientId === patientFilter)
      );
    });
  }, [plans, search, statusFilter, patientFilter]);

  const stats = useMemo(
    () => ({
      total: plans.length,
      active: plans.filter((plan) => plan.status === 'Active').length,
      drafts: plans.filter((plan) => plan.status === 'Draft').length,
      completed: plans.filter((plan) => plan.status === 'Completed').length,
    }),
    [plans]
  );

  function openCreate(patientId?: string) {
    const patient = patientId ? patients.find((item) => item.id === patientId) : undefined;
    setEditingId(null);
    setDraft({
      ...emptyDraft(),
      patientId: patient?.id ?? '',
      patientName: patient?.name ?? '',
      goal: patient?.nutritionGoal ?? 'Weight Loss',
      preferences: patient ? [patient.dietaryPreference] : ['Vegetarian'],
    });
    setDraftError('');
    setBuilderOpen(true);
  }

  const openEdit = (plan: DietPlan) => {
    const { id, createdAt, updatedAt, ...rest } = plan;
    setEditingId(id);
    setDraft(rest);
    setDraftError('');
    setBuilderOpen(true);
  };

  const selectPatient = (patientId: string) => {
    const patient = patients.find((item) => item.id === patientId);
    setDraft((prev) => ({
      ...prev,
      patientId,
      patientName: patient?.name ?? '',
      goal: patient?.nutritionGoal ?? prev.goal,
      preferences: patient ? [patient.dietaryPreference] : prev.preferences,
    }));
  };

  const togglePreference = (preference: DietaryPreference) => {
    setDraft((prev) => ({
      ...prev,
      preferences: prev.preferences.includes(preference)
        ? prev.preferences.filter((item) => item !== preference)
        : [...prev.preferences, preference],
    }));
  };

  const savePlan = (status: PlanStatus) => {
    if (!draft.patientId) {
      setDraftError('Select an assigned patient before saving the plan.');
      return;
    }
    const totalItems = MEAL_SLOTS.reduce((count, slot) => count + draft.meals[slot.key].length, 0);
    if (totalItems === 0) {
      setDraftError('Add at least one meal item to the plan.');
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      if (editingId) {
        updateDietPlan(editingId, { ...draft, status });
        pushToast({ variant: 'success', title: 'Diet plan updated', message: `${draft.patientName}'s plan was updated.` });
      } else {
        addDietPlan({ ...draft, status });
        pushToast({
          variant: 'success',
          title: status === 'Active' ? 'Plan assigned' : 'Draft saved',
          message:
            status === 'Active'
              ? `Plan assigned to ${draft.patientName}.`
              : `Draft plan created for ${draft.patientName}.`,
        });
      }
      setSaving(false);
      setBuilderOpen(false);
    }, 600);
  };

  const duplicatePlan = (plan: DietPlan) => {
    const copy = addDietPlan({
      patientId: plan.patientId,
      patientName: plan.patientName,
      goal: plan.goal,
      status: 'Draft',
      preferences: plan.preferences,
      targets: plan.targets,
      mealTimings: plan.mealTimings,
      meals: JSON.parse(JSON.stringify(plan.meals)) as MealMap,
      notes: `Duplicated from ${plan.id}. ${plan.notes}`,
    });
    pushToast({ variant: 'success', title: 'Plan duplicated', message: `${copy.id} created as a draft.` });
  };

  const confirmDelete = () => {
    if (!deletePlan) return;
    deleteDietPlan(deletePlan.id);
    pushToast({ variant: 'info', title: 'Plan deleted', message: `${deletePlan.id} was removed from the demo workspace.` });
    setDeletePlan(null);
  };

  const previewTotals = previewPlan ? sumMeals(previewPlan.meals) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Nutrition planning"
        title="Diet plan management"
        description="Create, edit and assign personalized daily nutrition plans with complete meal-level detail."
        icon={<UtensilsCrossed className="w-5 h-5" />}
        actions={
          <Button size="sm" leftIcon={<FilePlus2 className="w-4 h-4" />} onClick={() => openCreate()}>
            Create diet plan
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard label="Total diet plans" value={stats.total} icon={<ClipboardList className="w-5 h-5" />} hint="All statuses" />
        <StatCard label="Active plans" value={stats.active} icon={<UtensilsCrossed className="w-5 h-5" />} tone="teal" hint="Assigned to patients" />
        <StatCard label="Drafts" value={stats.drafts} icon={<Pencil className="w-5 h-5" />} tone="warning" hint="Awaiting review" />
        <StatCard label="Completed" value={stats.completed} icon={<Eye className="w-5 h-5" />} tone="mint" hint="Archived care plans" />
      </div>

      <div className="earth-card p-4 flex flex-col lg:flex-row gap-2.5">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by patient, plan ID or goal…"
          aria-label="Search diet plans"
          className={`${inputClass} flex-1`}
        />
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)} aria-label="Filter by plan status" className={inputClass}>
          <option value="all">All statuses</option>
          <option value="Draft">Draft</option>
          <option value="Active">Active</option>
          <option value="Completed">Completed</option>
          <option value="Archived">Archived</option>
        </select>
        <select value={patientFilter} onChange={(event) => setPatientFilter(event.target.value)} aria-label="Filter by patient" className={inputClass}>
          <option value="all">All patients</option>
          {patientOptions.map((patient) => (
            <option key={patient.id} value={patient.id}>{patient.name}</option>
          ))}
        </select>
        <p className="self-center text-[11px] text-ink-muted lg:ml-auto">{filtered.length} plan{filtered.length === 1 ? '' : 's'}</p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<UtensilsCrossed className="w-8 h-8" />}
          title="No diet plans found"
          description="Create a new plan or adjust the filters to find existing plans."
          actionLabel="Create diet plan"
          onAction={() => openCreate()}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((plan) => (
            <article key={plan.id} className="earth-card p-4">
              <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                <Avatar initials={plan.patientName.split(' ').map((part) => part[0]).slice(0, 2).join('')} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-ink">{plan.patientName}</h3>
                    <span className="text-[11px] text-ink-muted">{plan.id}</span>
                    <PlanStatusBadge status={plan.status} />
                  </div>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    {plan.goal} · {plan.targets.calories} kcal · {plan.targets.protein}g protein · {plan.targets.carbs}g carbs ·{' '}
                    {plan.targets.fat}g fat · updated {formatDate(plan.updatedAt)}
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {plan.preferences.map((preference) => (
                      <Badge key={preference} variant="neutral">{preference}</Badge>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="outline" leftIcon={<Eye className="w-3.5 h-3.5" />} onClick={() => { setPreviewMode('daily'); setPreviewPlan(plan); }}>
                    Preview
                  </Button>
                  <Button size="sm" variant="outline" leftIcon={<Pencil className="w-3.5 h-3.5" />} onClick={() => openEdit(plan)}>
                    Edit
                  </Button>
                  <Button size="sm" variant="ghost" leftIcon={<Printer className="w-3.5 h-3.5" />} onClick={() => printDietPlan(plan)}>
                    Print
                  </Button>
                  <Button size="sm" variant="ghost" leftIcon={<Copy className="w-3.5 h-3.5" />} onClick={() => duplicatePlan(plan)}>
                    Duplicate
                  </Button>
                  <Button size="sm" variant="ghost" className="text-state-error" leftIcon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => setDeletePlan(plan)}>
                    Delete
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-surface-border">
                {plan.status !== 'Active' && (
                  <Button size="sm" variant="outline" onClick={() => { setDietPlanStatus(plan.id, 'Active'); pushToast({ variant: 'success', title: 'Plan assigned', message: `${plan.id} is now active for ${plan.patientName}.` }); }}>
                    Mark active
                  </Button>
                )}
                {plan.status === 'Active' && (
                  <Button size="sm" variant="outline" onClick={() => { setDietPlanStatus(plan.id, 'Completed'); pushToast({ variant: 'success', title: 'Plan completed', message: `${plan.id} was marked completed.` }); }}>
                    Mark completed
                  </Button>
                )}
                {plan.status !== 'Archived' && (
                  <Button size="sm" variant="ghost" onClick={() => { setDietPlanStatus(plan.id, 'Archived'); pushToast({ variant: 'info', title: 'Plan archived', message: `${plan.id} was archived.` }); }}>
                    Archive
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <DemoNotice compact>
        Plans use demonstration nutrition values. Saving a plan updates local mock state only; no patient is notified
        and no clinical record is created.
      </DemoNotice>

      <Modal
        isOpen={builderOpen}
        onClose={() => setBuilderOpen(false)}
        title={editingId ? `Edit diet plan · ${editingId}` : 'Create diet plan'}
        description="Define targets, meal timings and meal-level nutrition."
        maxWidth="2xl"
      >
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label htmlFor="plan-patient" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Assigned patient</label>
              <select id="plan-patient" value={draft.patientId} onChange={(event) => selectPatient(event.target.value)} className={`${inputClass} mt-1`}>
                <option value="">Select a patient</option>
                {patientOptions.map((patient) => (
                  <option key={patient.id} value={patient.id}>{patient.name} · {patient.referenceId}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="plan-goal" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Nutrition goal</label>
              <select id="plan-goal" value={draft.goal} onChange={(event) => setDraft((prev) => ({ ...prev, goal: event.target.value as NutritionGoal }))} className={`${inputClass} mt-1`}>
                {GOALS.map((goal) => (
                  <option key={goal} value={goal}>{goal}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="plan-status" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Save as</label>
              <select id="plan-status" value={draft.status} onChange={(event) => setDraft((prev) => ({ ...prev, status: event.target.value as PlanStatus }))} className={`${inputClass} mt-1`}>
                <option value="Draft">Draft</option>
                <option value="Active">Active (assign to patient)</option>
              </select>
            </div>
          </div>

          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted mb-1.5">Dietary preferences</p>
            <div className="flex flex-wrap gap-2">
              {DIET_PREFERENCES.map((preference) => (
                <label key={preference} className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] cursor-pointer ${draft.preferences.includes(preference) ? 'border-forest bg-mint-soft/60 text-forest font-medium' : 'border-surface-border bg-white text-ink-muted'}`}>
                  <input
                    type="checkbox"
                    checked={draft.preferences.includes(preference)}
                    onChange={() => togglePreference(preference)}
                    className="accent-forest"
                  />
                  {preference}
                </label>
              ))}
            </div>
          </div>

          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted mb-1.5">Meal timings</p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {(
                [
                  ['breakfast', 'Breakfast'],
                  ['midMorning', 'Mid-morning'],
                  ['lunch', 'Lunch'],
                  ['eveningSnack', 'Evening snack'],
                  ['dinner', 'Dinner'],
                ] as Array<[keyof PlanDraft['mealTimings'], string]>
              ).map(([key, label]) => (
                <div key={key}>
                  <label htmlFor={`time-${key}`} className="block text-[10px] text-ink-muted">{label}</label>
                  <input
                    id={`time-${key}`}
                    type="time"
                    value={draft.mealTimings[key]}
                    onChange={(event) => setDraft((prev) => ({ ...prev, mealTimings: { ...prev.mealTimings, [key]: event.target.value } }))}
                    className={`${inputClass} mt-0.5`}
                  />
                </div>
              ))}
            </div>
          </div>

          <MealPlanEditor
            meals={draft.meals}
            onChange={(meals) => setDraft((prev) => ({ ...prev, meals }))}
            targets={draft.targets}
            onTargetsChange={(targets) => setDraft((prev) => ({ ...prev, targets }))}
            foods={foods}
          />

          <div>
            <label htmlFor="plan-notes" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Plan notes</label>
            <textarea
              id="plan-notes"
              rows={3}
              value={draft.notes}
              onChange={(event) => setDraft((prev) => ({ ...prev, notes: event.target.value }))}
              className={`${inputClass} mt-1`}
              placeholder="Clinical rationale, substitutions or follow-up guidance."
            />
          </div>

          {draftError && <p className="text-xs text-state-error font-medium">{draftError}</p>}
        </div>

        <div className="flex flex-col sm:flex-row justify-end gap-2 pt-4 mt-2 border-t border-surface-border">
          <Button variant="outline" size="sm" onClick={() => setBuilderOpen(false)}>Cancel</Button>
          <Button variant="secondary" size="sm" onClick={() => savePlan('Draft')} isLoading={saving}>Save draft</Button>
          <Button size="sm" onClick={() => savePlan('Active')} isLoading={saving}>Save & assign</Button>
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(previewPlan)}
        onClose={() => setPreviewPlan(null)}
        title={previewPlan ? `Diet plan preview · ${previewPlan.patientName}` : 'Diet plan preview'}
        description="Daily and weekly views of the personalized plan."
        maxWidth="2xl"
      >
        {previewPlan && previewTotals && (
          <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex gap-1.5">
                <button type="button" onClick={() => setPreviewMode('daily')} aria-pressed={previewMode === 'daily'} className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${previewMode === 'daily' ? 'bg-forest text-white' : 'bg-surface-base text-ink-muted'}`}>Daily view</button>
                <button type="button" onClick={() => setPreviewMode('weekly')} aria-pressed={previewMode === 'weekly'} className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${previewMode === 'weekly' ? 'bg-forest text-white' : 'bg-surface-base text-ink-muted'}`}>Weekly view</button>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" leftIcon={<Printer className="w-4 h-4" />} onClick={() => printDietPlan(previewPlan)}>Print</Button>
                <Button size="sm" variant="outline" onClick={() => { setPreviewPlan(null); openEdit(previewPlan); }}>Edit</Button>
              </div>
            </div>

            <div className="rounded-lg border border-surface-border bg-surface-base/60 p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div><p className="text-[10px] uppercase tracking-wider text-ink-muted">Plan</p><p className="font-medium text-ink">{previewPlan.id}</p></div>
              <div><p className="text-[10px] uppercase tracking-wider text-ink-muted">Goal</p><p className="font-medium text-ink">{previewPlan.goal}</p></div>
              <div><p className="text-[10px] uppercase tracking-wider text-ink-muted">Status</p><PlanStatusBadge status={previewPlan.status} /></div>
              <div><p className="text-[10px] uppercase tracking-wider text-ink-muted">Updated</p><p className="font-medium text-ink">{formatDate(previewPlan.updatedAt)}</p></div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
              <span className="text-ink-muted">Targets vs plan:</span>
              <span>Calories <strong className="text-ink">{previewTotals.calories}</strong> / {previewPlan.targets.calories}</span>
              <span>Protein <strong className="text-ink">{previewTotals.protein}g</strong> / {previewPlan.targets.protein}g</span>
              <span>Carbs <strong className="text-ink">{previewTotals.carbs}g</strong> / {previewPlan.targets.carbs}g</span>
              <span>Fat <strong className="text-ink">{previewTotals.fat}g</strong> / {previewPlan.targets.fat}g</span>
              <span>Fibre <strong className="text-ink">{previewTotals.fibre}g</strong> / {previewPlan.targets.fibre}g</span>
            </div>

            {previewMode === 'daily' ? (
              <div className="space-y-3">
                {MEAL_SLOTS.map((slot) => {
                  const items = previewPlan.meals[slot.key];
                  if (items.length === 0) return null;
                  return (
                    <div key={slot.key} className="rounded-lg border border-surface-border overflow-hidden">
                      <div className="px-3 py-2 bg-surface-base/70 flex items-center justify-between">
                        <p className="text-xs font-semibold text-ink">{slot.label}</p>
                        <p className="text-[10px] text-ink-muted">{previewPlan.mealTimings[slot.key as keyof typeof previewPlan.mealTimings] ?? ''}</p>
                      </div>
                      <ul className="divide-y divide-surface-border">
                        {items.map((item) => (
                          <li key={item.id} className="px-3 py-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-xs font-medium text-ink">{item.foodName} <span className="font-normal text-ink-muted">· {item.quantity}</span></p>
                                <p className="text-[10px] text-ink-muted">{item.calories} kcal · {item.protein}g P · {item.carbs}g C · {item.fat}g F · {item.fibre}g fibre</p>
                                {item.vitamins && <p className="text-[10px] text-ink-muted">Vitamins: {item.vitamins} · Minerals: {item.minerals}</p>}
                                {item.instructions && <p className="text-[10px] text-ink-muted mt-0.5">{item.instructions}</p>}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
                {previewPlan.notes && (
                  <div className="rounded-lg border border-surface-border bg-surface-base/60 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Nutritionist notes</p>
                    <p className="text-xs text-ink mt-1">{previewPlan.notes}</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <div className="grid grid-cols-7 gap-2 min-w-[640px]">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
                    <div key={day} className="rounded-lg border border-surface-border bg-white p-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-teal text-center mb-1.5">{day}</p>
                      {(['breakfast', 'lunch', 'dinner'] as const).map((slot) => {
                        const items = previewPlan.meals[slot];
                        return (
                          <div key={slot} className="mb-1.5">
                            <p className="text-[9px] uppercase tracking-wider text-ink-muted">{slot}</p>
                            <p className="text-[10px] text-ink leading-snug">
                              {items.length > 0 ? items.map((item) => item.foodName).join(', ') : '—'}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-ink-muted mt-2">
                  Weekly view repeats the current daily template for demonstration. Edit individual days in a future
                  backend version.
                </p>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(deletePlan)}
        onClose={() => setDeletePlan(null)}
        title="Delete diet plan?"
        description="This removes the plan from local mock state."
        maxWidth="sm"
      >
        <p className="text-xs text-ink-muted">
          {deletePlan?.id} for {deletePlan?.patientName} will be deleted. This cannot be undone in the demo workspace.
        </p>
        <div className="flex justify-end gap-2 mt-4">
          <Button size="sm" variant="outline" onClick={() => setDeletePlan(null)}>Cancel</Button>
          <Button size="sm" variant="danger" onClick={confirmDelete}>Delete plan</Button>
        </div>
      </Modal>
    </div>
  );
};
