import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  Sparkles,
  TrendingUp,
  UserPlus,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button, EmptyState } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import { formatDate, dateWithOffset } from '../../../services/nutritionistMockData';
import {
  AiStatusBadge,
  Avatar,
  PageHeader,
  PlanStatusBadge,
  ProgressBar,
  ProgressStatusBadge,
  SectionHeading,
  StatCard,
} from '../../../components/NutritionistUI';

type RangeKey = 'today' | 'week' | 'month' | 'custom';

const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'custom', label: 'Custom Range' },
];

export const NutritionistOverview: React.FC = () => {
  const navigate = useNavigate();
  const patients = useNutritionistStore((state) => state.patients);
  const dietPlans = useNutritionistStore((state) => state.dietPlans);
  const aiPlans = useNutritionistStore((state) => state.aiPlans);
  const progressRecords = useNutritionistStore((state) => state.progressRecords);
  const nutritionLogs = useNutritionistStore((state) => state.nutritionLogs);
  const notifications = useNutritionistStore((state) => state.notifications);

  const [range, setRange] = useState<RangeKey>('week');
  const [customFrom, setCustomFrom] = useState(dateWithOffset(-14));
  const [customTo, setCustomTo] = useState(dateWithOffset(0));

  const [rangeStart, rangeEnd] = useMemo(() => {
    if (range === 'today') return [dateWithOffset(0), dateWithOffset(0)];
    if (range === 'week') return [dateWithOffset(-6), dateWithOffset(0)];
    if (range === 'month') return [dateWithOffset(-29), dateWithOffset(0)];
    return [customFrom <= customTo ? customFrom : customTo, customFrom <= customTo ? customTo : customFrom];
  }, [range, customFrom, customTo]);

  const inRange = (date: string) => date >= rangeStart && date <= rangeEnd;
  const today = dateWithOffset(0);

  const stats = useMemo(() => {
    const activePatients = patients.filter((patient) => patient.planStatus === 'Active').length;
    const newAssignments = patients.filter((patient) => inRange(patient.assignedDate)).length;
    const assignedCount = patients.length;
    const plansCreated = dietPlans.filter((plan) => inRange(plan.createdAt)).length;
    const awaitingReview = dietPlans.filter((plan) => plan.status === 'Draft').length;
    const aiAwaiting = aiPlans.filter((plan) =>
      ['AI Generated', 'Pending Review', 'Changes Required'].includes(plan.status)
    ).length;
    const upcoming = patients.filter((patient) => patient.nextConsultation && patient.nextConsultation >= today).length;
    const needsReview = patients.filter((patient) =>
      ['Needs Attention', 'At Risk'].includes(patient.progressStatus)
    ).length;
    return { assignedCount, activePatients, newAssignments, plansCreated, awaitingReview, aiAwaiting, upcoming, needsReview };
  }, [patients, dietPlans, aiPlans, rangeStart, rangeEnd]);

  const recentAssignments = useMemo(
    () =>
      patients
        .filter((patient) => inRange(patient.assignedDate))
        .sort((a, b) => (a.assignedDate < b.assignedDate ? 1 : -1))
        .slice(0, 4),
    [patients, rangeStart, rangeEnd]
  );

  const upcomingConsultations = useMemo(
    () =>
      patients
        .filter((patient) => patient.nextConsultation && patient.nextConsultation >= today)
        .sort((a, b) => ((a.nextConsultation ?? '') > (b.nextConsultation ?? '') ? 1 : -1))
        .slice(0, 4),
    [patients, today]
  );

  const recentPlans = useMemo(
    () =>
      dietPlans
        .filter((plan) => inRange(plan.createdAt))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
        .slice(0, 4),
    [dietPlans, rangeStart, rangeEnd]
  );

  const pendingAiPlans = useMemo(
    () =>
      aiPlans
        .filter((plan) => ['AI Generated', 'Pending Review', 'Changes Required'].includes(plan.status))
        .slice(0, 4),
    [aiPlans]
  );

  const progressOverview = useMemo(
    () =>
      patients
        .map((patient) => {
          const records = progressRecords
            .filter((record) => record.patientId === patient.id)
            .sort((a, b) => (a.date < b.date ? 1 : -1));
          return { patient, latest: records[0] };
        })
        .filter((row) => row.latest)
        .sort((a, b) => (a.latest!.goalCompletion > b.latest!.goalCompletion ? 1 : -1))
        .slice(0, 5),
    [patients, progressRecords]
  );

  const activityData = useMemo(
    () =>
      Array.from({ length: 7 }).map((_, index) => {
        const date = dateWithOffset(-6 + index);
        const dayLogs = nutritionLogs.filter((log) => log.date === date);
        return {
          day: new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' }),
          calories: dayLogs.reduce(
            (total, log) => total + Object.values(log.meals).reduce((sum, meal) => sum + meal.calories, 0),
            0
          ),
          protein: dayLogs.reduce(
            (total, log) => total + Object.values(log.meals).reduce((sum, meal) => sum + meal.protein, 0),
            0
          ),
        };
      }),
    [nutritionLogs]
  );

  const quickActions = (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" leftIcon={<UtensilsCrossed className="w-4 h-4" />} onClick={() => navigate('/diet-plans?new=1')}>
        Create diet plan
      </Button>
      <Button
        size="sm"
        variant="outline"
        leftIcon={<Sparkles className="w-4 h-4" />}
        onClick={() => navigate('/ai-plan-review')}
      >
        Review AI plans
      </Button>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nutritionist overview"
        description="A clinical snapshot of your assigned patients, diet plans and AI recommendations."
        icon={<ClipboardList className="w-5 h-5" />}
        actions={quickActions}
      />

      <div className="earth-card p-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Date range filter">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setRange(option.key)}
                aria-pressed={range === option.key}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  range === option.key
                    ? 'bg-forest text-white'
                    : 'bg-surface-base text-ink-muted hover:text-forest'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {range === 'custom' && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[11px] font-medium text-ink-muted" htmlFor="overview-from">
                From
              </label>
              <input
                id="overview-from"
                type="date"
                value={customFrom}
                onChange={(event) => setCustomFrom(event.target.value)}
                className="rounded-md border border-surface-border bg-white px-2 py-1.5 text-xs text-ink focus:border-teal focus:outline-none"
              />
              <label className="text-[11px] font-medium text-ink-muted" htmlFor="overview-to">
                To
              </label>
              <input
                id="overview-to"
                type="date"
                value={customTo}
                onChange={(event) => setCustomTo(event.target.value)}
                className="rounded-md border border-surface-border bg-white px-2 py-1.5 text-xs text-ink focus:border-teal focus:outline-none"
              />
            </div>
          )}
          <p className="lg:ml-auto text-[11px] text-ink-muted">
            Showing {formatDate(rangeStart)} – {formatDate(rangeEnd)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard label="Total assigned patients" value={stats.assignedCount} icon={<Users className="w-5 h-5" />} hint="Active care list" />
        <StatCard label="Active patients" value={stats.activePatients} icon={<ClipboardCheck className="w-5 h-5" />} tone="teal" hint="With an active plan" />
        <StatCard label="New patient assignments" value={stats.newAssignments} icon={<UserPlus className="w-5 h-5" />} tone="mint" hint="In selected range" />
        <StatCard label="Diet plans created" value={stats.plansCreated} icon={<UtensilsCrossed className="w-5 h-5" />} tone="teal" hint="In selected range" />
        <StatCard label="Plans awaiting review" value={stats.awaitingReview} icon={<ClipboardList className="w-5 h-5" />} tone="warning" hint="Draft plans" />
        <StatCard label="AI plans awaiting approval" value={stats.aiAwaiting} icon={<Sparkles className="w-5 h-5" />} tone="warning" hint="Never auto-approved" />
        <StatCard label="Upcoming consultations" value={stats.upcoming} icon={<CalendarClock className="w-5 h-5" />} tone="forest" hint="Scheduled ahead" />
        <StatCard label="Patients needing progress review" value={stats.needsReview} icon={<TrendingUp className="w-5 h-5" />} tone="danger" hint="Needs attention or at risk" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 space-y-6">
          <section className="earth-card p-5">
            <SectionHeading
              title="Weekly nutrition activity"
              subtitle="Aggregated mock calorie and protein logs for the last seven days."
              action={<span className="text-[11px] text-ink-muted">Mock data</span>}
            />
            <div className="h-60 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activityData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#566157' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#566157' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{ borderRadius: 8, border: '1px solid #E4E8DF', fontSize: 12 }}
                    formatter={(value: number, name: string) => [name === 'calories' ? `${value} kcal` : `${value} g`, name === 'calories' ? 'Calories' : 'Protein']}
                  />
                  <ReferenceLine y={2100} stroke="#C98A2E" strokeDasharray="4 4" label={{ value: 'Avg target', position: 'insideTopRight', fontSize: 10, fill: '#B8863B' }} />
                  <Bar dataKey="calories" name="calories" fill="#286B50" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap items-center gap-4 mt-2 text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-teal" /> Recorded calories
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t border-dashed border-amber-500" /> Average target
              </span>
            </div>
          </section>

          <section className="earth-card p-5">
            <SectionHeading
              title="Recent patient assignments"
              subtitle="New patients added to your care list."
              action={
                <Link to="/patients" className="text-[11px] font-medium text-teal hover:text-forest inline-flex items-center gap-1">
                  View all <ArrowRight className="w-3 h-3" />
                </Link>
              }
            />
            {recentAssignments.length === 0 ? (
              <EmptyState
                title="No assignments in this range"
                description="Try a wider date range or view your full assigned patient list."
                actionLabel="View all patients"
                onAction={() => navigate('/patients')}
              />
            ) : (
              <ul className="divide-y divide-surface-border mt-2">
                {recentAssignments.map((patient) => (
                  <li key={patient.id} className="py-3 flex items-center gap-3">
                    <Avatar initials={patient.initials} size="sm" />
                    <div className="min-w-0 flex-1">
                      <Link to={`/patients/${patient.id}`} className="text-sm font-medium text-ink hover:text-forest">
                        {patient.name}
                      </Link>
                      <p className="text-[11px] text-ink-muted">
                        {patient.referenceId} · {patient.nutritionGoal} · assigned {formatDate(patient.assignedDate)}
                      </p>
                    </div>
                    <ProgressStatusBadge status={patient.progressStatus} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="earth-card p-5">
            <SectionHeading
              title="Patient progress overview"
              subtitle="Goal completion from the latest mock progress review."
              action={
                <Link to="/patient-progress" className="text-[11px] font-medium text-teal hover:text-forest inline-flex items-center gap-1">
                  Open progress <ArrowRight className="w-3 h-3" />
                </Link>
              }
            />
            <div className="space-y-4 mt-4">
              {progressOverview.map(({ patient, latest }) => (
                <div key={patient.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Link to={`/patients/${patient.id}`} className="text-xs font-medium text-ink hover:text-forest">
                      {patient.name}
                    </Link>
                    <span className="text-[11px] text-ink-muted">
                      {latest!.weightKg} kg · BMI {latest!.bmi}
                    </span>
                  </div>
                  <ProgressBar
                    value={latest!.goalCompletion}
                    tone={latest!.goalCompletion < 65 ? 'warning' : 'forest'}
                    label={`Goal completion · ${latest!.adherence}% adherence`}
                  />
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="space-y-6">
          <section className="earth-card p-5">
            <SectionHeading
              title="Upcoming consultations"
              subtitle="Scheduled from the mock patient roster."
              action={
                <Link to="/consultations" className="text-[11px] font-medium text-teal hover:text-forest">
                  History
                </Link>
              }
            />
            {upcomingConsultations.length === 0 ? (
              <p className="text-xs text-ink-muted mt-3">No upcoming consultations are scheduled.</p>
            ) : (
              <ul className="divide-y divide-surface-border mt-2">
                {upcomingConsultations.map((patient) => (
                  <li key={patient.id} className="py-2.5">
                    <p className="text-xs font-medium text-ink">{patient.name}</p>
                    <p className="text-[11px] text-ink-muted">
                      {formatDate(patient.nextConsultation ?? '')} · {patient.nutritionGoal}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="earth-card p-5">
            <SectionHeading
              title="Recently created diet plans"
              subtitle="Drafts and active plans in the selected range."
              action={
                <Link to="/diet-plans" className="text-[11px] font-medium text-teal hover:text-forest">
                  Manage
                </Link>
              }
            />
            {recentPlans.length === 0 ? (
              <p className="text-xs text-ink-muted mt-3">No diet plans created in this range.</p>
            ) : (
              <ul className="divide-y divide-surface-border mt-2">
                {recentPlans.map((plan) => (
                  <li key={plan.id} className="py-2.5 flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-ink truncate">{plan.patientName}</p>
                      <p className="text-[11px] text-ink-muted">
                        {plan.id} · {plan.goal} · {plan.targets.calories} kcal
                      </p>
                    </div>
                    <PlanStatusBadge status={plan.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="earth-card p-5">
            <SectionHeading
              title="Pending AI plan reviews"
              subtitle="AI output must be reviewed before sharing."
              action={
                <Link to="/ai-plan-review" className="text-[11px] font-medium text-teal hover:text-forest">
                  Review
                </Link>
              }
            />
            {pendingAiPlans.length === 0 ? (
              <p className="text-xs text-ink-muted mt-3">No AI plans are awaiting review.</p>
            ) : (
              <ul className="divide-y divide-surface-border mt-2">
                {pendingAiPlans.map((plan) => (
                  <li key={plan.id} className="py-2.5">
                    <p className="text-xs font-medium text-ink truncate">{plan.patientName}</p>
                    <p className="text-[11px] text-ink-muted mb-1">
                      {plan.id} · {plan.confidence}% confidence
                    </p>
                    <AiStatusBadge status={plan.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="earth-card p-5">
            <SectionHeading
              title="Recent notifications"
              subtitle="Assignments, reviews and progress updates."
              action={
                <Link to="/notifications" className="text-[11px] font-medium text-teal hover:text-forest">
                  View all
                </Link>
              }
            />
            <ul className="divide-y divide-surface-border mt-2">
              {notifications.slice(0, 5).map((notification) => (
                <li key={notification.id} className="py-2.5">
                  <div className="flex items-start gap-2">
                    <span
                      className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                        notification.read ? 'bg-surface-border' : 'bg-teal'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-ink">{notification.title}</p>
                      <p className="text-[11px] text-ink-muted leading-snug mt-0.5">{notification.message}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <p className="text-[11px] text-ink-muted">
        Activity totals shown here are derived from demonstration logs and are not real patient measurements.
      </p>
    </div>
  );
};
