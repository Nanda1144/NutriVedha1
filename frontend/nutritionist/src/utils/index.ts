import type { DietPlan, MealMap, MealSlot } from '../types';
import { MEAL_SLOTS, formatDate } from '../services/nutritionistMockData';

export const classNames = (...values: Array<string | false | null | undefined>) =>
  values.filter(Boolean).join(' ');

export const titleCase = (value: string) =>
  value
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (char) => char.toUpperCase())
    .trim();

export const printHtml = (title: string, body: string) => {
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) return;
  win.document.write(`<!doctype html><html><head><title>${title}</title>
    <style>
      body { font-family: Inter, Arial, sans-serif; color: #202820; padding: 32px; }
      h1 { color: #174D3A; font-size: 22px; }
      h2 { font-size: 16px; margin-top: 24px; border-bottom: 1px solid #E4E8DF; padding-bottom: 6px; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; }
      th, td { border: 1px solid #E4E8DF; padding: 6px 8px; font-size: 12px; text-align: left; }
      th { background: #E7EFE8; }
      .muted { color: #566157; font-size: 12px; }
    </style></head><body>${body}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
};

export const printDietPlan = (plan: DietPlan) => {
  const rows = MEAL_SLOTS.map((slot) => {
    const items = plan.meals[slot.key];
    if (!items.length) return '';
    return `<h2>${slot.label}</h2>
      <table>
        <thead><tr><th>Food</th><th>Qty</th><th>Calories</th><th>Protein</th><th>Carbs</th><th>Fat</th><th>Fibre</th></tr></thead>
        <tbody>${items
          .map(
            (item) =>
              `<tr><td>${item.foodName}<div class="muted">${item.instructions || ''}</div></td><td>${item.quantity}</td><td>${item.calories}</td><td>${item.protein}g</td><td>${item.carbs}g</td><td>${item.fat}g</td><td>${item.fibre}g</td></tr>`
          )
          .join('')}</tbody>
      </table>`;
  }).join('');

  printHtml(
    `Diet plan ${plan.id}`,
    `<h1>NutriVedha Diet Plan</h1>
     <p><strong>Patient:</strong> ${plan.patientName} &nbsp; <strong>Plan:</strong> ${plan.id} &nbsp; <strong>Goal:</strong> ${plan.goal}</p>
     <p><strong>Status:</strong> ${plan.status} &nbsp; <strong>Updated:</strong> ${formatDate(plan.updatedAt)}</p>
     <p class="muted">Daily targets: ${plan.targets.calories} kcal · ${plan.targets.protein}g protein · ${plan.targets.carbs}g carbs · ${plan.targets.fat}g fat · ${plan.targets.fibre}g fibre · ${plan.targets.waterLitres}L water</p>
     <p class="muted">${plan.notes}</p>
     ${rows}
     <p class="muted">Demonstration plan generated for frontend review. Not a medical prescription.</p>`
  );
};

export const exportPlanAsText = (plan: DietPlan) => {
  const lines: string[] = [
    `NutriVedha Diet Plan ${plan.id}`,
    `Patient: ${plan.patientName}`,
    `Goal: ${plan.goal}`,
    `Status: ${plan.status}`,
    `Targets: ${plan.targets.calories} kcal, ${plan.targets.protein}g protein, ${plan.targets.carbs}g carbs, ${plan.targets.fat}g fat, ${plan.targets.fibre}g fibre`,
    '',
  ];
  MEAL_SLOTS.forEach((slot) => {
    const items = plan.meals[slot.key];
    if (!items.length) return;
    lines.push(`${slot.label}:`);
    items.forEach((item) => {
      lines.push(`  - ${item.foodName} (${item.quantity}) — ${item.calories} kcal`);
    });
    lines.push('');
  });
  return lines.join('\n');
};

export const totalMealItems = (meals: MealMap) =>
  (Object.keys(meals) as MealSlot[]).reduce((total, slot) => total + meals[slot].length, 0);

export const toDateInputValue = (date: Date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};
