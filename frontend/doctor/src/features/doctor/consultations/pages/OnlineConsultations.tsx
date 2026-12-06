import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardList,
  FileHeart,
  FileText,
  History,
  Mic,
  MicOff,
  MonitorPlay,
  PhoneOff,
  Save,
  Stethoscope,
  Video,
  Wifi,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { Badge } from '@shared';
import { Modal } from '@shared';
import { EmptyState } from '@shared';
import {
  AppointmentStatusBadge,
  DemoNotice,
  DetailRow,
  DoctorAvatar,
  DoctorPageHeader,
  ReportAccessBadge,
  SectionHeading,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { formatDate, formatDateTime } from '../../services/doctorMockData';

export const OnlineConsultations: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const appointments = useDoctorStore((s) => s.appointments);
  const patients = useDoctorStore((s) => s.patients);
  const reports = useDoctorStore((s) => s.reports);
  const consultations = useDoctorStore((s) => s.consultations);
  const prescriptions = useDoctorStore((s) => s.prescriptions);
  const updateAppointmentNotes = useDoctorStore((s) => s.updateAppointmentNotes);
  const completeConsultation = useDoctorStore((s) => s.completeConsultation);
  const push = useToastStore((s) => s.push);

  const eligible = useMemo(
    () => appointments.filter((a) => a.status === 'CONFIRMED' || a.status === 'COMPLETED'),
    [appointments]
  );

  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('appointment'));
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  const [notes, setNotes] = useState('');
  const [completeOpen, setCompleteOpen] = useState(false);
  const [summary, setSummary] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [prescriptionRef, setPrescriptionRef] = useState('');
  const [formError, setFormError] = useState('');
  const [completing, setCompleting] = useState(false);

  useEffect(() => {
    const id = searchParams.get('appointment');
    if (id) setSelectedId(id);
  }, [searchParams]);

  useEffect(() => {
    const appt = appointments.find((a) => a.id === selectedId);
    if (appt) setNotes(appt.notes || '');
  }, [selectedId, appointments]);

  const selected = appointments.find((a) => a.id === selectedId) || null;
  const patient = selected ? patients.find((p) => p.id === selected.patientId) : null;
  const patientReports = selected ? reports.filter((r) => r.patientId === selected.patientId) : [];
  const grantedReports = patientReports.filter((r) => r.accessStatus === 'GRANTED');
  const previous = selected
    ? consultations.filter((c) => c.patientId === selected.patientId).sort((a, b) => b.date.localeCompare(a.date))[0]
    : null;
  const patientPrescriptions = selected
    ? prescriptions.filter((p) => p.patientId === selected.patientId).sort((a, b) => b.date.localeCompare(a.date))
    : [];

  const saveNotes = () => {
    if (!selected) return;
    updateAppointmentNotes(selected.id, notes.trim());
    push({ variant: 'success', title: 'Notes saved', message: 'Consultation notes saved locally.' });
  };

  const openComplete = () => {
    if (!selected) return;
    setSummary(previous ? '' : '');
    setFollowUp('');
    setPrescriptionRef(patientPrescriptions[0]?.reference || '');
    setFormError('');
    setCompleteOpen(true);
  };

  const handleComplete = async () => {
    if (!selected) return;
    if (!summary.trim()) {
      setFormError('Add a short consultation summary before completing.');
      return;
    }
    setCompleting(true);
    await new Promise((resolve) => setTimeout(resolve, 600));
    const record = completeConsultation(
      selected.id,
      summary.trim(),
      notes.trim() || 'No additional notes recorded.',
      followUp.trim() || 'As advised',
      prescriptionRef || undefined
    );
    setCompleting(false);
    setCompleteOpen(false);
    if (record) {
      push({
        variant: 'success',
        title: 'Consultation completed',
        message: `Clinical notes for ${selected.patientName} were saved to consultation history.`,
      });
    }
  };

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Teleconsultation workspace"
        title="Online consultations"
        subtitle="A clinical workspace for confirmed appointments. Video and audio are demonstration placeholders only."
        actions={
          <Button variant="outline" size="sm" leftIcon={<History className="w-3.5 h-3.5" />} onClick={() => navigate('/doctor/consultation-history')}>
            Consultation history
          </Button>
        }
      />

      <div className="mb-4">
        <DemoNotice>
          This consultation room is a frontend demonstration. No real video, audio, recording or telemedicine service is connected.
        </DemoNotice>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[320px_1fr] gap-4">
        <Card className="h-fit">
          <SectionHeading title="Confirmed appointments" subtitle="Select a consultation to open" />
          {eligible.length === 0 ? (
            <EmptyState icon={<Video className="w-8 h-8" />} title="No confirmed appointments" description="Confirm an appointment request to start a consultation workspace." />
          ) : (
            <div className="divide-y divide-surface-border/70 max-h-[560px] overflow-y-auto -mx-1">
              {eligible.map((appt) => (
                <button
                  key={appt.id}
                  onClick={() => setSelectedId(appt.id)}
                  className={`w-full text-left flex items-center gap-2.5 p-2.5 rounded-sm transition-colors cursor-pointer ${
                    selectedId === appt.id ? 'bg-surface-highlight' : 'hover:bg-surface-base'
                  }`}
                >
                  <DoctorAvatar name={appt.patientName} src={appt.patientAvatarUrl} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-ink truncate">{appt.patientName}</span>
                    <span className="block text-[10px] text-ink-muted truncate">{formatDate(appt.date)} · {appt.timeSlot}</span>
                  </span>
                  <AppointmentStatusBadge status={appt.status} />
                </button>
              ))}
            </div>
          )}
        </Card>

        {!selected ? (
          <Card className="flex items-center justify-center min-h-[360px]">
            <EmptyState
              icon={<MonitorPlay className="w-8 h-8" />}
              title="Select a consultation"
              description="Choose a confirmed appointment to open the demonstration consultation workspace."
            />
          </Card>
        ) : (
          <div className="space-y-4">
            <Card>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-border">
                <div className="flex items-center gap-3">
                  <DoctorAvatar name={selected.patientName} src={selected.patientAvatarUrl} size="lg" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-display font-semibold text-ink">{selected.patientName}</h2>
                      <AppointmentStatusBadge status={selected.status} />
                    </div>
                    <p className="text-xs text-ink-muted">{selected.patientReference} · {formatDate(selected.date)} · {selected.timeSlot}</p>
                    <p className="text-[11px] text-ink-muted mt-0.5">{selected.reason}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="olive" size="sm">{selected.mode}</Badge>
                  <Badge variant={selected.status === 'COMPLETED' ? 'forest' : 'success'} size="sm">
                    {selected.status === 'COMPLETED' ? 'Consultation closed' : 'Consultation ready'}
                  </Badge>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-[1fr_260px] gap-3 mt-3">
                <div className="rounded-sm bg-forest-deep text-white p-4 min-h-[280px] flex flex-col">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-mint">
                      <Wifi className="w-3.5 h-3.5" />
                      Demo connection · not connected
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-white/50">Video placeholder</span>
                  </div>

                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 py-3">
                    <div className="rounded-sm bg-white/10 border border-white/10 flex flex-col items-center justify-center p-3">
                      <div className="w-14 h-14 rounded-full bg-white/10 border border-white/15 flex items-center justify-center">
                        <DoctorAvatar name={selected.patientName} src={selected.patientAvatarUrl} size="lg" />
                      </div>
                      <p className="text-xs font-medium mt-2">{selected.patientName}</p>
                      <p className="text-[10px] text-white/50">Patient video area</p>
                    </div>
                    <div className="rounded-sm bg-white/5 border border-dashed border-white/15 flex flex-col items-center justify-center p-3 text-center">
                      <Stethoscope className="w-8 h-8 text-mint/70" />
                      <p className="text-xs font-medium mt-2">Doctor video area</p>
                      <p className="text-[10px] text-white/50">Camera preview unavailable in demo</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2 border-t border-white/10">
                    <button
                      onClick={() => setMicOn((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium transition-colors cursor-pointer ${micOn ? 'bg-white/10 hover:bg-white/20' : 'bg-state-error hover:bg-red-700'}`}
                      aria-pressed={micOn}
                    >
                      {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                      {micOn ? 'Mute' : 'Unmute'}
                    </button>
                    <button
                      onClick={() => setCameraOn((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium transition-colors cursor-pointer ${cameraOn ? 'bg-white/10 hover:bg-white/20' : 'bg-state-error hover:bg-red-700'}`}
                      aria-pressed={cameraOn}
                    >
                      {cameraOn ? <Camera className="w-3.5 h-3.5" /> : <CameraOff className="w-3.5 h-3.5" />}
                      {cameraOn ? 'Camera off' : 'Camera on'}
                    </button>
                    <button
                      onClick={openComplete}
                      disabled={selected.status === 'COMPLETED'}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium bg-state-error hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <PhoneOff className="w-3.5 h-3.5" />
                      End consultation
                    </button>
                  </div>
                </div>

                <div className="rounded-sm border border-surface-border p-3">
                  <SectionHeading title="Appointment" />
                  <DetailRow label="Reference" value={selected.reference} />
                  <DetailRow label="Mode" value={selected.mode} />
                  <DetailRow label="Date" value={formatDate(selected.date)} />
                  <DetailRow label="Time" value={selected.timeSlot} />
                  <DetailRow label="Fee" value={`₹${selected.fee}`} />
                  {patient && <DetailRow label="Blood group" value={patient.authorized ? patient.bloodGroup || '—' : 'Hidden'} />}
                  {patient && <DetailRow label="Prakriti" value={patient.authorized ? patient.dosha || '—' : 'Hidden'} />}
                </div>
              </div>
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <SectionHeading
                  title="Consultation notes"
                  subtitle="Saved locally to the appointment record"
                  actions={<Button size="sm" variant="outline" onClick={saveNotes} leftIcon={<Save className="w-3.5 h-3.5" />}>Save</Button>}
                />
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={8}
                  className="w-full rounded-sm border border-surface-border bg-white px-3 py-2.5 text-xs text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
                  placeholder="Document symptoms, observations, advice and follow-up plan."
                />
              </Card>

              <Card>
                <SectionHeading title="Available patient reports" subtitle="Only authorised reports are shown" />
                {grantedReports.length === 0 ? (
                  <div className="rounded-sm border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 flex items-start gap-2">
                    <FileHeart className="w-4 h-4 shrink-0 mt-0.5" />
                    No reports have been shared for this consultation.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {grantedReports.map((report) => (
                      <div key={report.id} className="rounded-sm border border-surface-border p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-ink line-clamp-1">{report.title}</p>
                          <ReportAccessBadge status={report.accessStatus} />
                        </div>
                        <p className="text-[10px] text-ink-muted mt-0.5">{report.category} · {formatDate(report.reportDate)}</p>
                        <p className="text-[11px] text-ink-muted mt-1 line-clamp-2">{report.previewSnippet}</p>
                      </div>
                    ))}
                    <Button size="sm" variant="outline" className="w-full" onClick={() => navigate(`/doctor/patient-reports?patient=${selected.patientId}`)} leftIcon={<FileText className="w-3.5 h-3.5" />}>
                      Open full reports
                    </Button>
                  </div>
                )}

                <div className="mt-4 pt-4 border-t border-surface-border">
                  <SectionHeading title="Previous consultation" />
                  {previous ? (
                    <div className="rounded-sm bg-surface-base p-2.5">
                      <p className="text-[11px] font-semibold text-ink">{formatDateTime(previous.date)}</p>
                      <p className="text-[11px] text-ink-muted mt-0.5 line-clamp-2">{previous.summary}</p>
                      <p className="text-[10px] text-ink-muted mt-1">Follow-up {previous.followUp}</p>
                    </div>
                  ) : (
                    <p className="text-xs text-ink-muted">No previous consultation recorded.</p>
                  )}
                </div>
              </Card>
            </div>

            <Card>
              <SectionHeading
                title="Prescription"
                subtitle="Create or review a prescription for this consultation"
                actions={
                  <Button size="sm" onClick={() => navigate(`/doctor/prescriptions?appointment=${selected.id}&patient=${selected.patientId}`)} leftIcon={<ClipboardList className="w-3.5 h-3.5" />}>
                    New prescription
                  </Button>
                }
              />
              {patientPrescriptions.length === 0 ? (
                <p className="text-xs text-ink-muted">No prescription has been created for this patient yet.</p>
              ) : (
                <div className="space-y-2">
                  {patientPrescriptions.slice(0, 3).map((rx) => (
                    <div key={rx.id} className="flex items-center justify-between gap-2 rounded-sm border border-surface-border p-2.5">
                      <div>
                        <p className="text-xs font-semibold text-ink">{rx.reference}</p>
                        <p className="text-[10px] text-ink-muted">{formatDate(rx.date)} · {rx.medicines.length} medicine(s)</p>
                      </div>
                      <Badge variant={rx.status === 'COMPLETED' ? 'success' : 'warning'} size="sm">
                        {rx.status === 'COMPLETED' ? 'Completed' : 'Draft'}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2 mt-4 pt-3 border-t border-surface-border">
                <Button variant="outline" onClick={() => navigate(`/doctor/patients?patient=${selected.patientId}`)}>View patient</Button>
                <Button onClick={openComplete} disabled={selected.status === 'COMPLETED'} leftIcon={<CheckCircle2 className="w-4 h-4" />}>
                  Complete consultation
                </Button>
              </div>
            </Card>
          </div>
        )}
      </div>

      <Modal
        isOpen={completeOpen}
        onClose={() => setCompleteOpen(false)}
        title="Complete consultation"
        description={selected ? `${selected.patientName} · ${selected.reference}` : undefined}
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Consultation summary</label>
            <textarea
              value={summary}
              onChange={(e) => { setSummary(e.target.value); setFormError(''); }}
              rows={3}
              className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
              placeholder="Summarise the assessment and clinical reasoning."
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Follow-up recommendation" value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder="e.g. Review in 4 weeks" />
            <div>
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">Prescription reference</label>
              <select
                value={prescriptionRef}
                onChange={(e) => setPrescriptionRef(e.target.value)}
                className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
              >
                <option value="">No prescription linked</option>
                {patientPrescriptions.map((rx) => (
                  <option key={rx.id} value={rx.reference}>{rx.reference} · {formatDate(rx.date)}</option>
                ))}
              </select>
            </div>
          </div>
          {formError && <p className="text-xs text-state-error font-medium">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCompleteOpen(false)}>Cancel</Button>
            <Button isLoading={completing} onClick={handleComplete} leftIcon={<CheckCircle2 className="w-4 h-4" />}>
              {completing ? 'Completing...' : 'Save & complete'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
