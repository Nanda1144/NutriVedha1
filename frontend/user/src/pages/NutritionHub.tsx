import React from 'react';
import { Link } from 'react-router-dom';
import {
  Apple,
  ArrowRight,
  BookOpen,
  ChefHat,
  Droplets,
  Flame,
  Plus,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { ModuleTabs } from '../components/navigation/ModuleTabs';
import { MOCK_DIET_PLAN } from '../services/mockData';

const TABS = [
  { label: 'Overview', to: '/nutrition' },
  { label: 'Diet Planner', to: '/nutrition/planner' },
  { label: 'Recipe Generator', to: '/nutrition/recipes' },
  { label: 'Food Analysis', to: '/nutrition/food-analysis' },
  { label: 'Nutrition Tracker', to: '/nutrition/tracker' },
];

const tools = [
  { to: '/nutrition/planner', icon: UtensilsCrossed, title: 'Personalised Diet Planner', text: 'Build a weekly meal plan around your preferences, goals and budget.' },
  { to: '/nutrition/recipes', icon: ChefHat, title: 'AI Recipe Generator', text: 'Turn the ingredients you have into balanced recipe ideas with nutrition details.' },
  { to: '/nutrition/food-analysis', icon: Apple, title: 'Food Nutrition Analysis', text: 'Look up calories, macros, vitamins and minerals for everyday foods.' },
  { to: '/nutrition/tracker', icon: Sparkles, title: 'Nutrition Tracker', text: 'Log meals and water and watch your daily targets update automatically.' },
];

export const NutritionHub: React.FC = () => {
  const monday = MOCK_DIET_PLAN.weeklyPlan[0];
  const caloriesTarget = 2000;
  const caloriePercent = Math.min(100, Math.round((monday.totalCalories / caloriesTarget) * 100));

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal mb-1">
          <UtensilsCrossed className="w-3.5 h-3.5" />
          <span>Nutrition</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">Eat well, feel better</h1>
        <p className="text-sm text-ink-muted mt-1 max-w-2xl">Plan meals, generate recipes, analyse food and track your daily nutrition — all in one place.</p>
      </div>

      <ModuleTabs tabs={TABS} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-surface-border">
            <div>
              <p className="text-sm font-semibold text-ink">Today's nutrition</p>
              <p className="text-[11px] text-ink-muted">{monday.dayName} · {monday.meals.length} meals planned</p>
            </div>
            <Badge variant="olive" size="sm">{MOCK_DIET_PLAN.targetDosha} balance</Badge>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Calories', value: monday.totalCalories, unit: 'kcal', icon: Flame },
              { label: 'Protein', value: 62, unit: 'g', icon: Sparkles },
              { label: 'Carbs', value: 245, unit: 'g', icon: Apple },
              { label: 'Water', value: monday.waterIntakeLiters, unit: 'L', icon: Droplets },
            ].map((s) => (
              <div key={s.label} className="p-3 rounded-lg bg-surface-base border border-surface-border">
                <s.icon className="w-4 h-4 text-teal mb-1.5" />
                <p className="text-[10px] uppercase tracking-wide text-ink-muted">{s.label}</p>
                <p className="text-sm font-semibold text-ink">{s.value} <span className="text-[10px] font-normal text-ink-muted">{s.unit}</span></p>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink">Calorie goal</span>
              <span className="text-ink-muted">{monday.totalCalories} / {caloriesTarget} kcal</span>
            </div>
            <div className="w-full h-2 rounded-full bg-surface-border overflow-hidden">
              <div className="h-full bg-forest rounded-full" style={{ width: `${caloriePercent}%` }} />
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <Link to="/nutrition/tracker"><Button size="sm" leftIcon={<Plus className="w-4 h-4" />}>Log a Meal</Button></Link>
            <Link to="/nutrition/planner"><Button size="sm" variant="outline">View Weekly Plan</Button></Link>
          </div>
        </Card>

        <Card className="space-y-3">
          <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-teal" /> Today's meals</p>
          {monday.meals.map((meal) => (
            <div key={meal.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-surface-border last:border-0">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink truncate">{meal.name}</p>
                <p className="text-[10px] text-ink-muted">{meal.timeSlot} · {meal.calories} kcal</p>
              </div>
            </div>
          ))}
          <Link to="/nutrition/planner"><Button variant="ghost" size="sm" className="w-full text-xs" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>Full plan</Button></Link>
        </Card>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {tools.map((tool) => (
          <Card key={tool.to} hoverable className="flex flex-col justify-between">
            <div className="space-y-2.5">
              <div className="w-9 h-9 rounded-lg bg-surface-highlight flex items-center justify-center">
                <tool.icon className="w-[18px] h-[18px] text-teal" />
              </div>
              <p className="text-sm font-semibold text-ink">{tool.title}</p>
              <p className="text-xs text-ink-muted leading-relaxed">{tool.text}</p>
            </div>
            <Link to={tool.to} className="mt-4">
              <Button variant="outline" size="sm" className="w-full" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>Open</Button>
            </Link>
          </Card>
        ))}
      </div>

      <Card className="space-y-3">
        <p className="text-sm font-semibold text-ink flex items-center gap-1.5"><BookOpen className="w-4 h-4 text-teal" /> Why this plan works for you</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-ink-muted">
          <div className="p-3 rounded-lg bg-surface-base border border-surface-border"><span className="font-semibold text-ink block mb-1">Gut-friendly</span>Moong dal and cooked vegetables are gentle on digestion.</div>
          <div className="p-3 rounded-lg bg-surface-base border border-surface-border"><span className="font-semibold text-ink block mb-1">Budget aware</span>Estimated grocery cost stays within ₹{MOCK_DIET_PLAN.budgetWeeklyINR} per week.</div>
          <div className="p-3 rounded-lg bg-surface-base border border-surface-border"><span className="font-semibold text-ink block mb-1">Balanced</span>Includes protein, fibre and healthy fats across the day.</div>
        </div>
      </Card>

      <p className="text-[11px] text-ink-muted text-center">Nutrition figures are realistic mock estimates for this frontend phase and are not medical-grade measurements.</p>
    </div>
  );
};
