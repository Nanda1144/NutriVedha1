import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Video,
  X,
  RotateCcw,
  MapPin,
  Stethoscope,
  Phone,
  FileText,
  PlayCircle,
  Mic,
  MicOff,
  VideoOff,
  Send,
  PhoneOff,
  AlertTriangle,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { Modal } from '@shared';
import { Input } from '@shared';
import { telemedicineService } from '../services/telemedicineService';
import { useToastStore } from '@shared';
import { Appointment } from '../types';

const DEMO_COMPLETED: Appointment = {
  id: 'apt_demo_completed',
  userId: 'usr_demo',
  doctorId: 'doc_004',
  doctorName: 'Dr. Arvind Namboodiri',
  doctorSpecialization: 'Ayurvedic Dietetics',
  doctorAvatarUrl: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?auto=format&fit=crop&q=80&w=300',
  date: '2026-10-18',
  timeSlot: '04:30 PM',
  consultationMode: 'Video Consultation',
  status: 'Completed',
  feePaidINR: 700,
  notes: 'Reviewed seasonal diet and digestion.',
  createdAt: '2026-10-10T09:00:00.000Z',
};

const DEMO_CANCELLED: Appointment = {
  id: 'apt_demo_cancelled',
  userId: 'usr_demo',
  doctorId: 'doc_003',
  doctorName: 'Dr. Meenakshi Sundaram',
  doctorSpecialization: 'Twak Roga (Dermatology)',
  doctorAvatarUrl: 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=300',
  date: '2026-09-02',
  timeSlot: '10:30 AM',
  consultationMode: 'In-Clinic Visit',
  status: 'Cancelled',
  feePaidINR: 650,
  notes: 'Cancelled by patient due to travel.',
  createdAt: '2026-08-28T12:00:00.000Z',
};

type Tab = 'upcoming' | 'completed' | 'cancelled';

export const Appointments: React.FC = () => {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [reschedule, setReschedule] = useState<Appointment | null>(null);
  const [room, setRoom] = useState<Appointment | null>(null);
  const [details, setDetails] = useState<Appointment | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [newSlot, setNewSlot] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const pushToast = useToastStore((s) => s.push);

  useEffect(() => {
    telemedicineService.getMyAppointments().then((list) => {
      const hasCompleted = list.some((a) => a.status === 'Completed');
      const hasCancelled = list.some((a) => a.status === 'Cancelled');
      setAppointments([
        ...list,
        ...(hasCompleted ? [] : [DEMO_COMPLETED]),
        ...(hasCancelled ? [] : [DEMO_CANCELLED]),
      ]);
    });
  }, []);

  const counts = useMemo(
    () => ({
      upcoming: appointments.filter((a) => a.status === 'Confirmed' || a.status === 'Pending').length,
      completed: appointments.filter((a) => a.status === 'Completed').length,
      cancelled: appointments.filter((a) => a.status === 'Cancelled').length,
    }),
    [appointments]
  );

  const filtered = appointments.filter((a) =>
    tab === 'upcoming' ? a.status === 'Confirmed' || a.status === 'Pending' : tab === 'completed' ? a.status === 'Completed' : a.status === 'Cancelled'
  );

  const handleCancel = async () => {
    if (!cancelTarget) return;
    setIsCancelling(true);
    try {
      if (!cancelTarget.id.startsWith('apt_demo')) {
        await telemedicineService.cancelAppointment(cancelTarget.id);
      }
      setAppointments((prev) =>
        prev.map((a) => (a.id === cancelTarget.id ? { ...a, status: 'Cancelled' } : a))
      );
      pushToast({
        variant: 'info',
        title: 'Appointment cancelled',
        message: `${cancelTarget.doctorName} · ${cancelTarget.date}`,
      });
      setCancelTarget(null);
    } catch {
      pushToast({ variant: 'error', title: 'Could not cancel', message: 'Please try again in a moment.' });
    } finally {
      setIsCancelling(false);
    }
  };

  const openReschedule = (apt: Appointment) => {
    setReschedule(apt);
    setNewDate(apt.date);
    setNewSlot(apt.timeSlot);
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reschedule) return;
    setIsSaving(true);
    await new Promise((r) => setTimeout(r, 600));
    setAppointments((prev) =>
      prev.map((a) => (a.id === reschedule.id ? { ...a, date: newDate, timeSlot: newSlot, status: 'Confirmed' } : a))
    );
    setIsSaving(false);
    setReschedule(null);
    setTab('upcoming');
    pushToast({ variant: 'success', title: 'Appointment rescheduled', message: `${newDate} at ${newSlot}.` });
  };

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'upcoming', label: 'Upcoming', count: counts.upcoming },
    { key: 'completed', label: 'Completed', count: counts.completed },
    { key: 'cancelled', label: 'Cancelled', count: counts.cancelled },
  ];

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal mb-1">
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Clinical Care</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">My appointments</h1>
          <p className="text-sm text-ink-muted mt-1">Manage upcoming visits, review past consultations and join video calls.</p>
        </div>
        <Link to="/doctors"><Button size="sm" leftIcon={<Stethoscope className="w-4 h-4" />}>Book New Appointment</Button></Link>
      </div>

      <div className="inline-flex rounded-lg border border-surface-border bg-white p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              tab === t.key ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'
            }`}
          >
            {t.label} <span className={`ml-1 ${tab === t.key ? 'text-white/70' : 'text-ink-muted/70'}`}>({t.count})</span>
          </button>
        ))}
      </div>

      <div className="space-y-4">
        {filtered.length === 0 ? (
          <Card className="py-14 text-center">
            <CalendarDays className="w-10 h-10 text-ink-muted/50 mx-auto mb-3" />
            <p className="text-sm font-semibold text-ink">No {tab} appointments</p>
            <p className="text-xs text-ink-muted mt-1">
              {tab === 'upcoming' ? 'Book a consultation to see it here.' : `Your ${tab} appointments will appear here.`}
            </p>
            {tab === 'upcoming' && <Link to="/doctors"><Button size="sm" className="mt-4">Find a Doctor</Button></Link>}
          </Card>
        ) : (
          filtered.map((apt) => (
            <Card key={apt.id} className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3.5">
                  <img src={apt.doctorAvatarUrl} alt={apt.doctorName} className="w-12 h-12 rounded-lg object-cover border border-surface-border shrink-0" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-ink">{apt.doctorName}</h2>
                      <Badge variant={apt.status === 'Confirmed' ? 'success' : apt.status === 'Cancelled' ? 'danger' : apt.status === 'Completed' ? 'olive' : 'warning'} size="sm">
                        {apt.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-teal">{apt.doctorSpecialization}</p>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted mt-1">
                      <span className="flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" /> {apt.date}</span>
                      <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {apt.timeSlot}</span>
                      <span className="flex items-center gap-1">
                        {apt.consultationMode === 'Video Consultation' ? <Video className="w-3.5 h-3.5" /> : apt.consultationMode === 'In-Clinic Visit' ? <MapPin className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
                        {apt.consultationMode}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-left sm:text-right shrink-0">
                  <p className="text-[10px] uppercase tracking-wide text-ink-muted">Fee</p>
                  <p className="text-sm font-semibold text-forest">₹{apt.feePaidINR}</p>
                </div>
              </div>

              {apt.notes && <p className="text-xs text-ink-muted p-2.5 rounded-lg bg-surface-base border border-surface-border">{apt.notes}</p>}

              <div className="flex flex-wrap gap-2 pt-2 border-t border-surface-border">
                {apt.status === 'Confirmed' && apt.consultationMode === 'Video Consultation' && (
                  <Button size="sm" onClick={() => setRoom(apt)} leftIcon={<Video className="w-3.5 h-3.5" />}>Join Consultation</Button>
                )}
                <Button size="sm" variant="outline" onClick={() => setDetails(apt)} leftIcon={<FileText className="w-3.5 h-3.5" />}>Details</Button>
                {apt.status === 'Confirmed' && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => openReschedule(apt)} leftIcon={<RotateCcw className="w-3.5 h-3.5" />}>Reschedule</Button>
                    <Button size="sm" variant="ghost" onClick={() => setCancelTarget(apt)} className="text-state-error" leftIcon={<X className="w-3.5 h-3.5" />}>Cancel</Button>
                  </>
                )}
                {apt.status === 'Completed' && (
                  <Button size="sm" variant="outline" onClick={() => pushToast({ variant: 'info', title: 'Follow-up requested', message: 'A mock follow-up request has been recorded.' })}>Request Follow-up</Button>
                )}
              </div>
            </Card>
          ))
        )}
      </div>

      <Modal isOpen={!!reschedule} onClose={() => setReschedule(null)} title="Reschedule appointment" description={reschedule ? `${reschedule.doctorName} · ${reschedule.doctorSpecialization}` : ''}>
        {reschedule && (
          <form onSubmit={handleReschedule} className="space-y-4">
            <Input label="New date" type="date" required value={newDate} onChange={(e) => setNewDate(e.target.value)} />
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider">New time slot</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {['09:00 AM', '10:30 AM', '11:30 AM', '01:00 PM', '03:00 PM', '04:30 PM'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setNewSlot(s)}
                    className={`px-2 py-2 rounded-lg border text-xs font-medium transition-colors ${
                      newSlot === s ? 'bg-forest text-white border-forest' : 'bg-white border-surface-border text-ink hover:border-mint'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-surface-border">
              <Button type="button" variant="ghost" size="sm" onClick={() => setReschedule(null)}>Cancel</Button>
              <Button type="submit" size="sm" isLoading={isSaving}>Confirm Reschedule</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={!!details} onClose={() => setDetails(null)} title="Appointment details">
        {details && (
          <div className="space-y-4 text-sm">
            <div className="space-y-2 p-4 rounded-lg bg-surface-base border border-surface-border">
              {[
                ['Doctor', details.doctorName],
                ['Specialisation', details.doctorSpecialization],
                ['Date', details.date],
                ['Time', details.timeSlot],
                ['Mode', details.consultationMode],
                ['Status', details.status],
                ['Fee paid', `₹${details.feePaidINR}`],
                ['Booked on', new Date(details.createdAt).toLocaleDateString()],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4"><span className="text-xs text-ink-muted">{k}</span><span className="text-ink text-right">{v}</span></div>
              ))}
            </div>
            {details.notes && <p className="text-xs text-ink-muted">{details.notes}</p>}
            <div className="flex justify-end">
              <Button size="sm" variant="outline" onClick={() => setDetails(null)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={!!room} onClose={() => setRoom(null)} title="Consultation room" description={room ? `${room.doctorName} · ${room.timeSlot}` : ''} maxWidth="lg">
        {room && <ConsultationRoom appointment={room} onLeave={() => setRoom(null)} />}
      </Modal>

      <Modal isOpen={!!cancelTarget} onClose={() => setCancelTarget(null)} title="Cancel appointment" maxWidth="sm">
        {cancelTarget && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3 rounded-lg bg-state-error/10 border border-state-error/20">
              <AlertTriangle className="w-4 h-4 text-state-error shrink-0 mt-0.5" />
              <p className="text-xs text-ink leading-relaxed">
                Cancelling removes this consultation from your schedule. Any fee paid follows the refund policy
                and you can rebook from the doctor's profile.
              </p>
            </div>
            <div className="text-xs space-y-2 p-3 rounded-lg bg-surface-base border border-surface-border">
              <div className="flex justify-between gap-4"><span className="text-ink-muted">Doctor</span><span className="text-ink font-medium text-right">{cancelTarget.doctorName}</span></div>
              <div className="flex justify-between gap-4"><span className="text-ink-muted">Date & time</span><span className="text-ink font-medium text-right">{cancelTarget.date} · {cancelTarget.timeSlot}</span></div>
              <div className="flex justify-between gap-4"><span className="text-ink-muted">Mode</span><span className="text-ink font-medium text-right">{cancelTarget.consultationMode}</span></div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-surface-border">
              <Button type="button" variant="ghost" size="sm" onClick={() => setCancelTarget(null)}>Keep appointment</Button>
              <Button type="button" variant="danger" size="sm" isLoading={isCancelling} onClick={handleCancel}>Cancel appointment</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

const ConsultationRoom: React.FC<{ appointment: Appointment; onLeave: () => void }> = ({ appointment, onLeave }) => {
  const pushToast = useToastStore((s) => s.push);
  const [inCall, setInCall] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState<{ sender: 'you' | 'doctor'; text: string }[]>([
    { sender: 'doctor', text: 'Namaste! I have reviewed your recent reports. How are you feeling today?' },
  ]);

  useEffect(() => {
    if (!inCall) return;
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [inCall]);

  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const ss = String(elapsed % 60).padStart(2, '0');

  const handleJoin = () => {
    setInCall(true);
    pushToast({
      variant: 'success',
      title: 'Connected to consultation',
      message: `${appointment.doctorName} has joined the secure room.`,
    });
  };

  const handleEnd = () => {
    pushToast({ variant: 'info', title: 'Call ended', message: `Consultation duration ${mm}:${ss}.` });
    onLeave();
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    setMessages((prev) => [...prev, { sender: 'you', text }]);
    setChatInput('');
    window.setTimeout(() => {
      setMessages((prev) => [
        ...prev,
        { sender: 'doctor', text: 'Noted. I will incorporate that into your revised dinacharya plan.' },
      ]);
    }, 900);
  };

  return (
    <div className="space-y-4">
      <div className="aspect-video rounded-xl bg-forest-deep relative overflow-hidden flex flex-col items-center justify-center text-center p-6">
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 30% 30%, #75A987 0, transparent 45%), radial-gradient(circle at 70% 70%, #286B50 0, transparent 45%)',
          }}
        />
        <img
          src={appointment.doctorAvatarUrl}
          alt={appointment.doctorName}
          className={`w-16 h-16 rounded-full object-cover border-2 border-white/40 relative transition-opacity ${camOn ? 'opacity-100' : 'opacity-30'}`}
        />
        <p className="text-white font-semibold mt-3 relative">{appointment.doctorName}</p>
        <p className="text-mint-light text-xs relative">{appointment.doctorSpecialization}</p>

        {inCall ? (
          <div className="mt-4 flex items-center gap-2 relative">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-white text-[11px]">
              <span className="w-1.5 h-1.5 rounded-full bg-state-success animate-pulse" /> Live · {mm}:{ss}
            </span>
            {!micOn && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-state-error/90 text-white text-[11px]">
                <MicOff className="w-3 h-3" /> Muted
              </span>
            )}
          </div>
        ) : (
          <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-white text-[11px] relative">
            <span className="w-1.5 h-1.5 rounded-full bg-state-warning animate-pulse" /> Waiting room · doctor is ready
          </div>
        )}

        {!camOn && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-forest-deep/70">
            <VideoOff className="w-6 h-6 text-white/70" />
            <p className="text-[11px] text-white/70 mt-1">Camera off</p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-xs text-ink-muted p-3 rounded-lg bg-surface-base border border-surface-border">
        <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5 text-teal" /> Scheduled {appointment.date} · {appointment.timeSlot}</span>
        <Badge variant={inCall ? 'success' : 'warning'} size="sm">{inCall ? 'Connected' : appointment.status}</Badge>
      </div>

      {!inCall ? (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onLeave}>Leave</Button>
          <Button size="sm" onClick={handleJoin} leftIcon={<PlayCircle className="w-4 h-4" />}>Join Consultation</Button>
        </div>
      ) : (
        <>
          <div className="rounded-lg border border-surface-border bg-white">
            <div className="max-h-44 overflow-y-auto p-3 space-y-2">
              {messages.map((m, idx) => (
                <div key={idx} className={`flex ${m.sender === 'you' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[80%] px-3 py-2 rounded-lg text-xs leading-relaxed ${
                    m.sender === 'you' ? 'bg-forest text-white rounded-br-sm' : 'bg-surface-base text-ink border border-surface-border rounded-bl-sm'
                  }`}>
                    {m.text}
                  </div>
                </div>
              ))}
            </div>
            <form onSubmit={handleSend} className="flex items-center gap-2 p-2 border-t border-surface-border">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Message the doctor…"
                className="flex-1 bg-white border border-surface-border rounded-md px-3 py-2 text-xs text-ink focus:outline-none focus:border-teal"
              />
              <Button type="submit" size="sm" leftIcon={<Send className="w-3.5 h-3.5" />}>Send</Button>
            </form>
          </div>

          <div className="flex items-center justify-center gap-2">
            <Button
              type="button"
              variant={micOn ? 'outline' : 'danger'}
              size="sm"
              onClick={() => setMicOn((v) => !v)}
              leftIcon={micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            >
              {micOn ? 'Mute' : 'Unmute'}
            </Button>
            <Button
              type="button"
              variant={camOn ? 'outline' : 'danger'}
              size="sm"
              onClick={() => setCamOn((v) => !v)}
              leftIcon={camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
            >
              {camOn ? 'Stop Video' : 'Start Video'}
            </Button>
            <Button type="button" variant="danger" size="sm" onClick={handleEnd} leftIcon={<PhoneOff className="w-4 h-4" />}>
              End Call
            </Button>
          </div>
        </>
      )}

      <p className="text-[10px] text-ink-muted text-center">
        Demo room — messaging and call controls are simulated for this frontend build.
      </p>
    </div>
  );
};
