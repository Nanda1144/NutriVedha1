import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ClipboardList, FilePlus2, Filter, MessageSquarePlus, Search, UserRound, Users } from 'lucide-react';
import { Button, EmptyState, Input, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type { Patient } from '../../../types';
import { formatDate } from '../../../services/nutritionistMockData';
import {
  AccessBadge,
  Avatar,
  DemoNotice,
  PageHeader,
  PlanStatusBadge,
  ProgressStatusBadge,
} from '../../../components/NutritionistUI';

const PAGE_SIZE = 6;

const PROGRESS_ORDER: Record<Patient['progressStatus'], number> = {
  Excellent: 0,
  'On Track': 1,
  'Needs Attention': 2,
  'At Risk': 3,
};

export const AssignedPatients: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const pushToast = useToastStore((state) => state.push);
  const patients = useNutritionistStore((state) => state.patients);
  const addProgressNote = useNutritionistStore((state) => state.addProgressNote);

  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [preference, setPreference] = useState('all');
  const [goal, setGoal] = useState('all');
  const [progress, setProgress] = useState('all');
  const [access, setAccess] = useState('all');
  const [sort, setSort] = useState<'name' | 'assigned' | 'progress'>('assigned');
  const [page, setPage] = useState(1);
  const [notePatient, setNotePatient] = useState<Patient | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteError, setNoteError] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    setSearch(searchParams.get('search') ?? '');
  }, [searchParams]);

  useEffect(() => {
    setPage(1);
  }, [search, preference, goal, progress, access, sort]);

  const preferences = useMemo(
    () => Array.from(new Set(patients.map((patient) => patient.dietaryPreference))).sort(),
    [patients]
  );
  const goals = useMemo(
    () => Array.from(new Set(patients.map((patient) => patient.nutritionGoal))).sort(),
    [patients]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = patients.filter((patient) => {
      const matchesSearch =
        !query ||
        patient.name.toLowerCase().includes(query) ||
        patient.referenceId.toLowerCase().includes(query) ||
        patient.nutritionGoal.toLowerCase().includes(query) ||
        patient.dietaryPreference.toLowerCase().includes(query);
      return (
        matchesSearch &&
        (preference === 'all' || patient.dietaryPreference === preference) &&
        (goal === 'all' || patient.nutritionGoal === goal) &&
        (progress === 'all' || patient.progressStatus === progress) &&
        (access === 'all' || patient.accessLevel === access)
      );
    });

    return rows.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'progress') return PROGRESS_ORDER[a.progressStatus] - PROGRESS_ORDER[b.progressStatus];
      return a.assignedDate < b.assignedDate ? 1 : -1;
    });
  }, [patients, search, preference, goal, progress, access, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const clearFilters = () => {
    setSearch('');
    setPreference('all');
    setGoal('all');
    setProgress('all');
    setAccess('all');
    setSort('assigned');
  };

  const openNote = (patient: Patient) => {
    setNotePatient(patient);
    setNoteText('');
    setNoteError('');
  };

  const saveNote = (event: React.FormEvent) => {
    event.preventDefault();
    if (!noteText.trim()) {
      setNoteError('Add a short consultation note.');
      return;
    }
    if (!notePatient) return;
    setSavingNote(true);
    window.setTimeout(() => {
      addProgressNote(notePatient.id, noteText.trim());
      setSavingNote(false);
      pushToast({
        variant: 'success',
        title: 'Note added',
        message: `Nutrition consultation note saved for ${notePatient.name}.`,
      });
      setNotePatient(null);
    }, 500);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Patient care"
        title="Assigned patients"
        description="Only patients assigned to your nutrition practice appear here, limited by their consent settings."
        icon={<Users className="w-5 h-5" />}
        actions={<Button size="sm" variant="outline" onClick={() => navigate('/dietary-profiles')}>Review dietary profiles</Button>}
      />

      <DemoNotice compact>
        Patient access is controlled by consent. Limited or pending consent hides clinical details in the dietary
        profile and progress views.
      </DemoNotice>

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by name, reference ID or goal…"
              aria-label="Search assigned patients"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          <select
            value={preference}
            onChange={(event) => setPreference(event.target.value)}
            aria-label="Filter by dietary preference"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All dietary preferences</option>
            {preferences.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
          <select
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            aria-label="Filter by nutrition goal"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All nutrition goals</option>
            {goals.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col lg:flex-row gap-2.5">
          <select
            value={progress}
            onChange={(event) => setProgress(event.target.value)}
            aria-label="Filter by progress status"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All progress statuses</option>
            <option value="Excellent">Excellent</option>
            <option value="On Track">On Track</option>
            <option value="Needs Attention">Needs Attention</option>
            <option value="At Risk">At Risk</option>
          </select>
          <select
            value={access}
            onChange={(event) => setAccess(event.target.value)}
            aria-label="Filter by access level"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All access levels</option>
            <option value="Full access">Full access</option>
            <option value="Limited access">Limited access</option>
            <option value="Consent pending">Consent pending</option>
          </select>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as typeof sort)}
            aria-label="Sort patients"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="assigned">Newest assignment</option>
            <option value="name">Name A–Z</option>
            <option value="progress">Priority (needs attention first)</option>
          </select>
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1.5 rounded-md border border-surface-border bg-white px-3 py-2 text-xs font-medium text-ink-muted hover:text-forest cursor-pointer"
          >
            <Filter className="w-3.5 h-3.5" /> Clear filters
          </button>
          <p className="lg:ml-auto self-center text-[11px] text-ink-muted">
            {filtered.length} patient{filtered.length === 1 ? '' : 's'} found
          </p>
        </div>
      </div>

      {paginated.length === 0 ? (
        <EmptyState
          icon={<UserRound className="w-8 h-8" />}
          title="No patients match these filters"
          description="Try clearing filters or searching by a different name or reference ID."
          actionLabel="Clear filters"
          onAction={clearFilters}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {paginated.map((patient) => (
            <article key={patient.id} className="earth-card p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <Avatar initials={patient.initials} />
                <div className="min-w-0 flex-1">
                  <Link to={`/patients/${patient.id}`} className="text-sm font-semibold text-ink hover:text-forest">
                    {patient.name}
                  </Link>
                  <p className="text-[11px] text-ink-muted">{patient.referenceId} · {patient.age} yrs · {patient.gender}</p>
                </div>
                <AccessBadge level={patient.accessLevel} />
              </div>

              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-full bg-surface-base px-2 py-0.5 text-[10px] font-medium text-ink-muted">{patient.dietaryPreference}</span>
                <span className="rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">{patient.nutritionGoal}</span>
                <ProgressStatusBadge status={patient.progressStatus} />
              </div>

              <div className="text-[11px] text-ink-muted space-y-1">
                <p><span className="font-medium text-ink">Restrictions:</span> {patient.restrictions.length ? patient.restrictions.join(', ') : 'None recorded'}</p>
                <p><span className="font-medium text-ink">Assigned:</span> {formatDate(patient.assignedDate)}</p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-surface-border">
                <PlanStatusBadge status={patient.planStatus === 'No plan' ? 'Draft' : patient.planStatus} />
                <Link to={`/patients/${patient.id}`} className="text-[11px] font-medium text-teal hover:text-forest inline-flex items-center gap-1">
                  View profile <ArrowRight className="w-3 h-3" />
                </Link>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button size="sm" variant="outline" leftIcon={<ClipboardList className="w-3.5 h-3.5" />} onClick={() => navigate(`/dietary-profiles?patient=${patient.id}`)}>
                  Dietary profile
                </Button>
                <Button size="sm" variant="outline" leftIcon={<FilePlus2 className="w-3.5 h-3.5" />} onClick={() => navigate(`/diet-plans?patient=${patient.id}&new=1`)}>
                  Create plan
                </Button>
                <Button size="sm" variant="ghost" className="col-span-2" leftIcon={<MessageSquarePlus className="w-3.5 h-3.5" />} onClick={() => openNote(patient)}>
                  Add consultation note
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      {filtered.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
          <p className="text-[11px] text-ink-muted">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
          </p>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={safePage === 1}>
              Previous
            </Button>
            {Array.from({ length: totalPages }).map((_, index) => (
              <button
                key={index}
                type="button"
                onClick={() => setPage(index + 1)}
                aria-current={safePage === index + 1 ? 'page' : undefined}
                className={`w-8 h-8 rounded-md text-xs font-medium cursor-pointer ${
                  safePage === index + 1 ? 'bg-forest text-white' : 'bg-white border border-surface-border text-ink-muted hover:text-forest'
                }`}
              >
                {index + 1}
              </button>
            ))}
            <Button size="sm" variant="outline" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={safePage === totalPages}>
              Next
            </Button>
          </div>
        </div>
      )}

      <Modal
        isOpen={Boolean(notePatient)}
        onClose={() => setNotePatient(null)}
        title={`Consultation note · ${notePatient?.name ?? ''}`}
        description="Notes are saved to local mock progress records."
        maxWidth="md"
      >
        <form onSubmit={saveNote} className="space-y-4">
          <div>
            <label htmlFor="patient-note" className="block text-xs font-semibold text-ink uppercase tracking-wider">
              Nutrition consultation note
            </label>
            <textarea
              id="patient-note"
              rows={4}
              value={noteText}
              onChange={(event) => {
                setNoteText(event.target.value);
                setNoteError('');
              }}
              className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                noteError ? 'border-state-error' : 'border-surface-border focus:border-teal'
              }`}
              placeholder="Summarise the discussion, dietary changes and follow-up actions."
            />
            {noteError && <p className="text-xs text-state-error font-medium mt-1">{noteError}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setNotePatient(null)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={savingNote}>Save note</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
