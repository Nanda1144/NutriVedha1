import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CheckCircle2, Clock, Plus, Search, UserX } from 'lucide-react';
import { Button, EmptyState, Input, Modal, Select, useToastStore } from '@shared';
import {
  getCurrentPartner,
  scopeAttendance,
  scopeMembers,
  useFitnessStore,
} from '../../../store/useFitnessStore';
import type { AttendanceRecord, AttendanceStatus, SessionType } from '../../../types';
import { SESSION_TYPES, dateWithOffset, formatDate } from '../../../services/fitnessMockData';
import {
  AttendanceStatusBadge,
  Avatar,
  PageHeader,
  StatCard,
} from '../../../components/FitnessUI';

const PAGE_SIZE = 8;

const statusOptions: { value: AttendanceStatus; label: string }[] = [
  { value: 'Present', label: 'Present' },
  { value: 'Late', label: 'Late' },
  { value: 'Absent', label: 'Absent' },
  { value: 'Excused', label: 'Excused' },
];

interface AttendanceForm {
  memberId: string;
  date: string;
  checkIn: string;
  sessionType: SessionType;
  status: AttendanceStatus;
}

export const Attendance: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const members = scopeMembers(state);
  const records = scopeAttendance(state);
  const addAttendance = state.addAttendance;
  const updateAttendanceStatus = state.updateAttendanceStatus;
  const profile = getCurrentPartner(state);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [type, setType] = useState('all');
  const [date, setDate] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState<AttendanceForm>({
    memberId: members[0]?.id ?? '',
    date: dateWithOffset(0),
    checkIn: '07:00',
    sessionType: 'Workout',
    status: 'Present',
  });

  useEffect(() => {
    setPage(1);
  }, [search, status, type, date, memberFilter]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rows = records.filter((record) => {
      const matchesSearch = !query || record.memberName.toLowerCase().includes(query);
      return (
        matchesSearch &&
        (status === 'all' || record.status === status) &&
        (type === 'all' || record.sessionType === type) &&
        (!date || record.date === date) &&
        (memberFilter === 'all' || record.memberId === memberFilter)
      );
    });
    return rows.sort((a, b) => `${b.date}${b.checkIn}`.localeCompare(`${a.date}${a.checkIn}`));
  }, [records, search, status, type, date, memberFilter]);

  const today = dateWithOffset(0);
  const todayRecords = records.filter((record) => record.date === today);
  const presentToday = todayRecords.filter((record) => record.status === 'Present' || record.status === 'Late').length;
  const absentToday = todayRecords.filter((record) => record.status === 'Absent').length;
  const lateToday = todayRecords.filter((record) => record.status === 'Late').length;
  const rate = todayRecords.length ? Math.round((presentToday / todayRecords.length) * 100) : 0;

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const resetForm = () => {
    setForm({
      memberId: members[0]?.id ?? '',
      date: dateWithOffset(0),
      checkIn: '07:00',
      sessionType: 'Workout',
      status: 'Present',
    });
    setErrors({});
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const selected = members.find((item) => item.id === form.memberId);
    if (!selected) next.memberId = 'Select a member.';
    if (!form.date) next.date = 'Select a date.';
    if (!form.checkIn) next.checkIn = 'Select a check-in time.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Attendance not saved', message: 'Please complete the required fields.' });
      return;
    }
    if (!selected) return;
    setSaving(true);
    window.setTimeout(() => {
      addAttendance({
        memberId: selected.id,
        memberName: selected.name,
        date: form.date,
        checkIn: form.checkIn,
        sessionType: form.sessionType,
        status: form.status,
      });
      setSaving(false);
      setOpen(false);
      resetForm();
      pushToast({ variant: 'success', title: 'Attendance recorded', message: `${selected.name} marked ${form.status.toLowerCase()}.` });
    }, 420);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Members"
        title="Attendance"
        description="Track daily member check-ins, punctuality and attendance consistency."
        icon={<CalendarCheck className="w-5 h-5" />}
        actions={<Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={() => { resetForm(); setOpen(true); }}>Record attendance</Button>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Present today" value={presentToday} hint={`${todayRecords.length} total check-ins`} icon={<CheckCircle2 className="w-5 h-5" />} tone="forest" />
        <StatCard label="Late arrivals" value={lateToday} hint="Flagged after check-in" icon={<Clock className="w-5 h-5" />} tone="warning" />
        <StatCard label="Absent today" value={absentToday} hint="Missed scheduled slots" icon={<UserX className="w-5 h-5" />} tone="danger" />
        <StatCard label="Attendance rate" value={`${rate}%`} hint="Based on today's records" icon={<CalendarCheck className="w-5 h-5" />} tone="teal" />
      </div>

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search member..."
              aria-label="Search attendance by member"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          <select value={memberFilter} onChange={(event) => setMemberFilter(event.target.value)} aria-label="Filter by member" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="all">All members</option>
            {members.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="all">All statuses</option>
            {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <select value={type} onChange={(event) => setType(event.target.value)} aria-label="Filter by session type" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
            <option value="all">All session types</option>
            {SESSION_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            max={dateWithOffset(0)}
            aria-label="Filter by date"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStatus('all');
              setType('all');
              setDate('');
              setMemberFilter('all');
            }}
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs font-medium text-ink-muted hover:text-forest cursor-pointer"
          >
            Clear
          </button>
        </div>
        <p className="text-[11px] text-ink-muted">{filtered.length} record{filtered.length === 1 ? '' : 's'} found{profile.linkedTrainerId ? ' for your assigned members' : ''}</p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<CalendarCheck className="w-8 h-8" />}
          title="No attendance records match these filters"
          description="Record a new check-in or clear the filters to see existing attendance."
          actionLabel="Record attendance"
          onAction={() => { resetForm(); setOpen(true); }}
        />
      ) : (
        <div className="earth-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-surface-base text-[10px] uppercase tracking-wider text-ink-muted">
                  <th className="px-4 py-3 font-semibold">Member</th>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Check-in</th>
                  <th className="px-4 py-3 font-semibold">Session</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Update</th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((record) => (
                  <tr key={record.id} className="border-t border-surface-border/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <Avatar initials={record.memberName.split(' ').map((part) => part[0]).slice(0, 2).join('')} size="sm" />
                        <span className="text-xs font-medium text-ink">{record.memberName}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-muted">{formatDate(record.date)}</td>
                    <td className="px-4 py-3 text-xs text-ink-muted">{record.checkIn}{record.checkOut ? ` - ${record.checkOut}` : ''}</td>
                    <td className="px-4 py-3 text-xs text-ink-muted">{record.sessionType}</td>
                    <td className="px-4 py-3"><AttendanceStatusBadge status={record.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <select
                        value={record.status}
                        onChange={(event) => {
                          updateAttendanceStatus(record.id, event.target.value as AttendanceStatus);
                          pushToast({ variant: 'info', title: 'Attendance updated', message: `${record.memberName} marked ${event.target.value.toLowerCase()}.` });
                        }}
                        aria-label={`Update attendance for ${record.memberName}`}
                        className="rounded-md border border-surface-border bg-white px-2 py-1.5 text-[11px] text-ink focus:border-teal focus:outline-none"
                      >
                        {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-surface-border">
              <p className="text-[11px] text-ink-muted">
                Showing {(safePage - 1) * PAGE_SIZE + 1}-{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
              </p>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={safePage === 1}>Previous</Button>
                <span className="text-xs text-ink-muted px-2">{safePage} / {totalPages}</span>
                <Button size="sm" variant="outline" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={safePage === totalPages}>Next</Button>
              </div>
            </div>
          )}
        </div>
      )}

      <Modal isOpen={open} onClose={() => setOpen(false)} title="Record attendance" description="Attendance is stored in local demonstration state." maxWidth="lg">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Select
            label="Member"
            value={form.memberId}
            onChange={(event) => setForm((prev) => ({ ...prev, memberId: event.target.value }))}
            options={members.map((item) => ({ value: item.id, label: item.name }))}
            error={errors.memberId}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Date" type="date" value={form.date} max={dateWithOffset(0)} onChange={(event) => setForm((prev) => ({ ...prev, date: event.target.value }))} error={errors.date} />
            <Input label="Check-in time" type="time" value={form.checkIn} onChange={(event) => setForm((prev) => ({ ...prev, checkIn: event.target.value }))} error={errors.checkIn} />
            <Select label="Session type" value={form.sessionType} onChange={(event) => setForm((prev) => ({ ...prev, sessionType: event.target.value as SessionType }))} options={SESSION_TYPES.map((item) => ({ value: item, label: item }))} />
            <Select label="Status" value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value as AttendanceStatus }))} options={statusOptions} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>Save attendance</Button>
          </div>
        </form>
      </Modal>

      <p className="text-[11px] text-ink-muted">
        Records limited to assigned members for trainers. Signed in as {profile.fullName}.
      </p>
    </div>
  );
};
