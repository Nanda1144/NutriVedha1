import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bot,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  Send,
  Sparkles,
  ThumbsDown,
  UserRound,
} from 'lucide-react';
import { Badge, Button, EmptyState, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type { AiPlan } from '../../../types';
import { dateWithOffset, formatDate, sumMeals } from '../../../services/nutritionistMockData';
import { MealPlanEditor } from '../../../components/MealPlanEditor';
import {
  AiStatusBadge,
  Avatar,
  DemoNotice,
  Field,
  PageHeader,
  SectionHeading,
  StatCard,
} from '../../../components/NutritionistUI';

const STATUS_FILTERS = ['All', 'AI Generated', 'Pending Review', 'Changes Required', 'Approved', 'Rejected', 'Shared with Patient'] as const;

export const AiPlanReview: React.FC = () => {
  const navigate = useNavigate();
  const pushToast = useToastStore((state) => state.push);

  const aiPlans = useNutritionistStore((state) => state.aiPlans);
  const patients = useNutritionistStore((state) => state.patients);
  const profiles = useNutritionistStore((state) => state.dietaryProfiles);
  const foods = useNutritionistStore((state) => state.foods);
  const updateAiPlan = useNutritionistStore((state) => state.updateAiPlan);
  const addDietPlan = useNutritionistStore((state) => state.addDietPlan);
  const requestAiRegeneration = useNutritionistStore((state) => state.requestAiRegeneration);

  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>('All');
  const [search, setSearch] = useState('');
  const [reviewing, setReviewing] = useState<AiPlan | null>(null);
  const [draft, setDraft] = useState<AiPlan | null>(null);
  const [commentsError, setCommentsError] = useState('');

  const openReview = (plan: AiPlan) => {
    setReviewing(plan);
    setDraft(JSON.parse(JSON.stringify(plan)) as AiPlan);
    setCommentsError('');
  };

  const closeReview = () => {
    setReviewing(null);
    setDraft(null);
  };

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return aiPlans.filter((plan) => {
      const matchesSearch =
        !query ||
        plan.patientName.toLowerCase().includes(query) ||
        plan.id.toLowerCase().includes(query) ||
        plan.goal.toLowerCase().includes(query);
      return matchesSearch && (statusFilter === 'All' || plan.status === statusFilter);
    });
  }, [aiPlans, statusFilter, search]);

  const stats = useMemo(
    () => ({
      pending: aiPlans.filter((plan) => ['AI Generated', 'Pending Review'].includes(plan.status)).length,
      changes: aiPlans.filter((plan) => plan.status === 'Changes Required').length,
      approved: aiPlans.filter((plan) => plan.status === 'Approved').length,
      shared: aiPlans.filter((plan) => plan.status === 'Shared with Patient').length,
    }),
    [aiPlans]
  );

  const patient = draft ? patients.find((item) => item.id === draft.patientId) : undefined;
  const profile = draft ? profiles.find((item) => item.patientId === draft.patientId) : undefined;
  const totals = draft ? sumMeals(draft.meals) : null;
  const reviewed = draft ? ['Approved', 'Shared with Patient'].includes(draft.status) : false;

  const persist = (next: AiPlan, message: string, variant: 'success' | 'info' | 'warning' = 'success') => {
    updateAiPlan(next.id, next);
    setDraft(next);
    pushToast({ variant, title: 'AI plan updated', message });
  };

  const saveDraft = () => {
    if (!draft) return;
    persist({ ...draft, status: 'Changes Required' }, 'Edits saved. The plan is marked as changes required.', 'info');
  };

  const approve = () => {
    if (!draft) return;
    persist(
      { ...draft, status: 'Approved', reviewedAt: dateWithOffset(0) },
      'Plan approved by the nutritionist. It is not shared automatically.'
    );
  };

  const reject = () => {
    if (!draft) return;
    if (!draft.nutritionistComments.trim()) {
      setCommentsError('Add a comment explaining why the AI plan is rejected.');
      return;
    }
    persist({ ...draft, status: 'Rejected' }, 'AI plan rejected. Add a new generation request when ready.', 'warning');
  };

  const regenerate = () => {
    if (!draft) return;
    requestAiRegeneration(draft.id);
    const regenerated: AiPlan = {
      ...draft,
      status: 'AI Generated',
      generatedAt: dateWithOffset(0),
      confidence: Math.min(96, draft.confidence + 2),
    };
    setDraft(regenerated);
    pushToast({ variant: 'info', title: 'Mock regeneration requested', message: 'The AI plan was regenerated in the demonstration interface.' });
  };

  const share = () => {
    if (!draft) return;
    if (draft.status !== 'Approved') {
      pushToast({ variant: 'warning', title: 'Approval required', message: 'Approve the plan before sharing it with the patient.' });
      return;
    }
    if (!patient) return;
    const plan = addDietPlan({
      patientId: draft.patientId,
      patientName: draft.patientName,
      goal: draft.goal,
      status: 'Active',
      preferences: [patient.dietaryPreference],
      targets: draft.targets,
      mealTimings: {
        breakfast: '08:00',
        midMorning: '11:00',
        lunch: '13:30',
        eveningSnack: '17:00',
        dinner: '20:00',
      },
      meals: draft.meals,
      notes: `${draft.explanation} Nutritionist comments: ${draft.nutritionistComments}`,
    });
    persist({ ...draft, status: 'Shared with Patient' }, `Approved plan ${plan.id} was added to the active diet plans.`);
    pushToast({ variant: 'success', title: 'Shared with patient', message: `${plan.id} is now an active diet plan for ${draft.patientName}.` });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="AI + clinical review"
        title="AI diet plan review"
        description="Review AI-generated nutrition plans, edit recommendations and approve them before sharing."
        icon={<Sparkles className="w-5 h-5" />}
        actions={<Button size="sm" variant="outline" onClick={() => navigate('/diet-plans')}>Open diet plans</Button>}
      />

      <div className="rounded-lg border border-mint/40 bg-mint-soft/40 px-4 py-3">
        <p className="text-xs text-ink leading-relaxed">
          <span className="font-semibold">Important:</span> AI-generated plans never become approved patient
          recommendations automatically. A nutritionist must review and approve each plan first.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard label="Awaiting nutritionist review" value={stats.pending} icon={<Sparkles className="w-5 h-5" />} tone="warning" />
        <StatCard label="Changes required" value={stats.changes} icon={<RefreshCw className="w-5 h-5" />} tone="warning" />
        <StatCard label="Approved" value={stats.approved} icon={<CheckCircle2 className="w-5 h-5" />} tone="teal" />
        <StatCard label="Shared with patients" value={stats.shared} icon={<Send className="w-5 h-5" />} tone="forest" />
      </div>

      <div className="earth-card p-4 flex flex-col lg:flex-row gap-2.5">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by patient, plan ID or goal…"
          aria-label="Search AI plans"
          className="flex-1 rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
        />
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
          aria-label="Filter AI plans by status"
          className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
        >
          {STATUS_FILTERS.map((status) => (
            <option key={status} value={status}>{status}</option>
          ))}
        </select>
        <p className="self-center text-[11px] text-ink-muted lg:ml-auto">{filtered.length} plan{filtered.length === 1 ? '' : 's'}</p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Bot className="w-8 h-8" />}
          title="No AI plans match these filters"
          description="Adjust the status filter or search for a different patient."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((plan) => (
            <article key={plan.id} className="earth-card p-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-mint-soft text-forest flex items-center justify-center shrink-0">
                  <Bot className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink truncate">{plan.patientName}</p>
                  <p className="text-[11px] text-ink-muted">{plan.id} · {plan.goal}</p>
                </div>
                <AiStatusBadge status={plan.status} />
              </div>

              <div className="flex flex-wrap gap-1.5">
                <Badge variant="olive">AI generated</Badge>
                <Badge variant="neutral">{plan.confidence}% confidence</Badge>
                {['Approved', 'Shared with Patient'].includes(plan.status) && <Badge variant="success">Nutritionist reviewed</Badge>}
              </div>

              <p className="text-[11px] text-ink-muted leading-relaxed line-clamp-3">{plan.explanation}</p>

              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <div><p className="text-ink-muted">Calories</p><p className="font-semibold text-ink">{plan.targets.calories}</p></div>
                <div><p className="text-ink-muted">Protein</p><p className="font-semibold text-ink">{plan.targets.protein}g</p></div>
                <div><p className="text-ink-muted">Generated</p><p className="font-semibold text-ink">{formatDate(plan.generatedAt)}</p></div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-surface-border">
                <Button size="sm" leftIcon={<ClipboardCheck className="w-3.5 h-3.5" />} onClick={() => openReview(plan)}>Review plan</Button>
                <Button size="sm" variant="outline" leftIcon={<UserRound className="w-3.5 h-3.5" />} onClick={() => navigate(`/patients/${plan.patientId}`)}>Patient</Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <DemoNotice compact>
        AI content in this module is mock text. No model is called, and no plan is shared outside this browser
        session.
      </DemoNotice>

      <Modal
        isOpen={Boolean(reviewing && draft)}
        onClose={closeReview}
        title={draft ? `Review AI plan · ${draft.patientName}` : 'Review AI plan'}
        description="Edit the generated plan before approval. AI content is clearly labelled."
        maxWidth="2xl"
      >
        {draft && patient && profile && totals && (
          <div className="space-y-4 max-h-[72vh] overflow-y-auto pr-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="olive">AI generated · {draft.model}</Badge>
              <AiStatusBadge status={draft.status} />
              {reviewed && <Badge variant="success">Nutritionist reviewed</Badge>}
              <span className="text-[11px] text-ink-muted ml-auto">Confidence {draft.confidence}%</span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="rounded-lg border border-surface-border p-4">
                <SectionHeading title="Patient dietary profile" subtitle="Authorized information for plan review." />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <Field label="Patient" value={patient.name} />
                  <Field label="Reference" value={patient.referenceId} />
                  <Field label="Dietary preference" value={patient.dietaryPreference} />
                  <Field label="Activity" value={profile.activityLevel} />
                  <Field label="Allergies" value={profile.allergies.join(', ') || 'None reported'} />
                  <Field label="Intolerances" value={profile.intolerances.join(', ') || 'None reported'} />
                  <Field label="Goals" value={profile.goals.join(', ')} className="sm:col-span-2" />
                  <Field
                    label="Health conditions"
                    value={patient.accessLevel === 'Full access' ? profile.healthConditions.join(', ') || 'None reported' : 'Restricted by consent'}
                    className="sm:col-span-2"
                  />
                </div>
              </section>

              <section className="rounded-lg border border-surface-border p-4">
                <SectionHeading title="AI explanation and recommendations" subtitle="Generated content for nutritionist review." />
                <p className="text-xs text-ink-muted leading-relaxed mt-3">{draft.explanation}</p>
                <ul className="mt-3 space-y-1.5">
                  {draft.recommendations.map((recommendation) => (
                    <li key={recommendation} className="flex items-start gap-2 text-xs text-ink">
                      <Sparkles className="w-3.5 h-3.5 text-teal mt-0.5 shrink-0" /> {recommendation}
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-muted">
                  <span>Calories <strong className="text-ink">{totals.calories}</strong> / {draft.targets.calories}</span>
                  <span>Protein <strong className="text-ink">{totals.protein}g</strong> / {draft.targets.protein}g</span>
                  <span>Carbs <strong className="text-ink">{totals.carbs}g</strong> / {draft.targets.carbs}g</span>
                  <span>Fat <strong className="text-ink">{totals.fat}g</strong> / {draft.targets.fat}g</span>
                  <span>Fibre <strong className="text-ink">{totals.fibre}g</strong> / {draft.targets.fibre}g</span>
                </div>
              </section>
            </div>

            <MealPlanEditor
              meals={draft.meals}
              onChange={(meals) => setDraft((prev) => (prev ? { ...prev, meals } : prev))}
              targets={draft.targets}
              onTargetsChange={(targets) => setDraft((prev) => (prev ? { ...prev, targets } : prev))}
              foods={foods}
            />

            <div>
              <label htmlFor="ai-comments" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Nutritionist comments
              </label>
              <textarea
                id="ai-comments"
                rows={3}
                value={draft.nutritionistComments}
                onChange={(event) => {
                  setDraft((prev) => (prev ? { ...prev, nutritionistComments: event.target.value } : prev));
                  setCommentsError('');
                }}
                className={`mt-1 w-full rounded-md border bg-white px-3 py-2 text-xs text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                  commentsError ? 'border-state-error' : 'border-surface-border focus:border-teal'
                }`}
                placeholder="Document your review, substitutions and clinical rationale."
              />
              {commentsError && <p className="text-xs text-state-error font-medium mt-1">{commentsError}</p>}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-surface-border">
              <Button size="sm" variant="outline" onClick={closeReview}>Close</Button>
              <Button size="sm" variant="outline" leftIcon={<RefreshCw className="w-4 h-4" />} onClick={regenerate}>Request regeneration</Button>
              <Button size="sm" variant="secondary" onClick={saveDraft}>Save draft</Button>
              <Button size="sm" variant="danger" leftIcon={<ThumbsDown className="w-4 h-4" />} onClick={reject}>Reject</Button>
              <Button size="sm" leftIcon={<CheckCircle2 className="w-4 h-4" />} onClick={approve}>Approve</Button>
              <Button size="sm" variant="outline" leftIcon={<Send className="w-4 h-4" />} onClick={share} disabled={draft.status !== 'Approved'}>
                Share with patient
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
