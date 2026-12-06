import React, { useMemo, useState } from 'react';
import { Activity, CalendarDays, Clock, Filter, List, MapPin, Pencil, Plus, Search, Users } from 'lucide-react';
import { Button, EmptyState, Input, Modal, Select, useToastStore } from '@shared';
import { useFitnessStore } from '../../../store/useFitnessStore';
import type { FitnessLevel, ScheduleStatus, YogaClass, YogaStyle } from '../../../types';
import { FITNESS_LEVELS, WEEK_DAYS, YOGA_STYLES } from '../../../services/fitnessMockData';
import {
  PageHeader,
  ProgressBar,
  ScheduleStatusBadge,
} from '../../../components/FitnessUI';

interface YogaForm {
  name: string;
  instructor: string;
  style: YogaStyle;
  day: string;
  startTime: string;
  durationMinutes: string;
  level: FitnessLevel;
  capacity: string;
  enrolled: string;
  location: string;
  description: string;
  status: ScheduleStatus;
}

const emptyForm = (instructor: string): YogaForm => ({
  name: '',
  instructor,
  style: 'Hatha',
  day: 'Monday',
  startTime: '07:00',
  durationMinutes: '45',
  level: 'Beginner',
  capacity: '20',
  enrolled: '0',
  location: 'Yoga Studio',
  description: '',
  status: 'Scheduled',
});

const statusOptions = [
  { value: 'Scheduled', label: 'Scheduled' },
  { value: 'Ongoing', label: 'Ongoing' },
  { value: 'Completed', label: 'Completed' },
  { value: 'Cancelled', label: 'Cancelled' },
];

export const YogaSchedules: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const classes = state.yogaClasses;
  const addYogaClass = state.addYogaClass;
  const updateYogaClass = state.updateYogaClass;
  const setYogaClassStatus = state.setYogaClassStatus;

  const [search, setSearch] = useState('');
  const [day, setDay] = useState('all');
  const [style, setStyle] = useState('all');
  const [level, setLevel] = useState('all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState<'day' | 'name' | 'enrolled'>('day');
  const [view, setView] = useState<'cards' | 'week'>('cards');

  const defaultInstructor =
    state.currentRole === 'FITNESS_TRAINER'
      ? state.profiles.FITNESS_TRAINER.fullName
      : state.trainers[0]?.name ?? '';

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<YogaClass | null>(null);
  const [form, setForm] = useState<YogaForm>(emptyForm(defaultInstructor));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = classes.filter((item) => {
      const matchesSearch =
        !query ||
        item.name.toLowerCase().includes(query) ||
        item.instructor.toLowerCase().includes(query) ||
        item.location.toLowerCase().includes(query);
      return (
        matchesSearch &&
        (day === 'all' || item.day === day) &&
        (style === 'all' || item.style === style) &&
        (level === 'all' || item.level === level) &&
        (status === 'all' || item.status === status)
      );
    });
    return rows.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'enrolled') return b.enrolled - a.enrolled;
      return WEEK_DAYS.indexOf(a.day as typeof WEEK_DAYS[number]) - WEEK_DAYS.indexOf(b.day as typeof WEEK_DAYS[number]);
    });
  }, [classes, search, day, style, level, status, sort]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm(defaultInstructor));
    setErrors({});
    setOpen(true);
  };

  const openEdit = (item: YogaClass) => {
    setEditing(item);
    setForm({
      name: item.name,
      instructor: item.instructor,
      style: item.style,
      day: item.day,
      startTime: item.startTime,
      durationMinutes: String(item.durationMinutes),
      level: item.level,
      capacity: String(item.capacity),
      enrolled: String(item.enrolled),
      location: item.location,
      description: item.description,
      status: item.status,
    });
    setErrors({});
    setOpen(true);
  };

  const setField = (key: keyof YogaForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value } as YogaForm));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Class name is required.';
    if (!form.instructor.trim()) next.instructor = 'Instructor is required.';
    if (!form.startTime) next.startTime = 'Start time is required.';
    if (!form.durationMinutes || Number(form.durationMinutes) < 10) next.durationMinutes = 'Enter valid duration.';
    if (!form.capacity || Number(form.capacity) < 1) next.capacity = 'Capacity must be at least 1.';
    if (Number(form.enrolled) > Number(form.capacity)) next.enrolled = 'Enrolled cannot exceed capacity.';
    if (form.description.trim().length < 15) next.description = 'Add a short class description.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Check the class form', message: 'Some required details are missing.' });
      return;
    }
    setSaving(true);
    window.setTimeout(() => {
      const payload = {
        name: form.name.trim(),
        instructor: form.instructor.trim(),
        style: form.style,
        day: form.day,
        startTime: form.startTime,
        durationMinutes: Number(form.durationMinutes),
        level: form.level,
        capacity: Number(form.capacity),
        enrolled: Number(form.enrolled),
        location: form.location.trim(),
        description: form.description.trim(),
        status: form.status,
      };
      if (editing) {
        updateYogaClass(editing.id, payload);
        pushToast({ variant: 'success', title: 'Class updated', message: `${payload.name} was updated.` });
      } else {
        addYogaClass(payload);
        pushToast({ variant: 'success', title: 'Class scheduled', message: `${payload.name} was added to the schedule.` });
      }
      setSaving(false);
      setOpen(false);
    }, 450);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Programming"
        title="Yoga & fitness schedules"
        description="Manage the recurring yoga and group class timetable across the studio."
        icon={<Activity className="w-5 h-5" />}
        actions={
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border border-surface-border bg-white p-0.5" role="group" aria-label="Schedule view">
              <button
                type="button"
                onClick={() => setView('cards')}
                aria-pressed={view === 'cards'}
                className={`inline-flex items-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium cursor-pointer ${view === 'cards' ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'}`}
              >
                <List className="w-3.5 h-3.5" /> List
              </button>
              <button
                type="button"
                onClick={() => setView('week')}
                aria-pressed={view === 'week'}
                className={`inline-flex items-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium cursor-pointer ${view === 'week' ? 'bg-forest text-white' : 'text-ink-muted hover:text-forest'}`}
              >
                <CalendarDays className="w-3.5 h-3.5" /> Week
              </button>
            </div>
            <Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>Add class</Button>
          </div>
        }
      />

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by class, instructor or location..."
              aria-label="Search classes"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          <select value={day} onChange={(event) => setDay(event.target.value)} aria-label="Filter by day" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="all">All days</option>
            {WEEK_DAYS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={style} onChange={(event) => setStyle(event.target.value)} aria-label="Filter by style" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="all">All styles</option>
            {YOGA_STYLES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={level} onChange={(event) => setLevel(event.target.value)} aria-label="Filter by level" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="all">All levels</option>
            {FITNESS_LEVELS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="all">All statuses</option>
            {statusOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
          <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} aria-label="Sort classes" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="day">Day of week</option>
            <option value="name">Name A-Z</option>
            <option value="enrolled">Most enrolled</option>
          </select>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setDay('all');
              setStyle('all');
              setLevel('all');
              setStatus('all');
              setSort('day');
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-surface-border bg-white px-3 py-2 text-xs font-medium text-ink-muted hover:text-forest cursor-pointer"
          >
            <Filter className="w-3.5 h-3.5" /> Clear
          </button>
        </div>
        <p className="text-[11px] text-ink-muted">{filtered.length} class{filtered.length === 1 ? '' : 'es'} found</p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Activity className="w-8 h-8" />}
          title="No classes match these filters"
          description="Adjust the filters or add a new yoga or group class."
          actionLabel="Add class"
          onAction={openCreate}
        />
      ) : view === 'week' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
          {WEEK_DAYS.map((weekDay) => {
            const dayClasses = filtered
              .filter((item) => item.day === weekDay)
              .sort((a, b) => a.startTime.localeCompare(b.startTime));
            return (
              <div key={weekDay} className="earth-card p-2.5 min-h-[140px]">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-teal mb-2">
                  {weekDay.slice(0, 3)}
                </p>
                <div className="space-y-1.5">
                  {dayClasses.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openEdit(item)}
                      className="w-full text-left rounded-md border border-surface-border bg-surface-base/50 px-2 py-1.5 hover:border-mint cursor-pointer"
                    >
                      <p className="text-[11px] font-semibold text-ink leading-tight">{item.name}</p>
                      <p className="text-[10px] text-ink-muted">{item.startTime} - {item.durationMinutes}m</p>
                      <p className="text-[10px] text-ink-muted truncate">{item.instructor}</p>
                    </button>
                  ))}
                  {dayClasses.length === 0 && <p className="text-[10px] text-ink-muted">No classes</p>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((item) => (
            <article key={item.id} className="earth-card p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink truncate">{item.name}</p>
                  <p className="text-[11px] text-ink-muted">{item.style} - {item.instructor}</p>
                </div>
                <ScheduleStatusBadge status={item.status} />
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-full bg-mint-soft px-2 py-0.5 text-[10px] font-medium text-forest">{item.day}</span>
                <span className="rounded-full bg-surface-base px-2 py-0.5 text-[10px] font-medium text-ink-muted">{item.level}</span>
              </div>
              <div className="text-[11px] text-ink-muted space-y-1">
                <p className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5 text-teal" /> {item.startTime} - {item.durationMinutes} min</p>
                <p className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-teal" /> {item.location}</p>
                <p className="flex items-center gap-1.5"><Users className="w-3.5 h-3.5 text-teal" /> {item.enrolled}/{item.capacity} enrolled</p>
              </div>
              <ProgressBar value={item.enrolled} max={item.capacity} tone={item.enrolled >= item.capacity ? 'warning' : 'forest'} label="Capacity" />
              <p className="text-[11px] text-ink-muted line-clamp-2">{item.description}</p>
              <div className="flex items-center gap-2 pt-2 border-t border-surface-border">
                <Button size="sm" variant="outline" leftIcon={<Pencil className="w-3.5 h-3.5" />} onClick={() => openEdit(item)}>Edit</Button>
                <select
                  value={item.status}
                  onChange={(event) => {
                    setYogaClassStatus(item.id, event.target.value as ScheduleStatus);
                    pushToast({ variant: 'info', title: 'Class status updated', message: `${item.name} is now ${event.target.value}.` });
                  }}
                  aria-label={`Change status for ${item.name}`}
                  className="ml-auto rounded-md border border-surface-border bg-white px-2 py-1.5 text-[11px] text-ink focus:border-teal focus:outline-none"
                >
                  {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal isOpen={open} onClose={() => setOpen(false)} title={editing ? 'Edit class' : 'Add class'} description="Class schedules are stored in local demonstration state." maxWidth="xl">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Class name" value={form.name} onChange={(event) => setField('name', event.target.value)} error={errors.name} />
            <Input label="Instructor" value={form.instructor} onChange={(event) => setField('instructor', event.target.value)} error={errors.instructor} />
            <Select label="Style" value={form.style} onChange={(event) => setField('style', event.target.value)} options={YOGA_STYLES.map((item) => ({ value: item, label: item }))} />
            <Select label="Day" value={form.day} onChange={(event) => setField('day', event.target.value)} options={WEEK_DAYS.map((item) => ({ value: item, label: item }))} />
            <Input label="Start time" type="time" value={form.startTime} onChange={(event) => setField('startTime', event.target.value)} error={errors.startTime} />
            <Input label="Duration (minutes)" type="number" min={10} value={form.durationMinutes} onChange={(event) => setField('durationMinutes', event.target.value)} error={errors.durationMinutes} />
            <Select label="Level" value={form.level} onChange={(event) => setField('level', event.target.value)} options={FITNESS_LEVELS.map((item) => ({ value: item, label: item }))} />
            <Input label="Capacity" type="number" min={1} value={form.capacity} onChange={(event) => setField('capacity', event.target.value)} error={errors.capacity} />
            <Input label="Enrolled" type="number" min={0} value={form.enrolled} onChange={(event) => setField('enrolled', event.target.value)} error={errors.enrolled} />
            <Input label="Location" value={form.location} onChange={(event) => setField('location', event.target.value)} />
            <Select label="Status" value={form.status} onChange={(event) => setField('status', event.target.value)} options={statusOptions} />
          </div>
          <div>
            <label htmlFor="class-description" className="block text-xs font-semibold text-ink uppercase tracking-wider">Description</label>
            <textarea
              id="class-description"
              rows={3}
              value={form.description}
              onChange={(event) => setField('description', event.target.value)}
              className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                errors.description ? 'border-state-error' : 'border-surface-border focus:border-teal'
              }`}
            />
            {errors.description && <p className="text-xs text-state-error font-medium mt-1">{errors.description}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>{editing ? 'Save class' : 'Add class'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
