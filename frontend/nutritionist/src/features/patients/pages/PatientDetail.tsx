import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ClipboardList,
  FilePlus2,
  Lock,
  MessageSquarePlus,
  ShieldCheck,
  TrendingUp,
  UserRound,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge, Button, EmptyState, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import { bmiLabel, calcBmi, formatDate } from '../../../services/nutritionistMockData';
import {
  AccessBadge,
  Avatar,
  DemoNotice,
  Field,
  PageHeader,
  PlanStatusBadge,
  ProgressBar,
  ProgressStatusBadge,
  SectionHeading,
} from '../../../components/NutritionistUI';

type Tab = 'overview' | 'plans' | 'progress' | 'notes';

const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'plans', label: 'Diet plans' },
  { key: 'progress', label: 'Progress' },
  { key: 'notes', label: 'Notes' },
];

export const PatientDetail: React.FC = () => {
  const { patientId } = useParams<{ patientId: string }>();
  const navigate = useNavigate();
  const pushToast = useToastStore((state) => state.push);

  const patients = useNutritionistStore((state) => state.patients);
  const profiles = useNutritionistStore((state) => state.dietaryProfiles);
  const dietPlans = useNutritionistStore((state) => state.dietPlans);
  const progressRecords = useNutritionistStore((state) => state.progressRecords);
  const consultations = useNutritionistStore((state) => state.consultations);
  const addProgressNote = useNutritionistStore((state) => state.addProgressNote);

  const [tab, setTab] = useState<Tab>('overview');
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [saving, setSaving] = useState(false);

  const patient = patients.find((item) => item.id === patientId);
  const profile = profiles.find((item) => item.patientId === patientId);
  const patientPlans = useMemo(
    () => dietPlans.filter((plan) => plan.patientId === patientId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    [dietPlans, patientId]
  );
  const records = useMemo(
    () =>
      progressRecords
        .filter((record) => record.patientId === patientId)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [progressRecords, patientId]
  );
  const patientConsultations = useMemo(
    () => consultations.filter((item) => item.patientId === patientId),
    [consultations, patientId]
  );

  if (!patient || !profile) {
    return (
      <div className="space-y-4">
        <EmptyState
          icon={<UserRound className="w-8 h-8" />}
          title="Patient not found"
          description="This patient is not assigned to you or the reference is invalid."
          actionLabel="Back to assigned patients"
          onAction={() => navigate('/patients')}
        />
      </div>
    );
  }

  const latest = records[0];
  const bmi = latest?.bmi ?? calcBmi(profile.weightKg, profile.heightCm);
  const activePlan = patientPlans.find((plan) => plan.status === 'Active');
  const fullAccess = patient.accessLevel === 'Full access';
  const notes = records.filter((record) => record.note);
  const chartData = [...records]
    .sort((a, b) => (a.date > b.date ? 1 : -1))
    .map((record) => ({
      date: new Date(`${record.date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      weight: record.weightKg,
      bmi: record.bmi,
    }));

  const saveNote = (event: React.FormEvent) => {
    event.preventDefault();
    if (!note.trim()) {
      setNoteError('Add a progress or consultation note.');
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      addProgressNote(patient.id, note.trim());
      setSaving(false);
      setNote('');
      setNoteOpen(false);
      pushToast({ variant: 'success', title: 'Note saved', message: `Progress note added for ${patient.name}.` });
    }, 500);
  };

  return (
    <div className="space-y-6">
      <Link to="/patients" className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-forest">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to assigned patients
      </Link>

      <PageHeader
        eyebrow={`${patient.referenceId} · ${patient.dietaryPreference}`}
        title={patient.name}
        description={`${patient.age} years · ${patient.gender} · ${patient.nutritionGoal}`}
        icon={<UserRound className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" leftIcon={<ClipboardList className="w-4 h-4" />} onClick={() => navigate(`/dietary-profiles?patient=${patient.id}`)}>
              Dietary profile
            </Button>
            <Button size="sm" leftIcon={<FilePlus2 className="w-4 h-4" />} onClick={() => navigate(`/diet-plans?patient=${patient.id}&new=1`)}>
              Create diet plan
            </Button>
          </div>
        }
      />

      <div className="earth-card p-4 flex flex-col lg:flex-row lg:items-center gap-4">
        <Avatar initials={patient.initials} size="lg" />
        <div className="flex flex-wrap gap-2">
          <ProgressStatusBadge status={patient.progressStatus} />
          <AccessBadge level={patient.accessLevel} />
          {activePlan ? <PlanStatusBadge status={activePlan.status} /> : <Badge variant="neutral">No active plan</Badge>}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 lg:ml-auto text-xs">
          <Field label="Latest weight" value={`${latest?.weightKg ?? profile.weightKg} kg`} />
          <Field label="BMI" value={`${bmi} · ${bmiLabel(bmi)}`} />
          <Field label="Adherence" value={`${latest?.adherence ?? 0}%`} />
          <Field label="Goal completion" value={`${latest?.goalCompletion ?? 0}%`} />
        </div>
      </div>

      {!fullAccess && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-800">
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            This patient has {patient.accessLevel.toLowerCase()}. Sensitive health details, lab values and full
            nutrition logs are hidden until consent is granted. Only the authorized dietary profile is shown.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Patient detail sections">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              tab === item.key ? 'bg-forest text-white' : 'bg-white border border-surface-border text-ink-muted hover:text-forest'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 space-y-6">
            <section className="earth-card p-5">
              <SectionHeading title="Dietary summary" subtitle="Authorized information for nutrition planning." />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
                <Field label="Dietary preference" value={patient.dietaryPreference} />
                <Field label="Activity level" value={profile.activityLevel} />
                <Field label="Allergies" value={profile.allergies.join(', ') || 'None reported'} />
                <Field label="Intolerances" value={profile.intolerances.join(', ') || 'None reported'} />
                <Field label="Dislikes" value={profile.dislikes.join(', ') || 'None recorded'} />
                <Field label="Preferred cuisines" value={profile.preferredCuisines.join(', ')} />
                <Field label="Water intake" value={`${profile.waterIntakeLitres} L/day`} />
                <Field label="Meal timings" value={`${profile.mealTimings.breakfast} · ${profile.mealTimings.lunch} · ${profile.mealTimings.dinner}`} />
              </div>
              <div className="mt-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Nutrition goals</p>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {profile.goals.map((goal) => (
                    <Badge key={goal} variant="olive">{goal}</Badge>
                  ))}
                </div>
              </div>
            </section>

            <section className="earth-card p-5">
              <SectionHeading title="Authorized health information" subtitle="Only clinician-relevant details are shown." />
              {fullAccess ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
                  <Field label="Health conditions" value={profile.healthConditions.join(', ') || 'None reported'} />
                  <Field label="Clinician restrictions" value={profile.clinicianRestrictions.join(' ') || 'None'} />
                  <Field label="Nutritionist notes" value={profile.notes} className="sm:col-span-2" />
                </div>
              ) : (
                <div className="mt-4 rounded-lg border border-dashed border-surface-border bg-surface-base/60 p-4">
                  <Lock className="w-4 h-4 text-ink-muted" />
                  <p className="text-xs text-ink-muted mt-1.5">
                    Health conditions and clinician restrictions are hidden because consent is not complete.
                  </p>
                </div>
              )}
            </section>

            <section className="earth-card p-5">
              <SectionHeading title="Recent consultations" subtitle="Previous nutrition discussions for this patient." action={<Link to="/consultations" className="text-[11px] font-medium text-teal hover:text-forest">All consultations</Link>} />
              {patientConsultations.length === 0 ? (
                <p className="text-xs text-ink-muted mt-3">No consultations recorded.</p>
              ) : (
                <ul className="divide-y divide-surface-border mt-2">
                  {patientConsultations.slice(0, 3).map((consultation) => (
                    <li key={consultation.id} className="py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-ink">{formatDate(consultation.date)} · {consultation.type}</p>
                        <span className="text-[10px] text-ink-muted">{consultation.id}</span>
                      </div>
                      <p className="text-[11px] text-ink-muted mt-0.5 leading-snug">{consultation.summary}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="space-y-6">
            <section className="earth-card p-5">
              <SectionHeading title="Care plan" subtitle="Current nutrition plan status." />
              {activePlan ? (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-ink">{activePlan.id}</p>
                    <PlanStatusBadge status={activePlan.status} />
                  </div>
                  <p className="text-[11px] text-ink-muted">{activePlan.goal} · {activePlan.targets.calories} kcal · {activePlan.targets.protein}g protein</p>
                  <Button size="sm" variant="outline" className="w-full" onClick={() => navigate(`/diet-plans?patient=${patient.id}`)}>
                    Open plan
                  </Button>
                </div>
              ) : (
                <div className="mt-3">
                  <p className="text-xs text-ink-muted">No active diet plan yet.</p>
                  <Button size="sm" className="mt-2" onClick={() => navigate(`/diet-plans?patient=${patient.id}&new=1`)}>
                    Create plan
                  </Button>
                </div>
              )}
            </section>

            <section className="earth-card p-5">
              <SectionHeading title="Goal completion" subtitle="Latest mock progress review." />
              <div className="mt-4 space-y-3">
                <ProgressBar value={latest?.goalCompletion ?? 0} label="Goal completion" />
                <ProgressBar value={latest?.adherence ?? 0} label="Diet plan adherence" tone={(latest?.adherence ?? 0) < 65 ? 'warning' : 'forest'} />
                <ProgressBar value={(latest?.waterLitres ?? 0) * 25} label={`Water intake · ${latest?.waterLitres ?? 0} L`} />
              </div>
            </section>

            <section className="earth-card p-5">
              <SectionHeading title="Actions" subtitle="Frontend demonstration actions." />
              <div className="mt-3 space-y-2">
                <Button size="sm" variant="outline" className="w-full justify-start" leftIcon={<MessageSquarePlus className="w-4 h-4" />} onClick={() => setNoteOpen(true)}>
                  Add nutrition note
                </Button>
                <Button size="sm" variant="outline" className="w-full justify-start" leftIcon={<ShieldCheck className="w-4 h-4" />} onClick={() => navigate('/verification')}>
                  View verification
                </Button>
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === 'plans' && (
        <section className="earth-card p-5">
          <SectionHeading
            title="Diet plan history"
            subtitle="Plans created for this patient."
            action={<Button size="sm" onClick={() => navigate(`/diet-plans?patient=${patient.id}&new=1`)}>Create plan</Button>}
          />
          {patientPlans.length === 0 ? (
            <EmptyState
              title="No diet plans yet"
              description="Create the first personalized nutrition plan for this patient."
              actionLabel="Create diet plan"
              onAction={() => navigate(`/diet-plans?patient=${patient.id}&new=1`)}
            />
          ) : (
            <div className="mt-4 space-y-3">
              {patientPlans.map((plan) => (
                <div key={plan.id} className="rounded-lg border border-surface-border bg-white p-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-ink">{plan.id} · {plan.goal}</p>
                      <p className="text-[11px] text-ink-muted">
                        Created {formatDate(plan.createdAt)} · Updated {formatDate(plan.updatedAt)} · {plan.targets.calories} kcal · {plan.targets.protein}g protein
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <PlanStatusBadge status={plan.status} />
                      <Button size="sm" variant="outline" onClick={() => navigate(`/diet-plans?patient=${patient.id}`)}>Open</Button>
                    </div>
                  </div>
                  <p className="text-[11px] text-ink-muted mt-2">{plan.notes}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'progress' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <section className="xl:col-span-2 earth-card p-5">
            <SectionHeading title="Weight and BMI trend" subtitle="Mock progress measurements, not clinical records." />
            <div className="h-64 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#566157' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#566157' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E4E8DF', fontSize: 12 }} />
                  <Line type="monotone" dataKey="weight" name="Weight (kg)" stroke="#174D3A" strokeWidth={2.5} dot={{ r: 3, fill: '#174D3A' }} />
                  <Line type="monotone" dataKey="bmi" name="BMI" stroke="#75A987" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-4 mt-2 text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-forest" /> Weight</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-mint" /> BMI</span>
            </div>
          </section>
          <section className="earth-card p-5">
            <SectionHeading title="Latest measurements" subtitle="Weekly mock check-ins." />
            <ul className="divide-y divide-surface-border mt-2">
              {records.slice(0, 5).map((record) => (
                <li key={record.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-ink">{formatDate(record.date)}</p>
                    <p className="text-[10px] text-ink-muted">{record.calories} / {record.targetCalories} kcal · {record.adherence}% adherence</p>
                  </div>
                  <p className="text-xs font-semibold text-ink">{record.weightKg} kg</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {tab === 'notes' && (
        <section className="earth-card p-5">
          <SectionHeading
            title="Nutrition notes"
            subtitle="Observations stored against mock progress check-ins."
            action={<Button size="sm" leftIcon={<MessageSquarePlus className="w-4 h-4" />} onClick={() => setNoteOpen(true)}>Add note</Button>}
          />
          {notes.length === 0 ? (
            <EmptyState
              icon={<Activity className="w-8 h-8" />}
              title="No notes yet"
              description="Add a nutrition consultation note to keep the patient's progress context together."
              actionLabel="Add note"
              onAction={() => setNoteOpen(true)}
            />
          ) : (
            <ul className="divide-y divide-surface-border mt-3">
              {notes.map((record) => (
                <li key={record.id} className="py-3">
                  <p className="text-[11px] text-ink-muted">{formatDate(record.date)}</p>
                  <p className="text-sm text-ink mt-0.5">{record.note}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <DemoNotice compact>
        Patient information is mock data. Access controls demonstrate consent-aware UI only; no real records are
        retrieved.
      </DemoNotice>

      <Modal isOpen={noteOpen} onClose={() => setNoteOpen(false)} title={`Add note · ${patient.name}`} description="Saved to the local mock progress record." maxWidth="md">
        <form onSubmit={saveNote} className="space-y-4">
          <div>
            <label htmlFor="detail-note" className="block text-xs font-semibold text-ink uppercase tracking-wider">Nutrition note</label>
            <textarea
              id="detail-note"
              rows={4}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                setNoteError('');
              }}
              className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                noteError ? 'border-state-error' : 'border-surface-border focus:border-teal'
              }`}
              placeholder="Progress observation, dietary changes or follow-up recommendations."
            />
            {noteError && <p className="text-xs text-state-error font-medium mt-1">{noteError}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setNoteOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>Save note</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
