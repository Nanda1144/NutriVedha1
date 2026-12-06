import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, MapPin, Pencil, Plus, User } from 'lucide-react';
import { Button } from '@shared';
import {
  getCurrentPartner,
  scopeMembers,
  scopeSessions,
  useFitnessStore,
} from '../../../store/useFitnessStore';
import type { FitnessSession } from '../../../types';
import { SESSION_TYPES, dateWithOffset, formatDate } from '../../../services/fitnessMockData';
import { PageHeader, SessionStatusBadge } from '../../../components/FitnessUI';
import { SessionFormModal } from '../../../components/SessionFormModal';

const WEEK_HEADERS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const startOfWeek = (date: Date) => {
  const copy = new Date(date);
  const day = (copy.getDay() + 6) % 7;
  copy.setDate(copy.getDate() - day);
  copy.setHours(0, 0, 0, 0);
  return copy;
};

const addDays = (date: Date, days: number) => {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
};

const toKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const MIN_DATE = dateWithOffset(-7);
const MAX_DATE = dateWithOffset(21);

export const TrainingCalendar: React.FC = () => {
  const state = useFitnessStore();
  const member = scopeMembers(state);
  const isOwner = state.currentRole === 'GYM_OWNER';
  const sessions = scopeSessions(state);
  const profile = getCurrentPartner(state);

  const [weekOffset, setWeekOffset] = useState(0);
  const [typeFilter, setTypeFilter] = useState('all');
  const [trainerFilter, setTrainerFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FitnessSession | null>(null);

  const weekStart = useMemo(() => addDays(startOfWeek(new Date()), weekOffset * 7), [weekOffset]);

  const days = useMemo(
    () => WEEK_HEADERS.map((label, index) => ({ label, date: addDays(weekStart, index) })),
    [weekStart]
  );

  const filtered = useMemo(
    () =>
      sessions.filter((session) => {
        const matchesType = typeFilter === 'all' || session.type === typeFilter;
        const matchesTrainer = trainerFilter === 'all' || session.trainerId === trainerFilter;
        const matchesStatus = statusFilter === 'all' || session.status === statusFilter;
        return matchesType && matchesTrainer && matchesStatus;
      }),
    [sessions, typeFilter, trainerFilter, statusFilter]
  );

  const sessionsFor = (date: Date) => {
    const key = toKey(date);
    return filtered
      .filter((session) => session.date === key)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  };

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (session: FitnessSession) => {
    setEditing(session);
    setModalOpen(true);
  };

  const rangeLabel = `${formatDate(toKey(days[0].date))} - ${formatDate(toKey(days[6].date))}`;
  const canGoPrev = toKey(addDays(weekStart, -1)) >= MIN_DATE;
  const canGoNext = toKey(addDays(weekStart, 7)) <= MAX_DATE;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Scheduling"
        title="Training calendar"
        description="Plan the week ahead and track scheduled, completed and cancelled training sessions."
        icon={<CalendarDays className="w-5 h-5" />}
        actions={<Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>Schedule session</Button>}
      />

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWeekOffset((value) => value - 1)}
              disabled={!canGoPrev}
              className="p-2 rounded-md border border-surface-border bg-white text-ink-muted hover:text-forest cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label="Previous week"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset(0)}
              className="px-3 py-2 rounded-md border border-surface-border bg-white text-xs font-medium text-ink-muted hover:text-forest cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset((value) => value + 1)}
              disabled={!canGoNext}
              className="p-2 rounded-md border border-surface-border bg-white text-ink-muted hover:text-forest cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label="Next week"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs font-semibold text-ink">{rangeLabel}</p>
          <div className="flex flex-col sm:flex-row gap-2 lg:ml-auto">
            <select
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
              aria-label="Filter by session type"
              className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
            >
              <option value="all">All session types</option>
              {SESSION_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            {isOwner && (
              <select
                value={trainerFilter}
                onChange={(event) => setTrainerFilter(event.target.value)}
                aria-label="Filter by trainer"
                className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
              >
                <option value="all">All trainers</option>
                {state.trainers.map((trainer) => <option key={trainer.id} value={trainer.id}>{trainer.name}</option>)}
              </select>
            )}
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter by status"
              className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
            >
              <option value="all">All statuses</option>
              <option value="Scheduled">Scheduled</option>
              <option value="Completed">Completed</option>
              <option value="Cancelled">Cancelled</option>
              <option value="No Show">No Show</option>
            </select>
          </div>
        </div>
        <p className="text-[11px] text-ink-muted">
          {filtered.length} session{filtered.length === 1 ? '' : 's'} in view. Calendar navigates between {MIN_DATE} and {MAX_DATE}.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-7 gap-3">
        {days.map((day, index) => {
          const daySessions = sessionsFor(day.date);
          const isToday = toKey(day.date) === dateWithOffset(0);
          return (
            <section key={index} className={`earth-card p-3 flex flex-col gap-2 min-h-[200px] ${isToday ? 'ring-2 ring-teal/40' : ''}`}>
              <header className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-ink-muted">{day.label}</p>
                  <p className={`text-lg font-display font-semibold ${isToday ? 'text-teal' : 'text-ink'}`}>
                    {day.date.getDate()}
                  </p>
                </div>
                <span className="text-[10px] text-ink-muted">{daySessions.length}</span>
              </header>
              <div className="space-y-2 flex-1">
                {daySessions.length === 0 ? (
                  <p className="text-[10px] text-ink-muted/80 border border-dashed border-surface-border rounded-md px-2 py-3 text-center">No sessions</p>
                ) : (
                  daySessions.map((session) => (
                    <button
                      key={session.id}
                      type="button"
                      onClick={() => openEdit(session)}
                      className="w-full text-left rounded-md border border-surface-border bg-surface-base/60 p-2 hover:border-teal/50 hover:bg-surface-highlight cursor-pointer"
                    >
                      <p className="text-[11px] font-semibold text-ink truncate">{session.title}</p>
                      <p className="text-[10px] text-ink-muted flex items-center gap-1 mt-0.5">
                        <Clock className="w-3 h-3 text-teal" /> {session.startTime}
                      </p>
                      <p className="text-[10px] text-ink-muted truncate">{session.memberName ?? session.type}</p>
                      <div className="mt-1.5">
                        <SessionStatusBadge status={session.status} />
                      </div>
                    </button>
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>

      <div className="earth-card p-4">
        <div className="flex items-center gap-2 mb-3">
          <CalendarDays className="w-4 h-4 text-teal" />
          <h3 className="text-sm font-display font-semibold text-ink">Upcoming sessions this week</h3>
        </div>
        <div className="space-y-2">
          {filtered
            .filter((session) => session.date >= toKey(days[0].date) && session.date <= toKey(days[6].date) && session.status === 'Scheduled')
            .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))
            .slice(0, 5)
            .map((session) => (
              <button
                key={session.id}
                type="button"
                onClick={() => openEdit(session)}
                className="w-full flex items-center gap-3 rounded-md border border-surface-border bg-white px-3 py-2 text-left hover:border-teal/50 cursor-pointer"
              >
                <div className="w-9 h-9 rounded-md bg-surface-highlight text-teal flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-ink truncate">{session.title}</p>
                  <p className="text-[10px] text-ink-muted truncate">
                    {formatDate(session.date)} at {session.startTime} - {session.durationMinutes} min
                  </p>
                </div>
                <div className="hidden sm:flex items-center gap-3 text-[10px] text-ink-muted">
                  <span className="inline-flex items-center gap-1"><User className="w-3 h-3" /> {session.memberName ?? 'Group'}</span>
                  <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" /> {session.location}</span>
                </div>
                <Pencil className="w-3.5 h-3.5 text-ink-muted" />
              </button>
            ))}
          {filtered.filter((session) => session.date >= toKey(days[0].date) && session.date <= toKey(days[6].date) && session.status === 'Scheduled').length === 0 && (
            <p className="text-[11px] text-ink-muted">No scheduled sessions in this week. Use the schedule button to add one.</p>
          )}
        </div>
      </div>

      <SessionFormModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        session={editing}
        members={member}
        trainers={state.trainers}
        defaultTrainerId={isOwner ? state.trainers[0]?.id : profile.linkedTrainerId}
        lockTrainer={!isOwner}
      />
    </div>
  );
};
