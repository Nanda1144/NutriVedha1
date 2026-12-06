import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ListFilter,
  MessageSquare,
  Search,
  UserRound,
  Video,
  XCircle,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { Select } from '@shared';
import { Modal } from '@shared';
import { EmptyState } from '@shared';
import {
  AppointmentStatusBadge,
  DemoNotice,
  DetailRow,
  DoctorAvatar,
  DoctorPageHeader,
  DoctorStatCard,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { dateWithOffset, formatCurrency, formatDate, formatDateTime, relativeDayLabel } from '../../services/doctorMockData';
import { monthMatrix } from '../../utils';
import { DoctorAppointment, DoctorAppointmentStatus } from '../../types';

type ViewMode = 'list' | 'calendar';
type Tab = 'TODAY' | 'UPCOMING' | 'COMPLETED' | 'CANCELLED' | 'MISSED' | 'ALL';

const STATUS_OPTIONS: { value: 'ALL' | DoctorAppointmentStatus; label: string }[] = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'RESCHEDULE_REQUESTED', label: 'Reschedule requested' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'REJECTED', label: 'Rejected' },
];

export const MyAppointments: React.FC = () => {
  const navigate = useNavigate();
  const appointments = useDoctorStore((s) => s.appointments);
  const updateAppointmentNotes = useDoctorStore((s) => s.updateAppointmentNotes);
  const cancelAppointment = useDoctorStore((s) => s.cancelAppointment);
  const push = useToastStore((s) => s.push);

  const [view, setView] = useState<ViewMode>('list');
  const [tab, setTab] = useState<Tab>('UPCOMING');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'ALL' | DoctorAppointmentStatus>('ALL');
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [notesId, setNotesId] = useState<string | null>(null);
  const [notesText, setNotesText] = useState('');
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');

  const today = dateWithOffset(0);

  const missed = useMemo(
    () => appointments.filter((a) => a.status === 'CONFIRMED' && a.date < today),
    [appointments, today]
  );

  const inTab = (appt: DoctorAppointment, key: Tab): boolean => {
    if (key === 'ALL') return true;
    if (key === 'TODAY') return appt.date === today;
    if (key === 'UPCOMING') return appt.date > today && (appt.status === 'CONFIRMED' || appt.status === 'PENDING' || appt.status === 'RESCHEDULE_REQUESTED');
    if (key === 'COMPLETED') return appt.status === 'COMPLETED';
    if (key === 'CANCELLED') return appt.status === 'CANCELLED' || appt.status === 'REJECTED';
    if (key === 'MISSED') return missed.some((m) => m.id === appt.id);
    return true;
  };

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return appointments
      .filter((a) => inTab(a, tab))
      .filter((a) => (status === 'ALL' ? true : a.status === status))
      .filter((a) => (selectedDay ? a.date === selectedDay : true))
      .filter(
        (a) =>
          !query ||
          a.patientName.toLowerCase().includes(query) ||
          a.patientReference.toLowerCase().includes(query) ||
          a.reference.toLowerCase().includes(query) ||
          a.reason.toLowerCase().includes(query)
      )
      .sort((a, b) => (a.date + a.timeSlot).localeCompare(b.date + b.timeSlot));
  }, [appointments, tab, status, selectedDay, search, today]);

  const detail = appointments.find((a) => a.id === detailId) || null;
  const notesTarget = appointments.find((a) => a.id === notesId) || null;

  const monthDate = new Date();
  monthDate.setDate(1);
  monthDate.setMonth(monthDate.getMonth() + monthOffset);
  const matrix = monthMatrix(monthDate.getFullYear(), monthDate.getMonth());

  const countByDate = useMemo(() => {
    const map: Record<string, number> = {};
    appointments.forEach((a) => {
      map[a.date] = (map[a.date] || 0) + 1;
    });
    return map;
  }, [appointments]);

  const counts = {
    today: appointments.filter((a) => a.date === today).length,
    upcoming: appointments.filter((a) => a.date > today && a.status === 'CONFIRMED').length,
    completed: appointments.filter((a) => a.status === 'COMPLETED').length,
    cancelled: appointments.filter((a) => a.status === 'CANCELLED' || a.status === 'REJECTED').length,
    missed: missed.length,
  };

  const openNotes = (appt: DoctorAppointment) => {
    setNotesId(appt.id);
    setNotesText(appt.notes || '');
  };

  const saveNotes = () => {
    if (!notesId) return;
    updateAppointmentNotes(notesId, notesText.trim());
    setNotesId(null);
    push({ variant: 'success', title: 'Notes saved', message: 'Appointment notes updated.' });
  };

  const openCancel = (appt: DoctorAppointment) => {
    setDetailId(null);
    setCancelId(appt.id);
    setCancelReason('');
    setCancelError('');
  };

  const confirmCancel = () => {
    if (!cancelId) return;
    if (!cancelReason.trim()) {
      setCancelError('Add a short reason so the patient understands the cancellation.');
      return;
    }
    const appt = appointments.find((a) => a.id === cancelId);
    cancelAppointment(cancelId, cancelReason.trim());
    setCancelId(null);
    setCancelReason('');
    setCancelError('');
    push({
      variant: 'info',
      title: 'Appointment cancelled',
      message: appt ? `${appt.patientName}'s consultation was cancelled.` : 'Appointment cancelled.',
    });
  };

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'TODAY', label: 'Today', count: counts.today },
    { key: 'UPCOMING', label: 'Upcoming', count: counts.upcoming },
    { key: 'COMPLETED', label: 'Completed', count: counts.completed },
    { key: 'CANCELLED', label: 'Cancelled', count: counts.cancelled },
    { key: 'MISSED', label: 'Missed', count: counts.missed },
    { key: 'ALL', label: 'All', count: appointments.length },
  ];

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Clinical calendar"
        title="My appointments"
        subtitle="Track today, upcoming and past consultations. Open any appointment for the full patient and scheduling record."
        actions={
          <>
            <Button variant="outline" size="sm" leftIcon={<ListFilter className="w-3.5 h-3.5" />} onClick={() => setView(view === 'list' ? 'calendar' : 'list')}>
              {view === 'list' ? 'Calendar view' : 'List view'}
            </Button>
            <Button size="sm" leftIcon={<CalendarDays className="w-3.5 h-3.5" />} onClick={() => navigate('/doctor/appointment-requests')}>
              Requests
            </Button>
          </>
        }
      />

      <div className="mb-4">
        <DemoNotice>Calendar and list views share the same local mock appointments. Nothing is synced to a server.</DemoNotice>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-5 gap-3 mb-4">
        <DoctorStatCard label="Today" value={counts.today} icon={CalendarDays} tone="forest" />
        <DoctorStatCard label="Upcoming" value={counts.upcoming} icon={CalendarRange} tone="teal" />
        <DoctorStatCard label="Completed" value={counts.completed} icon={CheckCircle2} tone="mint" />
        <DoctorStatCard label="Cancelled" value={counts.cancelled} icon={XCircle} tone="red" />
        <DoctorStatCard label="Missed" value={counts.missed} icon={Clock3} tone="amber" />
      </div>

      <Card>
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-1 rounded-sm border border-surface-border bg-white p-0.5 w-fit">
            {tabs.map((item) => (
              <button
                key={item.key}
                onClick={() => { setTab(item.key); setSelectedDay(null); }}
                className={`px-2.5 py-1.5 text-[11px] font-medium rounded-sm transition-colors cursor-pointer ${
                  tab === item.key ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'
                }`}
              >
                {item.label} <span className={tab === item.key ? 'text-white/70' : 'text-ink-muted/70'}>({item.count})</span>
              </button>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row gap-2 w-full xl:w-auto">
            <div className="w-full sm:w-56">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search patient or reference"
                leftIcon={<Search className="w-4 h-4" />}
                aria-label="Search appointments"
              />
            </div>
            <div className="w-full sm:w-44">
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'ALL' | DoctorAppointmentStatus)}
                options={STATUS_OPTIONS}
                aria-label="Filter by status"
              />
            </div>
            <div className="w-full sm:w-40">
              <Input
                type="date"
                value={selectedDay || ''}
                onChange={(e) => setSelectedDay(e.target.value || null)}
                aria-label="Filter by date"
              />
            </div>
            {selectedDay && (
              <Button size="sm" variant="ghost" onClick={() => setSelectedDay(null)}>
                Clear date
              </Button>
            )}
          </div>
        </div>

        {view === 'calendar' ? (
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <button onClick={() => setMonthOffset((v) => v - 1)} className="p-1.5 rounded-sm border border-surface-border hover:bg-surface-base cursor-pointer" aria-label="Previous month">
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-semibold text-ink min-w-[160px] text-center">
                  {monthDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
                </span>
                <button onClick={() => setMonthOffset((v) => v + 1)} className="p-1.5 rounded-sm border border-surface-border hover:bg-surface-base cursor-pointer" aria-label="Next month">
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              {selectedDay && (
                <Button variant="ghost" size="sm" onClick={() => setSelectedDay(null)}>Clear day filter</Button>
              )}
            </div>

            <div className="grid grid-cols-7 gap-1 mb-1">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="text-center text-[10px] font-semibold uppercase tracking-wider text-ink-muted py-1">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {matrix.map((cell) => {
                const count = countByDate[cell.date] || 0;
                const isToday = cell.date === today;
                const isSelected = selectedDay === cell.date;
                return (
                  <button
                    key={cell.date}
                    onClick={() => setSelectedDay(isSelected ? null : cell.date)}
                    className={`min-h-[68px] rounded-sm border p-1.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-forest bg-forest text-white'
                        : isToday
                          ? 'border-teal/50 bg-surface-highlight/40'
                          : 'border-surface-border bg-white hover:border-teal/40'
                    } ${cell.inMonth ? '' : 'opacity-40'}`}
                  >
                    <span className={`text-[11px] font-semibold ${isSelected ? 'text-white' : 'text-ink'}`}>{cell.day}</span>
                    {count > 0 && (
                      <span className={`mt-1 inline-flex items-center gap-1 text-[9px] font-medium rounded-full px-1.5 py-0.5 ${isSelected ? 'bg-white/20 text-white' : 'bg-mint-soft text-forest'}`}>
                        {count} appt{count > 1 ? 's' : ''}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className={view === 'calendar' ? 'mt-5' : ''}>
          {view === 'calendar' && (
            <p className="text-xs font-semibold text-ink mb-2">
              {selectedDay ? `Appointments on ${formatDate(selectedDay)}` : 'All appointments in this view'}
            </p>
          )}
          {filtered.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="w-8 h-8" />}
              title="No appointments found"
              description="Adjust the tab, status or search filters to see other consultations."
            />
          ) : (
            <div className="space-y-2">
              {filtered.map((appt) => (
                <div key={appt.id} className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-sm border border-surface-border bg-white p-3 hover:border-teal/40 transition-colors">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <DoctorAvatar name={appt.patientName} src={appt.patientAvatarUrl} size="sm" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-semibold text-ink">{appt.patientName}</p>
                        <AppointmentStatusBadge status={appt.status} />
                      </div>
                      <p className="text-[11px] text-ink-muted truncate">{appt.reason}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-[10px] text-ink-muted">
                        <span>{relativeDayLabel(appt.date)} · {appt.timeSlot}</span>
                        <span>{appt.mode}</span>
                        <span>{appt.reference}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button size="sm" variant="outline" onClick={() => setDetailId(appt.id)}>View</Button>
                    <Button size="sm" variant="ghost" onClick={() => openNotes(appt)} leftIcon={<MessageSquare className="w-3.5 h-3.5" />}>Notes</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Modal
        isOpen={!!detail}
        onClose={() => setDetailId(null)}
        title={detail ? `${detail.patientName} — appointment` : 'Appointment'}
        description={detail?.reference}
        maxWidth="lg"
      >
        {detail && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <DoctorAvatar name={detail.patientName} src={detail.patientAvatarUrl} size="lg" />
                <div>
                  <p className="text-sm font-semibold text-ink">{detail.patientName}</p>
                  <p className="text-xs text-ink-muted">{detail.patientReference}</p>
                </div>
              </div>
              <AppointmentStatusBadge status={detail.status} />
            </div>
            <div className="rounded-sm border border-surface-border p-3">
              <DetailRow label="Appointment reference" value={detail.reference} />
              <DetailRow label="Date & time" value={`${formatDate(detail.date)} · ${detail.timeSlot}`} />
              <DetailRow label="Consultation mode" value={detail.mode} />
              <DetailRow label="Fee" value={formatCurrency(detail.fee)} />
              <DetailRow label="Reason" value={detail.reason} />
              <DetailRow label="Requested on" value={formatDateTime(detail.requestedAt)} />
              {detail.completedAt && <DetailRow label="Completed at" value={formatDateTime(detail.completedAt)} />}
              {detail.rejectionReason && <DetailRow label="Rejection reason" value={detail.rejectionReason} />}
              {detail.rescheduleNote && <DetailRow label="Reschedule note" value={detail.rescheduleNote} />}
              <DetailRow label="Clinical notes" value={detail.notes || 'No notes recorded'} />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => { const id = detail.patientId; setDetailId(null); navigate(`/doctor/patients?patient=${id}`); }} leftIcon={<UserRound className="w-4 h-4" />}>
                Patient profile
              </Button>
              <Button variant="outline" onClick={() => { const appt = detail; setDetailId(null); openNotes(appt); }} leftIcon={<MessageSquare className="w-4 h-4" />}>
                Edit notes
              </Button>
              {detail.status === 'CONFIRMED' && (
                <Button onClick={() => { const id = detail.id; setDetailId(null); navigate(`/doctor/consultations?appointment=${id}`); }} leftIcon={<Video className="w-4 h-4" />}>
                  Open consultation
                </Button>
              )}
              {(detail.status === 'PENDING' || detail.status === 'CONFIRMED' || detail.status === 'RESCHEDULE_REQUESTED') && (
                <Button variant="danger" onClick={() => openCancel(detail)} leftIcon={<XCircle className="w-4 h-4" />}>
                  Cancel appointment
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!cancelId}
        onClose={() => setCancelId(null)}
        title="Cancel appointment"
        description="This updates the local demo record and notifies the patient in the mock flow."
        maxWidth="md"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
              Reason for cancellation
            </label>
            <textarea
              value={cancelReason}
              onChange={(e) => { setCancelReason(e.target.value); setCancelError(''); }}
              rows={3}
              className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
              placeholder="e.g. An emergency requires rescheduling this consultation."
            />
          </div>
          {cancelError && <p className="text-xs text-state-error font-medium">{cancelError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCancelId(null)}>Keep appointment</Button>
            <Button variant="danger" onClick={confirmCancel}>Cancel appointment</Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={!!notesId}
        onClose={() => setNotesId(null)}
        title="Appointment notes"
        description={notesTarget ? `${notesTarget.patientName} · ${notesTarget.reference}` : undefined}
        maxWidth="md"
      >
        <div className="space-y-4">
          <textarea
            value={notesText}
            onChange={(e) => setNotesText(e.target.value)}
            rows={5}
            className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            placeholder="Add clinical preparation or follow-up notes."
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNotesId(null)}>Cancel</Button>
            <Button onClick={saveNotes}>Save notes</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
