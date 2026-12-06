import React, { useMemo, useState } from 'react';
import { CalendarClock, History, MessageSquarePlus, Phone, Plus, Search, Video } from 'lucide-react';
import { Badge, Button, EmptyState, Input, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type { Consultation, ConsultationType } from '../../../types';
import { formatDate, newId } from '../../../services/nutritionistMockData';
import { toDateInputValue } from '../../../utils';
import { Avatar, DemoNotice, Field, PageHeader, SectionHeading, StatCard } from '../../../components/NutritionistUI';

const TYPES: ConsultationType[] = ['Video', 'In-person', 'Phone', 'Chat'];
const FILTERS = ['All', 'Upcoming', 'Past', 'Follow-ups'] as const;

const typeIcon = (type: ConsultationType) => {
  if (type === 'Video') return <Video className="w-4 h-4" />;
  if (type === 'Phone' || type === 'Chat') return <Phone className="w-4 h-4" />;
  return <CalendarClock className="w-4 h-4" />;
};

const typeTone = (type: ConsultationType) => {
  if (type === 'Video') return 'bg-teal/10 text-teal border-teal/20';
  if (type === 'In-person') return 'bg-forest text-white border-forest';
  if (type === 'Phone') return 'bg-mint-soft text-forest border-mint/40';
  return 'bg-surface-base text-ink-muted border-surface-border';
};

export const Consultations: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const consultations = useNutritionistStore((state) => state.consultations);
  const patients = useNutritionistStore((state) => state.patients);
  const dietPlans = useNutritionistStore((state) => state.dietPlans);
  const addConsultation = useNutritionistStore((state) => state.addConsultation);
  const addConsultationNote = useNutritionistStore((state) => state.addConsultationNote);

  const [scope, setScope] = useState<(typeof FILTERS)[number]>('All');
  const [typeFilter, setTypeFilter] = useState<'All' | ConsultationType>('All');
  const [patientFilter, setPatientFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<Consultation | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteError, setNoteError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    patientId: patients[0]?.id ?? '',
    date: toDateInputValue(),
    type: 'Video' as ConsultationType,
    goals: '',
    summary: '',
    recommendedPlan: '',
    followUpDate: '',
    notes: '',
  });
  const [formError, setFormError] = useState('');

  const today = toDateInputValue();

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return consultations
      .filter((item) => {
        const isUpcoming = item.date >= today || Boolean(item.followUpDate && item.followUpDate >= today);
        if (scope === 'Upcoming' && !isUpcoming) return false;
        if (scope === 'Past' && isUpcoming) return false;
        if (scope === 'Follow-ups' && !item.followUpDate) return false;
        if (typeFilter !== 'All' && item.type !== typeFilter) return false;
        if (patientFilter !== 'All' && item.patientId !== patientFilter) return false;
        if (query && !item.patientName.toLowerCase().includes(query) && !item.summary.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [consultations, scope, typeFilter, patientFilter, search, today]);

  const futureFollowUps = consultations.filter((item) => item.followUpDate && item.followUpDate >= today).length;

  const openDetail = (consultation: Consultation) => {
    setDetail(consultation);
    setNoteDraft('');
    setNoteError('');
  };

  const saveNote = (event: React.FormEvent) => {
    event.preventDefault();
    if (!detail) return;
    if (!noteDraft.trim()) {
      setNoteError('Enter a note before saving.');
      return;
    }
    addConsultationNote(detail.id, noteDraft.trim());
    const updated = { ...detail, notes: [detail.notes, noteDraft.trim()].filter(Boolean).join(' ') };
    setDetail(updated);
    setNoteDraft('');
    pushToast({ variant: 'success', title: 'Consultation note added', message: `Note added to ${detail.id}.` });
  };

  const joinConsultation = (consultation: Consultation) => {
    pushToast({
      variant: 'info',
      title: 'Demo consultation room',
      message: `Video for ${consultation.patientName} is not connected in this frontend demonstration.`,
    });
  };

  const openCreate = () => {
    setForm({
      patientId: patients[0]?.id ?? '',
      date: toDateInputValue(),
      type: 'Video',
      goals: '',
      summary: '',
      recommendedPlan: '',
      followUpDate: '',
      notes: '',
    });
    setFormError('');
    setCreateOpen(true);
  };

  const submitCreate = (event: React.FormEvent) => {
    event.preventDefault();
    const patient = patients.find((item) => item.id === form.patientId);
    if (!patient) {
      setFormError('Select a patient.');
      return;
    }
    if (!form.summary.trim()) {
      setFormError('Add a consultation summary.');
      return;
    }
    addConsultation({
      patientId: patient.id,
      patientName: patient.name,
      date: form.date,
      type: form.type,
      goals: form.goals.split(',').map((goal) => goal.trim()).filter(Boolean),
      summary: form.summary.trim(),
      recommendedPlan: form.recommendedPlan.trim() || 'No plan linked',
      followUpDate: form.followUpDate || undefined,
      notes: form.notes.trim() || undefined,
    });
    setCreateOpen(false);
    pushToast({ variant: 'success', title: 'Consultation recorded', message: `Consultation with ${patient.name} was added to local demo history.` });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Monitoring"
        title="Consultation history"
        description="Review consultation summaries, recommendations and follow-ups, and record new consultation notes."
        icon={<History className="w-5 h-5" />}
        actions={<Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>Record consultation</Button>}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard label="Consultations" value={consultations.length} icon={<History className="w-5 h-5" />} hint="All recorded sessions" />
        <StatCard label="Upcoming follow-ups" value={futureFollowUps} icon={<CalendarClock className="w-5 h-5" />} tone="teal" />
        <StatCard label="Video sessions" value={consultations.filter((item) => item.type === 'Video').length} icon={<Video className="w-5 h-5" />} tone="mint" />
        <StatCard label="Notes available" value={consultations.filter((item) => item.notes).length} icon={<MessageSquarePlus className="w-5 h-5" />} />
      </div>

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by patient or summary…"
              aria-label="Search consultations"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
            />
          </div>
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as typeof typeFilter)} aria-label="Filter by consultation type" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
            <option value="All">All types</option>
            {TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
          <select value={patientFilter} onChange={(event) => setPatientFilter(event.target.value)} aria-label="Filter by patient" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
            <option value="All">All patients</option>
            {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Consultation timeline filter">
          {FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setScope(item)}
              aria-pressed={scope === item}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer ${
                scope === item ? 'bg-forest text-white' : 'bg-surface-base text-ink-muted hover:text-forest'
              }`}
            >
              {item}
            </button>
          ))}
          <span className="ml-auto self-center text-[11px] text-ink-muted">{filtered.length} consultation{filtered.length === 1 ? '' : 's'}</span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<History className="w-8 h-8" />}
          title="No consultations match these filters"
          description="Try a different timeline, type, patient or search term."
          actionLabel="Record consultation"
          onAction={openCreate}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((consultation) => {
            const patient = patients.find((item) => item.id === consultation.patientId);
            const isUpcoming = consultation.date >= today || Boolean(consultation.followUpDate && consultation.followUpDate >= today);
            return (
              <article key={consultation.id} className="earth-card p-4">
                <div className="flex flex-col lg:flex-row lg:items-start gap-4">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <Avatar initials={patient?.initials ?? consultation.patientName.slice(0, 2).toUpperCase()} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-ink">{consultation.patientName}</p>
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border text-[10px] font-medium ${typeTone(consultation.type)}`}>
                          {typeIcon(consultation.type)} {consultation.type}
                        </span>
                        {isUpcoming && <Badge variant="olive">Scheduled</Badge>}
                      </div>
                      <p className="text-[11px] text-ink-muted mt-0.5">
                        {consultation.id} · Session {formatDate(consultation.date)}
                        {consultation.followUpDate ? ` · Follow-up ${formatDate(consultation.followUpDate)}` : ''}
                      </p>
                      <p className="text-xs text-ink mt-2">{consultation.summary}</p>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {consultation.goals.map((goal) => <Badge key={goal} variant="neutral">{goal}</Badge>)}
                        <Badge variant="sand">Plan {consultation.recommendedPlan}</Badge>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 shrink-0">
                    {consultation.type === 'Video' && isUpcoming && (
                      <Button size="sm" variant="secondary" leftIcon={<Video className="w-3.5 h-3.5" />} onClick={() => joinConsultation(consultation)}>Join</Button>
                    )}
                    <Button size="sm" variant="outline" leftIcon={<MessageSquarePlus className="w-3.5 h-3.5" />} onClick={() => openDetail(consultation)}>Details & notes</Button>
                  </div>
                </div>
                {consultation.notes && (
                  <p className="text-[11px] text-ink-muted mt-3 pt-3 border-t border-surface-border">
                    <span className="font-semibold text-ink">Latest note:</span> {consultation.notes}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}

      <DemoNotice compact>
        Consultation rooms and messaging are not connected in this frontend-only build. History and notes are stored in
        local mock state and reset on reload.
      </DemoNotice>

      <Modal isOpen={Boolean(detail)} onClose={() => setDetail(null)} title={`Consultation ${detail?.id ?? ''}`} description="Session summary, linked plan and consultation notes." maxWidth="lg">
        {detail && (
          <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Patient" value={detail.patientName} />
              <Field label="Session type" value={detail.type} />
              <Field label="Consultation date" value={formatDate(detail.date)} />
              <Field label="Follow-up date" value={detail.followUpDate ? formatDate(detail.followUpDate) : 'Not scheduled'} />
              <Field label="Recommended plan" value={detail.recommendedPlan} />
              <Field label="Goals" value={detail.goals.join(', ') || '—'} />
            </div>
            <div>
              <SectionHeading title="Summary" />
              <p className="text-xs text-ink mt-1">{detail.summary}</p>
            </div>
            <div>
              <SectionHeading title="Notes" />
              <p className="text-xs text-ink mt-1">{detail.notes || 'No notes recorded yet.'}</p>
            </div>
            <form onSubmit={saveNote} className="border-t border-surface-border pt-3 space-y-2">
              <label htmlFor="consultation-note" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Add consultation note</label>
              <textarea
                id="consultation-note"
                rows={3}
                value={noteDraft}
                onChange={(event) => setNoteDraft(event.target.value)}
                className="w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
                placeholder="Add follow-up instructions, barriers or recommendations…"
              />
              {noteError && <p className="text-xs text-state-error font-medium">{noteError}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setDetail(null)}>Close</Button>
                {detail.type === 'Video' && (
                  <Button type="button" size="sm" variant="secondary" onClick={() => joinConsultation(detail)}>Join demo room</Button>
                )}
                <Button type="submit" size="sm">Save note</Button>
              </div>
            </form>
          </div>
        )}
      </Modal>

      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Record consultation" description="New history entries are stored in local demo state." maxWidth="lg">
        <form onSubmit={submitCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="consultation-patient" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Patient</label>
              <select id="consultation-patient" value={form.patientId} onChange={(event) => setForm((prev) => ({ ...prev, patientId: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
                {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.name} · {patient.referenceId}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="consultation-type" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Type</label>
              <select id="consultation-type" value={form.type} onChange={(event) => setForm((prev) => ({ ...prev, type: event.target.value as ConsultationType }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
                {TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="consultation-date" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Consultation date</label>
              <input id="consultation-date" type="date" value={form.date} onChange={(event) => setForm((prev) => ({ ...prev, date: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink" />
            </div>
            <div>
              <label htmlFor="consultation-followup" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Follow-up date</label>
              <input id="consultation-followup" type="date" value={form.followUpDate} onChange={(event) => setForm((prev) => ({ ...prev, followUpDate: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="consultation-goals" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Goals (comma separated)</label>
              <input id="consultation-goals" value={form.goals} onChange={(event) => setForm((prev) => ({ ...prev, goals: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink" placeholder="Weight Loss, Balanced Nutrition" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="consultation-plan" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Recommended plan</label>
              <select id="consultation-plan" value={form.recommendedPlan} onChange={(event) => setForm((prev) => ({ ...prev, recommendedPlan: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
                <option value="">No plan linked</option>
                {dietPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.id} · {plan.patientName}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="consultation-summary" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Summary</label>
              <textarea id="consultation-summary" rows={3} value={form.summary} onChange={(event) => setForm((prev) => ({ ...prev, summary: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="consultation-notes" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Notes</label>
              <textarea id="consultation-notes" rows={2} value={form.notes} onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink" />
            </div>
          </div>
          {formError && <p className="text-xs text-state-error font-medium">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm">Save consultation</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
