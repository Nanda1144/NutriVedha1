import crypto from 'node:crypto';
import {
  badRequest,
  callInternal,
  conflict,
  db,
  notFound,
  toInt,
  toNumber,
} from '@nutrivedha/shared';
import {
  deterministicAssistantReply,
  deterministicDietPlan,
  deterministicSymptomScan,
  FALLBACK_FOODS,
  FALLBACK_RECIPES,
  normalizeDosha,
  SAFETY_DISCLAIMER,
  type DayPlanShape,
  type DietPlanShape,
  type Dosha,
} from './fallback.service.js';
import { requestJson, type LlmAdapter } from '../adapters/llm.adapter.js';
import {
  assistantAiSchema,
  dietPlanAiSchema,
  regeneratePlanAiSchema,
  symptomScanAiSchema,
} from '../schemas/ai.schemas.js';

const NUTRITIONIST_URL = (process.env.NUTRITIONIST_SERVICE_URL ?? 'http://localhost:3012').replace(/\/+$/, '');

interface AiRequestRow {
  id: string;
  user_id: string | null;
  request_type: string;
  input_symptoms: string | null;
  input_text: string | null;
  image_url: string | null;
  image_file_name: string | null;
  image_file_type: string | null;
  image_file_size: number | null;
  conversation_id: string | null;
  ai_response: Record<string, unknown>;
  model_used: string;
  is_fallback: boolean;
  created_at: string | Date;
}

interface DietPlanRow {
  id: string;
  user_id: string;
  title: string;
  target_dosha: string;
  budget_weekly_inr: number;
  weekly_plan: DayPlanShape[];
  grocery_list: string[];
  doctor_verified: boolean;
  is_active: boolean;
  created_at: string | Date;
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function dateOnly(value: string | Date): string {
  return iso(value).slice(0, 10);
}

function mapDietPlan(row: DietPlanRow) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    targetDosha: normalizeDosha(row.target_dosha),
    budgetWeeklyINR: toNumber(row.budget_weekly_inr),
    weeklyPlan: Array.isArray(row.weekly_plan) ? row.weekly_plan : [],
    groceryList: Array.isArray(row.grocery_list) ? row.grocery_list : [],
    doctorVerified: Boolean(row.doctor_verified),
    createdAt: iso(row.created_at),
  };
}

export interface ImageInput {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

function validateImage(image: ImageInput) {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(image.mimetype)) {
    throw badRequest('Unsupported image type. Allowed: JPEG, PNG, WebP.');
  }
  const maxBytes = Number(process.env.AI_IMAGE_MAX_MB ?? 5) * 1024 * 1024;
  if (image.size > maxBytes || image.buffer.length > maxBytes) {
    throw badRequest('Image exceeds maximum allowed size of 5MB.');
  }
}

export async function scanSymptoms(
  userId: string,
  input: { symptoms: string; image?: ImageInput; imageUrl?: string },
  llm: LlmAdapter | null,
) {
  const symptoms = input.symptoms.trim();
  if (symptoms.length < 3 || symptoms.length > 1000) {
    throw badRequest('symptoms must be between 3 and 1000 characters.');
  }
  if (input.image) validateImage(input.image);

  const requestType = input.image || input.imageUrl ? 'IMAGE_SCREENING' : 'SYMPTOM_SCAN';
  let result: ReturnType<typeof deterministicSymptomScan>;
  let isFallback = true;
  let modelUsed = 'deterministic-ayurvedic-rules';

  const llmResult = await requestJson(
    llm,
    [
      {
        role: 'system',
        content:
          'You are an Ayurvedic clinical screening assistant. Return ONLY JSON with keys conditionAssessment, doshaImbalance{primary,severity,description}, recommendations{herbs,lifestyleTips,dietAdjustments}, urgencyLevel, confidenceScore. primary is Vata|Pitta|Kapha. severity is Mild|Moderate|Noticeable. urgencyLevel is Home Care / Routine|Consultation Recommended|Urgent Medical Attention. Never give a definitive diagnosis; advise professional care for red flags.',
      },
      {
        role: 'user',
        content: `Symptoms: ${symptoms}${input.image ? ' (An image was also provided for visual context.)' : ''}${input.imageUrl ? ` Image reference: ${input.imageUrl}` : ''}`,
      },
    ],
    symptomScanAiSchema,
  );

  if (llmResult) {
    result = llmResult.data;
    isFallback = false;
    modelUsed = llmResult.model;
  } else {
    result = deterministicSymptomScan(symptoms);
  }

  const row = await db.one<AiRequestRow>(
    `INSERT INTO ai_requests
       (user_id, request_type, input_symptoms, image_url, image_file_name, image_file_type, image_file_size,
        ai_response, model_used, is_fallback)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [
      userId,
      requestType,
      symptoms,
      input.image ? null : input.imageUrl ?? null,
      input.image ? input.image.originalname : null,
      input.image ? input.image.mimetype : null,
      input.image ? input.image.size : null,
      JSON.stringify(result),
      modelUsed,
      isFallback,
    ],
  );
  if (!row) throw conflict('Unable to persist AI scan.');

  return {
    id: row.id,
    userId,
    imageUrl: undefined,
    symptoms,
    conditionAssessment: result.conditionAssessment,
    doshaImbalance: result.doshaImbalance,
    recommendations: result.recommendations,
    urgencyLevel: result.urgencyLevel,
    confidenceScore: result.confidenceScore,
    isFallback,
    safetyDisclaimer: SAFETY_DISCLAIMER,
    createdAt: iso(row.created_at),
  };
}

export async function listScanHistory(userId: string, limit = 20, offset = 0) {
  const rows = await db.many<AiRequestRow>(
    `SELECT * FROM ai_requests
      WHERE user_id = $1 AND request_type IN ('SYMPTOM_SCAN','IMAGE_SCREENING')
      ORDER BY created_at DESC
      LIMIT $2 OFFSET $3`,
    [userId, limit, offset],
  );
  const totalRow = await db.one<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM ai_requests
      WHERE user_id = $1 AND request_type IN ('SYMPTOM_SCAN','IMAGE_SCREENING')`,
    [userId],
  );
  const items = rows.map((row) => {
    const response = (row.ai_response ?? {}) as Record<string, unknown>;
    const dosha = (response.doshaImbalance as Record<string, unknown> | undefined) ?? {};
    const recommendations = (response.recommendations as Record<string, unknown> | undefined) ?? {};
    const herbs = Array.isArray(recommendations.herbs) ? (recommendations.herbs as unknown[]).map(String) : [];
    return {
      id: row.id,
      date: dateOnly(row.created_at),
      condition: String(response.conditionAssessment ?? 'Ayurvedic screening'),
      dosha: normalizeDosha(dosha.primary),
      severity: String(dosha.severity ?? 'Mild'),
      summary: herbs.length ? herbs.join(', ') : String(response.conditionAssessment ?? ''),
    };
  });
  return { items, total: Number(totalRow?.count ?? 0) };
}

export async function assistant(
  userId: string,
  input: { message: string; conversationId?: string },
  llm: LlmAdapter | null,
) {
  const message = input.message.trim();
  if (!message || message.length > 2000) throw badRequest('message must be between 1 and 2000 characters.');
  const conversationId = input.conversationId && /^[0-9a-f-]{36}$/i.test(input.conversationId)
    ? input.conversationId
    : crypto.randomUUID();

  const llmResult = await requestJson(
    llm,
    [
      {
        role: 'system',
        content:
          'You are NutriVedha AI wellness assistant. Return ONLY JSON: {"message":"...","suggestedActions":["/route"]}. Provide general Ayurvedic wellness guidance, never diagnose, always recommend consulting a licensed practitioner for medical concerns.',
      },
      { role: 'user', content: message },
    ],
    assistantAiSchema,
  );
  const reply = llmResult?.data ?? deterministicAssistantReply(message);
  const isFallback = !llmResult;
  const modelUsed = llmResult?.model ?? 'deterministic-ayurvedic-rules';

  const row = await db.one<AiRequestRow>(
    `INSERT INTO ai_requests
       (user_id, request_type, input_text, conversation_id, ai_response, model_used, is_fallback)
     VALUES ($1,'ASSISTANT',$2,$3,$4,$5,$6)
     RETURNING *`,
    [userId, message, conversationId, JSON.stringify(reply), modelUsed, isFallback],
  );

  return {
    id: row?.id ?? crypto.randomUUID(),
    conversationId,
    message: reply.message,
    suggestedActions: reply.suggestedActions ?? [],
    isFallback,
    safetyDisclaimer: SAFETY_DISCLAIMER,
    createdAt: row ? iso(row.created_at) : new Date().toISOString(),
  };
}

export async function saveSignLanguageResult(
  userId: string,
  input: { detectedGesture: string; translatedText: string; confidence?: number; timestamp?: string },
) {
  const payload = {
    detectedGesture: input.detectedGesture,
    translatedText: input.translatedText,
    confidence: input.confidence ?? 90,
    timestamp: input.timestamp ?? new Date().toISOString(),
  };
  const row = await db.one<AiRequestRow>(
    `INSERT INTO ai_requests (user_id, request_type, input_text, ai_response, model_used, is_fallback)
     VALUES ($1,'SIGN_LANGUAGE',$2,$3,'client-sign-language-adapter',FALSE)
     RETURNING *`,
    [userId, input.translatedText, JSON.stringify(payload)],
  );
  return {
    id: row?.id,
    ...payload,
    createdAt: row ? iso(row.created_at) : new Date().toISOString(),
  };
}

export async function listSignLanguageResults(userId: string) {
  const rows = await db.many<AiRequestRow>(
    `SELECT * FROM ai_requests WHERE user_id = $1 AND request_type = 'SIGN_LANGUAGE' ORDER BY created_at DESC LIMIT 100`,
    [userId],
  );
  return rows.map((row) => {
    const response = (row.ai_response ?? {}) as Record<string, unknown>;
    return {
      id: row.id,
      detectedGesture: String(response.detectedGesture ?? ''),
      translatedText: String(response.translatedText ?? row.input_text ?? ''),
      confidence: toNumber(response.confidence, 90),
      timestamp: String(response.timestamp ?? iso(row.created_at)),
      createdAt: iso(row.created_at),
    };
  });
}

export async function generateDietPlan(
  userId: string,
  input: { targetDosha: string; budgetWeeklyINR: number; dietaryPreference?: string; allergies?: string[] },
  llm: LlmAdapter | null,
) {
  const targetDosha = normalizeDosha(input.targetDosha);
  const budget = toNumber(input.budgetWeeklyINR, 0);
  if (budget <= 0) throw badRequest('budgetWeeklyINR must be greater than 0.');

  let plan: DietPlanShape;
  let isFallback = true;
  let modelUsed = 'deterministic-ayurvedic-rules';

  const llmResult = await requestJson(
    llm,
    [
      {
        role: 'system',
        content:
          'Generate a 7-day Ayurvedic diet plan. Return ONLY JSON with keys title, targetDosha, weeklyPlan (array of exactly 7 days with dayName Monday..Sunday, meals array of Breakfast/Lunch/Snacks/Dinner items {id,name,timeSlot,description,calories,herbsUsed,doshaSuitability,prepTimeMinutes}, totalCalories, waterIntakeLiters, dailyHerbalTea), groceryList array of strings.',
      },
      {
        role: 'user',
        content: `targetDosha=${targetDosha}, budgetWeeklyINR=${budget}, dietaryPreference=${input.dietaryPreference ?? 'Vegetarian'}, allergies=${(input.allergies ?? []).join(', ') || 'none'}`,
      },
    ],
    dietPlanAiSchema,
  );

  if (llmResult) {
    plan = llmResult.data as DietPlanShape;
    isFallback = false;
    modelUsed = llmResult.model;
  } else {
    plan = deterministicDietPlan(targetDosha, budget, input.dietaryPreference, input.allergies);
  }

  const row = await db.transaction(async (client) => {
    await client.query('UPDATE diet_plans SET is_active = FALSE WHERE user_id = $1 AND is_active = TRUE', [userId]);
    const inserted = await client.query<DietPlanRow>(
      `INSERT INTO diet_plans
         (user_id, title, target_dosha, budget_weekly_inr, weekly_plan, grocery_list, doctor_verified, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,FALSE,TRUE)
       RETURNING *`,
      [userId, plan.title, plan.targetDosha, budget, JSON.stringify(plan.weeklyPlan), JSON.stringify(plan.groceryList)],
    );
    return inserted.rows[0];
  });

  await db.query(
    `INSERT INTO ai_requests (user_id, request_type, input_text, ai_response, model_used, is_fallback)
     VALUES ($1,'DIET_PLAN_GENERATION',$2,$3,$4,$5)`,
    [
      userId,
      `targetDosha=${targetDosha}; budget=${budget}`,
      JSON.stringify({ dietPlanId: row.id, ...plan }),
      modelUsed,
      isFallback,
    ],
  );

  return { ...mapDietPlan(row), isFallback };
}

export async function getCurrentDietPlan(userId: string) {
  const row = await db.one<DietPlanRow>(
    'SELECT * FROM diet_plans WHERE user_id = $1 AND is_active = TRUE ORDER BY created_at DESC LIMIT 1',
    [userId],
  );
  if (!row) throw notFound('No active diet plan found.');
  return mapDietPlan(row);
}

interface InternalRecipe {
  id?: string;
  name?: string;
  title?: string;
  description?: string;
  imageUrl?: string;
  image_url?: string;
  category?: string;
  dietaryPreferences?: string[];
  dietary_preferences?: string[];
  calories?: number;
  caloriesPerServing?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fibre?: number;
  prepTimeMinutes?: number;
  prep_time_minutes?: number;
  cookTimeMinutes?: number;
  cook_time_minutes?: number;
  servings?: number;
  ingredients?: unknown[];
  steps?: string[];
  instructions?: string[];
  tags?: string[];
  doshaAffinity?: string[];
  dosha_affinity?: string[];
  ayurvedicBenefits?: string[];
  ayurvedic_benefits?: string[];
}

function mapRecipe(recipe: InternalRecipe) {
  const ingredients = Array.isArray(recipe.ingredients)
    ? recipe.ingredients.map((item, index) => {
        if (typeof item === 'string') {
          return { name: item, amount: '' };
        }
        const obj = (item ?? {}) as Record<string, unknown>;
        return {
          name: String(obj.name ?? `Ingredient ${index + 1}`),
          amount: String(obj.amount ?? obj.quantity ?? ''),
          ...(obj.optional !== undefined ? { optional: Boolean(obj.optional) } : {}),
        };
      })
    : [];
  const instructions = Array.isArray(recipe.steps)
    ? recipe.steps.map(String)
    : Array.isArray(recipe.instructions)
      ? recipe.instructions.map(String)
      : [];
  const doshaAffinity =
    (recipe.doshaAffinity ?? recipe.dosha_affinity ?? []).map((d) => normalizeDosha(d));
  return {
    id: String(recipe.id ?? crypto.randomUUID()),
    title: String(recipe.name ?? recipe.title ?? 'Ayurvedic Recipe'),
    description: String(recipe.description ?? ''),
    prepTimeMinutes: toNumber(recipe.prepTimeMinutes ?? recipe.prep_time_minutes, 10),
    cookTimeMinutes: toNumber(recipe.cookTimeMinutes ?? recipe.cook_time_minutes, 20),
    servings: toNumber(recipe.servings, 2),
    caloriesPerServing: toNumber(recipe.caloriesPerServing ?? recipe.calories, 200),
    doshaAffinity,
    category: String(recipe.category ?? 'Sattvic Main'),
    ingredients,
    instructions,
    ayurvedicBenefits: recipe.ayurvedicBenefits ?? recipe.ayurvedic_benefits ?? [],
    imageUrl: String(recipe.imageUrl ?? recipe.image_url ?? ''),
  };
}

export async function recommendRecipes(input: {
  dosha?: string;
  ingredients?: string[];
  dietaryPreference?: string;
  limit?: number;
}) {
  const response = await callInternal<{ success?: boolean; data?: InternalRecipe[] }>(
    NUTRITIONIST_URL,
    '/internal/nutritionist/recipes',
  );
  const internalRecipes = Array.isArray(response?.data) ? response!.data : [];
  let recipes = internalRecipes.length > 0 ? internalRecipes.map(mapRecipe) : FALLBACK_RECIPES.map((r) => mapRecipe(r as InternalRecipe));

  if (input.dosha) {
    const dosha = normalizeDosha(input.dosha);
    const filtered = recipes.filter((r) => r.doshaAffinity.length === 0 || r.doshaAffinity.includes(dosha));
    if (filtered.length) recipes = filtered;
  }
  if (input.dietaryPreference && internalRecipes.length > 0) {
    const pref = input.dietaryPreference.toLowerCase();
    const filtered = internalRecipes
      .filter((r) => (r.dietaryPreferences ?? r.dietary_preferences ?? []).some((p) => p.toLowerCase().includes(pref)))
      .map(mapRecipe);
    if (filtered.length) recipes = filtered;
  }
  if (input.ingredients?.length) {
    const terms = input.ingredients.map((i) => i.toLowerCase());
    const filtered = recipes.filter((r) =>
      r.ingredients.some((ing) => terms.some((term) => ing.name.toLowerCase().includes(term))),
    );
    if (filtered.length) recipes = filtered;
  }
  const limit = Math.min(50, Math.max(1, input.limit ?? 12));
  return recipes.slice(0, limit);
}

interface SavedRecipeRow {
  id: string;
  user_id: string;
  recipe_id: string | null;
  recipe_title: string;
  category: string | null;
  description: string | null;
  image_url: string | null;
  ingredients: unknown;
  instructions: unknown;
  dosha_affinity: string[] | null;
  prep_time_minutes: number | null;
  cook_time_minutes: number | null;
  servings: number | null;
  calories_per_serving: number | null;
  ayurvedic_benefits: string[] | null;
  saved_at: string | Date;
}

function mapSavedRecipe(row: SavedRecipeRow) {
  return {
    id: row.id,
    recipeId: row.recipe_id ?? undefined,
    title: row.recipe_title,
    description: row.description ?? '',
    prepTimeMinutes: toInt(row.prep_time_minutes, 10),
    cookTimeMinutes: toInt(row.cook_time_minutes, 20),
    servings: toInt(row.servings, 2),
    caloriesPerServing: toNumber(row.calories_per_serving, 0),
    doshaAffinity: (row.dosha_affinity ?? []).map((d) => normalizeDosha(d)),
    category: row.category ?? 'Sattvic Main',
    ingredients: Array.isArray(row.ingredients) ? row.ingredients : [],
    instructions: Array.isArray(row.instructions) ? row.instructions : [],
    ayurvedicBenefits: row.ayurvedic_benefits ?? [],
    imageUrl: row.image_url ?? '',
    isFavorite: true,
    savedAt: iso(row.saved_at),
  };
}

export async function listSavedRecipes(userId: string) {
  const rows = await db.many<SavedRecipeRow>(
    'SELECT * FROM saved_recipes WHERE user_id = $1 ORDER BY saved_at DESC',
    [userId],
  );
  return rows.map(mapSavedRecipe);
}

export async function saveRecipe(
  userId: string,
  input: {
    recipeId?: string;
    title?: string;
    recipeTitle?: string;
    description?: string;
    prepTimeMinutes?: number;
    cookTimeMinutes?: number;
    servings?: number;
    caloriesPerServing?: number;
    doshaAffinity?: string[];
    category?: string;
    ingredients?: unknown[];
    instructions?: string[];
    ayurvedicBenefits?: string[];
    imageUrl?: string;
  },
) {
  const title = (input.title ?? input.recipeTitle ?? '').trim();
  if (!title) throw badRequest('Recipe title is required.');
  const instructions = input.instructions ?? [];
  const row = await db.one<SavedRecipeRow>(
    `INSERT INTO saved_recipes
       (user_id, recipe_id, recipe_title, category, description, image_url, ingredients, instructions,
        dosha_affinity, prep_time_minutes, cook_time_minutes, servings, calories_per_serving, ayurvedic_benefits)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (user_id, recipe_title)
     DO UPDATE SET
       category = EXCLUDED.category,
       description = EXCLUDED.description,
       image_url = EXCLUDED.image_url,
       ingredients = EXCLUDED.ingredients,
       instructions = EXCLUDED.instructions,
       dosha_affinity = EXCLUDED.dosha_affinity,
       ayurvedic_benefits = EXCLUDED.ayurvedic_benefits
     RETURNING *`,
    [
      userId,
      input.recipeId ?? null,
      title,
      input.category ?? null,
      input.description ?? null,
      input.imageUrl ?? null,
      JSON.stringify(input.ingredients ?? []),
      JSON.stringify(instructions),
      input.doshaAffinity ?? [],
      input.prepTimeMinutes ?? null,
      input.cookTimeMinutes ?? null,
      input.servings ?? null,
      input.caloriesPerServing ?? null,
      input.ayurvedicBenefits ?? [],
    ],
  );
  if (!row) throw conflict('Unable to save recipe.');
  return mapSavedRecipe(row);
}

interface InternalFood {
  id?: string;
  name?: string;
  sanskritName?: string;
  sanskrit_name?: string;
  category?: string;
  imageUrl?: string;
  image_url?: string;
  ayurvedicProperties?: Record<string, unknown>;
  ayurvedic_properties?: Record<string, unknown>;
  nutritionalFacts?: Record<string, unknown>;
  nutritional_facts?: Record<string, unknown>;
  therapeuticUses?: string[];
  therapeutic_uses?: string[];
  relatedRecipes?: string[];
  related_recipes?: string[];
  servingSize?: string;
  serving_size?: string;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fibre?: number;
  vitamins?: string | string[];
  minerals?: string;
}

function mapFood(food: InternalFood) {
  const props = (food.ayurvedicProperties ?? food.ayurvedic_properties ?? {}) as Record<string, unknown>;
  const facts = (food.nutritionalFacts ?? food.nutritional_facts ?? {}) as Record<string, unknown>;
  const keyVitaminsRaw = facts.keyVitamins ?? (Array.isArray(food.vitamins) ? food.vitamins : food.vitamins ? String(food.vitamins).split(',') : []);
  const keyVitamins = Array.isArray(keyVitaminsRaw) ? keyVitaminsRaw.map((v) => String(v).trim()).filter(Boolean) : [];
  return {
    id: String(food.id ?? crypto.randomUUID()),
    name: String(food.name ?? 'Ayurvedic Food'),
    sanskritName: (food.sanskritName ?? food.sanskrit_name) ? String(food.sanskritName ?? food.sanskrit_name) : undefined,
    category: String(food.category ?? 'Grains & Pulses'),
    ayurvedicProperties: {
      rasa: String(props.rasa ?? 'Balanced'),
      virya: String(props.virya ?? 'Cooling') === 'Heating' ? 'Heating' : 'Cooling',
      vipaka: String(props.vipaka ?? 'Sweet'),
      doshaEffect: String(props.doshaEffect ?? props.dosha_effect ?? 'Tridoshic in moderation'),
    },
    nutritionalFacts: {
      servingSize: String(facts.servingSize ?? food.servingSize ?? food.serving_size ?? '100 g'),
      calories: toNumber(facts.calories ?? food.calories, 0),
      proteinGrams: toNumber(facts.proteinGrams ?? food.protein, 0),
      carbsGrams: toNumber(facts.carbsGrams ?? food.carbs, 0),
      fatGrams: toNumber(facts.fatGrams ?? food.fat, 0),
      fiberGrams: toNumber(facts.fiberGrams ?? food.fibre, 0),
      keyVitamins,
    },
    therapeuticUses: food.therapeuticUses ?? food.therapeutic_uses ?? [],
    relatedRecipes: food.relatedRecipes ?? food.related_recipes ?? [],
  };
}

export async function listFoods(query: { query?: string; category?: string; limit?: number }) {
  const params = new URLSearchParams();
  if (query.query) params.set('query', query.query);
  if (query.category) params.set('category', query.category);
  if (query.limit) params.set('limit', String(query.limit));
  const path = `/internal/nutritionist/foods${params.toString() ? `?${params.toString()}` : ''}`;
  const response = await callInternal<{ success?: boolean; data?: InternalFood[] }>(NUTRITIONIST_URL, path);
  let foods = Array.isArray(response?.data) && response!.data.length > 0
    ? response!.data.map(mapFood)
    : FALLBACK_FOODS.map((food) => mapFood(food as InternalFood));

  if (query.query) {
    const term = query.query.toLowerCase();
    const filtered = foods.filter(
      (food) =>
        food.name.toLowerCase().includes(term) ||
        (food.sanskritName ?? '').toLowerCase().includes(term),
    );
    if (filtered.length) foods = filtered;
  }
  if (query.category && query.category !== 'All') {
    const term = query.category.toLowerCase();
    const filtered = foods.filter((food) => food.category.toLowerCase().includes(term));
    if (filtered.length) foods = filtered;
  }
  return foods.slice(0, Math.min(100, Math.max(1, query.limit ?? 50)));
}

export async function getFoodById(id: string) {
  const response = await callInternal<{ success?: boolean; data?: InternalFood }>(
    NUTRITIONIST_URL,
    `/internal/nutritionist/foods/${encodeURIComponent(id)}`,
  );
  if (response?.data) return mapFood(response.data);
  const fallback = FALLBACK_FOODS.find((food) => food.id === id);
  if (fallback) return mapFood(fallback as InternalFood);
  throw notFound('Food not found.');
}

const NUTRITION_SLOTS = ['breakfast', 'midMorning', 'lunch', 'eveningSnack', 'dinner'] as const;
const SLOT_MEALS: Record<Dosha, Record<(typeof NUTRITION_SLOTS)[number], string[]>> = {
  Vata: {
    breakfast: ['Warm oats with ghee and dates', 'Spiced moong porridge'],
    midMorning: ['Soaked almonds and warm milk'],
    lunch: ['Moong dal khichdi with ghee', 'Vegetable soup with rice'],
    eveningSnack: ['Warm ginger tea with seed mix'],
    dinner: ['Soft vegetable curry with rice'],
  },
  Pitta: {
    breakfast: ['Rice porridge with coconut', 'Sweet fruit bowl with ghee'],
    midMorning: ['Coconut water and sweet grapes'],
    lunch: ['Basmati rice, moong dal, cucumber salad'],
    eveningSnack: ['Coriander-fennel infusion'],
    dinner: ['Light kitchari with coriander'],
  },
  Kapha: {
    breakfast: ['Millet porridge with cinnamon', 'Warm ginger-tulsi tea with seeds'],
    midMorning: ['Steamed seasonal vegetables'],
    lunch: ['Quinoa vegetable soup', 'Millet roti with lentil soup'],
    eveningSnack: ['Herbal tulsi tea'],
    dinner: ['Light lentil soup with leafy greens'],
  },
};

export async function generateNutritionistPlan(
  input: {
    patientId?: string;
    goal?: string;
    dietaryPreference?: string;
    allergies?: string[];
    dailyTargets?: Record<string, number>;
    currentPlan?: Record<string, unknown>;
  },
  llm: LlmAdapter | null,
) {
  const goal = String(input.goal ?? 'Balanced Nutrition');
  const goalLower = goal.toLowerCase();
  const dosha: Dosha = goalLower.includes('weight loss')
    ? 'Kapha'
    : goalLower.includes('muscle') || goalLower.includes('gain')
      ? 'Vata'
      : goalLower.includes('condition')
        ? 'Pitta'
        : 'Vata';

  const targets = {
    calories: toNumber(input.dailyTargets?.calories, goalLower.includes('weight loss') ? 1700 : 2000),
    protein: toNumber(input.dailyTargets?.protein, goalLower.includes('muscle') || goalLower.includes('gain') ? 140 : 110),
    carbs: toNumber(input.dailyTargets?.carbs, 240),
    fat: toNumber(input.dailyTargets?.fat, 60),
    fibre: toNumber(input.dailyTargets?.fibre, 30),
    waterLitres: toNumber(input.dailyTargets?.waterLitres, 2.5),
  };

  let explanation = `Personalized ${goal} plan balancing ${dosha} tendencies with consistent meal timing and adequate hydration.`;
  let recommendations = [
    `Follow a ${dosha}-pacifying meal pattern with warm, freshly cooked foods.`,
    `Target ${targets.protein}g protein and ${targets.waterLitres}L water daily.`,
    'Keep meal timings consistent and avoid ultra-processed snacks.',
  ];
  let confidence = 88;
  let model = 'deterministic-nutrition-engine';
  let isFallback = true;

  const llmResult = await requestJson(
    llm,
    [
      {
        role: 'system',
        content:
          'You are a clinical nutrition plan assistant. Return ONLY JSON: {"explanation":"...","recommendations":["..."],"dailyTargets":{"calories":number,"protein":number,"carbs":number,"fat":number,"fibre":number,"waterLitres":number},"meals":{"breakfast":[],"midMorning":[],"lunch":[],"eveningSnack":[],"dinner":[]},"confidence":number}. Each meal item is {"foodName":"...","quantity":"...","servingSize":"...","calories":number,"protein":number,"carbs":number,"fat":number,"fibre":number,"vitamins":"...","minerals":"...","instructions":"...","notes":""}.',
      },
      {
        role: 'user',
        content: `goal=${goal}, dietaryPreference=${input.dietaryPreference ?? 'Vegetarian'}, allergies=${(input.allergies ?? []).join(', ') || 'none'}, targets=${JSON.stringify(targets)}`,
      },
    ],
    regeneratePlanAiSchema,
  );

  if (llmResult) {
    explanation = llmResult.data.explanation;
    recommendations = llmResult.data.recommendations;
    confidence = Math.min(96, llmResult.data.confidence);
    model = llmResult.model;
    isFallback = false;
    const meals = llmResult.data.meals as Record<string, unknown[]>;
    const normalizedMeals: Record<string, unknown[]> = {};
    for (const slot of NUTRITION_SLOTS) {
      const items = Array.isArray(meals[slot]) ? meals[slot] : [];
      normalizedMeals[slot] = items.map((item) => ({
        id: crypto.randomUUID(),
        ...(item as Record<string, unknown>),
      }));
    }
    if (Object.values(normalizedMeals).some((items) => items.length > 0)) {
      return { explanation, recommendations, dailyTargets: llmResult.data.dailyTargets, meals: normalizedMeals, confidence, model, isFallback };
    }
  }

  const allergyTerms = (input.allergies ?? []).map((a) => a.toLowerCase()).filter(Boolean);
  const splitShare: Record<(typeof NUTRITION_SLOTS)[number], number> = {
    breakfast: 0.22,
    midMorning: 0.08,
    lunch: 0.32,
    eveningSnack: 0.1,
    dinner: 0.28,
  };
  const meals: Record<string, unknown[]> = {};
  for (const slot of NUTRITION_SLOTS) {
    const slotCalories = targets.calories * splitShare[slot];
    const options = SLOT_MEALS[dosha][slot].filter(
      (option) => !allergyTerms.some((allergy) => option.toLowerCase().includes(allergy)),
    );
    const foodName = options[0] ?? SLOT_MEALS[dosha][slot][0];
    const count = slot === 'breakfast' || slot === 'lunch' || slot === 'dinner' ? 2 : 1;
    meals[slot] = Array.from({ length: count }, (_, index) => {
      const name = slot === 'midMorning' || slot === 'eveningSnack'
        ? foodName
        : `${foodName}${index > 0 ? ' (side)' : ''}`;
      const share = slotCalories / count;
      return {
        id: crypto.randomUUID(),
        foodName: name,
        quantity: index === 0 ? '1 serving' : '1/2 serving',
        servingSize: '1 bowl/cup',
        calories: Math.round(share),
        protein: Math.round((targets.protein * splitShare[slot]) / count),
        carbs: Math.round((targets.carbs * splitShare[slot]) / count),
        fat: Math.round((targets.fat * splitShare[slot]) / count),
        fibre: Math.round((targets.fibre * splitShare[slot]) / count),
        vitamins: index % 2 === 0 ? 'Vitamin C, B-complex' : 'Vitamin A, Iron',
        minerals: 'Calcium, Magnesium, Potassium',
        instructions: 'Cook fresh with minimal oil and warming spices.',
        notes: input.dietaryPreference ? `Suitable for ${input.dietaryPreference}` : '',
      };
    });
  }

  return { explanation, recommendations, dailyTargets: targets, meals, confidence, model, isFallback };
}
