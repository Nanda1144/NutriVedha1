import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, ArrowDownRight, ArrowUpRight, Plus, TrendingUp } from 'lucide-react';
import { Button, EmptyState, Input, Modal, Select, useToastStore } from '@shared';
import {
  getCurrentPartner,
  scopeMembers,
  scopeProgress,
  useFitnessStore,
} from '../../../store/useFitnessStore';
import type { FitnessProgressRecord } from '../../../types';
import { bmiOf, dateWithOffset, formatDate } from '../../../services/fitnessMockData';
import {
  Avatar,
  PageHeader,
  ProgressBar,
  SectionHeading,
  StatCard,
} from '../../../components/FitnessUI';

interface ProgressForm {
  memberId: string;
  date: string;
  weightKg: string;
  bodyFatPercent: string;
  chestCm: string;
  waistCm: string;
  hipsCm: string;
  armsCm: string;
  attendancePercent: string;
  strengthScore: string;
  note: string;
}

const emptyForm = (memberId: string): ProgressForm => ({
  memberId,
  date: dateWithOffset(0),
  weightKg: '',
  bodyFatPercent: '',
  chestCm: '',
  waistCm: '',
  hipsCm: '',
  armsCm: '',
  attendancePercent: '80',
  strengthScore: '60',
  note: '',
});

const delta = (latest?: number, previous?: number) => {
  if (latest === undefined || previous === undefined) return null;
  return Number((latest - previous).toFixed(1));
};

export const FitnessProgress: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const members = scopeMembers(state);
  const records = scopeProgress(state);
  const addProgressRecord = state.addProgressRecord;
  const profile = getCurrentPartner(state);

  const [memberFilter, setMemberFilter] = useState('all');
  const [range, setRange] = useState<'30' | '90' | '365' | 'all'>('90');
  const [metric, setMetric] = useState<'weightKg' | 'bmi' | 'bodyFatPercent'>('weightKg');
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState<ProgressForm>(emptyForm(members[0]?.id ?? ''));

  const scoped = useMemo(() => {
    const cutoff = range === 'all' ? null : dateWithOffset(-Number(range));
    const rows = records.filter((record) => {
      if (memberFilter !== 'all' && record.memberId !== memberFilter) return false;
      if (cutoff && record.date < cutoff) return false;
      return true;
    });
    return [...rows].sort((a, b) => (a.date < b.date ? -1 : 1));
  }, [records, memberFilter, range]);

  const latest = scoped[scoped.length - 1];
  const previous = scoped[scoped.length - 2];

  const chartData = scoped.map((record) => ({
    date: formatDate(record.date).replace(/,.*/, ''),
    weight: record.weightKg,
    bmi: record.bmi,
    bodyFat: record.bodyFatPercent,
  }));

  const metricMeta = {
    weightKg: { label: 'Weight (kg)', color: '#174D3A', unit: 'kg' },
    bmi: { label: 'BMI', color: '#286B50', unit: '' },
    bodyFatPercent: { label: 'Body fat (%)', color: '#75A987', unit: '%' },
  }[metric];

  const weightDelta = delta(latest?.weightKg, previous?.weightKg);
  const fatDelta = delta(latest?.bodyFatPercent, previous?.bodyFatPercent);
  const bmiDelta = delta(latest?.bmi, previous?.bmi);

  const setField = (key: keyof ProgressForm, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const openCreate = () => {
    setForm(emptyForm(memberFilter === 'all' ? members[0]?.id ?? '' : memberFilter));
    setErrors({});
    setOpen(true);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const selected = members.find((item) => item.id === form.memberId);
    if (!selected) next.memberId = 'Select a member.';
    if (!form.date) next.date = 'Select a measurement date.';
    if (!form.weightKg || Number(form.weightKg) <= 0) next.weightKg = 'Enter a valid weight.';
    if (!form.bodyFatPercent || Number(form.bodyFatPercent) < 0) next.bodyFatPercent = 'Enter body fat percentage.';
    if (!form.chestCm || Number(form.chestCm) <= 0) next.chestCm = 'Enter chest measurement.';
    if (!form.waistCm || Number(form.waistCm) <= 0) next.waistCm = 'Enter waist measurement.';
    if (!form.hipsCm || Number(form.hipsCm) <= 0) next.hipsCm = 'Enter hips measurement.';
    if (!form.armsCm || Number(form.armsCm) <= 0) next.armsCm = 'Enter arms measurement.';
    if (!form.attendancePercent || Number(form.attendancePercent) < 0 || Number(form.attendancePercent) > 100) next.attendancePercent = 'Enter 0-100.';
    if (!form.strengthScore || Number(form.strengthScore) < 0 || Number(form.strengthScore) > 100) next.strengthScore = 'Enter 0-100.';
    if (Object.keys(next).length) {
      setErrors(next);
      pushToast({ variant: 'error', title: 'Progress not saved', message: 'Please review the highlighted fields.' });
      return;
    }
    if (!selected) return;
    const memberRecords = records
      .filter((record) => record.memberId === selected.id)
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    const previousForMember = memberRecords[memberRecords.length - 1];
    const heightForBmi =
      previousForMember?.bmi && previousForMember.weightKg > 0
        ? Math.sqrt((previousForMember.weightKg * 10000) / previousForMember.bmi)
        : 170;
    setSaving(true);
    window.setTimeout(() => {
      addProgressRecord({
        memberId: selected.id,
        date: form.date,
        weightKg: Number(form.weightKg),
        bodyFatPercent: Number(form.bodyFatPercent),
        bmi: bmiOf(Number(form.weightKg), heightForBmi),
        chestCm: Number(form.chestCm),
        waistCm: Number(form.waistCm),
        hipsCm: Number(form.hipsCm),
        armsCm: Number(form.armsCm),
        attendancePercent: Number(form.attendancePercent),
        strengthScore: Number(form.strengthScore),
        note: form.note.trim() || undefined,
      });
      setSaving(false);
      setOpen(false);
      pushToast({ variant: 'success', title: 'Progress recorded', message: `${selected.name} measurement saved.` });
    }, 450);
  };

  const memberOptions = members.map((item) => ({ value: item.id, label: item.name }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Members"
        title="Fitness progress"
        description="Review weight, body composition and strength trends across member measurements."
        icon={<TrendingUp className="w-5 h-5" />}
        actions={<Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate} disabled={members.length === 0}>Record progress</Button>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Latest weight" value={latest ? `${latest.weightKg} kg` : '-'} hint={weightDelta === null ? 'No comparison yet' : `${weightDelta <= 0 ? '' : '+'}${weightDelta} kg vs last`} icon={<Activity className="w-5 h-5" />} tone="forest" />
        <StatCard label="Body fat" value={latest ? `${latest.bodyFatPercent}%` : '-'} hint={fatDelta === null ? 'No comparison yet' : `${fatDelta <= 0 ? '' : '+'}${fatDelta}% vs last`} icon={<TrendingUp className="w-5 h-5" />} tone="teal" />
        <StatCard label="BMI" value={latest ? latest.bmi : '-'} hint={bmiDelta === null ? 'No comparison yet' : `${bmiDelta <= 0 ? '' : '+'}${bmiDelta} vs last`} icon={<Activity className="w-5 h-5" />} tone="mint" />
        <StatCard label="Strength score" value={latest ? `${latest.strengthScore}/100` : '-'} hint={latest ? 'Latest assessment' : 'Awaiting records'} icon={<TrendingUp className="w-5 h-5" />} tone="warning" />
      </div>

      <div className="earth-card p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 mb-4">
          <select
            value={memberFilter}
            onChange={(event) => setMemberFilter(event.target.value)}
            aria-label="Select member"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="all">All members</option>
            {members.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <select
            value={range}
            onChange={(event) => setRange(event.target.value as typeof range)}
            aria-label="Select date range"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="365">Last 12 months</option>
            <option value="all">All time</option>
          </select>
          <div className="flex items-center gap-1.5 sm:ml-auto">
            {([
              ['weightKg', 'Weight'],
              ['bmi', 'BMI'],
              ['bodyFatPercent', 'Body fat'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setMetric(value)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  metric === value ? 'bg-forest text-white' : 'bg-white border border-surface-border text-ink-muted hover:text-forest'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {chartData.length < 2 ? (
          <div className="h-56 flex items-center justify-center">
            <EmptyState title="Not enough measurements" description="Record at least two progress entries to visualise a trend for this member." actionLabel="Record progress" onAction={openCreate} />
          </div>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="progressFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={metricMeta.color} stopOpacity={0.35} />
                    <stop offset="95%" stopColor={metricMeta.color} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#566157' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#566157' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 8, border: '1px solid #E4E8DF', fontSize: 12 }}
                  labelStyle={{ color: '#202820', fontWeight: 600 }}
                />
                <Area
                  type="monotone"
                  dataKey={metric === 'weightKg' ? 'weight' : metric === 'bmi' ? 'bmi' : 'bodyFat'}
                  name={metricMeta.label}
                  stroke={metricMeta.color}
                  strokeWidth={2}
                  fill="url(#progressFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="earth-card p-4 xl:col-span-2">
          <SectionHeading title="Measurement history" subtitle={`${memberFilter === 'all' ? 'All members' : latest?.memberName ?? 'Member'} - ${scoped.length} records`} />
          {scoped.length === 0 ? (
            <p className="text-xs text-ink-muted mt-3">No measurements recorded for this member yet.</p>
          ) : (
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-surface-base text-[10px] uppercase tracking-wider text-ink-muted">
                    <th className="px-3 py-2 font-semibold">Date</th>
                    {memberFilter === 'all' && <th className="px-3 py-2 font-semibold">Member</th>}
                    <th className="px-3 py-2 font-semibold">Weight</th>
                    <th className="px-3 py-2 font-semibold">Body fat</th>
                    <th className="px-3 py-2 font-semibold">BMI</th>
                    <th className="px-3 py-2 font-semibold">Waist</th>
                    <th className="px-3 py-2 font-semibold">Strength</th>
                  </tr>
                </thead>
                <tbody>
                  {[...scoped].reverse().map((record) => (
                    <tr key={record.id} className="border-t border-surface-border/70">
                      <td className="px-3 py-2 text-xs text-ink">{formatDate(record.date)}</td>
                      {memberFilter === 'all' && <td className="px-3 py-2 text-xs text-ink">{record.memberName}</td>}
                      <td className="px-3 py-2 text-xs text-ink-muted">{record.weightKg} kg</td>
                      <td className="px-3 py-2 text-xs text-ink-muted">{record.bodyFatPercent}%</td>
                      <td className="px-3 py-2 text-xs text-ink-muted">{record.bmi}</td>
                      <td className="px-3 py-2 text-xs text-ink-muted">{record.waistCm} cm</td>
                      <td className="px-3 py-2 text-xs text-ink-muted">{record.strengthScore}/100</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="earth-card p-4">
            <div className="flex items-center gap-2.5">
              {latest && <Avatar initials={latest.memberName.split(' ').map((part) => part[0]).slice(0, 2).join('')} size="md" />}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink truncate">{latest?.memberName ?? 'Select a member'}</p>
                <p className="text-[11px] text-ink-muted">Latest assessment {latest ? formatDate(latest.date) : '-'}</p>
              </div>
            </div>
            {latest && (
              <div className="mt-4 space-y-3">
                <ProgressBar label="Attendance" value={latest.attendancePercent} max={100} tone="forest" />
                <ProgressBar label="Strength score" value={latest.strengthScore} max={100} tone="forest" />
                <div className="flex items-center justify-between text-[11px] text-ink-muted pt-1">
                  <span className="inline-flex items-center gap-1">
                    {weightDelta !== null && weightDelta <= 0 ? <ArrowDownRight className="w-3.5 h-3.5 text-state-success" /> : <ArrowUpRight className="w-3.5 h-3.5 text-amber-600" />}
                    Weight trend
                  </span>
                  <span>{weightDelta === null ? '-' : `${weightDelta > 0 ? '+' : ''}${weightDelta} kg`}</span>
                </div>
              </div>
            )}
          </div>

          <div className="earth-card p-4">
            <SectionHeading title="Body measurements" subtitle="Latest cm values" />
            {latest ? (
              <div className="grid grid-cols-2 gap-2 mt-3">
                {[
                  ['Chest', latest.chestCm],
                  ['Waist', latest.waistCm],
                  ['Hips', latest.hipsCm],
                  ['Arms', latest.armsCm],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-md bg-surface-base px-3 py-2">
                    <p className="text-[10px] uppercase tracking-wider text-ink-muted">{label}</p>
                    <p className="text-sm font-semibold text-ink">{value} cm</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-ink-muted mt-2">No measurements yet.</p>
            )}
            {latest?.note && <p className="text-[11px] text-ink-muted mt-3 border-t border-surface-border pt-2">{latest.note}</p>}
          </div>

          <div className="earth-card p-4">
            <SectionHeading title="Line chart" subtitle="Alternative trend view" />
            <div className="h-32 mt-2">
              {chartData.length > 1 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <Line type="monotone" dataKey={metric === 'weightKg' ? 'weight' : metric === 'bmi' ? 'bmi' : 'bodyFat'} stroke={metricMeta.color} strokeWidth={2} dot={false} />
                    <XAxis dataKey="date" hide />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <p className="text-[11px] text-ink-muted">More data needed.</p>
              )}
            </div>
          </div>
        </div>
      </div>

      <Modal isOpen={open} onClose={() => setOpen(false)} title="Record progress" description="Measurements are stored in local demonstration state." maxWidth="xl">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select label="Member" value={form.memberId} onChange={(event) => setField('memberId', event.target.value)} options={memberOptions} error={errors.memberId} />
            <Input label="Measurement date" type="date" value={form.date} max={dateWithOffset(0)} onChange={(event) => setField('date', event.target.value)} error={errors.date} />
            <Input label="Weight (kg)" type="number" step="0.1" min={0} value={form.weightKg} onChange={(event) => setField('weightKg', event.target.value)} error={errors.weightKg} />
            <Input label="Body fat (%)" type="number" step="0.1" min={0} value={form.bodyFatPercent} onChange={(event) => setField('bodyFatPercent', event.target.value)} error={errors.bodyFatPercent} />
            <Input label="Chest (cm)" type="number" step="0.1" min={0} value={form.chestCm} onChange={(event) => setField('chestCm', event.target.value)} error={errors.chestCm} />
            <Input label="Waist (cm)" type="number" step="0.1" min={0} value={form.waistCm} onChange={(event) => setField('waistCm', event.target.value)} error={errors.waistCm} />
            <Input label="Hips (cm)" type="number" step="0.1" min={0} value={form.hipsCm} onChange={(event) => setField('hipsCm', event.target.value)} error={errors.hipsCm} />
            <Input label="Arms (cm)" type="number" step="0.1" min={0} value={form.armsCm} onChange={(event) => setField('armsCm', event.target.value)} error={errors.armsCm} />
            <Input label="Attendance (%)" type="number" min={0} max={100} value={form.attendancePercent} onChange={(event) => setField('attendancePercent', event.target.value)} error={errors.attendancePercent} />
            <Input label="Strength score (0-100)" type="number" min={0} max={100} value={form.strengthScore} onChange={(event) => setField('strengthScore', event.target.value)} error={errors.strengthScore} />
          </div>
          <div>
            <label htmlFor="progress-note" className="block text-xs font-semibold text-ink uppercase tracking-wider">Assessment note</label>
            <textarea
              id="progress-note"
              rows={2}
              value={form.note}
              onChange={(event) => setField('note', event.target.value)}
              placeholder="Optional coach observations"
              className="mt-1.5 w-full rounded-md border border-surface-border bg-white px-3.5 py-2.5 text-sm text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>Save measurement</Button>
          </div>
        </form>
      </Modal>

      <p className="text-[11px] text-ink-muted">BMI is recalculated from the recorded weight using the demo formula. Signed in as {profile.fullName}.</p>
    </div>
  );
};
