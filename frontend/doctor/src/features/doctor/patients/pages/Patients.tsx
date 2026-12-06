import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  CalendarDays,
  FileHeart,
  Lock,
  MessageSquare,
  Search,
  ShieldCheck,
  Stethoscope,
  UserRound,
  Users,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Input } from '@shared';
import { Badge } from '@shared';
import { Modal } from '@shared';
import { EmptyState } from '@shared';
import {
  DemoNotice,
  DetailRow,
  DoctorAvatar,
  DoctorPageHeader,
  DoctorStatCard,
  SectionHeading,
} from '../../components/DoctorUI';
import { useDoctorStore } from '../../store/useDoctorStore';
import { useToastStore } from '@shared';
import { formatDate, formatDateTime } from '../../services/doctorMockData';
import { DoctorPatient } from '../../types';

type AccessFilter = 'ALL' | 'AUTHORIZED' | 'LIMITED';
type DetailTab = 'OVERVIEW' | 'APPOINTMENTS' | 'CONSULTATIONS' | 'MEDICAL' | 'NOTES';

export const Patients: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const patients = useDoctorStore((s) => s.patients);
  const appointments = useDoctorStore((s) => s.appointments);
  const consultations = useDoctorStore((s) => s.consultations);
  const patientNotes = useDoctorStore((s) => s.patientNotes);
  const reports = useDoctorStore((s) => s.reports);
  const addPatientNote = useDoctorStore((s) => s.addPatientNote);
  const push = useToastStore((s) => s.push);

  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [access, setAccess] = useState<AccessFilter>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('patient'));
  const [tab, setTab] = useState<DetailTab>('OVERVIEW');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteError, setNoteError] = useState('');

  useEffect(() => {
    const q = searchParams.get('q');
    const patient = searchParams.get('patient');
    if (q !== null) setSearch(q);
    if (patient) {
      setSelectedId(patient);
      setTab('OVERVIEW');
    }
  }, [searchParams]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return patients
      .filter((p) => (access === 'ALL' ? true : access === 'AUTHORIZED' ? p.authorized : !p.authorized))
      .filter(
        (p) =>
          !query ||
          p.fullName.toLowerCase().includes(query) ||
          p.reference.toLowerCase().includes(query) ||
          p.phone.includes(query) ||
          p.email.toLowerCase().includes(query) ||
          p.primaryConcern.toLowerCase().includes(query)
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [patients, search, access]);

  const selected = patients.find((p) => p.id === selectedId) || null;
  const selectedAppointments = selected ? appointments.filter((a) => a.patientId === selected.id) : [];
  const selectedConsultations = selected ? consultations.filter((c) => c.patientId === selected.id) : [];
  const selectedNotes = selected ? patientNotes.filter((n) => n.patientId === selected.id) : [];
  const selectedReports = selected ? reports.filter((r) => r.patientId === selected.id) : [];

  const authorizedCount = patients.filter((p) => p.authorized).length;
  const limitedCount = patients.length - authorizedCount;

  const openPatient = (patient: DoctorPatient) => {
    setSelectedId(patient.id);
    setTab('OVERVIEW');
  };

  const saveNote = () => {
    if (!selected) return;
    if (!noteText.trim()) {
      setNoteError('Enter a note before saving.');
      return;
    }
    addPatientNote(selected.id, noteText.trim());
    setNoteText('');
    setNoteError('');
    setNoteOpen(false);
    setTab('NOTES');
    push({ variant: 'success', title: 'Consultation note added', message: `Note saved for ${selected.fullName}.` });
  };

  return (
    <div>
      <DoctorPageHeader
        eyebrow="Patient directory"
        title="Patients"
        subtitle="Only patients with an appointment or an authorised care relationship are listed. Sensitive history stays hidden until consent is granted."
        actions={
          <Button variant="outline" size="sm" leftIcon={<FileHeart className="w-3.5 h-3.5" />} onClick={() => navigate('/doctor/patient-reports')}>
            Patient reports
          </Button>
        }
      />

      <div className="mb-4">
        <DemoNotice>Access badges in this prototype are illustrative. Real consent is enforced by the backend.</DemoNotice>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <DoctorStatCard label="Registered patients" value={patients.length} icon={Users} tone="forest" />
        <DoctorStatCard label="Authorised access" value={authorizedCount} icon={ShieldCheck} tone="mint" />
        <DoctorStatCard label="Limited access" value={limitedCount} icon={Lock} tone="amber" />
        <DoctorStatCard label="Shared reports" value={reports.filter((r) => r.accessStatus === 'GRANTED').length} icon={FileHeart} tone="teal" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[340px_1fr] gap-4">
        <Card className="h-fit">
          <div className="space-y-3">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, reference, phone"
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Search patients"
            />
            <div className="flex items-center rounded-sm border border-surface-border bg-white p-0.5 w-fit">
              {([
                { key: 'ALL', label: 'All' },
                { key: 'AUTHORIZED', label: 'Authorised' },
                { key: 'LIMITED', label: 'Limited' },
              ] as { key: AccessFilter; label: string }[]).map((item) => (
                <button
                  key={item.key}
                  onClick={() => setAccess(item.key)}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded-sm transition-colors cursor-pointer ${
                    access === item.key ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="divide-y divide-surface-border/70 max-h-[560px] overflow-y-auto -mx-1">
              {filtered.length === 0 ? (
                <EmptyState
                  icon={<Users className="w-8 h-8" />}
                  title="No patients found"
                  description="Try a different name, reference or access filter."
                />
              ) : (
                filtered.map((patient) => (
                  <button
                    key={patient.id}
                    onClick={() => openPatient(patient)}
                    className={`w-full text-left flex items-center gap-3 p-2.5 rounded-sm transition-colors cursor-pointer ${
                      selectedId === patient.id ? 'bg-surface-highlight' : 'hover:bg-surface-base'
                    }`}
                  >
                    <DoctorAvatar name={patient.fullName} src={patient.avatarUrl} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-ink truncate">{patient.fullName}</span>
                      <span className="block text-[10px] text-ink-muted truncate">{patient.reference} · {patient.age} yrs · {patient.city}</span>
                    </span>
                    {patient.authorized ? (
                      <ShieldCheck className="w-4 h-4 text-state-success shrink-0" aria-label="Authorised" />
                    ) : (
                      <Lock className="w-4 h-4 text-state-warning shrink-0" aria-label="Limited access" />
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </Card>

        {!selected ? (
          <Card className="flex items-center justify-center min-h-[320px]">
            <EmptyState
              icon={<UserRound className="w-8 h-8" />}
              title="Select a patient"
              description="Choose a patient from the directory to view authorised details, appointments and consultation notes."
            />
          </Card>
        ) : (
          <Card>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-surface-border">
              <div className="flex items-start gap-3">
                <DoctorAvatar name={selected.fullName} src={selected.avatarUrl} size="lg" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-display font-semibold text-ink">{selected.fullName}</h2>
                    {selected.authorized ? (
                      <Badge variant="success" size="sm">Authorised access</Badge>
                    ) : (
                      <Badge variant="warning" size="sm">Limited access</Badge>
                    )}
                  </div>
                  <p className="text-xs text-ink-muted mt-0.5">{selected.reference} · {selected.age} yrs · {selected.gender} · {selected.city}</p>
                  <p className="text-xs text-ink-muted mt-1">{selected.primaryConcern}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => navigate(`/doctor/patient-reports?patient=${selected.id}`)} leftIcon={<FileHeart className="w-3.5 h-3.5" />}>
                  Reports
                </Button>
                <Button size="sm" onClick={() => setNoteOpen(true)} leftIcon={<MessageSquare className="w-3.5 h-3.5" />}>
                  Add note
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 mt-3 mb-4">
              {([
                { key: 'OVERVIEW', label: 'Overview' },
                { key: 'APPOINTMENTS', label: `Appointments (${selectedAppointments.length})` },
                { key: 'CONSULTATIONS', label: `Consultations (${selectedConsultations.length})` },
                { key: 'MEDICAL', label: 'Medical history' },
                { key: 'NOTES', label: `Notes (${selectedNotes.length})` },
              ] as { key: DetailTab; label: string }[]).map((item) => (
                <button
                  key={item.key}
                  onClick={() => setTab(item.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                    tab === item.key ? 'bg-forest text-white' : 'text-ink-muted hover:bg-surface-base hover:text-forest'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {tab === 'OVERVIEW' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-sm border border-surface-border p-3">
                  <SectionHeading title="Contact & demographics" />
                  <DetailRow label="Phone" value={selected.phone} />
                  <DetailRow label="Email" value={selected.email} />
                  <DetailRow label="City" value={selected.city} />
                  <DetailRow label="Blood group" value={selected.authorized ? selected.bloodGroup : 'Hidden'} />
                  <DetailRow label="Prakriti / dosha" value={selected.authorized ? selected.dosha : 'Hidden'} />
                </div>
                <div className="rounded-sm border border-surface-border p-3">
                  <SectionHeading title="Care relationship" />
                  <DetailRow label="Total visits" value={selected.totalVisits} />
                  <DetailRow label="Last visit" value={selected.lastVisit ? formatDate(selected.lastVisit) : 'No visit yet'} />
                  <DetailRow label="Shared reports" value={selectedReports.filter((r) => r.accessStatus === 'GRANTED').length} />
                  <DetailRow label="Authorisation" value={selected.authorizationNote || '—'} />
                </div>
              </div>
            )}

            {tab === 'APPOINTMENTS' && (
              <div>
                {selectedAppointments.length === 0 ? (
                  <EmptyState icon={<CalendarDays className="w-8 h-8" />} title="No appointments" description="This patient has no appointment records with you yet." />
                ) : (
                  <div className="space-y-2">
                    {[...selectedAppointments].sort((a, b) => (b.date + b.timeSlot).localeCompare(a.date + a.timeSlot)).map((appt) => (
                      <div key={appt.id} className="flex items-center justify-between gap-3 rounded-sm border border-surface-border p-3">
                        <div>
                          <p className="text-xs font-semibold text-ink">{formatDate(appt.date)} · {appt.timeSlot}</p>
                          <p className="text-[11px] text-ink-muted">{appt.reason}</p>
                          <p className="text-[10px] text-ink-muted mt-0.5">{appt.reference} · {appt.mode}</p>
                        </div>
                        <Badge variant={appt.status === 'COMPLETED' ? 'forest' : appt.status === 'CANCELLED' || appt.status === 'REJECTED' ? 'danger' : 'olive'} size="sm">
                          {appt.status.replace(/_/g, ' ')}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'CONSULTATIONS' && (
              <div>
                {selectedConsultations.length === 0 ? (
                  <EmptyState icon={<Stethoscope className="w-8 h-8" />} title="No consultations" description="Completed consultations will be listed here." />
                ) : (
                  <div className="space-y-2">
                    {selectedConsultations.map((c) => (
                      <div key={c.id} className="rounded-sm border border-surface-border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-ink">{formatDateTime(c.date)}</p>
                          <Badge variant="olive" size="sm">{c.mode}</Badge>
                        </div>
                        <p className="text-[11px] text-ink-muted mt-1">{c.summary}</p>
                        <p className="text-[10px] text-ink-muted mt-1">{c.reference} · Follow-up {c.followUp}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'MEDICAL' && (
              <div>
                {!selected.authorized ? (
                  <div className="rounded-sm border border-amber-200 bg-amber-50/70 p-4 flex items-start gap-3">
                    <Lock className="w-5 h-5 text-state-warning shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-amber-900">Access restricted</p>
                      <p className="text-xs text-amber-800 mt-1">
                        This patient has not authorised access to detailed medical history, allergies or existing conditions. A valid care relationship or renewed consent is required.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-sm border border-surface-border p-3">
                      <SectionHeading title="Allergies" />
                      {selected.allergies.length === 0 ? (
                        <p className="text-xs text-ink-muted">None reported.</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {selected.allergies.map((a) => <Badge key={a} variant="danger" size="sm">{a}</Badge>)}
                        </div>
                      )}
                    </div>
                    <div className="rounded-sm border border-surface-border p-3">
                      <SectionHeading title="Existing conditions" />
                      {selected.conditions.length === 0 ? (
                        <p className="text-xs text-ink-muted">None recorded.</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {selected.conditions.map((c) => <Badge key={c} variant="olive" size="sm">{c}</Badge>)}
                        </div>
                      )}
                    </div>
                    <div className="lg:col-span-2 rounded-sm border border-surface-border p-3">
                      <SectionHeading title="Authorisation scope" />
                      <p className="text-xs text-ink-muted flex items-start gap-2">
                        <Activity className="w-4 h-4 text-teal shrink-0 mt-0.5" />
                        {selected.authorizationNote}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'NOTES' && (
              <div>
                {selectedNotes.length === 0 ? (
                  <EmptyState
                    icon={<MessageSquare className="w-8 h-8" />}
                    title="No consultation notes"
                    description="Add a note to keep a local record of this patient's progress."
                    actionLabel="Add note"
                    onAction={() => setNoteOpen(true)}
                  />
                ) : (
                  <div className="space-y-2">
                    {selectedNotes.map((note) => (
                      <div key={note.id} className="rounded-sm border border-surface-border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-ink">{note.author}</p>
                          <span className="text-[10px] text-ink-muted">{formatDate(note.date)}</span>
                        </div>
                        <p className="text-xs text-ink-muted mt-1 leading-relaxed">{note.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        )}
      </div>

      <Modal
        isOpen={noteOpen}
        onClose={() => setNoteOpen(false)}
        title="Add consultation note"
        description={selected ? `${selected.fullName} · ${selected.reference}` : undefined}
        maxWidth="md"
      >
        <div className="space-y-4">
          <textarea
            value={noteText}
            onChange={(e) => { setNoteText(e.target.value); setNoteError(''); }}
            rows={5}
            className="w-full rounded-sm border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            placeholder="Record observations, advice or follow-up instructions."
          />
          {noteError && <p className="text-xs text-state-error font-medium">{noteError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNoteOpen(false)}>Cancel</Button>
            <Button onClick={saveNote}>Save note</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
