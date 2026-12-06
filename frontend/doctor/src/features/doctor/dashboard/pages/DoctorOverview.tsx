import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  CalendarClock,
  Users,
  CheckCircle2,
  ClipboardList,
  FileHeart,
  Video,
  ArrowRight,
  Clock3,
  Bell,
  XCircle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { Card } from '@shared';
import { Badge } from '@shared';
import { Button } from '@shared';
import { EmptyState } from '@shared';
import {
  AppointmentStatusBadge,
  DemoNotice,
  DoctorAvatar,
  DoctorPageHeader,
  DoctorStatCard,
  SectionHeading,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import {
  dateWithOffset,
  formatDate,
  relativeDayLabel,
} from '../../services/doctorMockData';

const timeToMinutes = (slot: string): number => {
  const match = slot.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return 0;
  let hour = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridian = match[3].toUpperCase();
  if (meridian === 'PM' && hour !== 12) hour += 12;
  if (meridian === 'AM' && hour === 12) hour = 0;
  return hour * 60 + minutes;
};

export const DoctorOverview: React.FC = () => {
  const appointments = useDoctorStore((s) => s.appointments);
  const patients = useDoctorStore((s) => s.patients);
  const reports = useDoctorStore((s) => s.reports);
  const prescriptions = useDoctorStore((s) => s.prescriptions);
  const consultations = useDoctorStore((s) => s.consultations);
  const notifications = useDoctorStore((s) => s.notifications);
  const patientNotes = useDoctorStore((s) => s.patientNotes);
  const profile = useDoctorStore((s) => s.profile);
  const [range, setRange] = useState<'today' | 'week' | 'month'>('week');

  const today = dateWithOffset(0);

  const stats = useMemo(() => {
    const todayAppointments = appointments.filter((a) => a.date === today);
    const pending = appointments.filter((a) => a.status === 'PENDING' || a.status === 'RESCHEDULE_REQUESTED');
    const confirmed = appointments.filter((a) => a.status === 'CONFIRMED');
    const completed = appointments.filter((a) => a.status === 'COMPLETED');
    const drafts = prescriptions.filter((p) => p.status === 'DRAFT');
    return { todayAppointments, pending, confirmed, completed, drafts };
  }, [appointments, prescriptions, today]);

  const chartData = useMemo(() => {
    if (range === 'today') {
      const todayAppointments = appointments.filter((a) => a.date === today);
      const buckets = [
        { label: 'Morning', start: 0, end: 12 * 60 },
        { label: 'Afternoon', start: 12 * 60, end: 17 * 60 },
        { label: 'Evening', start: 17 * 60, end: 21 * 60 },
        { label: 'Night', start: 21 * 60, end: 24 * 60 },
      ];
      return buckets.map((bucket) => ({
        label: bucket.label,
        appointments: todayAppointments.filter((a) => {
          const minutes = timeToMinutes(a.timeSlot);
          return minutes >= bucket.start && minutes < bucket.end;
        }).length,
      }));
    }
    if (range === 'week') {
      return Array.from({ length: 7 }, (_, index) => {
        const date = dateWithOffset(index - 6);
        const count = appointments.filter((a) => a.date === date).length;
        const label = new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });
        return { label, appointments: count };
      });
    }
    const buckets = 4;
    const bucketDays = Math.floor(30 / buckets);
    return Array.from({ length: buckets }, (_, index) => {
      const start = -(30 - 1) + index * bucketDays;
      const end = index === buckets - 1 ? 0 : start + bucketDays - 1;
      const startDate = dateWithOffset(start);
      const endDate = dateWithOffset(end);
      const count = appointments.filter((a) => a.date >= startDate && a.date <= endDate).length;
      return { label: `W${index + 1}`, appointments: count };
    });
  }, [appointments, range, today]);

  const modeData = useMemo(() => {
    const modes = ['Video', 'In-Clinic', 'Chat'] as const;
    return modes.map((mode) => ({
      name: mode,
      value: appointments.filter((a) => a.mode === mode).length,
    }));
  }, [appointments]);

  const todaySchedule = useMemo(
    () => [...stats.todayAppointments].sort((a, b) => timeToMinutes(a.timeSlot) - timeToMinutes(b.timeSlot)),
    [stats.todayAppointments]
  );

  const upcoming = useMemo(
    () =>
      appointments
        .filter((a) => a.date >= today && a.date !== today && a.status !== 'CANCELLED' && a.status !== 'REJECTED')
        .sort((a, b) => (a.date + a.timeSlot).localeCompare(b.date + b.timeSlot))
        .slice(0, 5),
    [appointments, today]
  );

  const recentConsultations = consultations.slice(0, 4);
  const unread = notifications.filter((n) => !n.isRead);

  const MODE_COLORS = ['#174D3A', '#75A987', '#B8863B'];

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Clinical overview"
        title={`Good day, ${profile.fullName.replace(/^Dr\.?\s*/i, 'Dr. ')}`}
        subtitle="Here is your clinical snapshot for today. All records in this workspace are demonstration data."
        actions={
          <>
            <div className="flex items-center rounded-sm border border-surface-border bg-white p-0.5">
              {([
                { value: 'today', label: 'Today' },
                { value: 'week', label: 'This week' },
                { value: 'month', label: 'This month' },
              ] as const).map((option) => (
                <button
                  key={option.value}
                  onClick={() => setRange(option.value)}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded-sm transition-colors cursor-pointer ${
                    range === option.value ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <Link to="/doctor/appointment-requests">
              <Button size="sm" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>Review requests</Button>
            </Link>
          </>
        }
      />

      <div className="mb-4">
        <DemoNotice>
          Appointment, patient and verification data is mocked for this frontend demonstration. No live clinical systems are connected.
        </DemoNotice>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-5">
        <DoctorStatCard
          label="Today's appointments"
          value={stats.todayAppointments.length}
          hint={`${stats.todayAppointments.filter((a) => a.status === 'CONFIRMED').length} confirmed`}
          icon={CalendarDays}
          tone="forest"
        />
        <DoctorStatCard
          label="Pending requests"
          value={stats.pending.length}
          hint="Awaiting your decision"
          icon={CalendarClock}
          tone="amber"
        />
        <DoctorStatCard
          label="Active patients"
          value={patients.length}
          hint={`${patients.filter((p) => p.authorized).length} with report access`}
          icon={Users}
          tone="teal"
        />
        <DoctorStatCard
          label="Completed consults"
          value={stats.completed.length}
          hint={`${stats.drafts.length} prescription draft(s)`}
          icon={CheckCircle2}
          tone="mint"
        />
        <DoctorStatCard
          label="Total appointments"
          value={appointments.length}
          hint="All-time demonstration records"
          icon={CalendarDays}
          tone="teal"
        />
        <DoctorStatCard
          label="Confirmed appointments"
          value={stats.confirmed.length}
          hint="Scheduled and ready"
          icon={CheckCircle2}
          tone="forest"
        />
        <DoctorStatCard
          label="Cancelled appointments"
          value={appointments.filter((a) => a.status === 'CANCELLED' || a.status === 'REJECTED').length}
          hint="Cancelled or declined"
          icon={XCircle}
          tone="red"
        />
        <DoctorStatCard
          label="Pending consultation records"
          value={stats.drafts.length}
          hint="Prescription drafts to review"
          icon={ClipboardList}
          tone="amber"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-4">
        <Card className="xl:col-span-2">
          <SectionHeading
            title={
              range === 'today'
                ? "Today's appointment load"
                : range === 'week'
                  ? 'Weekly appointment trends'
                  : 'Monthly appointment trends'
            }
            subtitle={
              range === 'today'
                ? 'Consultations scheduled today'
                : range === 'week'
                  ? 'Consultations booked over the last 7 days'
                  : 'Consultations booked over the last 30 days'
            }
            actions={
              <Badge variant="neutral" size="sm">
                {chartData.reduce((sum, item) => sum + item.appointments, 0)} total
              </Badge>
            }
          />
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#566157' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#566157' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 8, border: '1px solid #E4E8DF', fontSize: 12 }}
                  labelStyle={{ color: '#202820', fontWeight: 600 }}
                />
                <Bar dataKey="appointments" fill="#174D3A" radius={[4, 4, 0, 0]} maxBarSize={38} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <SectionHeading title="Consultation statistics" subtitle="Distribution by consultation mode" />
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={modeData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={44}
                  outerRadius={66}
                  paddingAngle={3}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                >
                  {modeData.map((entry, index) => (
                    <Cell key={entry.name} fill={MODE_COLORS[index % MODE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #E4E8DF', fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5 mt-1">
            {modeData.map((mode, index) => (
              <div key={mode.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-ink-muted">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: MODE_COLORS[index] }} />
                  {mode.name}
                </span>
                <span className="font-semibold text-ink">{mode.value}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card className="xl:col-span-2">
          <SectionHeading
            title="Today's schedule"
            subtitle={formatDate(today)}
            actions={
              <Link to="/doctor/appointments" className="text-[11px] font-medium text-teal hover:underline">
                View all appointments
              </Link>
            }
          />
          {todaySchedule.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="w-7 h-7" />}
              title="No appointments today"
              description="Your schedule is clear. New patient requests will appear under appointment requests."
            />
          ) : (
            <div className="divide-y divide-surface-border/70">
              {todaySchedule.map((appt) => (
                <div key={appt.id} className="py-2.5 flex items-center gap-3">
                  <div className="w-16 shrink-0">
                    <p className="text-xs font-semibold text-ink">{appt.timeSlot}</p>
                    <p className="text-[10px] text-ink-muted">{appt.mode}</p>
                  </div>
                  <DoctorAvatar name={appt.patientName} src={appt.patientAvatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-ink truncate">{appt.patientName}</p>
                    <p className="text-[10px] text-ink-muted truncate">{appt.reason}</p>
                  </div>
                  <AppointmentStatusBadge status={appt.status} />
                  {appt.status === 'CONFIRMED' && (
                    <Link to={`/doctor/consultations?appointment=${appt.id}`}>
                      <Button size="sm" variant="outline" leftIcon={<Video className="w-3 h-3" />}>
                        Start
                      </Button>
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <SectionHeading
            title="Notifications"
            subtitle={`${unread.length} unread`}
            actions={
              <Link to="/doctor/notifications" className="text-[11px] font-medium text-teal hover:underline">
                View all
              </Link>
            }
          />
          {notifications.length === 0 ? (
            <EmptyState
              icon={<Bell className="w-7 h-7" />}
              title="No notifications"
              description="New clinical updates will appear here."
            />
          ) : (
            <div className="space-y-2.5">
              {notifications.slice(0, 4).map((n) => (
                <Link
                  key={n.id}
                  to={n.link || '/doctor/notifications'}
                  className={`block rounded-sm border p-2.5 transition-colors ${
                    n.isRead ? 'border-surface-border hover:bg-surface-base' : 'border-mint/50 bg-surface-highlight/50 hover:bg-surface-highlight'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink truncate">{n.title}</p>
                    {!n.isRead && <span className="w-1.5 h-1.5 rounded-full bg-teal shrink-0" />}
                  </div>
                  <p className="text-[11px] text-ink-muted line-clamp-2 mt-0.5">{n.message}</p>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mt-4">
        <Card className="xl:col-span-2">
          <SectionHeading
            title="Upcoming appointments"
            subtitle="Next confirmed and pending consultations"
            actions={
              <Link to="/doctor/appointments" className="text-[11px] font-medium text-teal hover:underline">
                Open schedule
              </Link>
            }
          />
          {upcoming.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="w-7 h-7" />}
              title="No upcoming appointments"
              description="Accept a new request to build your schedule."
            />
          ) : (
            <div className="divide-y divide-surface-border/70">
              {upcoming.map((appt) => (
                <div key={appt.id} className="py-2.5 flex items-center gap-3">
                  <div className="w-20 shrink-0">
                    <p className="text-xs font-semibold text-ink">{relativeDayLabel(appt.date)}</p>
                    <p className="text-[10px] text-ink-muted">{appt.timeSlot}</p>
                  </div>
                  <DoctorAvatar name={appt.patientName} src={appt.patientAvatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-ink truncate">{appt.patientName}</p>
                    <p className="text-[10px] text-ink-muted truncate">{appt.mode} · {appt.reason}</p>
                  </div>
                  <AppointmentStatusBadge status={appt.status} />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <SectionHeading
            title="Recent consultations"
            subtitle="Last clinical interactions"
            actions={
              <Link to="/doctor/consultation-history" className="text-[11px] font-medium text-teal hover:underline">
                History
              </Link>
            }
          />
          <div className="space-y-2.5">
            {recentConsultations.map((item) => (
              <div key={item.id} className="rounded-sm border border-surface-border p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-ink truncate">{item.patientName}</p>
                  <Badge variant="neutral" size="sm">{item.mode}</Badge>
                </div>
                <p className="text-[10px] text-ink-muted mt-0.5">
                  {formatDate(item.date)} · {item.reference}
                </p>
                <p className="text-[11px] text-ink-muted line-clamp-2 mt-1">{item.summary}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mt-4">
        <Card>
          <SectionHeading
            title="Pending appointment requests"
            subtitle="Awaiting your decision"
            actions={
              <Link to="/doctor/appointment-requests" className="text-[11px] font-medium text-teal hover:underline">
                Review all
              </Link>
            }
          />
          {stats.pending.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="w-7 h-7" />}
              title="No pending requests"
              description="New consultation requests will appear here."
            />
          ) : (
            <div className="divide-y divide-surface-border/70">
              {stats.pending.slice(0, 4).map((appt) => (
                <Link key={appt.id} to="/doctor/appointment-requests" className="py-2.5 flex items-center gap-3 hover:bg-surface-base/60 -mx-1 px-1 rounded-sm">
                  <DoctorAvatar name={appt.patientName} src={appt.patientAvatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-ink truncate">{appt.patientName}</p>
                    <p className="text-[10px] text-ink-muted truncate">{relativeDayLabel(appt.date)} · {appt.timeSlot} · {appt.mode}</p>
                  </div>
                  <AppointmentStatusBadge status={appt.status} />
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <SectionHeading
            title="Recent patient activity"
            subtitle="Latest clinical notes"
            actions={
              <Link to="/doctor/patients" className="text-[11px] font-medium text-teal hover:underline">
                Open patients
              </Link>
            }
          />
          {patientNotes.length === 0 ? (
            <EmptyState
              icon={<FileHeart className="w-7 h-7" />}
              title="No recent activity"
              description="Consultation notes you add will appear here."
            />
          ) : (
            <div className="space-y-2.5">
              {[...patientNotes]
                .sort((a, b) => b.date.localeCompare(a.date))
                .slice(0, 4)
                .map((note) => {
                  const patient = patients.find((p) => p.id === note.patientId);
                  return (
                    <div key={note.id} className="rounded-sm border border-surface-border p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-ink truncate">{patient?.fullName || 'Patient'}</p>
                        <span className="text-[10px] text-ink-muted shrink-0">{formatDate(note.date)}</span>
                      </div>
                      <p className="text-[11px] text-ink-muted line-clamp-2 mt-1">{note.text}</p>
                    </div>
                  );
                })}
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mt-4">
        <Link to="/doctor/prescriptions" className="earth-card earth-card-hover p-4 flex items-center gap-3">
          <span className="p-2 rounded-sm bg-teal/10 text-teal"><ClipboardList className="w-4 h-4" /></span>
          <span>
            <span className="block text-xs font-semibold text-ink">Prescriptions</span>
            <span className="block text-[11px] text-ink-muted">{stats.drafts.length} draft(s) to finish</span>
          </span>
        </Link>
        <Link to="/doctor/patient-reports" className="earth-card earth-card-hover p-4 flex items-center gap-3">
          <span className="p-2 rounded-sm bg-forest/10 text-forest"><FileHeart className="w-4 h-4" /></span>
          <span>
            <span className="block text-xs font-semibold text-ink">Health reports</span>
            <span className="block text-[11px] text-ink-muted">
              {reports.filter((r) => r.accessStatus === 'GRANTED').length} authorised
            </span>
          </span>
        </Link>
        <Link to="/doctor/consultations" className="earth-card earth-card-hover p-4 flex items-center gap-3">
          <span className="p-2 rounded-sm bg-mint/20 text-forest"><Video className="w-4 h-4" /></span>
          <span>
            <span className="block text-xs font-semibold text-ink">Consultation room</span>
            <span className="block text-[11px] text-ink-muted">Demo video workspace</span>
          </span>
        </Link>
        <Link to="/doctor/availability" className="earth-card earth-card-hover p-4 flex items-center gap-3">
          <span className="p-2 rounded-sm bg-amber-50 text-state-warning"><Clock3 className="w-4 h-4" /></span>
          <span>
            <span className="block text-xs font-semibold text-ink">Availability</span>
            <span className="block text-[11px] text-ink-muted">Manage slots &amp; leave</span>
          </span>
        </Link>
      </div>
    </div>
  );
};
