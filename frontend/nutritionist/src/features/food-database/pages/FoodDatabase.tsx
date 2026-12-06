import React, { useMemo, useState } from 'react';
import { Apple, Eye, Pencil, Plus, Search, UtensilsCrossed } from 'lucide-react';
import { Badge, Button, EmptyState, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type { Food, FoodCategory, MealSlot } from '../../../types';
import { MEAL_SLOTS, foodCategoryOptions, newId } from '../../../services/nutritionistMockData';
import { DemoNotice, PageHeader, SectionHeading, StatCard } from '../../../components/NutritionistUI';

const CATEGORY_OPTIONS = ['All', ...foodCategoryOptions] as const;

const emptyFood = (): Omit<Food, 'id'> => ({
  name: '',
  image: '🍽️',
  category: 'Vegetables',
  servingSize: '100 g',
  calories: 0,
  protein: 0,
  carbs: 0,
  fat: 0,
  fibre: 0,
  vitamins: '',
  minerals: '',
  custom: true,
});

export const FoodDatabase: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const foods = useNutritionistStore((state) => state.foods);
  const dietPlans = useNutritionistStore((state) => state.dietPlans);
  const addFood = useNutritionistStore((state) => state.addFood);
  const updateFood = useNutritionistStore((state) => state.updateFood);
  const updateDietPlan = useNutritionistStore((state) => state.updateDietPlan);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORY_OPTIONS)[number]>('All');
  const [maxCalories, setMaxCalories] = useState('');
  const [minProtein, setMinProtein] = useState('');
  const [detail, setDetail] = useState<Food | null>(null);
  const [foodFormOpen, setFoodFormOpen] = useState(false);
  const [editingFoodId, setEditingFoodId] = useState<string | null>(null);
  const [foodDraft, setFoodDraft] = useState<Omit<Food, 'id'>>(emptyFood());
  const [formError, setFormError] = useState('');
  const [addTarget, setAddTarget] = useState<Food | null>(null);
  const [targetPlanId, setTargetPlanId] = useState('');
  const [targetSlot, setTargetSlot] = useState<MealSlot>('breakfast');
  const [targetQuantity, setTargetQuantity] = useState('100 g');
  const [adding, setAdding] = useState(false);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return foods.filter((food) => {
      return (
        (!query || food.name.toLowerCase().includes(query)) &&
        (category === 'All' || food.category === category) &&
        (!maxCalories || food.calories <= Number(maxCalories)) &&
        (!minProtein || food.protein >= Number(minProtein))
      );
    });
  }, [foods, search, category, maxCalories, minProtein]);

  const openCreate = () => {
    setEditingFoodId(null);
    setFoodDraft(emptyFood());
    setFormError('');
    setFoodFormOpen(true);
  };

  const openEdit = (food: Food) => {
    const { id, ...rest } = food;
    setEditingFoodId(id);
    setFoodDraft(rest);
    setFormError('');
    setFoodFormOpen(true);
  };

  const saveFood = (event: React.FormEvent) => {
    event.preventDefault();
    if (!foodDraft.name.trim()) {
      setFormError('Food name is required.');
      return;
    }
    if (editingFoodId) {
      updateFood(editingFoodId, foodDraft);
      pushToast({ variant: 'success', title: 'Food updated', message: `${foodDraft.name} was updated.` });
    } else {
      addFood(foodDraft);
      pushToast({ variant: 'success', title: 'Custom food created', message: `${foodDraft.name} was added to the demo database.` });
    }
    setFoodFormOpen(false);
  };

  const openAddToPlan = (food: Food) => {
    setAddTarget(food);
    setTargetPlanId(dietPlans[0]?.id ?? '');
    setTargetSlot('breakfast');
    setTargetQuantity(food.servingSize);
  };

  const addToPlan = (event: React.FormEvent) => {
    event.preventDefault();
    if (!addTarget) return;
    const plan = dietPlans.find((item) => item.id === targetPlanId);
    if (!plan) {
      pushToast({ variant: 'error', title: 'Select a diet plan', message: 'Create a plan before adding foods.' });
      return;
    }
    setAdding(true);
    window.setTimeout(() => {
      const item = {
        id: newId('meal'),
        foodName: addTarget.name,
        quantity: targetQuantity || addTarget.servingSize,
        servingSize: addTarget.servingSize,
        calories: addTarget.calories,
        protein: addTarget.protein,
        carbs: addTarget.carbs,
        fat: addTarget.fat,
        fibre: addTarget.fibre,
        vitamins: addTarget.vitamins,
        minerals: addTarget.minerals,
        instructions: '',
        notes: 'Added from food database',
      };
      updateDietPlan(plan.id, {
        meals: { ...plan.meals, [targetSlot]: [...plan.meals[targetSlot], item] },
      });
      setAdding(false);
      setAddTarget(null);
      pushToast({
        variant: 'success',
        title: 'Added to diet plan',
        message: `${addTarget.name} was added to ${plan.id} (${targetSlot}).`,
      });
    }, 500);
  };

  const customCount = foods.filter((food) => food.custom).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Food library"
        title="Food & nutrition database"
        description="Search realistic demo foods, compare nutrition values and add items to patient diet plans."
        icon={<Apple className="w-5 h-5" />}
        actions={<Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>Create custom food</Button>}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Food items" value={foods.length} icon={<Apple className="w-5 h-5" />} hint="Across all categories" />
        <StatCard label="Categories" value={foodCategoryOptions.length} icon={<UtensilsCrossed className="w-5 h-5" />} tone="teal" />
        <StatCard label="Custom entries" value={customCount} icon={<Pencil className="w-5 h-5" />} tone="mint" hint="Created in this demo" />
      </div>

      <div className="earth-card p-4 space-y-2.5">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search foods…"
              aria-label="Search foods"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
            />
          </div>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value as typeof category)}
            aria-label="Filter by food category"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            {CATEGORY_OPTIONS.map((item) => (
              <option key={item} value={item}>{item === 'All' ? 'All categories' : item}</option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-[11px] text-ink-muted">
            Max kcal
            <input
              type="number"
              min={0}
              value={maxCalories}
              onChange={(event) => setMaxCalories(event.target.value)}
              className="w-24 rounded-md border border-surface-border bg-white px-2 py-2 text-xs text-ink focus:border-teal focus:outline-none"
              aria-label="Maximum calories"
            />
          </label>
          <label className="flex items-center gap-2 text-[11px] text-ink-muted">
            Min protein (g)
            <input
              type="number"
              min={0}
              value={minProtein}
              onChange={(event) => setMinProtein(event.target.value)}
              className="w-24 rounded-md border border-surface-border bg-white px-2 py-2 text-xs text-ink focus:border-teal focus:outline-none"
              aria-label="Minimum protein"
            />
          </label>
        </div>
        <p className="text-[11px] text-ink-muted">{filtered.length} food item{filtered.length === 1 ? '' : 's'} shown</p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Apple className="w-8 h-8" />}
          title="No foods match these filters"
          description="Try a different category, calorie ceiling or protein minimum."
          actionLabel="Create custom food"
          onAction={openCreate}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((food) => (
            <article key={food.id} className="earth-card p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded-lg bg-surface-base flex items-center justify-center text-2xl shrink-0" aria-hidden="true">
                  {food.image}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink truncate">{food.name}</p>
                  <p className="text-[11px] text-ink-muted">{food.category} · {food.servingSize}</p>
                </div>
                {food.custom && <Badge variant="olive">Custom</Badge>}
              </div>

              <div className="grid grid-cols-5 gap-1 text-center text-[10px]">
                {[
                  ['kcal', food.calories],
                  ['P', `${food.protein}g`],
                  ['C', `${food.carbs}g`],
                  ['F', `${food.fat}g`],
                  ['Fibre', `${food.fibre}g`],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-md bg-surface-base py-1.5">
                    <p className="text-ink-muted">{label}</p>
                    <p className="font-semibold text-ink">{value}</p>
                  </div>
                ))}
              </div>

              <p className="text-[10px] text-ink-muted leading-snug">Vitamins: {food.vitamins || '—'} · Minerals: {food.minerals || '—'}</p>

              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-surface-border">
                <Button size="sm" variant="outline" leftIcon={<Eye className="w-3.5 h-3.5" />} onClick={() => setDetail(food)}>Details</Button>
                <Button size="sm" leftIcon={<UtensilsCrossed className="w-3.5 h-3.5" />} onClick={() => openAddToPlan(food)}>Add to plan</Button>
                {food.custom && (
                  <Button size="sm" variant="ghost" leftIcon={<Pencil className="w-3.5 h-3.5" />} onClick={() => openEdit(food)}>Edit</Button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <DemoNotice compact>
        Nutrition values are realistic demonstration figures, not a validated food composition database. Always
        confirm with a qualified nutrition professional before clinical use.
      </DemoNotice>

      <Modal isOpen={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.name ?? 'Food details'} description="Detailed demonstration nutrition values." maxWidth="md">
        {detail && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-lg bg-surface-base flex items-center justify-center text-3xl" aria-hidden="true">{detail.image}</div>
              <div>
                <p className="text-sm font-semibold text-ink">{detail.name}</p>
                <p className="text-[11px] text-ink-muted">{detail.category} · {detail.servingSize}</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {[
                ['Calories', `${detail.calories} kcal`],
                ['Protein', `${detail.protein} g`],
                ['Carbohydrates', `${detail.carbs} g`],
                ['Fat', `${detail.fat} g`],
                ['Fibre', `${detail.fibre} g`],
                ['Serving', detail.servingSize],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md bg-surface-base p-2">
                  <p className="text-[10px] text-ink-muted">{label}</p>
                  <p className="font-semibold text-ink">{value}</p>
                </div>
              ))}
            </div>
            <div className="text-xs space-y-1">
              <p><span className="text-ink-muted">Vitamins:</span> {detail.vitamins || '—'}</p>
              <p><span className="text-ink-muted">Minerals:</span> {detail.minerals || '—'}</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setDetail(null)}>Close</Button>
              <Button size="sm" onClick={() => { const food = detail; setDetail(null); openAddToPlan(food); }}>Add to diet plan</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={foodFormOpen} onClose={() => setFoodFormOpen(false)} title={editingFoodId ? 'Edit custom food' : 'Create custom food'} description="Custom entries are stored in local mock state." maxWidth="lg">
        <form onSubmit={saveFood} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="food-name" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Food name</label>
              <input id="food-name" value={foodDraft.name} onChange={(event) => setFoodDraft((prev) => ({ ...prev, name: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none" />
            </div>
            <div>
              <label htmlFor="food-category" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Category</label>
              <select id="food-category" value={foodDraft.category} onChange={(event) => setFoodDraft((prev) => ({ ...prev, category: event.target.value as FoodCategory }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
                {foodCategoryOptions.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="food-serving" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Serving size</label>
              <input id="food-serving" value={foodDraft.servingSize} onChange={(event) => setFoodDraft((prev) => ({ ...prev, servingSize: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none" />
            </div>
            {(
              [
                ['calories', 'Calories'],
                ['protein', 'Protein (g)'],
                ['carbs', 'Carbs (g)'],
                ['fat', 'Fat (g)'],
                ['fibre', 'Fibre (g)'],
              ] as Array<['calories' | 'protein' | 'carbs' | 'fat' | 'fibre', string]>
            ).map(([key, label]) => (
              <div key={key}>
                <label htmlFor={`food-${key}`} className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">{label}</label>
                <input id={`food-${key}`} type="number" min={0} value={foodDraft[key] as number} onChange={(event) => setFoodDraft((prev) => ({ ...prev, [key]: Number(event.target.value) || 0 } as Omit<Food, 'id'>))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none" />
              </div>
            ))}
            <div>
              <label htmlFor="food-image" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Icon / emoji</label>
              <input id="food-image" value={foodDraft.image} onChange={(event) => setFoodDraft((prev) => ({ ...prev, image: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none" />
            </div>
            <div>
              <label htmlFor="food-vitamins" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Vitamins</label>
              <input id="food-vitamins" value={foodDraft.vitamins} onChange={(event) => setFoodDraft((prev) => ({ ...prev, vitamins: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none" placeholder="A, C, B-complex" />
            </div>
            <div>
              <label htmlFor="food-minerals" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Minerals</label>
              <input id="food-minerals" value={foodDraft.minerals} onChange={(event) => setFoodDraft((prev) => ({ ...prev, minerals: event.target.value }))} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none" placeholder="Iron, Calcium" />
            </div>
          </div>
          {formError && <p className="text-xs text-state-error font-medium">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setFoodFormOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm">{editingFoodId ? 'Save changes' : 'Create food'}</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(addTarget)} onClose={() => setAddTarget(null)} title={`Add ${addTarget?.name ?? 'food'} to a diet plan`} description="The item is appended to the selected meal slot." maxWidth="md">
        {addTarget && (
          <form onSubmit={addToPlan} className="space-y-3">
            <div>
              <label htmlFor="target-plan" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Diet plan</label>
              <select id="target-plan" value={targetPlanId} onChange={(event) => setTargetPlanId(event.target.value)} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
                <option value="">Select a plan</option>
                {dietPlans.map((plan) => (
                  <option key={plan.id} value={plan.id}>{plan.id} · {plan.patientName}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="target-slot" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Meal slot</label>
                <select id="target-slot" value={targetSlot} onChange={(event) => setTargetSlot(event.target.value as MealSlot)} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
                  {MEAL_SLOTS.map((slot) => (
                    <option key={slot.key} value={slot.key}>{slot.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="target-quantity" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Quantity</label>
                <input id="target-quantity" value={targetQuantity} onChange={(event) => setTargetQuantity(event.target.value)} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink" />
              </div>
            </div>
            <p className="text-[11px] text-ink-muted">{addTarget.calories} kcal · {addTarget.protein}g protein per {addTarget.servingSize}</p>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setAddTarget(null)}>Cancel</Button>
              <Button type="submit" size="sm" isLoading={adding}>Add to plan</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
