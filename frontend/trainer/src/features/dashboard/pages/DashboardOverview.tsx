import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BicepsFlexed,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  Dumbbell,
  Plus,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button, EmptyState } from '@shared';
import {
  getCurrentPartner,
  scopeAttendance,
  scopeMembers,
  scopeProgress,
  scopeSessions,
  scopeWorkoutPlans,
  useFitnessStore,
} from '../../../store/useFitnessStore';
import { dateWithOffset, formatDate } from '../../../services/fitnessMockData';
import {
  PageHeader,
  ProgressBar,
  SectionHeading,
  SessionStatusBadge,
  StatCard,
} from '../../../components/FitnessUI';
import { SessionFormModal } from '../../../components/SessionFormModal';

export const DashboardOverview: React.FC = () => {
  const navigate = useNavigate();
  const state = useFitnessStore();
  const profile = getCurrentPartner(state);
  const isOwner = state.currentRole === 'GYM_OWNER';
  const members = scopeMembers(state);
  const plans = scopeWorkoutPlans(state);
  const sessions = scopeSessions(state);
  const attendance = scopeAttendance(state);
  const progress = scopeProgress(state);

  const [sessionOpen, setSessionOpen] = useState(false);

  const today = dateWithOffset(0);

  const upcomingSessions = useMemo(
    () =>
      sessions
        .filter((session) => session.status === 'Scheduled' && session.date >= today)
        .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))
        .slice(0, 5),
    [sessions, today]
  );

  const todaySessions = sessions.filter(
    (session) => session.date === today && session.status === 'Scheduled'
  );

  const activeMembers = members.filter((member) => member.status === 'Active');
  const activeTrainers = state.trainers.filter((trainer) => trainer.status === 'Active');
  const activePlans = plans.filter((plan) => plan.status === 'Active');
  const pendingPayments = state.memberships.filter((membership) => membership.paymentStatus !== 'Paid');

  const attendanceTrend = useMemo(
    () =>
      Array.from({ length: 7 }).map((_, index) => {
        const date = dateWithOffset(-6 + index);
        const dayRecords = attendance.filter((record) => record.date === date);
        return {
          day: new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' }),
          present: dayRecords.filter((record) => record.status === 'Present').length,
          late: dayRecords.filter((record) => record.status === 'Late').length,
        };
      }),
    [attendance]
  );

  const attentionMembers = useMemo(
    () =>
      members
        .map((member) => {
          const records = progress
            .filter((record) => record.memberId === member.id)
            .sort((a, b) => (a.date < b.date ? 1 : -1));
          return { member, latest: records[0] };
        })
        .filter((row) => row.latest && row.latest.attendancePercent < 70)
        .sort((a, b) => (a.latest!.attendancePercent > b.latest!.attendancePercent ? 1 : -1))
        .slice(0, 4),
    [members, progress]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={isOwner ? 'Gym owner workspace' : 'Trainer workspace'}
        title={`Welcome back, ${profile.fullName.split(' ')[0]}`}
        description={
          isOwner
            ? 'A studio-wide snapshot of trainers, members, memberships and coaching activity.'
            : 'A focused view of your assigned members, sessions and workout programming.'
        }
        icon={<ClipboardList className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              leftIcon={<CalendarClock className="w-4 h-4" />}
              onClick={() => setSessionOpen(true)}
            >
              Schedule session
            </Button>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Dumbbell className="w-4 h-4" />}
              onClick={() => navigate('/workout-plans?new=1')}
            >
              Create plan
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {isOwner ? (
          <>
            <StatCard label="Total members" value={members.length} icon={<Users className="w-5 h-5" />} hint={`${activeMembers.length} active`} />
            <StatCard label="Active trainers" value={activeTrainers.length} icon={<BicepsFlexed className="w-5 h-5" />} tone="teal" hint={`${state.trainers.length} on roster`} />
            <StatCard label="Active workout plans" value={activePlans.length} icon={<Dumbbell className="w-5 h-5" />} tone="mint" hint="Currently running" />
            <StatCard label="Pending payments" value={pendingPayments.length} icon={<Wallet className="w-5 h-5" />} tone="warning" hint="Membership balances" />
          </>
        ) : (
          <>
            <StatCard label="Assigned members" value={members.length} icon={<Users className="w-5 h-5" />} hint={`${activeMembers.length} active`} />
            <StatCard label="Sessions today" value={todaySessions.length} icon={<CalendarClock className="w-5 h-5" />} tone="teal" hint="Scheduled sessions" />
            <StatCard label="My active plans" value={activePlans.length} icon={<Dumbbell className="w-5 h-5" />} tone="mint" hint="Workout programmes" />
            <StatCard label="Needs attention" value={attentionMembers.length} icon={<TrendingUp className="w-5 h-5" />} tone="danger" hint="Low attendance" />
          </>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 space-y-6">
          <section className="earth-card p-5">
            <SectionHeading
              title="Weekly attendance"
              subtitle="Present and late check-ins across the last seven days."
              action={<span className="text-[11px] text-ink-muted">Mock data</span>}
            />
            <div className="h-56 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={attendanceTrend} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#566157' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#566157' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E4E8DF', fontSize: 12 }} />
                  <Bar dataKey="present" name="Present" fill="#174D3A" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="late" name="Late" fill="#B8863B" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap items-center gap-4 mt-2 text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-forest" /> Present
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-600" /> Late
              </span>
            </div>
          </section>

          <section className="earth-card p-5">
            <SectionHeading
              title="Upcoming sessions"
              subtitle="The next scheduled coaching sessions on your calendar."
              action={
                <Link to="/training-calendar" className="text-[11px] font-medium text-teal hover:text-forest inline-flex items-center gap-1">
                  Open calendar <ArrowRight className="w-3 h-3" />
                </Link>
              }
            />
            {upcomingSessions.length === 0 ? (
              <EmptyState
                title="No upcoming sessions"
                description="Schedule a session to build out the training calendar."
                actionLabel="Schedule session"
                onAction={() => setSessionOpen(true)}
              />
            ) : (
              <ul className="divide-y divide-surface-border mt-2">
                {upcomingSessions.map((session) => (
                  <li key={session.id} className="py-3 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-surface-highlight text-forest flex items-center justify-center shrink-0">
                      <CalendarClock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink truncate">{session.title}</p>
                      <p className="text-[11px] text-ink-muted">
                        {formatDate(session.date)} at {session.startTime} - {session.memberName ?? 'Group session'} - {session.trainerName}
                      </p>
                    </div>
                    <SessionStatusBadge status={session.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="earth-card p-5">
            <SectionHeading
              title="Members needing attention"
              subtitle="Members with attendance below 70 percent in the latest progress review."
              action={
                <Link to="/fitness-progress" className="text-[11px] font-medium text-teal hover:text-forest inline-flex items-center gap-1">
                  Open progress <ArrowRight className="w-3 h-3" />
                </Link>
              }
            />
            {attentionMembers.length === 0 ? (
              <p className="text-xs text-ink-muted mt-3">All members are tracking above the attendance threshold.</p>
            ) : (
              <div className="space-y-4 mt-4">
                {attentionMembers.map(({ member, latest }) => (
                  <div key={member.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Link to={`/members/${member.id}`} className="text-xs font-medium text-ink hover:text-forest">
                        {member.name}
                      </Link>
                      <span className="text-[11px] text-ink-muted">
                        {latest!.weightKg} kg - {member.goal}
                      </span>
                    </div>
                    <ProgressBar
                      value={latest!.attendancePercent}
                      tone={latest!.attendancePercent < 55 ? 'danger' : 'warning'}
                      label={`Attendance - ${latest!.attendancePercent}%`}
                    />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="space-y-6">
          <section className="earth-card p-5">
            <SectionHeading title="Today's schedule" subtitle="Sessions happening today." />
            {todaySessions.length === 0 ? (
              <p className="text-xs text-ink-muted mt-3">No sessions are scheduled for today.</p>
            ) : (
              <ul className="divide-y divide-surface-border mt-2">
                {todaySessions.map((session) => (
                  <li key={session.id} className="py-2.5 flex items-start gap-2">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-teal shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-ink">{session.title}</p>
                      <p className="text-[11px] text-ink-muted">
                        {session.startTime} - {session.memberName ?? 'Group'} - {session.location}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {isOwner && (
            <section className="earth-card p-5">
              <SectionHeading
                title="Membership dues"
                subtitle="Pending and overdue balances."
                action={<Link to="/memberships" className="text-[11px] font-medium text-teal hover:text-forest">Manage</Link>}
              />
              {pendingPayments.length === 0 ? (
                <p className="text-xs text-ink-muted mt-3">All memberships are fully paid.</p>
              ) : (
                <ul className="divide-y divide-surface-border mt-2">
                  {pendingPayments.slice(0, 4).map((membership) => (
                    <li key={membership.id} className="py-2.5">
                      <p className="text-xs font-medium text-ink">{membership.memberName}</p>
                      <p className="text-[11px] text-ink-muted">
                        {membership.planName} - {membership.paymentStatus}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="earth-card p-5">
            <SectionHeading
              title="Recent notifications"
              subtitle="Sessions, payments and progress updates."
              action={<Link to="/notifications" className="text-[11px] font-medium text-teal hover:text-forest">View all</Link>}
            />
            <ul className="divide-y divide-surface-border mt-2">
              {state.notifications.slice(0, 5).map((notification) => (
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

          {isOwner && (
            <section className="earth-card p-5">
              <SectionHeading title="Quick actions" subtitle="Jump into common studio tasks." />
              <div className="grid grid-cols-2 gap-2 mt-3">
                <Button size="sm" variant="outline" leftIcon={<UserPlus className="w-3.5 h-3.5" />} onClick={() => navigate('/members?new=1')}>
                  Add member
                </Button>
                <Button size="sm" variant="outline" leftIcon={<BicepsFlexed className="w-3.5 h-3.5" />} onClick={() => navigate('/trainers?new=1')}>
                  Add trainer
                </Button>
                <Button size="sm" variant="outline" leftIcon={<ClipboardCheck className="w-3.5 h-3.5" />} onClick={() => navigate('/attendance')}>
                  Attendance
                </Button>
                <Button size="sm" variant="outline" leftIcon={<Activity className="w-3.5 h-3.5" />} onClick={() => navigate('/yoga-schedules')}>
                  Schedules
                </Button>
              </div>
            </section>
          )}
        </div>
      </div>

      <p className="text-[11px] text-ink-muted">
        Dashboard figures are derived from demonstration data and are not real member measurements.
      </p>

      <SessionFormModal
        isOpen={sessionOpen}
        onClose={() => setSessionOpen(false)}
        members={members}
        trainers={state.trainers}
        defaultTrainerId={isOwner ? state.trainers[0]?.id : profile.linkedTrainerId}
        lockTrainer={!isOwner}
      />
    </div>
  );
};
