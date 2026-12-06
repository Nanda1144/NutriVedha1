import React, { useMemo, useState } from 'react';
import { ChefHat, Clock, Eye, Search, Send, UtensilsCrossed, Users } from 'lucide-react';
import { Badge, Button, EmptyState, Modal, useToastStore } from '@shared';
import { useNutritionistStore } from '../../../store/useNutritionistStore';
import type { MealSlot, Recipe } from '../../../types';
import { MEAL_SLOTS, foodCategoryOptions, newId } from '../../../services/nutritionistMockData';
import { DemoNotice, PageHeader, SectionHeading, StatCard } from '../../../components/NutritionistUI';

const TAGS = ['All', 'Vegetarian', 'Vegan', 'High protein', 'Low calorie', 'Balanced meal', 'Regional'] as const;
const CATEGORY_OPTIONS = ['All', ...foodCategoryOptions] as const;

export const Recipes: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const recipes = useNutritionistStore((state) => state.recipes);
  const patients = useNutritionistStore((state) => state.patients);
  const dietPlans = useNutritionistStore((state) => state.dietPlans);
  const recommendRecipe = useNutritionistStore((state) => state.recommendRecipe);
  const updateDietPlan = useNutritionistStore((state) => state.updateDietPlan);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORY_OPTIONS)[number]>('All');
  const [tag, setTag] = useState<(typeof TAGS)[number]>('All');
  const [detail, setDetail] = useState<Recipe | null>(null);
  const [recommendTarget, setRecommendTarget] = useState<Recipe | null>(null);
  const [recommendPatientId, setRecommendPatientId] = useState('');
  const [addTarget, setAddTarget] = useState<Recipe | null>(null);
  const [targetPlanId, setTargetPlanId] = useState('');
  const [targetSlot, setTargetSlot] = useState<MealSlot>('lunch');
  const [working, setWorking] = useState(false);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return recipes.filter((recipe) => {
      const matchesSearch =
        !query ||
        recipe.name.toLowerCase().includes(query) ||
        recipe.ingredients.some((ingredient) => ingredient.toLowerCase().includes(query)) ||
        recipe.tags.some((item) => item.toLowerCase().includes(query));
      const matchesPreferences =
        tag === 'All' ||
        recipe.dietaryPreference.includes(tag as never) ||
        recipe.tags.includes(tag);
      return matchesSearch && matchesPreferences && (category === 'All' || recipe.category === category);
    });
  }, [recipes, search, category, tag]);

  const openRecommend = (recipe: Recipe) => {
    setRecommendTarget(recipe);
    setRecommendPatientId(patients[0]?.id ?? '');
  };

  const submitRecommend = (event: React.FormEvent) => {
    event.preventDefault();
    if (!recommendTarget || !recommendPatientId) return;
    setWorking(true);
    window.setTimeout(() => {
      recommendRecipe(recommendTarget.id, recommendPatientId);
      const patient = patients.find((item) => item.id === recommendPatientId);
      setWorking(false);
      setRecommendTarget(null);
      pushToast({
        variant: 'success',
        title: 'Recipe recommended',
        message: `${recommendTarget.name} was recommended to ${patient?.name ?? 'the patient'}.`,
      });
    }, 500);
  };

  const openAddToPlan = (recipe: Recipe) => {
    setAddTarget(recipe);
    setTargetPlanId(dietPlans[0]?.id ?? '');
    setTargetSlot('lunch');
  };

  const submitAddToPlan = (event: React.FormEvent) => {
    event.preventDefault();
    if (!addTarget) return;
    const plan = dietPlans.find((item) => item.id === targetPlanId);
    if (!plan) {
      pushToast({ variant: 'error', title: 'Select a diet plan', message: 'Create a diet plan before adding a recipe.' });
      return;
    }
    setWorking(true);
    window.setTimeout(() => {
      const item = {
        id: newId('meal'),
        foodName: addTarget.name,
        quantity: `${addTarget.servings} serving${addTarget.servings === 1 ? '' : 's'}`,
        servingSize: `${addTarget.servings} serving${addTarget.servings === 1 ? '' : 's'}`,
        calories: addTarget.calories,
        protein: addTarget.protein,
        carbs: addTarget.carbs,
        fat: addTarget.fat,
        fibre: addTarget.fibre,
        vitamins: 'See recipe',
        minerals: 'See recipe',
        instructions: addTarget.steps.join(' '),
        notes: `Added from recipe library. Prep ${addTarget.prepTimeMinutes} min.`,
      };
      updateDietPlan(plan.id, {
        meals: { ...plan.meals, [targetSlot]: [...plan.meals[targetSlot], item] },
      });
      setWorking(false);
      setAddTarget(null);
      pushToast({
        variant: 'success',
        title: 'Recipe added',
        message: `${addTarget.name} was added to ${plan.id}.`,
      });
    }, 500);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Food library"
        title="Recipe recommendations"
        description="Browse balanced recipes and recommend them to assigned patients or add them to diet plans."
        icon={<ChefHat className="w-5 h-5" />}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Recipes" value={recipes.length} icon={<ChefHat className="w-5 h-5" />} hint="Balanced meal ideas" />
        <StatCard label="High-protein recipes" value={recipes.filter((recipe) => recipe.tags.includes('High protein')).length} icon={<UtensilsCrossed className="w-5 h-5" />} tone="teal" />
        <StatCard label="Regional recipes" value={recipes.filter((recipe) => recipe.tags.includes('Regional')).length} icon={<Users className="w-5 h-5" />} tone="mint" />
      </div>

      <div className="earth-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search recipes or ingredients…"
              aria-label="Search recipes"
              className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
            />
          </div>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value as typeof category)}
            aria-label="Filter recipes by food category"
            className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none"
          >
            {CATEGORY_OPTIONS.map((item) => (
              <option key={item} value={item}>{item === 'All' ? 'All categories' : item}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Recipe preference filters">
          {TAGS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTag(item)}
              aria-pressed={tag === item}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer ${
                tag === item ? 'bg-forest text-white' : 'bg-surface-base text-ink-muted hover:text-forest'
              }`}
            >
              {item}
            </button>
          ))}
          <span className="ml-auto self-center text-[11px] text-ink-muted">{filtered.length} recipe{filtered.length === 1 ? '' : 's'}</span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<ChefHat className="w-8 h-8" />}
          title="No recipes match these filters"
          description="Try a different dietary preference, category or search term."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((recipe) => (
            <article key={recipe.id} className="earth-card p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded-lg bg-surface-base flex items-center justify-center text-2xl shrink-0" aria-hidden="true">{recipe.image}</div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink truncate">{recipe.name}</p>
                  <p className="text-[11px] text-ink-muted inline-flex items-center gap-2">
                    <Clock className="w-3 h-3" /> {recipe.prepTimeMinutes} min
                    <span>·</span> {recipe.servings} serving{recipe.servings === 1 ? '' : 's'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1">
                {recipe.tags.slice(0, 3).map((item) => (
                  <Badge key={item} variant="olive">{item}</Badge>
                ))}
              </div>

              <div className="grid grid-cols-5 gap-1 text-center text-[10px]">
                {[
                  ['kcal', recipe.calories],
                  ['P', `${recipe.protein}g`],
                  ['C', `${recipe.carbs}g`],
                  ['F', `${recipe.fat}g`],
                  ['Fibre', `${recipe.fibre}g`],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-md bg-surface-base py-1.5">
                    <p className="text-ink-muted">{label}</p>
                    <p className="font-semibold text-ink">{value}</p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-surface-border">
                <Button size="sm" variant="outline" leftIcon={<Eye className="w-3.5 h-3.5" />} onClick={() => setDetail(recipe)}>View recipe</Button>
                <Button size="sm" leftIcon={<Send className="w-3.5 h-3.5" />} onClick={() => openRecommend(recipe)}>Recommend</Button>
                <Button size="sm" variant="ghost" leftIcon={<UtensilsCrossed className="w-3.5 h-3.5" />} onClick={() => openAddToPlan(recipe)}>Add to plan</Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <DemoNotice compact>
        Recipes and nutrition values are demonstration content. Recommendations update local mock notifications only.
      </DemoNotice>

      <Modal isOpen={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.name ?? 'Recipe'} description="Ingredients, preparation steps and nutrition." maxWidth="lg">
        {detail && (
          <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-lg bg-surface-base flex items-center justify-center text-3xl" aria-hidden="true">{detail.image}</div>
              <div>
                <p className="text-sm font-semibold text-ink">{detail.name}</p>
                <p className="text-[11px] text-ink-muted">{detail.category} · {detail.prepTimeMinutes} min · {detail.servings} servings</p>
              </div>
            </div>
            <div className="grid grid-cols-5 gap-2 text-center text-xs">
              {[
                ['Calories', `${detail.calories}`],
                ['Protein', `${detail.protein}g`],
                ['Carbs', `${detail.carbs}g`],
                ['Fat', `${detail.fat}g`],
                ['Fibre', `${detail.fibre}g`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md bg-surface-base p-2">
                  <p className="text-[10px] text-ink-muted">{label}</p>
                  <p className="font-semibold text-ink">{value}</p>
                </div>
              ))}
            </div>
            <div>
              <SectionHeading title="Ingredients" />
              <ul className="mt-2 space-y-1 text-xs text-ink">
                {detail.ingredients.map((ingredient) => (
                  <li key={ingredient} className="flex items-start gap-2"><span className="w-1.5 h-1.5 rounded-full bg-teal mt-1.5 shrink-0" /> {ingredient}</li>
                ))}
              </ul>
            </div>
            <div>
              <SectionHeading title="Preparation steps" />
              <ol className="mt-2 space-y-1.5 text-xs text-ink list-decimal list-inside">
                {detail.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setDetail(null)}>Close</Button>
              <Button size="sm" variant="outline" onClick={() => { const recipe = detail; setDetail(null); openAddToPlan(recipe); }}>Add to plan</Button>
              <Button size="sm" onClick={() => { const recipe = detail; setDetail(null); openRecommend(recipe); }}>Recommend to patient</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={Boolean(recommendTarget)} onClose={() => setRecommendTarget(null)} title={`Recommend ${recommendTarget?.name ?? 'recipe'}`} description="Select an assigned patient for this recommendation." maxWidth="md">
        {recommendTarget && (
          <form onSubmit={submitRecommend} className="space-y-3">
            <div>
              <label htmlFor="recommend-patient" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Assigned patient</label>
              <select id="recommend-patient" value={recommendPatientId} onChange={(event) => setRecommendPatientId(event.target.value)} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
                {patients.map((patient) => (
                  <option key={patient.id} value={patient.id}>{patient.name} · {patient.referenceId}</option>
                ))}
              </select>
            </div>
            <p className="text-[11px] text-ink-muted">The recommendation is recorded as a mock notification and does not send a real message.</p>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setRecommendTarget(null)}>Cancel</Button>
              <Button type="submit" size="sm" isLoading={working}>Send recommendation</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={Boolean(addTarget)} onClose={() => setAddTarget(null)} title={`Add ${addTarget?.name ?? 'recipe'} to a diet plan`} description="Append the recipe to a meal slot." maxWidth="md">
        {addTarget && (
          <form onSubmit={submitAddToPlan} className="space-y-3">
            <div>
              <label htmlFor="recipe-plan" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Diet plan</label>
              <select id="recipe-plan" value={targetPlanId} onChange={(event) => setTargetPlanId(event.target.value)} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
                <option value="">Select a plan</option>
                {dietPlans.map((plan) => (
                  <option key={plan.id} value={plan.id}>{plan.id} · {plan.patientName}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="recipe-slot" className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Meal slot</label>
              <select id="recipe-slot" value={targetSlot} onChange={(event) => setTargetSlot(event.target.value as MealSlot)} className="mt-1 w-full rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink">
                {MEAL_SLOTS.map((slot) => (
                  <option key={slot.key} value={slot.key}>{slot.label}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setAddTarget(null)}>Cancel</Button>
              <Button type="submit" size="sm" isLoading={working}>Add recipe</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
