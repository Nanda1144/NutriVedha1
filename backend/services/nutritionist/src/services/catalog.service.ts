import { badRequest, conflict, db, forbidden, notFound } from '@nutrivedha/shared';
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
const NUTRIENT_LIMITS: Record<(typeof NUTRIENT_FIELDS)[number], number> = {
  calories: 10000,
  protein: 1000,
  carbs: 2000,
  fat: 1000,
  fibre: 500,
};
const MEAL_SLOTS = ['breakfast', 'midMorning', 'lunch', 'eveningSnack', 'dinner', 'additional'] as const;
const DEFAULT_LIST_LIMIT = 200;
const MAX_LIST_LIMIT = 500;

const FOOD_CATEGORY_ALIASES: Record<string, string[]> = {
  'pulses legumes': ['Pulses & Legumes', 'Legumes', 'Pulses'],
  pulses: ['Pulses & Legumes', 'Pulses', 'Legumes'],
  legumes: ['Legumes', 'Pulses & Legumes', 'Pulses'],
  'herbs spices': ['Herbs & Spices', 'Herbs', 'Spices'],
  herbs: ['Herbs', 'Herbs & Spices'],
  spices: ['Spices', 'Herbs & Spices'],
  'fats oils': ['Fats & Oils', 'Fats', 'Oils'],
  fats: ['Fats & Oils', 'Fats'],
  oils: ['Fats & Oils', 'Oils'],
  'nuts seeds': ['Nuts & Seeds'],
  'meat seafood': ['Meat & Seafood', 'Seafood', 'Meat'],
  grains: ['Grains'],
  millets: ['Millets'],
  dairy: ['Dairy'],
  fruits: ['Fruits'],
  vegetables: ['Vegetables'],
  beverages: ['Beverages'],
};

const ALLERGEN_GROUPS: Record<string, string[]> = {
  dairy: ['dairy', 'milk', 'ghee', 'butter', 'cheese', 'paneer', 'curd', 'yogurt', 'yoghurt', 'cream', 'lactose', 'casein', 'whey'],
  milk: ['dairy', 'milk', 'ghee', 'butter', 'cheese', 'paneer', 'curd', 'yogurt', 'yoghurt', 'cream', 'lactose', 'casein', 'whey'],
  lactose: ['dairy', 'milk', 'ghee', 'butter', 'cheese', 'paneer', 'curd', 'yogurt', 'yoghurt', 'cream', 'lactose', 'casein', 'whey'],
  nut: ['nut', 'nuts', 'peanut', 'peanuts', 'almond', 'almonds', 'cashew', 'cashews', 'walnut', 'walnuts', 'pistachio', 'pistachios'],
  peanut: ['nut', 'nuts', 'peanut', 'peanuts', 'almond', 'almonds', 'cashew', 'cashews', 'walnut', 'walnuts', 'pistachio', 'pistachios'],
  gluten: ['gluten', 'wheat', 'barley', 'rye', 'bread', 'roti', 'semolina', 'pasta'],
  wheat: ['gluten', 'wheat', 'barley', 'rye', 'bread', 'roti', 'semolina', 'pasta'],
  soy: ['soy', 'soya', 'tofu', 'edamame'],
  egg: ['egg', 'eggs'],
  fish: ['fish', 'seafood', 'prawn', 'prawns', 'shrimp', 'crab'],
  seafood: ['fish', 'seafood', 'prawn', 'prawns', 'shrimp', 'crab'],
  sesame: ['sesame', 'til', 'tahini'],
  coconut: ['coconut'],
  mustard: ['mustard'],
  honey: ['honey'],
};
const MEAT_AND_EGG_TOKENS = ['meat', 'chicken', 'mutton', 'beef', 'pork', 'fish', 'seafood', 'prawn', 'prawns', 'shrimp', 'crab', 'egg', 'eggs'];
const GENERIC_DIET_WORDS = new Set([
  'free',
  'avoid',
  'without',
  'allergy',
  'allergies',
  'intolerance',
  'intolerances',
  'restriction',
  'restrictions',
  'diet',
  'preference',
  'and',
  'the',
  'vegan',
  'vegetarian',
  'non',
  'nonvegetarian',
  'eggetarian',
  'jain',
  'pescatarian',
]);

function normalizePagination(query: { page?: number; limit?: number }) {
  const page = query.page ?? 1;
  if (!Number.isSafeInteger(page) || page < 1) throw badRequest('page must be a positive integer.');
  const rawLimit = query.limit ?? DEFAULT_LIST_LIMIT;
  if (!Number.isSafeInteger(rawLimit) || rawLimit < 1) throw badRequest('limit must be a positive integer.');
  const limit = Math.min(MAX_LIST_LIMIT, rawLimit);
  return { page, limit, offset: (page - 1) * limit };
}

function normalizeQueryNumber(value: number | undefined, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value) || value < 0) throw badRequest(`${label} must be a non-negative number.`);
  return value;
}

function categoryAliases(raw: unknown): string[] | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') return null;
  const key = trimmed
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .replace(/\band\b/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const aliases = FOOD_CATEGORY_ALIASES[key];
  return (aliases ?? [trimmed]).map((value) => value.toLowerCase());
}

function normalizeLookupToken(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function foodOrder(raw: unknown): string {
  const sort = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  if (sort === 'name_desc' || sort === 'name_descending') return 'name DESC';
  if (sort === 'calories' || sort === 'calories_asc' || sort === 'lowest_calories' || sort === 'low_calories') return 'calories ASC, name ASC';
  if (sort === 'calories_desc' || sort === 'highest_calories' || sort === 'high_calories') return 'calories DESC, name ASC';
  if (sort === 'protein' || sort === 'protein_desc' || sort === 'highest_protein' || sort === 'high_protein') return 'protein DESC, name ASC';
  if (sort === 'protein_asc' || sort === 'lowest_protein' || sort === 'low_protein') return 'protein ASC, name ASC';
  if (sort === 'fibre' || sort === 'fiber' || sort === 'fibre_desc' || sort === 'fiber_desc' || sort === 'highest_fibre' || sort === 'high_fibre') return 'fibre DESC, name ASC';
  if (sort === 'fibre_asc' || sort === 'fiber_asc' || sort === 'lowest_fibre' || sort === 'low_fibre') return 'fibre ASC, name ASC';
  return 'name ASC';
}

function recipeOrder(raw: unknown): string {
  const sort = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  if (sort === 'name_desc') return 'name DESC';
  if (sort === 'calories' || sort === 'calories_asc' || sort === 'lowest_calories' || sort === 'low_calories') return 'calories ASC, name ASC';
  if (sort === 'calories_desc' || sort === 'highest_calories' || sort === 'high_calories') return 'calories DESC, name ASC';
  if (sort === 'protein' || sort === 'protein_desc' || sort === 'highest_protein' || sort === 'high_protein') return 'protein DESC, name ASC';
  if (sort === 'protein_asc' || sort === 'lowest_protein' || sort === 'low_protein') return 'protein ASC, name ASC';
  if (sort === 'prep' || sort === 'prep_time' || sort === 'prep_time_asc' || sort === 'quickest' || sort === 'quick') return 'prep_time_minutes ASC, name ASC';
  if (sort === 'prep_time_desc' || sort === 'slowest') return 'prep_time_minutes DESC, name ASC';
  return 'name ASC';
}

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
    const provided = Object.prototype.hasOwnProperty.call(source, field) && source[field] !== undefined;
    const raw = provided ? source[field] : base?.[field];
    if (raw === undefined || raw === null || raw === '') {
      if (provided) throw badRequest(`${field} must be a number between 0 and ${NUTRIENT_LIMITS[field]}.`);
      result[field] = 0;
      continue;
    }
    const value = Number(raw);
    if (!Number.isFinite(value)) throw badRequest(`${field} must be a finite number.`);
    if (value < 0) throw badRequest(`${field} must be non-negative.`);
    if (value > NUTRIENT_LIMITS[field]) throw badRequest(`${field} must be at most ${NUTRIENT_LIMITS[field]}.`);
    result[field] = value;
  }
  return result;
}

function pickBodyValue(body: Record<string, any>, camel: string, snake: string, baseValue?: unknown) {
  if (body[camel] !== undefined) return body[camel];
  if (body[snake] !== undefined) return body[snake];
  return baseValue;
}

function foodPayload(body: Record<string, any>, base?: Record<string, any>): Record<string, any> {
  const name = String(body.name ?? base?.name ?? '').trim();
  if (!name) throw badRequest('Food name is required.');
  if (name.length > 200) throw badRequest('Food name must be at most 200 characters.');
  const rawCategory = Object.prototype.hasOwnProperty.call(body, 'category') ? body.category : (base?.category ?? 'Fruits');
  const category = String(rawCategory ?? '').trim();
  if (!category) throw badRequest('Food category is required.');
  if (category.length > 80) throw badRequest('Food category must be at most 80 characters.');
  const rawServingSize = pickBodyValue(body, 'servingSize', 'serving_size', base?.serving_size ?? '100g');
  const servingSize = String(rawServingSize ?? '').trim();
  if (!servingSize) throw badRequest('servingSize is required.');
  if (servingSize.length > 80) throw badRequest('servingSize must be at most 80 characters.');
  const nutrients = validateNutrients(body, base);
  const sanskritRaw = pickBodyValue(body, 'sanskritName', 'sanskrit_name', base?.sanskrit_name ?? null);
  const imageRaw = body.image !== undefined
    ? body.image
    : body.imageUrl !== undefined
      ? body.imageUrl
      : body.image_url !== undefined
        ? body.image_url
        : (base?.image_url ?? null);
  const ayurvedicRaw = pickBodyValue(body, 'ayurvedicProperties', 'ayurvedic_properties', base?.ayurvedic_properties ?? null);
  const factsRaw = pickBodyValue(body, 'nutritionalFacts', 'nutritional_facts', base?.nutritional_facts ?? null);
  const therapeuticRaw = pickBodyValue(body, 'therapeuticUses', 'therapeutic_uses', base?.therapeutic_uses ?? []);
  const relatedRaw = pickBodyValue(body, 'relatedRecipes', 'related_recipes', base?.related_recipes ?? []);
  const payload: Record<string, any> = {
    name,
    sanskrit_name: sanskritRaw === null || sanskritRaw === undefined ? null : String(sanskritRaw).trim() || null,
    image_url: imageRaw === null || imageRaw === undefined ? null : String(imageRaw).trim() || null,
    category,
    serving_size: servingSize,
    ...nutrients,
    vitamins: body.vitamins !== undefined ? String(body.vitamins) : (base?.vitamins ?? ''),
    minerals: body.minerals !== undefined ? String(body.minerals) : (base?.minerals ?? ''),
    ayurvedic_properties: ayurvedicRaw,
    nutritional_facts: factsRaw,
    therapeutic_uses: typeof therapeuticRaw === 'string' || Array.isArray(therapeuticRaw) ? parseStringArray(therapeuticRaw) : [],
    related_recipes: typeof relatedRaw === 'string' || Array.isArray(relatedRaw) ? parseStringArray(relatedRaw) : [],
  };
  return payload;
}

export async function listFoods(
  query: {
    query?: string;
    category?: string;
    maxCalories?: number;
    minProtein?: number;
    sort?: string;
    page?: number;
    limit?: number;
  },
  options: { internalOnly?: boolean } = {},
) {
  const { page, limit, offset } = normalizePagination(query);
  const maxCalories = normalizeQueryNumber(query.maxCalories, 'maxCalories');
  const minProtein = normalizeQueryNumber(query.minProtein, 'minProtein');
  const params: unknown[] = [];
  const conditions: string[] = [options.internalOnly ? 'is_custom = FALSE' : '1=1'];
  if (query.query?.trim()) {
    params.push(`%${query.query.trim()}%`);
    conditions.push(`(name ILIKE $${params.length} OR COALESCE(sanskrit_name, '') ILIKE $${params.length})`);
  }
  const categories = categoryAliases(query.category);
  if (categories) {
    params.push(categories);
    conditions.push(`lower(category) = ANY($${params.length}::text[])`);
  }
  if (maxCalories !== undefined) {
    params.push(maxCalories);
    conditions.push(`calories <= $${params.length}`);
  }
  if (minProtein !== undefined) {
    params.push(minProtein);
    conditions.push(`protein >= $${params.length}`);
  }
  const where = conditions.join(' AND ');
  const countRow = await db.one<{ count: number }>(`SELECT COUNT(*)::int AS count FROM foods WHERE ${where}`, params);
  const total = toNumber(countRow?.count, 0);
  const order = foodOrder(query.sort);
  params.push(limit, offset);
  const rows = await db.many(
    `SELECT * FROM foods WHERE ${where} ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return { items: rows.map(mapFood), total, page, limit, offset };
}

export async function getFoodById(id: string, options: { internalOnly?: boolean } = {}) {
  if (!isUuid(id)) throw notFound('Food not found.');
  const row = options.internalOnly
    ? await db.one(`SELECT * FROM foods WHERE id = $1 AND is_custom = FALSE`, [id])
    : await db.one(`SELECT * FROM foods WHERE id = $1`, [id]);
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
  if (existing.is_custom) {
    if (String(existing.created_by ?? '') !== userId) {
      throw forbidden('You can only update custom foods created by you.');
    }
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

function ingredientToString(item: unknown): string | null {
  if (typeof item === 'string') return item.trim() || null;
  if (!item || typeof item !== 'object') return null;
  const source = item as Record<string, unknown>;
  const name = String(source.name ?? source.foodName ?? source.food_name ?? source.ingredient ?? '').trim();
  const explicit = source.amount ?? source.quantity;
  let amount = '';
  if (explicit !== undefined && explicit !== null && String(explicit).trim()) {
    amount = String(explicit).trim();
  } else {
    const qty = source.qty ?? source.quantity;
    const unit = source.unit ?? source.units ?? '';
    amount = [qty, unit]
      .map((part) => (part === undefined || part === null ? '' : String(part).trim()))
      .filter(Boolean)
      .join(' ');
  }
  const text = [amount, name].filter(Boolean).join(' ').trim();
  return text || null;
}

export function mapRecipe(row: Record<string, any>, options: { ingredientStrings?: boolean } = {}) {
  const ingredientStrings = options.ingredientStrings !== false;
  const rawIngredients = Array.isArray(row.ingredients) ? row.ingredients : [];
  const ingredients = ingredientStrings
    ? rawIngredients.map(ingredientToString).filter((item): item is string => Boolean(item))
    : rawIngredients;
  const steps = Array.isArray(row.steps) ? row.steps.map(String) : [];
  const dietaryPreferences = Array.isArray(row.dietary_preferences)
    ? row.dietary_preferences
    : Array.isArray(row.dietaryPreferences)
      ? row.dietaryPreferences
      : [];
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

export async function listRecipes(
  query: {
    category?: string;
    tag?: string;
    dietaryPreference?: string;
    query?: string;
    sort?: string;
    page?: number;
    limit?: number;
  },
  options: { ingredientStrings?: boolean; internalOnly?: boolean } = {},
) {
  const { page, limit, offset } = normalizePagination(query);
  const params: unknown[] = [];
  const conditions: string[] = [options.internalOnly ? 'created_by IS NULL' : '1=1'];
  if (query.query?.trim()) {
    params.push(`%${query.query.trim()}%`);
    conditions.push(
      `(name ILIKE $${params.length} OR description ILIKE $${params.length}
        OR EXISTS (SELECT 1 FROM unnest(tags) AS t WHERE t ILIKE $${params.length})
        OR EXISTS (SELECT 1 FROM unnest(dietary_preferences) AS dp WHERE dp ILIKE $${params.length})
        OR ingredients::text ILIKE $${params.length})`,
    );
  }
  if (query.category && query.category.trim() && query.category.trim().toLowerCase() !== 'all') {
    params.push(query.category.trim());
    conditions.push(`lower(category) = lower($${params.length})`);
  }
  const tagToken = query.tag && query.tag.trim().toLowerCase() !== 'all' ? normalizeLookupToken(query.tag) : '';
  if (tagToken) {
    params.push(tagToken);
    conditions.push(
      `(EXISTS (SELECT 1 FROM unnest(tags) AS t WHERE regexp_replace(lower(t), '[^a-z0-9]', '', 'g') = $${params.length})
        OR EXISTS (SELECT 1 FROM unnest(dietary_preferences) AS dp WHERE regexp_replace(lower(dp), '[^a-z0-9]', '', 'g') = $${params.length}))`,
    );
  }
  const preferenceToken =
    query.dietaryPreference && query.dietaryPreference.trim().toLowerCase() !== 'all'
      ? normalizeLookupToken(query.dietaryPreference)
      : '';
  if (preferenceToken) {
    params.push(preferenceToken);
    conditions.push(
      `EXISTS (SELECT 1 FROM unnest(dietary_preferences) AS dp WHERE regexp_replace(lower(dp), '[^a-z0-9]', '', 'g') = $${params.length})`,
    );
  }
  const where = conditions.join(' AND ');
  const countRow = await db.one<{ count: number }>(`SELECT COUNT(*)::int AS count FROM recipes WHERE ${where}`, params);
  const total = toNumber(countRow?.count, 0);
  const order = recipeOrder(query.sort);
  params.push(limit, offset);
  const rows = await db.many(
    `SELECT * FROM recipes WHERE ${where} ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return { items: rows.map((row) => mapRecipe(row, options)), total, page, limit, offset };
}

export async function getRecipeById(
  id: string,
  options: { ingredientStrings?: boolean; internalOnly?: boolean } = {},
) {
  if (!isUuid(id)) throw notFound('Recipe not found.');
  const row = options.internalOnly
    ? await db.one(`SELECT * FROM recipes WHERE id = $1 AND created_by IS NULL`, [id])
    : await db.one(`SELECT * FROM recipes WHERE id = $1`, [id]);
  if (!row) throw notFound('Recipe not found.');
  return mapRecipe(row, options);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function deriveForbiddenTokens(terms: Array<string | null | undefined>): string[] {
  const tokens = new Set<string>();
  const addTokens = (values: string[]) => values.forEach((value) => tokens.add(value));
  for (const raw of terms) {
    const term = String(raw ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!term) continue;
    if (term.includes('vegan')) {
      addTokens(ALLERGEN_GROUPS.dairy);
      addTokens(ALLERGEN_GROUPS.egg);
      tokens.add('honey');
    }
    if (term.includes('vegetarian') && !term.includes('non') && !term.includes('egg')) {
      addTokens(MEAT_AND_EGG_TOKENS);
    }
    if (term.includes('eggetarian')) {
      addTokens(MEAT_AND_EGG_TOKENS.filter((token) => token !== 'egg' && token !== 'eggs'));
    }
    for (const [key, aliases] of Object.entries(ALLERGEN_GROUPS)) {
      if (term.includes(key)) addTokens(aliases);
    }
    for (const word of term.split(' ')) {
      if (word.length >= 3 && !GENERIC_DIET_WORDS.has(word)) tokens.add(word);
    }
  }
  return [...tokens];
}

function containsForbiddenToken(text: string, token: string): boolean {
  const trimmed = token.trim().toLowerCase();
  if (!trimmed) return false;
  const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(trimmed)}([^a-z0-9]|$)`);
  return pattern.test(text.toLowerCase());
}

function collectStrings(value: unknown, chunks: string[]): void {
  if (typeof value === 'string') {
    chunks.push(value.replace(/\b(?:gluten|dairy|lactose|nut|peanut|soy|egg|sugar|grain)[\s-]*free\b/gi, ' '));
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectStrings(item, chunks));
  } else if (value && typeof value === 'object') {
    Object.values(value as Record<string, unknown>).forEach((item) => collectStrings(item, chunks));
  }
}

function recipeConflictText(row: Record<string, any>): string {
  const chunks: string[] = [];
  for (const field of [
    'name',
    'description',
    'category',
    'ingredients',
    'steps',
    'tags',
    'dietary_preferences',
    'dosha_affinity',
    'ayurvedic_benefits',
  ]) {
    collectStrings(row[field], chunks);
  }
  return chunks.join(' ');
}

function cleanTermList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item ?? '').trim()).filter(Boolean);
  if (typeof value === 'string') return parseStringArray(value);
  return [];
}

function firstBodyValue(body: Record<string, any>, keys: string[]): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined && body[key] !== null) return body[key];
  }
  return undefined;
}

function normalizeMealSlot(raw: unknown): (typeof MEAL_SLOTS)[number] {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 'lunch';
  const token = normalizeLookupToken(raw);
  const match = MEAL_SLOTS.find((slot) => normalizeLookupToken(slot) === token);
  if (!match) throw badRequest(`mealSlot must be one of ${MEAL_SLOTS.join(', ')}.`);
  return match;
}

export async function recommendRecipe(userId: string, recipeId: string, body: Record<string, any>, email?: string) {
  const nutritionist = await resolveNutritionistRow(userId, email);
  if (!isUuid(recipeId)) throw notFound('Recipe not found.');
  const recipeRow = await db.one(`SELECT * FROM recipes WHERE id = $1`, [recipeId]);
  if (!recipeRow) throw notFound('Recipe not found.');
  const recipe = mapRecipe(recipeRow);
  const patientId = assertUuid(firstBodyValue(body, ['patientId', 'patient_id']), 'patientId');
  const assigned = await getAssignedPatient(nutritionist.id, patientId, 'diet_plans');
  const patient = await db.one(`SELECT full_name FROM users WHERE id = $1`, [assigned.patient_user_id]);

  const dietaryProfile = await db.one(
    `SELECT allergies, intolerances, restrictions, clinician_restrictions
       FROM dietary_profiles WHERE patient_user_id = $1`,
    [assigned.patient_user_id],
  );
  const preferences = await db.one(
    `SELECT dietary_preference, allergies FROM user_preferences WHERE user_id = $1`,
    [assigned.patient_user_id],
  );
  const terms = [
    ...cleanTermList(dietaryProfile?.allergies),
    ...cleanTermList(dietaryProfile?.intolerances),
    ...cleanTermList(dietaryProfile?.restrictions),
    ...cleanTermList(dietaryProfile?.clinician_restrictions),
    ...cleanTermList(assigned.restrictions),
    ...cleanTermList(preferences?.allergies),
  ];
  if (preferences?.dietary_preference) terms.push(String(preferences.dietary_preference));
  const uniqueTerms = [...new Set(terms.map((term) => term.trim()).filter(Boolean))];
  const conflictText = recipeConflictText(recipeRow);
  const conflicts: Array<{ restriction: string; matched: string }> = [];
  for (const term of uniqueTerms) {
    const tokens = deriveForbiddenTokens([term]);
    const matched = tokens.find((token) => containsForbiddenToken(conflictText, token));
    if (matched) conflicts.push({ restriction: term, matched });
  }
  if (conflicts.length > 0) {
    throw conflict('Recipe conflicts with the patient dietary restrictions.', { conflicts });
  }

  const nestedPlanSource =
    body.plan && typeof body.plan === 'object' && !Array.isArray(body.plan)
      ? (body.plan as Record<string, unknown>)
      : body.dietPlan && typeof body.dietPlan === 'object' && !Array.isArray(body.dietPlan)
        ? (body.dietPlan as Record<string, unknown>)
        : body.diet_plan && typeof body.diet_plan === 'object' && !Array.isArray(body.diet_plan)
          ? (body.diet_plan as Record<string, unknown>)
          : undefined;
  const planIdRaw = firstBodyValue(body, ['dietPlanId', 'planId', 'plan_id', 'diet_plan_id'])
    ?? (nestedPlanSource ? firstBodyValue(nestedPlanSource, ['id', 'planId', 'dietPlanId', 'plan_id']) : undefined);
  const addRequested = body.addToPlan === true || body.addToDietPlan === true || body.add_to_plan === true;
  const hasPlanId = planIdRaw !== undefined && String(planIdRaw).trim() !== '';
  if (addRequested && !hasPlanId) throw badRequest('dietPlanId is required when adding a recipe to a diet plan.');
  let planId: string | undefined;
  let mealSlot: (typeof MEAL_SLOTS)[number] | undefined;
  let mealId: string | undefined;
  if (hasPlanId) {
    planId = assertUuid(String(planIdRaw).trim(), 'dietPlanId');
    const slotRaw = firstBodyValue(body, ['mealSlot', 'meal_slot', 'slot'])
      ?? (nestedPlanSource ? firstBodyValue(nestedPlanSource, ['mealSlot', 'meal_slot', 'slot']) : undefined);
    mealSlot = normalizeMealSlot(slotRaw);
    const plan = await db.one(
      `SELECT * FROM nutritionist_diet_plans WHERE id = $1 AND nutritionist_id = $2 AND patient_id = $3`,
      [planId, nutritionist.id, assigned.patient_user_id],
    );
    if (!plan) throw notFound('Diet plan not found.');
    const added = await db.transaction(async (client) => {
      const orderResult = await client.query(
        `SELECT COALESCE(MAX(display_order), 0) + 1 AS next_order
           FROM nutritionist_diet_plan_meals WHERE diet_plan_id = $1 AND meal_slot = $2`,
        [planId, mealSlot],
      );
      const displayOrder = toNumber(orderResult.rows[0]?.next_order, 1);
      const instructions = recipe.steps.join('\n');
      const notes = recipe.ingredients.length ? `Ingredients: ${recipe.ingredients.join(', ')}` : '';
      const inserted = await client.query(
        `INSERT INTO nutritionist_diet_plan_meals
           (diet_plan_id, meal_slot, food_name, quantity, serving_size, calories, protein, carbs, fat, fibre,
            vitamins, minerals, instructions, notes, display_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [
          planId,
          mealSlot,
          String(recipe.name ?? 'Recipe').slice(0, 200),
          '1 serving',
          '1 serving',
          recipe.calories,
          recipe.protein,
          recipe.carbs,
          recipe.fat,
          recipe.fibre,
          '',
          '',
          instructions,
          notes,
          displayOrder,
        ],
      );
      await client.query(`UPDATE nutritionist_diet_plans SET updated_at = NOW() WHERE id = $1`, [planId]);
      return inserted.rows[0];
    });
    mealId = added?.id ? String(added.id) : undefined;
  }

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
    ...(planId ? { planId, mealSlot } : {}),
  });
  return {
    recommended: true,
    recipeId,
    patientId: assigned.patient_user_id,
    recipeName: recipe.name,
    ...(planId ? { planId, mealSlot, mealId, addedToPlan: true } : {}),
  };
}

export { isoString };
