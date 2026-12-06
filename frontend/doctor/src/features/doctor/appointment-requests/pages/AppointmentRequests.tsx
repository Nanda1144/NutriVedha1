import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarClock,
  CheckCircle2,
  Clock3,
  FileText,
  MessageSquare,
  RefreshCcw,
  Search,
  UserRound,
  XCircle,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { Modal } from '@shared';
import { EmptyState } from '@shared';
import {
  AppointmentStatusBadge,
  ConfirmDialog,
  DemoNotice,
  DetailRow,
  DoctorAvatar,
  DoctorPageHeader,
  DoctorStatCard,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { dateWithOffset, formatCurrency, formatDate, formatDateTime, relativeDayLabel } from '../../services/doctorMockData';

type RequestTab = 'ALL' | 'PENDING' | 'RESCHEDULE_REQUESTED';

export const AppointmentRequests: React.FC = () => {
  const navigate = useNavigate();
  const appointments = useDoctorStore((s) => s.appointments);
  const acceptAppointment = useDoctorStore((s) => s.acceptAppointment);
  const rejectAppointment = useDoctorStore((s) => s.rejectAppointment);
  const proposeReschedule = useDoctorStore((s) => s.proposeReschedule);
  const updateAppointmentNotes = useDoctorStore((s) => s.updateAppointmentNotes);
  const push = useToastStore((s) => s.push);

  const [tab, setTab] = useState<RequestTab>('ALL');
  const [search, setSearch] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [acceptId, setAcceptId] = useState<string | null>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [proposedDate, setProposedDate] = useState('');
  const [proposedTime, setProposedTime] = useState('');
  const [rescheduleNote, setRescheduleNote] = useState('');
  const [rescheduleError, setRescheduleError] = useState('');
  const [notesId, setNotesId] = useState<string | null>(null);
  const [notesText, setNotesText] = useState('');

  const requests = useMemo(
    () => appointments.filter((a) => a.status === 'PENDING' || a.status === 'RESCHEDULE_REQUESTED'),
    [appointments]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return requests
      .filter((a) => (tab === 'ALL' ? true : a.status === tab))
      .filter(
        (a) =>
          !query ||
          a.patientName.toLowerCase().includes(query) ||
          a.patientReference.toLowerCase().includes(query) ||
          a.reference.toLowerCase().includes(query) ||
          a.reason.toLowerCase().includes(query)
      )
      .sort((a, b) => (a.date + a.timeSlot).localeCompare(b.date + b.timeSlot));
  }, [requests, tab, search]);

  const detail = appointments.find((a) => a.id === detailId) || null;
  const notesTarget = appointments.find((a) => a.id === notesId) || null;

  const pendingCount = requests.filter((a) => a.status === 'PENDING').length;
  const rescheduleCount = requests.filter((a) => a.status === 'RESCHEDULE_REQUESTED').length;

  const openNotes = (id: string) => {
    const appt = appointments.find((a) => a.id === id);
    setNotesId(id);
    setNotesText(appt?.notes || '');
  };

  const handleAccept = () => {
    if (!acceptId) return;
    const appt = appointments.find((a) => a.id === acceptId);
    acceptAppointment(acceptId);
    setAcceptId(null);
    push({
      variant: 'success',
      title: 'Appointment accepted',
      message: appt ? `${appt.patientName}'s consultation is now confirmed.` : 'Appointment confirmed.',
    });
  };

  const handleReject = () => {
    if (!rejectReason.trim()) {
      setRejectError('Please provide a reason so the patient understands the decision.');
      return;
    }
    if (!rejectId) return;
    const appt = appointments.find((a) => a.id === rejectId);
    rejectAppointment(rejectId, rejectReason.trim());
    setRejectId(null);
    setRejectReason('');
    setRejectError('');
    push({
      variant: 'info',
      title: 'Appointment declined',
      message: appt ? `${appt.patientName} has been notified with your reason.` : 'Request declined.',
    });
  };

  const openReschedule = (id: string) => {
    const appt = appointments.find((a) => a.id === id);
    setRescheduleId(id);
    setProposedDate(appt?.proposedDate || appt?.date || '');
    setProposedTime('');
    setRescheduleNote(appt?.rescheduleNote || '');
    setRescheduleError('');
  };

  const handleReschedule = () => {
    if (!proposedDate || !proposedTime) {
      setRescheduleError('Choose both a new date and time.');
      return;
    }
    if (!rescheduleId) return;
    const appt = appointments.find((a) => a.id === rescheduleId);
    proposeReschedule(rescheduleId, proposedDate, proposedTime, rescheduleNote.trim());
    setRescheduleId(null);
    push({
      variant: 'success',
      title: 'Reschedule proposed',
      message: appt ? `A new time was proposed to ${appt.patientName}.` : 'Reschedule request sent.',
    });
  };

  const handleSaveNotes = () => {
    if (!notesId) return;
    updateAppointmentNotes(notesId, notesText.trim());
    setNotesId(null);
    push({ variant: 'success', title: 'Notes saved', message: 'Appointment notes updated in the mock record.' });
  };

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Clinical inbox"
        title="Appointment requests"
        subtitle="Review new consultation requests and reschedule proposals from patients in your care."
        actions={
          <Button variant="outline" size="sm" leftIcon={<CalendarClock className="w-3.5 h-3.5" />} onClick={() => navigate('/doctor/appointments')}>
            All appointments
          </Button>
        }
      />

      <div className="mb-4">
        <DemoNotice>Actions update local demonstration data only. No patient notifications are sent.</DemoNotice>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <DoctorStatCard label="Open requests" value={requests.length} icon={CalendarClock} tone="forest" />
        <DoctorStatCard label="New requests" value={pendingCount} icon={Clock3} tone="amber" />
        <DoctorStatCard label="Reschedule" value={rescheduleCount} icon={RefreshCcw} tone="teal" />
        <DoctorStatCard label="Today" value={requests.filter((a) => a.date === dateWithOffset(0)).length} icon={CheckCircle2} tone="mint" />
      </div>

      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
          <div className="flex items-center rounded-sm border border-surface-border bg-white p-0.5 w-fit">
            {([
              { key: 'ALL', label: `All (${requests.length})` },
              { key: 'PENDING', label: `Pending (${pendingCount})` },
              { key: 'RESCHEDULE_REQUESTED', label: `Reschedule (${rescheduleCount})` },
            ] as { key: RequestTab; label: string }[]).map((item) => (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                  tab === item.key ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="w-full lg:max-w-xs">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search patient, reference or reason"
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Search requests"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<CalendarClock className="w-8 h-8" />}
            title="No appointment requests"
            description="New patient requests will appear here for review. Try clearing your filters."
          />
        ) : (
          <div className="space-y-3">
            {filtered.map((appt) => (
              <div key={appt.id} className="rounded-sm border border-surface-border bg-white p-4 hover:border-teal/40 transition-colors">
                <div className="flex flex-col md:flex-row md:items-start gap-3">
                  <DoctorAvatar name={appt.patientName} src={appt.patientAvatarUrl} />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink">{appt.patientName}</p>
                      <span className="text-[11px] text-ink-muted">{appt.patientReference}</span>
                      <AppointmentStatusBadge status={appt.status} />
                    </div>
                    <p className="text-xs text-ink-muted mt-1 line-clamp-2">{appt.reason}</p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-ink-muted">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="w-3 h-3 text-teal" />
                        {relativeDayLabel(appt.date)} · {appt.timeSlot}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <UserRound className="w-3 h-3 text-teal" />
                        {appt.mode}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock3 className="w-3 h-3 text-teal" />
                        Requested {formatDateTime(appt.requestedAt)}
                      </span>
                      <span>{formatCurrency(appt.fee)}</span>
                    </div>
                    {appt.status === 'RESCHEDULE_REQUESTED' && appt.proposedDate && (
                      <p className="text-[11px] text-state-warning mt-2">
                        Patient proposed {formatDate(appt.proposedDate)} {appt.proposedTime ? `at ${appt.proposedTime}` : ''}
                        {appt.rescheduleNote ? ` — ${appt.rescheduleNote}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap md:flex-col gap-2 shrink-0">
                    <Button size="sm" variant="outline" onClick={() => setDetailId(appt.id)} leftIcon={<FileText className="w-3.5 h-3.5" />}>
                      Details
                    </Button>
                    {appt.status === 'PENDING' && (
                      <>
                        <Button size="sm" onClick={() => setAcceptId(appt.id)} leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}>
                          Accept
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => { setRejectId(appt.id); setRejectReason(''); setRejectError(''); }} leftIcon={<XCircle className="w-3.5 h-3.5" />}>
                          Decline
                        </Button>
                      </>
                    )}
                    <Button size="sm" variant="secondary" onClick={() => openReschedule(appt.id)} leftIcon={<RefreshCcw className="w-3.5 h-3.5" />}>
                      Reschedule
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => openNotes(appt.id)} leftIcon={<MessageSquare className="w-3.5 h-3.5" />}>
                      Notes
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        isOpen={!!detail}
        onClose={() => setDetailId(null)}
        title={detail ? `${detail.patientName} — request` : 'Request details'}
        description={detail?.reference}
        maxWidth="lg"
      >
        {detail && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <DoctorAvatar name={detail.patientName} src={detail.patientAvatarUrl} size="lg" />
              <div>
                <p className="text-sm font-semibold text-ink">{detail.patientName}</p>
                <p className="text-xs text-ink-muted">{detail.patientReference}</p>
                <div className="mt-1"><AppointmentStatusBadge status={detail.status} /></div>
              </div>
            </div>
            <div className="rounded-sm border border-surface-border p-3">
              <DetailRow label="Request reference" value={detail.reference} />
              <DetailRow label="Requested on" value={formatDateTime(detail.requestedAt)} />
              <DetailRow label="Appointment date" value={`${formatDate(detail.date)} · ${detail.timeSlot}`} />
              <DetailRow label="Consultation mode" value={detail.mode} />
              <DetailRow label="Consultation fee" value={formatCurrency(detail.fee)} />
              <DetailRow label="Reason" value={detail.reason} />
              {detail.rescheduleNote && <DetailRow label="Reschedule note" value={detail.rescheduleNote} />}
              {detail.notes && <DetailRow label="Internal notes" value={detail.notes} />}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => { setDetailId(null); navigate(`/doctor/patients?patient=${detail.patientId}`); }} leftIcon={<UserRound className="w-4 h-4" />}>
                View patient
              </Button>
              <Button variant="outline" onClick={() => { const id = detail.id; setDetailId(null); openNotes(id); }} leftIcon={<MessageSquare className="w-4 h-4" />}>
                Add notes
              </Button>
              {detail.status === 'PENDING' && (
                <Button onClick={() => { const id = detail.id; setDetailId(null); setAcceptId(id); }} leftIcon={<CheckCircle2 className="w-4 h-4" />}>
                  Accept request
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={!!acceptId}
        title="Accept appointment"
        description="This will confirm the consultation and notify the patient in the demonstration flow."
        confirmLabel="Confirm appointment"
        onCancel={() => setAcceptId(null)}
        onConfirm={handleAccept}
      />

      <Modal
        isOpen={!!rejectId}
        onClose={() => setRejectId(null)}
        title="Decline appointment"
        description="Share a clear reason so the patient can rebook appropriately."
        maxWidth="md"
      >
        <div className="space-y-4">
          <Input
            label="Reason for declining"
            value={rejectReason}
            onChange={(e) => { setRejectReason(e.target.value); setRejectError(''); }}
            error={rejectError}
            placeholder="e.g. This needs an in-clinic review with current reports."
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRejectId(null)}>Cancel</Button>
            <Button variant="danger" onClick={handleReject}>Decline request</Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={!!rescheduleId}
        onClose={() => setRescheduleId(null)}
        title="Request reschedule"
        description="Propose a new date and time for this consultation."
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="New date" type="date" value={proposedDate} onChange={(e) => { setProposedDate(e.target.value); setRescheduleError(''); }} />
            <Input label="New time" type="time" value={proposedTime} onChange={(e) => { setProposedTime(e.target.value); setRescheduleError(''); }} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Message to patient</label>
            <textarea
              value={rescheduleNote}
              onChange={(e) => setRescheduleNote(e.target.value)}
              rows={3}
              className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
              placeholder="Optional note explaining the change."
            />
          </div>
          {rescheduleError && <p className="text-xs text-state-error font-medium">{rescheduleError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRescheduleId(null)}>Cancel</Button>
            <Button onClick={handleReschedule}>Send proposal</Button>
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
          <div>
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Internal notes</label>
            <textarea
              value={notesText}
              onChange={(e) => setNotesText(e.target.value)}
              rows={5}
              className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
              placeholder="Add preparation notes or clinical reminders for this appointment."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNotesId(null)}>Cancel</Button>
            <Button onClick={handleSaveNotes}>Save notes</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
