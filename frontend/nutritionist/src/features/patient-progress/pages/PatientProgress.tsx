import React, { useMemo, useState } from 'react';
import { CheckCircle2, ClipboardList, Plus, TrendingDown, TrendingUp, XCircle } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge, Button, EmptyState, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type { ProgressRecord } from '../../../types';
import { formatDate } from '../../../services/nutritionistMockData';
import {
  AccessBadge,
  Avatar,
  DemoNotice,
  PageHeader,
  ProgressBar,
  ProgressStatusBadge,
  SectionHeading,
  StatCard,
} from '../../../components/NutritionistUI';

const latestRecord = (records: ProgressRecord[]): ProgressRecord | undefined =>
  [...records].sort((a, b) => (a.date < b.date ? 1 : -1))[0];

export const PatientProgress: React.FC = () => {
  const patients = useNutritionistStore((state) => state.patients);
  const progressRecords = useNutritionistStore((state) => state.progressRecords);
  const addProgressNote = useNutritionistStore((state) => state.addProgressNote);
  const pushToast = useToastStore((state) => state.push);

  const [statusFilter, setStatusFilter] = useState('All');
  const [goalFilter, setGoalFilter] = useState('All');
  const [sort, setSort] = useState<'adherence' | 'weight' | 'name'>('adherence');
  const [selectedPatientId, setSelectedPatientId] = useState(patients[0]?.id ?? '');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteError, setNoteError] = useState('');

  const recordsFor = (patientId: string) =>
    progressRecords
      .filter((record) => record.patientId === patientId)
      .sort((a, b) => (a.date < b.date ? -1 : 1));

  const filteredPatients = useMemo(() => {
    const list = patients.filter(
      (patient) =>
        (statusFilter === 'All' || patient.progressStatus === statusFilter) &&
        (goalFilter === 'All' || patient.nutritionGoal === goalFilter)
    );
    return [...list].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      const aLatest = latestRecord(recordsFor(a.id));
      const bLatest = latestRecord(recordsFor(b.id));
      if (sort === 'weight') return (aLatest?.weightKg ?? 0) - (bLatest?.weightKg ?? 0);
      return (bLatest?.adherence ?? 0) - (aLatest?.adherence ?? 0);
    });
  }, [patients, progressRecords, statusFilter, goalFilter, sort]);

  const selectedPatient =
    filteredPatients.find((patient) => patient.id === selectedPatientId) ??
    filteredPatients[0] ??
    patients.find((patient) => patient.id === selectedPatientId) ??
    patients[0];

  const selectedRecords = selectedPatient ? recordsFor(selectedPatient.id) : [];
  const latest = latestRecord(selectedRecords);
  const earliest = selectedRecords[0];

  const canSeeClinical = selectedPatient?.accessLevel === 'Full access';
  const canSeeProgress = selectedPatient?.accessLevel !== 'Consent pending';

  const weightDelta = latest && earliest ? Number((latest.weightKg - earliest.weightKg).toFixed(1)) : 0;

  const allLatest = patients
    .map((patient) => latestRecord(recordsFor(patient.id)))
    .filter((record): record is ProgressRecord => Boolean(record));
  const averageAdherence = allLatest.length
    ? Math.round(allLatest.reduce((sum, record) => sum + record.adherence, 0) / allLatest.length)
    : 0;

  const chartData = selectedRecords.map((record) => ({
    date: formatDate(record.date).slice(0, 6),
    weight: record.weightKg,
    bmi: record.bmi,
    adherence: record.adherence,
    goalCompletion: record.goalCompletion,
    calories: record.calories,
    target: record.targetCalories,
  }));

  const milestones = [
    {
      label: '5% body-weight change from baseline',
      met: Boolean(latest && earliest && Math.abs((latest.weightKg - earliest.weightKg) / earliest.weightKg) >= 0.05),
    },
    {
      label: 'Adherence at or above 85% for the latest week',
      met: Boolean(latest && latest.adherence >= 85),
    },
    {
      label: 'Goal completion at or above 80%',
      met: Boolean(latest && latest.goalCompletion >= 80),
    },
    {
      label: 'Hydration target met in the latest week',
      met: Boolean(latest && latest.waterLitres >= 2.5),
    },
  ];

  const openNote = () => {
    setNoteDraft('');
    setNoteError('');
    setNoteOpen(true);
  };

  const saveNote = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedPatient) return;
    if (!noteDraft.trim()) {
      setNoteError('Enter a progress note before saving.');
      return;
    }
    addProgressNote(selectedPatient.id, noteDraft.trim());
    setNoteOpen(false);
    pushToast({ variant: 'success', title: 'Progress note saved', message: `Note added for ${selectedPatient.name}.` });
  };

  const notes = [...selectedRecords]
    .filter((record) => Boolean(record.note))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Monitoring"
        title="Patient progress"
        description="Track weight, BMI, target adherence and goal completion across assigned patients."
        icon={<TrendingUp className="w-5 h-5" />}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard label="Patients tracked" value={patients.length} icon={<ClipboardList className="w-5 h-5" />} />
        <StatCard label="Average adherence" value={`${averageAdherence}%`} icon={<TrendingUp className="w-5 h-5" />} tone={averageAdherence < 75 ? 'warning' : 'teal'} />
        <StatCard label="Needs attention / at risk" value={patients.filter((patient) => ['Needs Attention', 'At Risk'].includes(patient.progressStatus)).length} icon={<TrendingDown className="w-5 h-5" />} tone="warning" />
        <StatCard label="Excellent progress" value={patients.filter((patient) => patient.progressStatus === 'Excellent').length} icon={<CheckCircle2 className="w-5 h-5" />} tone="mint" />
      </div>

      <div className="earth-card p-4 flex flex-col lg:flex-row gap-2.5">
        <div className="flex-1">
          <label htmlFor="progress-status" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Progress status</label>
          <select id="progress-status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
            {['All', 'Excellent', 'On Track', 'Needs Attention', 'At Risk'].map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </div>
        <div className="flex-1">
          <label htmlFor="progress-goal" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Nutrition goal</label>
          <select id="progress-goal" value={goalFilter} onChange={(event) => setGoalFilter(event.target.value)} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
            {['All', 'Weight Loss', 'Weight Gain', 'Muscle Gain', 'Healthy Eating', 'Balanced Nutrition', 'Condition Support'].map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </div>
        <div className="flex-1">
          <label htmlFor="progress-sort" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Sort by</label>
          <select id="progress-sort" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
            <option value="adherence">Highest adherence</option>
            <option value="weight">Lowest weight</option>
            <option value="name">Patient name</option>
          </select>
        </div>
      </div>

      {filteredPatients.length === 0 || !selectedPatient ? (
        <EmptyState icon={<TrendingUp className="w-8 h-8" />} title="No patients match these filters" description="Adjust the progress status or nutrition goal filters." />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-1 space-y-2.5">
            {filteredPatients.map((patient) => {
              const record = latestRecord(recordsFor(patient.id));
              const isSelected = patient.id === selectedPatient.id;
              return (
                <button
                  key={patient.id}
                  type="button"
                  onClick={() => setSelectedPatientId(patient.id)}
                  aria-pressed={isSelected}
                  className={`w-full earth-card p-4 text-left cursor-pointer transition-colors ${
                    isSelected ? 'border-forest ring-1 ring-forest/20' : 'hover:border-teal/40'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Avatar initials={patient.initials} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink truncate">{patient.name}</p>
                      <p className="text-[11px] text-ink-muted truncate">{patient.nutritionGoal} · {patient.referenceId}</p>
                    </div>
                    <ProgressStatusBadge status={patient.progressStatus} />
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-3 text-center text-[10px]">
                    <div className="rounded-md bg-surface-base py-1.5">
                      <p className="text-ink-muted">Adherence</p>
                      <p className={`font-semibold ${record && record.adherence < 70 ? 'text-amber-700' : 'text-ink'}`}>{record?.adherence ?? '—'}%</p>
                    </div>
                    <div className="rounded-md bg-surface-base py-1.5">
                      <p className="text-ink-muted">Goal</p>
                      <p className="font-semibold text-ink">{record?.goalCompletion ?? '—'}%</p>
                    </div>
                    <div className="rounded-md bg-surface-base py-1.5">
                      <p className="text-ink-muted">Weight</p>
                      <p className="font-semibold text-ink">
                        {patient.accessLevel === 'Full access' && record ? `${record.weightKg} kg` : 'Restricted'}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="xl:col-span-2 space-y-4">
            <div className="earth-card p-5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Avatar initials={selectedPatient.initials} size="lg" />
                  <div>
                    <p className="text-lg font-display font-semibold text-ink">{selectedPatient.name}</p>
                    <p className="text-xs text-ink-muted">{selectedPatient.referenceId} · {selectedPatient.age} yrs · {selectedPatient.dietaryPreference}</p>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      <ProgressStatusBadge status={selectedPatient.progressStatus} />
                      <AccessBadge level={selectedPatient.accessLevel} />
                    </div>
                  </div>
                </div>
                <Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openNote}>Add progress note</Button>
              </div>

              {!canSeeClinical && (
                <div className="mt-3">
                  <DemoNotice compact>
                    {selectedPatient.accessLevel === 'Consent pending'
                      ? 'Consent is pending. Clinical progress values and charts are hidden for this patient.'
                      : 'This patient has limited access. Weight and BMI are hidden because they are not in the authorised field list.'}
                  </DemoNotice>
                </div>
              )}

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
                {[
                  ['Latest weight', canSeeClinical && latest ? `${latest.weightKg} kg` : 'Restricted', <TrendingDown key="w" className="w-4 h-4" />],
                  ['Latest BMI', canSeeClinical && latest ? `${latest.bmi}` : 'Restricted', <ClipboardList key="b" className="w-4 h-4" />],
                  ['Adherence', canSeeProgress && latest ? `${latest.adherence}%` : 'Restricted', <CheckCircle2 key="a" className="w-4 h-4" />],
                  ['Goal completion', canSeeProgress && latest ? `${latest.goalCompletion}%` : 'Restricted', <TrendingUp key="g" className="w-4 h-4" />],
                ].map(([label, value, icon]) => (
                  <div key={String(label)} className="rounded-lg bg-surface-base p-3">
                    <div className="flex items-center gap-1.5 text-ink-muted">{icon}<span className="text-[10px] uppercase tracking-wider">{label}</span></div>
                    <p className="text-lg font-display font-semibold text-ink mt-1">{value}</p>
                  </div>
                ))}
              </div>
              {canSeeClinical && latest && (
                <p className="text-[11px] text-ink-muted mt-2">
                  Change from baseline: {weightDelta > 0 ? '+' : ''}{weightDelta} kg · Calories {latest.calories} / {latest.targetCalories} kcal
                </p>
              )}
            </div>

            {canSeeProgress && chartData.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {canSeeClinical && (
                  <div className="earth-card p-5">
                    <SectionHeading title="Weight trend" subtitle="Recorded weight in kg" />
                    <div className="h-52 mt-3">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" vertical={false} />
                          <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#566157' }} axisLine={false} tickLine={false} />
                          <YAxis domain={['auto', 'auto']} tick={{ fontSize: 10, fill: '#566157' }} axisLine={false} tickLine={false} width={34} />
                          <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#E4E8DF' }} />
                          <Line type="monotone" dataKey="weight" name="Weight" stroke="#174D3A" strokeWidth={2} dot={{ r: 3 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
                <div className={`earth-card p-5 ${canSeeClinical ? '' : 'lg:col-span-2'}`}>
                  <SectionHeading title="Adherence" subtitle="Weekly plan adherence %" />
                  <div className="h-52 mt-3">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#566157' }} axisLine={false} tickLine={false} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#566157' }} axisLine={false} tickLine={false} width={30} />
                        <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#E4E8DF' }} />
                        <Bar dataKey="adherence" name="Adherence" fill="#286B50" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="goalCompletion" name="Goal completion" fill="#75A987" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

            {canSeeProgress && (
              <div className="earth-card p-5">
                <SectionHeading title="Milestones" subtitle="Derived from recorded demo progress" />
                <ul className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {milestones.map((milestone) => (
                    <li key={milestone.label} className="flex items-start gap-2 text-xs">
                      {milestone.met ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-ink-muted shrink-0 mt-0.5" />
                      )}
                      <span className={milestone.met ? 'text-ink' : 'text-ink-muted'}>{milestone.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {canSeeProgress && (
              <div className="earth-card p-5">
                <SectionHeading title="Progress notes" subtitle="Latest recorded notes and measurements" action={<Button size="sm" variant="ghost" onClick={openNote}>Add note</Button>} />
                {notes.length === 0 ? (
                  <p className="text-xs text-ink-muted mt-3">No progress notes recorded yet.</p>
                ) : (
                  <ol className="mt-3 space-y-3">
                    {notes.map((record) => (
                      <li key={record.id} className="flex gap-3">
                        <span className="w-2 h-2 rounded-full bg-teal mt-1.5 shrink-0" aria-hidden="true" />
                        <div>
                          <p className="text-[11px] text-ink-muted">{formatDate(record.date)}</p>
                          <p className="text-xs text-ink">{record.note}</p>
                          <p className="text-[10px] text-ink-muted mt-0.5">
                            Weight {canSeeClinical ? `${record.weightKg} kg` : 'restricted'} · Adherence {record.adherence}%
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            {canSeeProgress && (
              <div className="earth-card overflow-hidden">
                <div className="px-5 pt-5">
                  <SectionHeading title="Measurement history" subtitle="Clinical measurements are read-only" />
                </div>
                <div className="overflow-x-auto mt-3">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-highlight text-ink-muted">
                      <tr>
                        <th scope="col" className="px-4 py-2.5 font-semibold">Date</th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">Weight</th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">BMI</th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">Calories</th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">Adherence</th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">Goal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-border">
                      {[...selectedRecords].reverse().map((record) => (
                        <tr key={record.id} className={record.adherence < 70 ? 'bg-amber-50/60' : 'hover:bg-surface-base/60'}>
                          <td className="px-4 py-2.5 font-medium text-ink">{formatDate(record.date)}</td>
                          <td className="px-4 py-2.5 text-ink">{canSeeClinical ? `${record.weightKg} kg` : 'Restricted'}</td>
                          <td className="px-4 py-2.5 text-ink">{canSeeClinical ? record.bmi : 'Restricted'}</td>
                          <td className="px-4 py-2.5 text-ink">{record.calories} kcal</td>
                          <td className="px-4 py-2.5">
                            <span className={`font-semibold ${record.adherence < 70 ? 'text-amber-700' : 'text-ink'}`}>{record.adherence}%</span>
                          </td>
                          <td className="px-4 py-2.5 text-ink">{record.goalCompletion}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {!canSeeProgress && (
              <EmptyState
                icon={<ClipboardList className="w-8 h-8" />}
                title="Progress data restricted"
                description="Progress details require patient consent. Request access before reviewing clinical measurements."
              />
            )}

            <DemoNotice compact>
              Progress values are demonstration data. Clinical measurements are read-only and must be verified by a
              qualified professional before use.
            </DemoNotice>
          </div>
        </div>
      )}

      <Modal isOpen={noteOpen} onClose={() => setNoteOpen(false)} title={`Add progress note${selectedPatient ? ` · ${selectedPatient.name}` : ''}`} description="Notes are stored in local demo state and appear in the progress timeline." maxWidth="md">
        <form onSubmit={saveNote} className="space-y-3">
          <div>
            <label htmlFor="progress-note" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Note</label>
            <textarea
              id="progress-note"
              rows={4}
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
              placeholder="Summarise the latest progress, barriers and next steps…"
            />
          </div>
          {noteError && <p className="text-xs text-state-error font-medium">{noteError}</p>}
          {latest && canSeeProgress && (
            <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
              <div className="rounded-md bg-surface-base py-1.5"><p className="text-ink-muted">Adherence</p><p className="font-semibold text-ink">{latest.adherence}%</p></div>
              <div className="rounded-md bg-surface-base py-1.5"><p className="text-ink-muted">Goal</p><p className="font-semibold text-ink">{latest.goalCompletion}%</p></div>
              <div className="rounded-md bg-surface-base py-1.5"><p className="text-ink-muted">Water</p><p className="font-semibold text-ink">{latest.waterLitres} L</p></div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setNoteOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm">Save note</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
