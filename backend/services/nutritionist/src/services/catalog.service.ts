import { badRequest, db, notFound } from '@nutrivedha/shared';
import {
  assertUuid,
  auditEvent,
  getAssignedPatient,
  getNutritionistRecipientId,
  isUuid,
  isoString,
  parseStringArray,
  resolveNutritionistRow,
  sendNotification,
  toNumber,
} from '../helpers.js';

const NUTRIENT_FIELDS = ['calories', 'protein', 'carbs', 'fat', 'fibre'] as const;

export function mapFood(row: Record<string, any>) {
  return {
    id: row.id,
    name: row.name,
    sanskritName: row.sanskrit_name ?? undefined,
    image: row.image_url ?? '',
    imageUrl: row.image_url ?? undefined,
    category: row.category,
    servingSize: row.serving_size ?? '100g',
    calories: toNumber(row.calories, 0),
    protein: toNumber(row.protein, 0),
    carbs: toNumber(row.carbs, 0),
    fat: toNumber(row.fat, 0),
    fibre: toNumber(row.fibre, 0),
    vitamins: row.vitamins ?? '',
    minerals: row.minerals ?? '',
    ayurvedicProperties: row.ayurvedic_properties ?? undefined,
    nutritionalFacts: row.nutritional_facts ?? undefined,
    therapeuticUses: Array.isArray(row.therapeutic_uses) ? row.therapeutic_uses : [],
    relatedRecipes: Array.isArray(row.related_recipes) ? row.related_recipes : [],
    custom: Boolean(row.is_custom),
    isCustom: Boolean(row.is_custom),
  };
}

function validateNutrients(source: Record<string, any>, base?: Record<string, any>) {
  const result: Record<string, number> = {};
  for (const field of NUTRIENT_FIELDS) {
    const value = source[field] !== undefined ? toNumber(source[field], 0) : toNumber(base?.[field], 0);
    if (value < 0) throw badRequest(`${field} must be non-negative.`);
    result[field] = value;
  }
  return result;
}

function foodPayload(body: Record<string, any>, base?: Record<string, any>): Record<string, any> {
  const name = String(body.name ?? base?.name ?? '').trim();
  if (!name) throw badRequest('Food name is required.');
  const nutrients = validateNutrients(body, base);
  const payload: Record<string, any> = {
    name,
    sanskrit_name: body.sanskritName !== undefined ? String(body.sanskritName) : body.sanskrit_name !== undefined ? String(body.sanskrit_name) : (base?.sanskrit_name ?? null),
    image_url: body.image !== undefined ? String(body.image) : body.imageUrl !== undefined ? String(body.imageUrl) : body.image_url !== undefined ? String(body.image_url) : (base?.image_url ?? null),
    category: String(body.category ?? base?.category ?? 'Fruits'),
    serving_size: String(body.servingSize ?? body.serving_size ?? base?.serving_size ?? '100g'),
    ...nutrients,
    vitamins: body.vitamins !== undefined ? String(body.vitamins) : (base?.vitamins ?? ''),
    minerals: body.minerals !== undefined ? String(body.minerals) : (base?.minerals ?? ''),
    ayurvedic_properties: body.ayurvedicProperties !== undefined ? body.ayurvedicProperties : body.ayurvedic_properties !== undefined ? body.ayurvedic_properties : (base?.ayurvedic_properties ?? null),
    nutritional_facts: body.nutritionalFacts !== undefined ? body.nutritionalFacts : body.nutritional_facts !== undefined ? body.nutritional_facts : (base?.nutritional_facts ?? null),
    therapeutic_uses: body.therapeuticUses !== undefined ? parseStringArray(body.therapeuticUses) : body.therapeutic_uses !== undefined ? parseStringArray(body.therapeutic_uses) : (base?.therapeutic_uses ?? []),
    related_recipes: body.relatedRecipes !== undefined ? parseStringArray(body.relatedRecipes) : (base?.related_recipes ?? []),
  };
  return payload;
}

export async function listFoods(query: {
  query?: string;
  category?: string;
  maxCalories?: number;
  minProtein?: number;
  sort?: string;
  limit?: number;
}) {
  const params: unknown[] = [];
  const conditions: string[] = ['1=1'];
  if (query.query?.trim()) {
    params.push(`%${query.query.trim()}%`);
    conditions.push(`(name ILIKE $${params.length} OR sanskrit_name ILIKE $${params.length})`);
  }
  if (query.category && query.category !== 'All') {
    params.push(query.category);
    conditions.push(`category = $${params.length}`);
  }
  if (query.maxCalories !== undefined && Number.isFinite(query.maxCalories)) {
    params.push(query.maxCalories);
    conditions.push(`calories <= $${params.length}`);
  }
  if (query.minProtein !== undefined && Number.isFinite(query.minProtein)) {
    params.push(query.minProtein);
    conditions.push(`protein >= $${params.length}`);
  }
  let order = 'name ASC';
  const sort = String(query.sort ?? '').toLowerCase();
  if (sort === 'calories' || sort === 'calories_asc') order = 'calories ASC, name ASC';
  else if (sort === 'calories_desc' || sort === 'highest-calories') order = 'calories DESC';
  else if (sort === 'protein' || sort === 'protein_desc') order = 'protein DESC';
  const limit = query.limit && query.limit > 0 ? Math.min(500, Math.trunc(query.limit)) : 200;
  params.push(limit);
  const rows = await db.many(
    `SELECT * FROM foods WHERE ${conditions.join(' AND ')} ORDER BY ${order} LIMIT $${params.length}`,
    params,
  );
  return rows.map(mapFood);
}

export async function getFoodById(id: string) {
  if (!isUuid(id)) throw notFound('Food not found.');
  const row = await db.one(`SELECT * FROM foods WHERE id = $1`, [id]);
  if (!row) throw notFound('Food not found.');
  return mapFood(row);
}

export async function createFood(userId: string, body: Record<string, any>) {
  const payload = foodPayload(body);
  const row = await db.one(
    `INSERT INTO foods
       (name, sanskrit_name, image_url, category, serving_size, calories, protein, carbs, fat, fibre,
        vitamins, minerals, ayurvedic_properties, nutritional_facts, therapeutic_uses, related_recipes, is_custom, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16,TRUE,$17) RETURNING *`,
    [
      payload.name,
      payload.sanskrit_name,
      payload.image_url,
      payload.category,
      payload.serving_size,
      payload.calories,
      payload.protein,
      payload.carbs,
      payload.fat,
      payload.fibre,
      payload.vitamins,
      payload.minerals,
      payload.ayurvedic_properties ? JSON.stringify(payload.ayurvedic_properties) : null,
      payload.nutritional_facts ? JSON.stringify(payload.nutritional_facts) : null,
      payload.therapeutic_uses,
      payload.related_recipes,
      userId,
    ],
  );
  await auditEvent(userId, 'NUTRITIONIST', 'FOOD_CREATED', 'food', row!.id, 'Nutritionist created a custom food.');
  return mapFood(row!);
}

export async function updateFood(userId: string, id: string, body: Record<string, any>) {
  if (!isUuid(id)) throw notFound('Food not found.');
  const existing = await db.one(`SELECT * FROM foods WHERE id = $1`, [id]);
  if (!existing) throw notFound('Food not found.');
  if (existing.is_custom && String(existing.created_by) === userId) {
    const payload = foodPayload(body, existing);
    const row = await db.one(
      `UPDATE foods SET name=$2, sanskrit_name=$3, image_url=$4, category=$5, serving_size=$6,
         calories=$7, protein=$8, carbs=$9, fat=$10, fibre=$11, vitamins=$12, minerals=$13,
         ayurvedic_properties=$14::jsonb, nutritional_facts=$15::jsonb, therapeutic_uses=$16, related_recipes=$17,
         updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [
        id,
        payload.name,
        payload.sanskrit_name,
        payload.image_url,
        payload.category,
        payload.serving_size,
        payload.calories,
        payload.protein,
        payload.carbs,
        payload.fat,
        payload.fibre,
        payload.vitamins,
        payload.minerals,
        payload.ayurvedic_properties ? JSON.stringify(payload.ayurvedic_properties) : null,
        payload.nutritional_facts ? JSON.stringify(payload.nutritional_facts) : null,
        payload.therapeutic_uses,
        payload.related_recipes,
      ],
    );
    await auditEvent(userId, 'NUTRITIONIST', 'FOOD_UPDATED', 'food', id, 'Nutritionist updated a custom food.');
    return mapFood(row!);
  }
  // Shared food: clone into a custom food owned by this nutritionist instead of mutating the global food.
  const clonePayload = foodPayload(body, existing);
  const clone = await db.one(
    `INSERT INTO foods
       (name, sanskrit_name, image_url, category, serving_size, calories, protein, carbs, fat, fibre,
        vitamins, minerals, ayurvedic_properties, nutritional_facts, therapeutic_uses, related_recipes, is_custom, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16,TRUE,$17) RETURNING *`,
    [
      clonePayload.name,
      clonePayload.sanskrit_name,
      clonePayload.image_url,
      clonePayload.category,
      clonePayload.serving_size,
      clonePayload.calories,
      clonePayload.protein,
      clonePayload.carbs,
      clonePayload.fat,
      clonePayload.fibre,
      clonePayload.vitamins,
      clonePayload.minerals,
      clonePayload.ayurvedic_properties ? JSON.stringify(clonePayload.ayurvedic_properties) : null,
      clonePayload.nutritional_facts ? JSON.stringify(clonePayload.nutritional_facts) : null,
      clonePayload.therapeutic_uses,
      clonePayload.related_recipes,
      userId,
    ],
  );
  await auditEvent(userId, 'NUTRITIONIST', 'FOOD_CLONED', 'food', clone!.id, 'Nutritionist cloned a shared food as custom.', { sourceFoodId: id });
  return mapFood(clone!);
}

export function mapRecipe(row: Record<string, any>) {
  const ingredients = Array.isArray(row.ingredients) ? row.ingredients : [];
  const steps = Array.isArray(row.steps) ? row.steps.map(String) : [];
  const dietaryPreferences = Array.isArray(row.dietary_preferences) ? row.dietary_preferences : [];
  const doshaAffinity = Array.isArray(row.dosha_affinity) ? row.dosha_affinity : [];
  const ayurvedicBenefits = Array.isArray(row.ayurvedic_benefits) ? row.ayurvedic_benefits : [];
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    image: row.image_url ?? '',
    imageUrl: row.image_url ?? undefined,
    category: row.category,
    dietaryPreference: dietaryPreferences,
    dietaryPreferences,
    calories: toNumber(row.calories, 0),
    protein: toNumber(row.protein, 0),
    carbs: toNumber(row.carbs, 0),
    fat: toNumber(row.fat, 0),
    fibre: toNumber(row.fibre, 0),
    prepTimeMinutes: toNumber(row.prep_time_minutes, 0),
    cookTimeMinutes: toNumber(row.cook_time_minutes, 0),
    servings: toNumber(row.servings, 1),
    ingredients,
    steps,
    tags: Array.isArray(row.tags) ? row.tags : [],
    doshaAffinity,
    ayurvedicBenefits,
  };
}

export async function listRecipes(query: {
  category?: string;
  tag?: string;
  dietaryPreference?: string;
  query?: string;
  limit?: number;
}) {
  const params: unknown[] = [];
  const conditions: string[] = ['1=1'];
  if (query.query?.trim()) {
    params.push(`%${query.query.trim()}%`);
    conditions.push(`(name ILIKE $${params.length} OR description ILIKE $${params.length})`);
  }
  if (query.category && query.category !== 'All') {
    params.push(query.category);
    conditions.push(`category = $${params.length}`);
  }
  if (query.tag) {
    params.push(query.tag);
    conditions.push(`$${params.length} = ANY(tags)`);
  }
  if (query.dietaryPreference && query.dietaryPreference !== 'All') {
    params.push(query.dietaryPreference.toLowerCase());
    conditions.push(`EXISTS (SELECT 1 FROM unnest(dietary_preferences) AS dp WHERE lower(dp) = $${params.length})`);
  }
  const limit = query.limit && query.limit > 0 ? Math.min(500, Math.trunc(query.limit)) : 200;
  params.push(limit);
  const rows = await db.many(
    `SELECT * FROM recipes WHERE ${conditions.join(' AND ')} ORDER BY name ASC LIMIT $${params.length}`,
    params,
  );
  return rows.map(mapRecipe);
}

export async function getRecipeById(id: string) {
  if (!isUuid(id)) throw notFound('Recipe not found.');
  const row = await db.one(`SELECT * FROM recipes WHERE id = $1`, [id]);
  if (!row) throw notFound('Recipe not found.');
  return mapRecipe(row);
}

export async function recommendRecipe(userId: string, recipeId: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  const recipe = await getRecipeById(recipeId);
  const patientId = assertUuid(body?.patientId, 'patientId');
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'diet_plans');
  const patient = await db.one(`SELECT full_name FROM users WHERE id = $1`, [assigned.patient_user_id]);
  await sendNotification('USER', assigned.patient_user_id, {
    type: 'RECIPE_RECOMMENDED',
    category: 'Plan Review',
    title: 'Recipe recommended',
    message: `Your nutritionist ${nutritionist.full_name || ''} recommended "${recipe.name}".`,
    link: '/user/nutrition',
  });
  await sendNotification('NUTRITIONIST', getNutritionistRecipientId(nutritionist), {
    type: 'RECIPE_RECOMMENDED',
    category: 'Plan Review',
    title: 'Recipe recommendation sent',
    message: `"${recipe.name}" was recommended to ${patient?.full_name ?? 'your patient'}.`,
    link: '/nutritionist/recipes',
  });
  await auditEvent(userId, 'NUTRITIONIST', 'RECIPE_RECOMMENDED', 'recipe', recipeId, 'Nutritionist recommended a recipe to a patient.', {
    patientId: assigned.patient_user_id,
  });
  return { recommended: true, recipeId, patientId: assigned.patient_user_id, recipeName: recipe.name };
}

export { isoString };
