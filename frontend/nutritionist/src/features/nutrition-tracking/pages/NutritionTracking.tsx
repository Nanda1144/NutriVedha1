import React, { useMemo, useState } from 'react';
import { Activity, CalendarDays, Droplets, Flame, Search, ShieldAlert } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button, EmptyState } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type { DailyTargets, MealIntake, NutritionLog } from '../../../types';
import { formatDate } from '../../../services/nutritionistMockData';
import { AccessBadge, DemoNotice, PageHeader, ProgressBar, SectionHeading, StatCard } from '../../../components/NutritionistUI';

const MEAL_LABELS: Array<[keyof NutritionLog['meals'], string]> = [
  ['breakfast', 'Breakfast'],
  ['lunch', 'Lunch'],
  ['dinner', 'Dinner'],
  ['snacks', 'Snacks'],
];

const logTotals = (log: NutritionLog): MealIntake =>
  Object.values(log.meals).reduce(
    (totals, meal) => ({
      calories: totals.calories + meal.calories,
      protein: totals.protein + meal.protein,
      carbs: totals.carbs + meal.carbs,
      fat: totals.fat + meal.fat,
      fibre: totals.fibre + meal.fibre,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 }
  );

const fallbackTargets: DailyTargets = {
  calories: 2000,
  protein: 60,
  carbs: 250,
  fat: 70,
  fibre: 30,
  waterLitres: 2.5,
};

export const NutritionTracking: React.FC = () => {
  const patients = useNutritionistStore((state) => state.patients);
  const allLogs = useNutritionistStore((state) => state.nutritionLogs);
  const dietPlans = useNutritionistStore((state) => state.dietPlans);
  const [selectedPatientId, setSelectedPatientId] = useState(patients[0]?.id ?? '');
  const [selectedDate, setSelectedDate] = useState('');

  const patient = patients.find((item) => item.id === selectedPatientId);
  const logs = useMemo(
    () =>
      allLogs
        .filter((log) => log.patientId === selectedPatientId)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [allLogs, selectedPatientId]
  );

  const plan =
    dietPlans.find((item) => item.patientId === selectedPatientId && item.status === 'Active') ??
    dietPlans.find((item) => item.patientId === selectedPatientId);
  const targets = plan?.targets ?? fallbackTargets;

  const activeLog = logs.find((log) => log.date === selectedDate) ?? logs[0];
  const activeTotals = activeLog ? logTotals(activeLog) : null;

  const averages = useMemo(() => {
    if (logs.length === 0) return { calories: 0, protein: 0, water: 0, logged: 0 };
    const totals = logs.map(logTotals);
    const water = logs.reduce((sum, log) => sum + log.waterLitres, 0);
    return {
      calories: Math.round(totals.reduce((sum, item) => sum + item.calories, 0) / logs.length),
      protein: Math.round(totals.reduce((sum, item) => sum + item.protein, 0) / logs.length),
      water: Number((water / logs.length).toFixed(1)),
      logged: logs.length,
    };
  }, [logs]);

  const calorieRatio = targets.calories ? Math.round((averages.calories / targets.calories) * 100) : 0;
  const adherentDays = logs.filter((log) => {
    const total = logTotals(log).calories;
    return total >= targets.calories * 0.8 && total <= targets.calories * 1.2;
  }).length;

  const chartData = useMemo(
    () =>
      [...logs]
        .sort((a, b) => (a.date < b.date ? -1 : 1))
        .map((log) => {
          const totals = logTotals(log);
          return {
            date: formatDate(log.date).slice(0, 6),
            calories: totals.calories,
            protein: totals.protein,
            water: log.waterLitres,
          };
        }),
    [logs]
  );

  const targetRows: Array<[string, number, number, string]> = activeTotals
    ? [
        ['Calories', activeTotals.calories, targets.calories, 'kcal'],
        ['Protein', activeTotals.protein, targets.protein, 'g'],
        ['Carbohydrates', activeTotals.carbs, targets.carbs, 'g'],
        ['Fat', activeTotals.fat, targets.fat, 'g'],
        ['Fibre', activeTotals.fibre, targets.fibre, 'g'],
        ['Water', activeLog?.waterLitres ?? 0, targets.waterLitres, 'L'],
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Monitoring"
        title="Nutritional tracking"
        description="Review patient nutrition logs, hydration and vitamin/mineral intake against agreed daily targets."
        icon={<Activity className="w-5 h-5" />}
      />

      <div className="earth-card p-4 flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1">
          <label htmlFor="tracking-patient" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Patient</label>
          <select
            id="tracking-patient"
            value={selectedPatientId}
            onChange={(event) => {
              setSelectedPatientId(event.target.value);
              setSelectedDate('');
            }}
            className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            {patients.map((item) => (
              <option key={item.id} value={item.id}>{item.name} · {item.referenceId}</option>
            ))}
          </select>
        </div>
        <div>
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted mb-1">Log date</span>
          <div className="flex flex-wrap gap-1.5">
            {logs.length === 0 ? (
              <span className="text-xs text-ink-muted">No logs</span>
            ) : (
              logs.map((log) => (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => setSelectedDate(log.date)}
                  aria-pressed={(activeLog?.date ?? '') === log.date}
                  className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer ${
                    (activeLog?.date ?? '') === log.date ? 'bg-forest text-white' : 'bg-surface-base text-ink-muted hover:text-forest'
                  }`}
                >
                  {formatDate(log.date).slice(0, 6)}
                </button>
              ))
            )}
          </div>
        </div>
        {patient && <AccessBadge level={patient.accessLevel} />}
      </div>

      {!patient ? (
        <EmptyState icon={<Search className="w-8 h-8" />} title="Select a patient" description="Choose an assigned patient to review nutrition tracking data." />
      ) : logs.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="w-8 h-8" />}
          title="No nutrition logs for this patient"
          description="This demonstration patient has no shared logs yet. Try Aarav Sharma, Meera Iyer, Rohan Patel or Ananya Rao to see populated tracking data."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <StatCard label="Days logged" value={averages.logged} icon={<CalendarDays className="w-5 h-5" />} hint="Current demo window" />
            <StatCard label="Average calories" value={`${averages.calories}`} icon={<Flame className="w-5 h-5" />} tone="teal" hint={`${calorieRatio}% of target`} />
            <StatCard label="Average protein" value={`${averages.protein} g`} icon={<Activity className="w-5 h-5" />} tone="mint" hint={`Target ${targets.protein} g`} />
            <StatCard
              label="Average water"
              value={`${averages.water} L`}
              icon={<Droplets className="w-5 h-5" />}
              tone={averages.water < targets.waterLitres * 0.8 ? 'warning' : 'forest'}
              hint={`Target ${targets.waterLitres} L`}
            />
          </div>

          {patient.accessLevel !== 'Full access' && (
            <DemoNotice compact>
              This patient has {patient.accessLevel.toLowerCase()}. Only fields authorised in their consent record are shown,
              and clinical detail is masked.
            </DemoNotice>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="earth-card p-5 xl:col-span-2">
              <SectionHeading title="Daily calorie intake" subtitle={`Compared with ${targets.calories} kcal daily target`} />
              <div className="h-64 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#566157' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#566157' }} axisLine={false} tickLine={false} width={36} />
                    <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#E4E8DF' }} />
                    <ReferenceLine y={targets.calories} stroke="#286B50" strokeDasharray="4 4" />
                    <Bar dataKey="calories" name="Calories" fill="#174D3A" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[11px] text-ink-muted mt-2">
                {adherentDays} of {logs.length} logged days fell within ±20% of the calorie target.
              </p>
            </div>

            <div className="earth-card p-5">
              <SectionHeading title="Hydration trend" subtitle="Litres consumed per logged day" />
              <div className="h-64 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4E8DF" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#566157' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 4]} tick={{ fontSize: 10, fill: '#566157' }} axisLine={false} tickLine={false} width={28} />
                    <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#E4E8DF' }} />
                    <ReferenceLine y={targets.waterLitres} stroke="#286B50" strokeDasharray="4 4" />
                    <Line type="monotone" dataKey="water" name="Water (L)" stroke="#286B50" strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {activeLog && activeTotals && (
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
              <div className="earth-card p-5">
                <SectionHeading title="Intake vs targets" subtitle={formatDate(activeLog.date)} />
                <div className="mt-4 space-y-3">
                  {targetRows.map(([label, value, target, unit]) => {
                    const pct = target ? Math.round((value / target) * 100) : 0;
                    return (
                      <div key={label}>
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <span className="text-ink-muted">{label}</span>
                          <span className="font-semibold text-ink">
                            {value} / {target} {unit}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-surface-highlight overflow-hidden">
                          <div
                            className={`h-full ${pct < 70 ? 'bg-amber-500' : pct > 120 ? 'bg-red-500' : 'bg-forest'}`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                {calorieRatio < 80 && (
                  <p className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-amber-700">
                    <ShieldAlert className="w-3.5 h-3.5" /> Below-target intake detected. Review adherence with the patient.
                  </p>
                )}
              </div>

              <div className="earth-card p-5 xl:col-span-2">
                <SectionHeading title="Meal breakdown" subtitle={formatDate(activeLog.date)} />
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mt-4">
                  {MEAL_LABELS.map(([key, label]) => {
                    const meal = activeLog.meals[key];
                    const masked = patient.accessLevel === 'Consent pending';
                    return (
                      <div key={key} className="rounded-lg bg-surface-base p-3">
                        <p className="text-[11px] font-semibold text-ink">{label}</p>
                        {masked ? (
                          <p className="text-[10px] text-ink-muted mt-2">Restricted by consent</p>
                        ) : (
                          <>
                            <p className="text-lg font-display font-semibold text-ink mt-1">{meal.calories} kcal</p>
                            <p className="text-[10px] text-ink-muted">P {meal.protein}g · C {meal.carbs}g · F {meal.fat}g</p>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 pt-3 border-t border-surface-border text-xs">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-ink-muted">Hydration</p>
                    <p className="font-semibold text-ink mt-0.5">{activeLog.waterLitres} L</p>
                    <ProgressBar value={activeLog.waterLitres} max={targets.waterLitres} tone={activeLog.waterLitres < targets.waterLitres * 0.8 ? 'warning' : 'forest'} />
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-ink-muted">Vitamins logged</p>
                    <p className="font-semibold text-ink mt-0.5">{activeLog.vitamins.join(', ') || '—'}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-ink-muted">Minerals logged</p>
                    <p className="font-semibold text-ink mt-0.5">{activeLog.minerals.join(', ') || '—'}</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="earth-card overflow-hidden">
            <div className="px-5 pt-5">
              <SectionHeading title="Recent daily logs" subtitle="Read-only patient-entered nutrition data" />
            </div>
            <div className="overflow-x-auto mt-4">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-highlight text-ink-muted">
                  <tr>
                    <th scope="col" className="px-5 py-2.5 font-semibold">Date</th>
                    <th scope="col" className="px-5 py-2.5 font-semibold">Calories</th>
                    <th scope="col" className="px-5 py-2.5 font-semibold">Protein</th>
                    <th scope="col" className="px-5 py-2.5 font-semibold">Carbs</th>
                    <th scope="col" className="px-5 py-2.5 font-semibold">Fat</th>
                    <th scope="col" className="px-5 py-2.5 font-semibold">Fibre</th>
                    <th scope="col" className="px-5 py-2.5 font-semibold">Water</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {logs.map((log) => {
                    const totals = logTotals(log);
                    return (
                      <tr key={log.id} className="hover:bg-surface-base/60">
                        <td className="px-5 py-3 font-medium text-ink">{formatDate(log.date)}</td>
                        <td className="px-5 py-3 text-ink">{totals.calories} kcal</td>
                        <td className="px-5 py-3 text-ink">{totals.protein} g</td>
                        <td className="px-5 py-3 text-ink">{totals.carbs} g</td>
                        <td className="px-5 py-3 text-ink">{totals.fat} g</td>
                        <td className="px-5 py-3 text-ink">{totals.fibre} g</td>
                        <td className="px-5 py-3 text-ink">{log.waterLitres} L</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={() => setSelectedDate('')}>Reset day selection</Button>
          </div>

          <DemoNotice compact>
            Nutrition logs are mock patient-entered data. This screen is read-only by design; entered values are not
            clinically validated and should not replace professional assessment.
          </DemoNotice>
        </>
      )}
    </div>
  );
};
