import React, { useMemo, useState } from 'react';
import {
  Apple,
  Beef,
  Droplets,
  Flame,
  Plus,
  Trash2,
  Wheat,
  UtensilsCrossed,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { ModuleTabs } from '../components/navigation/ModuleTabs';
import { useToastStore } from '@shared';

const TABS = [
  { label: 'Overview', to: '/nutrition' },
  { label: 'Diet Planner', to: '/nutrition/planner' },
  { label: 'Recipe Generator', to: '/nutrition/recipes' },
  { label: 'Food Analysis', to: '/nutrition/food-analysis' },
  { label: 'Nutrition Tracker', to: '/nutrition/tracker' },
];

interface LoggedMeal {
  id: string;
  name: string;
  slot: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

const INITIAL_MEALS: LoggedMeal[] = [
  { id: 'lm1', name: 'Ragi & Almond Porridge', slot: 'Breakfast', calories: 360, protein: 12, carbs: 52, fat: 11 },
  { id: 'lm2', name: 'Moong Kitchari with Zucchini', slot: 'Lunch', calories: 620, protein: 24, carbs: 88, fat: 16 },
  { id: 'lm3', name: 'Pomegranate & Walnut Bowl', slot: 'Snacks', calories: 180, protein: 5, carbs: 18, fat: 10 },
];

const CANDIDATES: Omit<LoggedMeal, 'id'>[] = [
  { name: 'Lauki & Cumin Soup', slot: 'Dinner', calories: 240, protein: 9, carbs: 30, fat: 8 },
  { name: 'Golden Milk with Ashwagandha', slot: 'Evening', calories: 160, protein: 6, carbs: 14, fat: 8 },
  { name: 'Sprout & Cucumber Salad', slot: 'Snacks', calories: 130, protein: 8, carbs: 16, fat: 3 },
  { name: 'Quinoa & Green Bean Bowl', slot: 'Lunch', calories: 480, protein: 18, carbs: 64, fat: 14 },
];

const WEEK = [
  { day: 'Mon', calories: 1850 }, { day: 'Tue', calories: 1900 }, { day: 'Wed', calories: 1720 },
  { day: 'Thu', calories: 2010 }, { day: 'Fri', calories: 1880 }, { day: 'Sat', calories: 1650 },
  { day: 'Sun', calories: 1930 },
];

const TARGETS = { calories: 2000, protein: 120, carbs: 250, fat: 60 };

export const NutritionTracker: React.FC = () => {
  const [meals, setMeals] = useState<LoggedMeal[]>(INITIAL_MEALS);
  const [water, setWater] = useState(4);
  const pushToast = useToastStore((s) => s.push);

  const totals = useMemo(
    () =>
      meals.reduce(
        (acc, m) => ({
          calories: acc.calories + m.calories,
          protein: acc.protein + m.protein,
          carbs: acc.carbs + m.carbs,
          fat: acc.fat + m.fat,
        }),
        { calories: 0, protein: 0, carbs: 0, fat: 0 }
      ),
    [meals]
  );

  const addMeal = () => {
    const candidate = CANDIDATES[meals.length % CANDIDATES.length];
    const meal = { ...candidate, id: 'lm_' + Date.now() };
    setMeals((prev) => [...prev, meal]);
    pushToast({ variant: 'success', title: 'Meal logged', message: `${meal.name} added to today's intake.` });
  };

  const removeMeal = (id: string) => {
    setMeals((prev) => prev.filter((m) => m.id !== id));
    pushToast({ variant: 'info', title: 'Meal removed', message: 'Your daily totals have been updated.' });
  };

  const addWater = () => {
    if (water >= 12) {
      pushToast({ variant: 'warning', title: 'Hydration limit reached', message: 'You have logged the maximum glasses for today.' });
      return;
    }
    setWater((w) => w + 1);
    pushToast({ variant: 'success', title: 'Water logged', message: `+250 ml · ${(water + 1) * 250} ml today.` });
  };

  const maxWeek = Math.max(...WEEK.map((w) => w.calories));
  const progress = (value: number, target: number) => Math.min(100, Math.round((value / target) * 100));

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal mb-1">
          <UtensilsCrossed className="w-3.5 h-3.5" />
          <span>Nutrition</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">Nutrition tracker</h1>
        <p className="text-sm text-ink-muted mt-1">Log your meals and water. Totals and progress update automatically.</p>
      </div>

      <ModuleTabs tabs={TABS} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 space-y-5">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <p className="text-sm font-semibold text-ink">Today's intake</p>
            <Button size="sm" onClick={addMeal} leftIcon={<Plus className="w-4 h-4" />}>Log Meal</Button>
          </div>

          <div className="space-y-3">
            {[
              { label: 'Calories', value: totals.calories, target: TARGETS.calories, unit: 'kcal', icon: Flame },
              { label: 'Protein', value: totals.protein, target: TARGETS.protein, unit: 'g', icon: Beef },
              { label: 'Carbohydrates', value: totals.carbs, target: TARGETS.carbs, unit: 'g', icon: Wheat },
              { label: 'Fat', value: totals.fat, target: TARGETS.fat, unit: 'g', icon: Apple },
            ].map((m) => (
              <div key={m.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-ink font-medium"><m.icon className="w-3.5 h-3.5 text-teal" /> {m.label}</span>
                  <span className="text-ink-muted">{m.value} / {m.target} {m.unit}</span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-border overflow-hidden">
                  <div className="h-full bg-forest rounded-full transition-all" style={{ width: `${progress(m.value, m.target)}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-surface-border space-y-2">
            <p className="text-xs font-semibold text-ink">Meal history</p>
            {meals.length === 0 ? (
              <p className="text-xs text-ink-muted py-4 text-center">No meals logged yet today.</p>
            ) : (
              meals.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-surface-base border border-surface-border">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink truncate">{m.name}</p>
                    <p className="text-[10px] text-ink-muted">{m.slot} · {m.calories} kcal · P{m.protein} C{m.carbs} F{m.fat}</p>
                  </div>
                  <button
                    onClick={() => removeMeal(m.id)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-state-error hover:bg-red-50 cursor-pointer"
                    aria-label={`Remove ${m.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </Card>

        <div className="space-y-5">
          <Card className="space-y-3">
            <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><Droplets className="w-4 h-4 text-teal" /> Water intake</p>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-display font-bold text-forest">{(water * 0.25).toFixed(2)}</span>
              <span className="text-xs text-ink-muted">/ 3.0 L</span>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {Array.from({ length: 12 }).map((_, i) => (
                <span key={i} className={`h-6 rounded-md border ${i < water ? 'bg-mint border-mint' : 'bg-surface-base border-surface-border'}`} />
              ))}
            </div>
            <Button size="sm" variant="outline" className="w-full" onClick={addWater} leftIcon={<Plus className="w-4 h-4" />}>Add 250 ml</Button>
            <p className="text-[10px] text-ink-muted text-center">Target: 8–12 glasses per day.</p>
          </Card>

          <Card className="space-y-3">
            <p className="text-sm font-semibold text-ink">This week</p>
            <div className="flex items-end justify-between gap-1.5 h-32">
              {WEEK.map((w) => (
                <div key={w.day} className="flex-1 flex flex-col items-center gap-1.5">
                  <div className="w-full h-24 bg-surface-base rounded-md flex items-end overflow-hidden">
                    <div
                      className={`w-full rounded-md ${w.calories >= 1800 ? 'bg-forest' : 'bg-mint'}`}
                      style={{ height: `${Math.round((w.calories / maxWeek) * 100)}%` }}
                      title={`${w.calories} kcal`}
                    />
                  </div>
                  <span className="text-[10px] text-ink-muted">{w.day}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between text-[11px] text-ink-muted pt-1 border-t border-surface-border">
              <span>Weekly average</span>
              <span className="font-semibold text-ink">{Math.round(WEEK.reduce((s, w) => s + w.calories, 0) / WEEK.length)} kcal</span>
            </div>
          </Card>
        </div>
      </div>

      <div className="p-3.5 rounded-xl bg-surface-highlight border border-surface-border text-[11px] text-ink-muted text-center">
        Estimates are based on realistic mock values and are intended for demonstration only.
      </div>
    </div>
  );
};
