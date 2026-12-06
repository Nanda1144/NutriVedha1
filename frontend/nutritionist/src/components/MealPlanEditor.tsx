import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2, UtensilsCrossed } from 'lucide-react';
import type { DailyTargets, Food, MealItem, MealMap, MealSlot } from '../types';
import { MEAL_SLOTS, newId, sumMeals } from '../services/nutritionistMockData';

interface MealPlanEditorProps {
  meals: MealMap;
  onChange: (meals: MealMap) => void;
  targets?: DailyTargets;
  onTargetsChange?: (targets: DailyTargets) => void;
  foods?: Food[];
  showTargets?: boolean;
}

const blankItem = (): MealItem => ({
  id: newId('meal'),
  foodName: '',
  quantity: '1 serving',
  servingSize: '1 bowl',
  calories: 0,
  protein: 0,
  carbs: 0,
  fat: 0,
  fibre: 0,
  vitamins: '',
  minerals: '',
  instructions: '',
  notes: '',
});

const inputClass =
  'w-full rounded-md border border-surface-border bg-white px-2.5 py-1.5 text-xs text-ink focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal';

const labelClass = 'text-[10px] font-semibold uppercase tracking-wider text-ink-muted';

export const MealPlanEditor: React.FC<MealPlanEditorProps> = ({
  meals,
  onChange,
  targets,
  onTargetsChange,
  foods = [],
  showTargets = true,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const totals = sumMeals(meals);

  const updateSlot = (slot: MealSlot, items: MealItem[]) => onChange({ ...meals, [slot]: items });

  const patchItem = (slot: MealSlot, id: string, patch: Partial<MealItem>) =>
    updateSlot(
      slot,
      meals[slot].map((item) => (item.id === id ? { ...item, ...patch } : item))
    );

  const addBlank = (slot: MealSlot) => updateSlot(slot, [...meals[slot], blankItem()]);

  const addFood = (slot: MealSlot, foodId: string) => {
    const food = foods.find((item) => item.id === foodId);
    if (!food) return;
    updateSlot(slot, [
      ...meals[slot],
      {
        id: newId('meal'),
        foodName: food.name,
        quantity: food.servingSize,
        servingSize: food.servingSize,
        calories: food.calories,
        protein: food.protein,
        carbs: food.carbs,
        fat: food.fat,
        fibre: food.fibre,
        vitamins: food.vitamins,
        minerals: food.minerals,
        instructions: '',
        notes: 'Added from food database',
      },
    ]);
  };

  const removeItem = (slot: MealSlot, id: string) =>
    updateSlot(
      slot,
      meals[slot].filter((item) => item.id !== id)
    );

  const patchTarget = (key: keyof DailyTargets, value: number) => {
    if (!targets || !onTargetsChange) return;
    onTargetsChange({ ...targets, [key]: value });
  };

  return (
    <div className="space-y-5">
      {showTargets && targets && onTargetsChange && (
        <div className="rounded-xl border border-surface-border bg-surface-base/60 p-4">
          <p className="text-xs font-semibold text-ink mb-3">Daily nutritional targets</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {(
              [
                ['calories', 'Calories', 'kcal'],
                ['protein', 'Protein', 'g'],
                ['carbs', 'Carbs', 'g'],
                ['fat', 'Fat', 'g'],
                ['fibre', 'Fibre', 'g'],
                ['waterLitres', 'Water', 'L'],
              ] as Array<[keyof DailyTargets, string, string]>
            ).map(([key, label, unit]) => (
              <div key={key}>
                <label className={labelClass} htmlFor={`target-${key}`}>
                  {label} ({unit})
                </label>
                <input
                  id={`target-${key}`}
                  type="number"
                  min={0}
                  step={key === 'waterLitres' ? 0.1 : 1}
                  value={targets[key]}
                  onChange={(event) => patchTarget(key, Number(event.target.value) || 0)}
                  className={`${inputClass} mt-1`}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-4">
        {MEAL_SLOTS.map((slot) => {
          const items = meals[slot.key];
          const slotTotals = items.reduce(
            (acc, item) => ({
              calories: acc.calories + item.calories,
              protein: acc.protein + item.protein,
            }),
            { calories: 0, protein: 0 }
          );

          return (
            <div key={slot.key} className="rounded-xl border border-surface-border bg-white overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-3 bg-surface-base/60 border-b border-surface-border">
                <div className="flex items-center gap-2">
                  <UtensilsCrossed className="w-4 h-4 text-teal" />
                  <p className="text-sm font-semibold text-ink">{slot.label}</p>
                  <span className="text-[11px] text-ink-muted">
                    {items.length} item{items.length === 1 ? '' : 's'} · {slotTotals.calories} kcal ·{' '}
                    {slotTotals.protein}g protein
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {foods.length > 0 && (
                    <select
                      aria-label={`Add food to ${slot.label} from database`}
                      value=""
                      onChange={(event) => {
                        if (event.target.value) addFood(slot.key, event.target.value);
                      }}
                      className="rounded-md border border-surface-border bg-white px-2 py-1.5 text-[11px] text-ink focus:border-teal focus:outline-none"
                    >
                      <option value="">Add from food database…</option>
                      {foods.map((food) => (
                        <option key={food.id} value={food.id}>
                          {food.name} ({food.calories} kcal)
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => addBlank(slot.key)}
                    className="inline-flex items-center gap-1 rounded-md bg-forest px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-forest-hover cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add item
                  </button>
                </div>
              </div>

              {items.length === 0 ? (
                <p className="px-4 py-4 text-xs text-ink-muted">
                  No foods added yet. Add a custom item or pick one from the food database.
                </p>
              ) : (
                <ul className="divide-y divide-surface-border">
                  {items.map((item) => {
                    const isOpen = expanded[item.id] ?? false;
                    return (
                      <li key={item.id} className="px-4 py-3">
                        <div className="flex items-start gap-2">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-ink truncate">
                              {item.foodName || 'Untitled food item'}
                            </p>
                            <p className="text-[11px] text-ink-muted">
                              {item.quantity} · {item.servingSize} · {item.calories} kcal · {item.protein}g P ·{' '}
                              {item.carbs}g C · {item.fat}g F · {item.fibre}g fibre
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setExpanded((prev) => ({ ...prev, [item.id]: !isOpen }))}
                            className="p-1.5 rounded-md text-ink-muted hover:bg-surface-base cursor-pointer"
                            aria-label={isOpen ? 'Collapse meal item' : 'Expand meal item'}
                            aria-expanded={isOpen}
                          >
                            {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeItem(slot.key, item.id)}
                            className="p-1.5 rounded-md text-state-error hover:bg-red-50 cursor-pointer"
                            aria-label={`Remove ${item.foodName || 'meal item'}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {isOpen && (
                          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                            <div className="sm:col-span-2">
                              <label className={labelClass} htmlFor={`food-${item.id}`}>
                                Food name
                              </label>
                              <input
                                id={`food-${item.id}`}
                                value={item.foodName}
                                onChange={(event) => patchItem(slot.key, item.id, { foodName: event.target.value })}
                                className={`${inputClass} mt-1`}
                                placeholder="e.g. Vegetable poha"
                              />
                            </div>
                            <div>
                              <label className={labelClass} htmlFor={`qty-${item.id}`}>
                                Quantity
                              </label>
                              <input
                                id={`qty-${item.id}`}
                                value={item.quantity}
                                onChange={(event) => patchItem(slot.key, item.id, { quantity: event.target.value })}
                                className={`${inputClass} mt-1`}
                              />
                            </div>
                            <div>
                              <label className={labelClass} htmlFor={`serving-${item.id}`}>
                                Serving size
                              </label>
                              <input
                                id={`serving-${item.id}`}
                                value={item.servingSize}
                                onChange={(event) => patchItem(slot.key, item.id, { servingSize: event.target.value })}
                                className={`${inputClass} mt-1`}
                              />
                            </div>
                            {(
                              [
                                ['calories', 'Calories'],
                                ['protein', 'Protein (g)'],
                                ['carbs', 'Carbs (g)'],
                                ['fat', 'Fat (g)'],
                                ['fibre', 'Fibre (g)'],
                              ] as Array<[keyof MealItem, string]>
                            ).map(([key, label]) => (
                              <div key={key}>
                                <label className={labelClass} htmlFor={`${key}-${item.id}`}>
                                  {label}
                                </label>
                                <input
                                  id={`${key}-${item.id}`}
                                  type="number"
                                  min={0}
                                  value={item[key] as number}
                                  onChange={(event) =>
                                    patchItem(slot.key, item.id, {
                                      [key]: Number(event.target.value) || 0,
                                    } as Partial<MealItem>)
                                  }
                                  className={`${inputClass} mt-1`}
                                />
                              </div>
                            ))}
                            <div>
                              <label className={labelClass} htmlFor={`vits-${item.id}`}>
                                Vitamins
                              </label>
                              <input
                                id={`vits-${item.id}`}
                                value={item.vitamins}
                                onChange={(event) => patchItem(slot.key, item.id, { vitamins: event.target.value })}
                                className={`${inputClass} mt-1`}
                                placeholder="A, C, B-complex"
                              />
                            </div>
                            <div>
                              <label className={labelClass} htmlFor={`mins-${item.id}`}>
                                Minerals
                              </label>
                              <input
                                id={`mins-${item.id}`}
                                value={item.minerals}
                                onChange={(event) => patchItem(slot.key, item.id, { minerals: event.target.value })}
                                className={`${inputClass} mt-1`}
                                placeholder="Iron, Calcium"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className={labelClass} htmlFor={`instr-${item.id}`}>
                                Preparation instructions
                              </label>
                              <textarea
                                id={`instr-${item.id}`}
                                value={item.instructions}
                                onChange={(event) => patchItem(slot.key, item.id, { instructions: event.target.value })}
                                rows={2}
                                className={`${inputClass} mt-1`}
                                placeholder="Steam, grill or sauté; keep oil minimal."
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className={labelClass} htmlFor={`notes-${item.id}`}>
                                Meal notes
                              </label>
                              <input
                                id={`notes-${item.id}`}
                                value={item.notes}
                                onChange={(event) => patchItem(slot.key, item.id, { notes: event.target.value })}
                                className={`${inputClass} mt-1`}
                                placeholder="Substitutions, allergens, timing notes."
                              />
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-surface-border bg-white p-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
          <span className="font-semibold text-ink">Plan totals</span>
          <span className="text-ink-muted">
            Calories <span className="font-semibold text-ink">{totals.calories}</span>
            {targets ? ` / ${targets.calories}` : ''}
          </span>
          <span className="text-ink-muted">
            Protein <span className="font-semibold text-ink">{totals.protein}g</span>
            {targets ? ` / ${targets.protein}g` : ''}
          </span>
          <span className="text-ink-muted">
            Carbs <span className="font-semibold text-ink">{totals.carbs}g</span>
          </span>
          <span className="text-ink-muted">
            Fat <span className="font-semibold text-ink">{totals.fat}g</span>
          </span>
          <span className="text-ink-muted">
            Fibre <span className="font-semibold text-ink">{totals.fibre}g</span>
          </span>
        </div>
      </div>
    </div>
  );
};
