import React, { useState } from 'react';
import {
  UtensilsCrossed,
  Sparkles,
  RefreshCw,
  Bookmark,
  CheckCircle2,
  Clock,
  Flame,
  Plus,
  Trash2,
  Calendar,
  Check
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { MOCK_DIET_PLAN } from '../services/mockData';
import { DietPlan, MealItem } from '../types';
import { useSavedStore } from '../store/useSavedStore';
import { useToastStore } from '@shared';

export const DietPlanner: React.FC = () => {
  const [dietPlan, setDietPlan] = useState<DietPlan>(MOCK_DIET_PLAN);
  const [selectedDayIndex, setSelectedDayIndex] = useState(0);
  const [isRegenerating, setIsRegenerating] = useState(false);

  const { toggleDietPlan, dietPlans } = useSavedStore();
  const pushToast = useToastStore((s) => s.push);
  const isPlanSaved = dietPlans.some((p) => p.id === dietPlan.id);

  const currentDay = dietPlan.weeklyPlan[selectedDayIndex] || dietPlan.weeklyPlan[0];
  const currentDayCalories = currentDay.meals.reduce((sum, meal) => sum + meal.calories, 0);

  const handleRegenerate = async () => {
    setIsRegenerating(true);
    await new Promise((r) => setTimeout(r, 900));
    setDietPlan({ ...MOCK_DIET_PLAN, createdAt: new Date().toISOString() });
    setIsRegenerating(false);
    pushToast({
      variant: 'success',
      title: 'Plan regenerated',
      message: 'A fresh 7-day Ayurvedic regimen has been prepared for you.',
    });
  };

  const handleSaveToggle = () => {
    toggleDietPlan(dietPlan);
    pushToast({
      variant: isPlanSaved ? 'info' : 'success',
      title: isPlanSaved ? 'Removed from vault' : 'Saved to vault',
      message: isPlanSaved
        ? 'This diet plan is no longer bookmarked.'
        : 'Your 7-day diet plan is now in the Saved Wellness Vault.',
    });
  };

  const handleDeleteMeal = (mealId: string) => {
    const updatedWeekly = dietPlan.weeklyPlan.map((d, idx) => {
      if (idx === selectedDayIndex) {
        return {
          ...d,
          meals: d.meals.filter((m) => m.id !== mealId),
        };
      }
      return d;
    });
    setDietPlan({ ...dietPlan, weeklyPlan: updatedWeekly });
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Title & Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs text-forest font-semibold mb-1">
            <Sparkles className="w-3.5 h-3.5 text-teal" />
            <span>Ayurvedic Ahara Intelligence</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">{dietPlan.title}</h1>
          <p className="text-xs sm:text-sm text-ink-muted mt-0.5">Budget-calibrated 7-day nutritional regimen tailored to pacify {dietPlan.targetDosha} bio-energy.</p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            size="sm"
            variant="outline"
            onClick={handleRegenerate}
            isLoading={isRegenerating}
            leftIcon={<RefreshCw className="w-4 h-4" />}
          >
            Regenerate
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={handleSaveToggle}
            leftIcon={<Bookmark className={`w-4 h-4 ${isPlanSaved ? 'fill-current' : ''}`} />}
          >
            {isPlanSaved ? 'Saved in Vault' : 'Save Plan'}
          </Button>
        </div>
      </div>

      {/* Plan Overview Banner */}
      <Card className="p-5 bg-white flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Badge variant="pitta" size="md">Target: {dietPlan.targetDosha} Balanced</Badge>
          <span className="text-xs text-ink-muted font-medium">Weekly Estimated Budget: ₹{dietPlan.budgetWeeklyINR}</span>
          {dietPlan.doctorVerified && (
            <Badge variant="success" size="sm">Doctor Verified</Badge>
          )}
        </div>
        <div className="text-xs text-ink-muted">
          <span>Daily Herbal Tea: </span>
          <span className="font-semibold text-ink">{currentDay.dailyHerbalTea}</span>
        </div>
      </Card>

      {/* Day Selector Pills */}
      <div className="flex overflow-x-auto gap-2 pb-2">
        {dietPlan.weeklyPlan.map((day, idx) => (
          <button
            key={day.dayName}
            onClick={() => setSelectedDayIndex(idx)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
              selectedDayIndex === idx
                ? 'bg-forest text-white shadow-earth-sm'
                : 'bg-white border border-surface-border text-ink hover:bg-surface-base'
            }`}
          >
            {day.dayName}
          </button>
        ))}
      </div>

      {/* Meals for Selected Day */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-ink">
            {currentDay.dayName} Schedule ({currentDay.meals.length} Meals)
          </h2>
          <span className="text-xs text-ink-muted font-medium">Total Daily: {currentDayCalories} kcal</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {currentDay.meals.map((meal) => (
            <Card key={meal.id} className="p-5 space-y-3 bg-white relative">
              <div className="flex items-center justify-between">
                <Badge variant={meal.timeSlot === 'Lunch' ? 'forest' : 'neutral'} size="sm">
                  {meal.timeSlot}
                </Badge>
                <button
                  onClick={() => handleDeleteMeal(meal.id)}
                  className="text-ink-muted hover:text-state-error p-1 rounded transition-colors"
                  title="Remove meal"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-ink">{meal.name}</h3>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">{meal.description}</p>
              </div>

              <div className="pt-2 border-t border-surface-border flex items-center justify-between text-xs text-ink-muted">
                <div className="flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-forest" />
                  <span>{meal.calories} kcal</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-ink-muted" />
                  <span>{meal.prepTimeMinutes} mins prep</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {meal.herbsUsed.map((h) => (
                  <span key={h} className="px-2 py-0.5 rounded bg-surface-highlight text-[10px] text-forest font-medium border border-mint/30">
                    +{h}
                  </span>
                ))}
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* Grocery List Module */}
      <Card className="p-6 space-y-4 bg-surface-base border border-surface-border">
        <div className="flex items-center gap-2">
          <UtensilsCrossed className="w-4 h-4 text-forest" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-ink">Recommended Weekly Grocery Basket</h3>
        </div>
        <p className="text-xs text-ink-muted">Staples needed to prepare this 7-day Ayurvedic regimen:</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
          {dietPlan.groceryList.map((item, idx) => (
            <div key={idx} className="p-2.5 bg-white rounded-xl border border-surface-border text-xs text-ink flex items-center gap-2 shadow-earth-sm">
              <CheckCircle2 className="w-3.5 h-3.5 text-forest shrink-0" />
              <span>{item}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
