import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  ClipboardList,
  Dumbbell,
  Lock,
  Plus,
  Stethoscope,
  TrendingUp,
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
import { Button, EmptyState, Input, Modal, useToastStore } from '@shared';
import {
  getCurrentPartner,
  useFitnessStore,
} from '../../../store/useFitnessStore';
import { dateWithOffset, formatDate } from '../../../services/fitnessMockData';
import {
  AttendanceStatusBadge,
  Avatar,
  Field,
  MemberStatusBadge,
  PageHeader,
  PlanStatusBadge,
  ProgressBar,
  SectionHeading,
  SessionStatusBadge,
} from '../../../components/FitnessUI';

export const MemberDetail: React.FC = () => {
  const { memberId } = useParams<{ memberId: string }>();
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const profile = getCurrentPartner(state);
  const addProgressRecord = state.addProgressRecord;

  const member = state.members.find((item) => item.id === memberId);
  const isTrainer = state.currentRole === 'FITNESS_TRAINER';
  const notAssigned = isTrainer && (!member || member.assignedTrainerId !== profile.linkedTrainerId);

  const plans = useMemo(
    () => state.workoutPlans.filter((plan) => plan.memberId === memberId),
    [state.workoutPlans, memberId]
  );
  const sessions = useMemo(
    () =>
      state.sessions
        .filter((session) => session.memberId === memberId)
        .sort((a, b) => `${b.date}${b.startTime}`.localeCompare(`${a.date}${a.startTime}`)),
    [state.sessions, memberId]
  );
  const progress = useMemo(
    () =>
      state.progressRecords
        .filter((record) => record.memberId === memberId)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [state.progressRecords, memberId]
  );
  const attendance = useMemo(
    () =>
      state.attendance
        .filter((record) => record.memberId === memberId)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [state.attendance, memberId]
  );
  const history = useMemo(
    () =>
      state.trainingHistory
        .filter((record) => record.memberId === memberId)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [state.trainingHistory, memberId]
  );
  const membership = state.memberships.find((item) => item.memberId === memberId);
  const latest = progress[0];

  const [open, setOpen] = useState(false);
  const [weight, setWeight] = useState(latest ? String(latest.weightKg) : '');
  const [bodyFat, setBodyFat] = useState(latest ? String(latest.bodyFatPercent) : '');
  const [waist, setWaist] = useState(latest ? String(latest.waistCm) : '');
  const [attendanceValue, setAttendanceValue] = useState(latest ? String(latest.attendancePercent) : '75');
  const [strength, setStrength] = useState(latest ? String(latest.strengthScore) : '50');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const chartData = useMemo(
    () =>
      [...progress]
        .sort((a, b) => (a.date > b.date ? 1 : -1))
        .map((record) => ({
          date: new Date(`${record.date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
          weight: record.weightKg,
          bodyFat: record.bodyFatPercent,
        })),
    [progress]
  );

  if (notAssigned) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Member not available"
          description="This member is not assigned to your trainer record."
          icon={<Lock className="w-5 h-5" />}
          actions={<Link to="/members"><Button size="sm" variant="outline" leftIcon={<ArrowLeft className="w-4 h-4" />}>Back to members</Button></Link>}
        />
        <EmptyState
          icon={<Lock className="w-8 h-8" />}
          title="Access restricted in trainer mode"
          description="Switch to the gym owner role to view the full studio roster, or ask the owner to assign this member to you."
          actionLabel="Back to assigned members"
          onAction={() => window.history.back()}
        />
      </div>
    );
  }

  if (!member) {
    return (
      <div className="space-y-6">
        <PageHeader title="Member not found" description="This member does not exist in the current demonstration data." icon={<Lock className="w-5 h-5" />} />
        <EmptyState
          title="Member not found"
          description="The member may have been removed from the local demo dataset."
          actionLabel="Back to members"
          onAction={() => window.history.back()}
        />
      </div>
    );
  }

  const submitProgress = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!weight || Number(weight) <= 0) next.weight = 'Enter a valid weight.';
    if (!bodyFat || Number(bodyFat) <= 0) next.bodyFat = 'Enter a valid body fat percentage.';
    if (!attendanceValue || Number(attendanceValue) < 0 || Number(attendanceValue) > 100)
      next.attendance = 'Enter attendance between 0 and 100.';
    if (!strength || Number(strength) < 0 || Number(strength) > 100) next.strength = 'Enter a strength score between 0 and 100.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Check the progress form', message: 'Some measurements are invalid.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      const newWeight = Number(weight);
      const newBmi = latest ? Number((latest.bmi * (newWeight / latest.weightKg)).toFixed(1)) : 22;
      addProgressRecord({
        memberId: member.id,
        date: dateWithOffset(0),
        weightKg: newWeight,
        bodyFatPercent: Number(bodyFat),
        bmi: newBmi,
        chestCm: latest?.chestCm ?? 0,
        waistCm: Number(waist) || latest?.waistCm || 0,
        hipsCm: latest?.hipsCm ?? 0,
        armsCm: latest?.armsCm ?? 0,
        attendancePercent: Number(attendanceValue),
        strengthScore: Number(strength),
        note: 'Progress recorded from the member profile in this demonstration.',
      });
      setSaving(false);
      setOpen(false);
      pushToast({ variant: 'success', title: 'Progress recorded', message: `A new measurement was saved for ${member.name}.` });
    }, 450);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Member profile"
        title={member.name}
        description={`${member.referenceId} - ${member.age} yrs - ${member.fitnessLevel} level`}
        icon={<Avatar initials={member.initials} />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/members"><Button size="sm" variant="outline" leftIcon={<ArrowLeft className="w-4 h-4" />}>Back</Button></Link>
            <Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={() => setOpen(true)}>Record progress</Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="earth-card p-5">
          <div className="flex items-start gap-3">
            <Avatar initials={member.initials} size="lg" />
            <div className="min-w-0">
              <p className="text-base font-display font-semibold text-ink">{member.name}</p>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                <MemberStatusBadge status={member.status} />
                <span className="rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">{member.goal}</span>
              </div>
            </div>
          </div>
          <div className="mt-4 pt-4 border-t border-surface-border space-y-3">
            <Field label="Assigned trainer" value={member.assignedTrainerName} />
            <Field label="Membership" value={member.membershipPlanName} />
            <Field label="Joined" value={formatDate(member.joinedDate)} />
            <Field label="Phone" value={member.phone} />
            <Field label="Email" value={member.email} />
          </div>
          {membership && (
            <div className="mt-4 rounded-lg bg-surface-base border border-surface-border p-3">
              <p className="text-[10px] uppercase tracking-wider text-ink-muted mb-1">Membership window</p>
              <p className="text-xs text-ink">{formatDate(membership.startDate)} to {formatDate(membership.endDate)}</p>
              <p className="text-[11px] text-ink-muted mt-1">Payment: {membership.paymentStatus} - {membership.status}</p>
            </div>
          )}
        </section>

        <section className="earth-card p-5 xl:col-span-2">
          <SectionHeading title="Health & restrictions" subtitle="Demonstration member notes; not medical records." />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
            <div className="flex items-start gap-2.5">
              <Stethoscope className="w-4 h-4 text-teal shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Medical notes</p>
                <p className="text-sm text-ink mt-0.5">{member.medicalNotes || 'None recorded.'}</p>
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Restrictions</p>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {member.restrictions.length ? (
                  member.restrictions.map((restriction) => (
                    <span key={restriction} className="rounded-full bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 text-[10px] font-medium">
                      {restriction}
                    </span>
                  ))
                ) : (
                  <span className="text-sm text-ink">None recorded.</span>
                )}
              </div>
            </div>
          </div>
          {latest && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-surface-border">
              <Field label="Weight" value={`${latest.weightKg} kg`} />
              <Field label="Body fat" value={`${latest.bodyFatPercent}%`} />
              <Field label="BMI" value={latest.bmi} />
              <Field label="Strength" value={`${latest.strengthScore}/100`} />
            </div>
          )}
          <div className="mt-4">
            <ProgressBar
              value={latest?.attendancePercent ?? 0}
              tone={(latest?.attendancePercent ?? 0) < 60 ? 'warning' : 'forest'}
              label="Latest attendance"
            />
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="earth-card p-5">
          <SectionHeading title="Weight & body fat trend" subtitle="Latest five progress check-ins." />
          {chartData.length === 0 ? (
            <p className="text-xs text-ink-muted mt-3">No progress records yet.</p>
          ) : (
            <div className="h-56 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#566157' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#566157' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E4E8DF', fontSize: 12 }} />
                  <Line type="monotone" dataKey="weight" name="Weight (kg)" stroke="#174D3A" strokeWidth={2} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="bodyFat" name="Body fat (%)" stroke="#B8863B" strokeWidth={2} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          {progress.length > 0 && (
            <ul className="mt-3 divide-y divide-surface-border">
              {progress.slice(0, 4).map((record) => (
                <li key={record.id} className="py-2 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-ink-muted">{formatDate(record.date)}</span>
                  <span className="text-ink">{record.weightKg} kg - {record.bodyFatPercent}% body fat - {record.attendancePercent}% attendance</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="earth-card p-5">
          <SectionHeading title="Workout plans" subtitle="Programmes assigned to this member." />
          {plans.length === 0 ? (
            <p className="text-xs text-ink-muted mt-3">No workout plans have been created for this member.</p>
          ) : (
            <ul className="mt-3 divide-y divide-surface-border">
              {plans.map((plan) => (
                <li key={plan.id} className="py-2.5 flex items-start gap-2">
                  <Dumbbell className="w-4 h-4 text-teal shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-ink truncate">{plan.name}</p>
                    <p className="text-[11px] text-ink-muted">{plan.goal} - {plan.durationWeeks} weeks - {plan.daysPerWeek} days/week</p>
                  </div>
                  <PlanStatusBadge status={plan.status} />
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3">
            <Link to="/workout-plans" className="text-[11px] font-medium text-teal hover:text-forest inline-flex items-center gap-1">
              Manage workout plans
            </Link>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="earth-card p-5">
          <SectionHeading title="Attendance" subtitle="Recent check-ins for this member." />
          {attendance.length === 0 ? (
            <p className="text-xs text-ink-muted mt-3">No attendance records yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-surface-border">
              {attendance.slice(0, 6).map((record) => (
                <li key={record.id} className="py-2.5 flex items-center gap-2 text-[11px]">
                  <CalendarClock className="w-3.5 h-3.5 text-teal shrink-0" />
                  <span className="text-ink">{formatDate(record.date)}</span>
                  <span className="text-ink-muted">{record.checkIn} - {record.sessionType}</span>
                  <span className="ml-auto"><AttendanceStatusBadge status={record.status} /></span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="earth-card p-5">
          <SectionHeading title="Training history" subtitle="Completed sessions and coaching notes." />
          {history.length === 0 ? (
            <p className="text-xs text-ink-muted mt-3">No training history recorded.</p>
          ) : (
            <ul className="mt-3 divide-y divide-surface-border">
              {history.slice(0, 5).map((record) => (
                <li key={record.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-ink">{record.sessionType} - {record.durationMinutes} min</p>
                    <span className="text-[11px] text-ink-muted">{formatDate(record.date)}</span>
                  </div>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    {record.exercisesCompleted}/{record.totalExercises} exercises - {record.caloriesBurned} kcal - {record.trainerName}
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">{record.notes}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {sessions.length > 0 && (
        <section className="earth-card p-5">
          <SectionHeading title="Session history" subtitle="Scheduled and completed sessions for this member." />
          <ul className="mt-3 divide-y divide-surface-border">
            {sessions.slice(0, 6).map((session) => (
              <li key={session.id} className="py-2.5 flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-teal shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-ink truncate">{session.title}</p>
                  <p className="text-[11px] text-ink-muted">{formatDate(session.date)} at {session.startTime} - {session.trainerName}</p>
                </div>
                <SessionStatusBadge status={session.status} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
        <TrendingUp className="w-3.5 h-3.5 text-teal" /> All measurements are fictional demonstration data.
      </div>

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={`Record progress - ${member.name}`}
        description="Measurements are saved to local mock progress records."
        maxWidth="md"
      >
        <form onSubmit={submitProgress} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Weight (kg)" type="number" step="0.1" min={1} value={weight} onChange={(event) => { setWeight(event.target.value); setErrors((prev) => ({ ...prev, weight: '' })); }} error={errors.weight} />
            <Input label="Body fat (%)" type="number" step="0.1" min={1} max={70} value={bodyFat} onChange={(event) => { setBodyFat(event.target.value); setErrors((prev) => ({ ...prev, bodyFat: '' })); }} error={errors.bodyFat} />
            <Input label="Waist (cm)" type="number" step="0.1" min={0} value={waist} onChange={(event) => setWaist(event.target.value)} />
            <Input label="Attendance (%)" type="number" min={0} max={100} value={attendanceValue} onChange={(event) => { setAttendanceValue(event.target.value); setErrors((prev) => ({ ...prev, attendance: '' })); }} error={errors.attendance} />
            <Input label="Strength score (0-100)" type="number" min={0} max={100} value={strength} onChange={(event) => { setStrength(event.target.value); setErrors((prev) => ({ ...prev, strength: '' })); }} error={errors.strength} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>Save progress</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
