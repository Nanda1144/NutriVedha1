import { z } from 'zod';

export const doshaSchema = z.enum(['Vata', 'Pitta', 'Kapha']);
export const doshaArraySchema = z.array(doshaSchema);

export const symptomScanAiSchema = z.object({
  conditionAssessment: z.string().min(1).max(1000),
  doshaImbalance: z.object({
    primary: doshaSchema,
    severity: z.enum(['Mild', 'Moderate', 'Noticeable']),
    description: z.string().min(1).max(1000),
  }),
  recommendations: z.object({
    herbs: z.array(z.string().min(1).max(120)).max(12),
    lifestyleTips: z.array(z.string().min(1).max(300)).max(12),
    dietAdjustments: z.array(z.string().min(1).max(300)).max(12),
  }),
  urgencyLevel: z.enum(['Home Care / Routine', 'Consultation Recommended', 'Urgent Medical Attention']),
  confidenceScore: z.number().min(0).max(100),
});

export const assistantActionSchema = z.object({
  label: z.string().trim().min(1).max(80),
  route: z.string().trim().min(1).max(200),
});

export const assistantAiSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  suggestedActions: z
    .array(z.union([z.string().trim().min(1).max(200), assistantActionSchema]))
    .max(6)
    .default([]),
});

const MEAL_SLOTS = ['Breakfast', 'Lunch', 'Snacks', 'Dinner'] as const;
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export const generateDietPlanRequestSchema = z.object({
  targetDosha: doshaSchema,
  budgetWeeklyINR: z.number().finite().positive(),
  dietaryPreference: z.string().trim().max(100).optional(),
  allergies: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
});

export const mealItemSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    name: z.string().trim().min(1).max(200),
    timeSlot: z.enum(MEAL_SLOTS),
    description: z.string().max(1000).default(''),
    calories: z.number().finite().min(0).max(5000),
    herbsUsed: z.array(z.string().trim().min(1).max(120)).max(10).default([]),
    doshaSuitability: doshaArraySchema.max(3).default([]),
    prepTimeMinutes: z.number().finite().int().min(0).max(600).default(15),
  })
  .strict();

export const dayPlanSchema = z
  .object({
    dayName: z.enum(DAY_NAMES),
    meals: z.array(mealItemSchema).length(MEAL_SLOTS.length),
    totalCalories: z.number().finite().min(0).max(10000),
    waterIntakeLiters: z.number().finite().min(0).max(10),
    dailyHerbalTea: z.string().max(200).default(''),
  })
  .strict()
  .superRefine((day, ctx) => {
    const present = new Set(day.meals.map((meal) => meal.timeSlot));
    for (const slot of MEAL_SLOTS) {
      if (!present.has(slot)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Day plan is missing the ${slot} meal.`,
          path: ['meals'],
        });
      }
    }
  });

export const dietPlanAiSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    targetDosha: doshaSchema,
    weeklyPlan: z.array(dayPlanSchema).length(DAY_NAMES.length),
    groceryList: z.array(z.string().trim().min(1).max(200)).min(1).max(100),
  })
  .strict()
  .superRefine((plan, ctx) => {
    const days = new Set(plan.weeklyPlan.map((day) => day.dayName));
    for (const dayName of DAY_NAMES) {
      if (!days.has(dayName)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Weekly plan is missing ${dayName}.`,
          path: ['weeklyPlan'],
        });
      }
    }
  });

export const regeneratePlanAiSchema = z.object({
  explanation: z.string().max(1000).default(''),
  recommendations: z.array(z.string().max(300)).max(12).default([]),
  dailyTargets: z.object({
    calories: z.number().min(800).max(6000),
    protein: z.number().min(0).max(500),
    carbs: z.number().min(0).max(800),
    fat: z.number().min(0).max(300),
    fibre: z.number().min(0).max(150),
    waterLitres: z.number().min(0).max(10),
  }),
  meals: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  confidence: z.number().min(0).max(100).default(85),
});

const MAX_SIGN_LANGUAGE_FUTURE_MS = 5 * 60 * 1000;

export const signLanguageSchema = z
  .object({
    detectedGesture: z.string().trim().min(1).max(200),
    translatedText: z.string().trim().min(1).max(2000),
    confidence: z.number().min(0).max(1),
    timestamp: z
      .string()
      .datetime({ offset: true })
      .refine(
        (value) => Date.parse(value) <= Date.now() + MAX_SIGN_LANGUAGE_FUTURE_MS,
        'timestamp cannot be in the future.',
      ),
  });

const storedMealSchema = z
  .object({
    id: z.string().trim().min(1),
    name: z.string().trim().min(1),
    timeSlot: z.enum(MEAL_SLOTS),
    description: z.string().optional(),
    calories: z.number().finite().min(0),
    herbsUsed: z.array(z.string()).optional(),
    doshaSuitability: z.array(doshaSchema).optional(),
    prepTimeMinutes: z.number().finite().min(0).optional(),
  })
  .passthrough();

const storedDayPlanSchema = z
  .object({
    dayName: z.enum(DAY_NAMES),
    meals: z.array(storedMealSchema).min(1),
    totalCalories: z.number().finite().min(0).optional(),
    waterIntakeLiters: z.number().finite().min(0).optional(),
    dailyHerbalTea: z.string().optional(),
  })
  .passthrough();

const legacyDayPlanSchema = z
  .object({
    day: z.string().trim().min(1),
    breakfast: z.string().trim().min(1),
    lunch: z.string().trim().min(1),
    dinner: z.string().trim().min(1),
  })
  .passthrough();

export const storedDietPlanRecordSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1),
  title: z.string().trim().min(1).max(255),
  target_dosha: doshaSchema,
  budget_weekly_inr: z.union([z.number(), z.string()]).refine((value) => {
    const numeric = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(numeric) && numeric >= 0;
  }, 'budget_weekly_inr must be a non-negative number'),
  weekly_plan: z.array(z.union([storedDayPlanSchema, legacyDayPlanSchema])).min(1),
  grocery_list: z.array(z.string().trim().min(1)).min(1),
  doctor_verified: z.boolean(),
  is_active: z.boolean(),
  created_at: z
    .union([z.string(), z.date()])
    .refine(
      (value) => !Number.isNaN(Date.parse(value instanceof Date ? value.toISOString() : value)),
      'created_at must be a valid date',
    ),
});

function preprocessOptionalText(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return value;
}

function preprocessStringList(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    return trimmed
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return value;
}

function preprocessOptionalNumber(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
  }
  return value;
}

const recipeStringListSchema = z.preprocess(
  preprocessStringList,
  z.array(z.string().trim().min(1).max(120)).max(100),
);

const optionalRecipeDoshaSchema = z.preprocess(
  preprocessOptionalText,
  z.enum(['Vata', 'Pitta', 'Kapha']).optional(),
);

function optionalRecipeTextSchema(maxLength: number) {
  return z.preprocess(preprocessOptionalText, z.string().trim().max(maxLength).optional());
}

export const recommendRecipesRequestSchema = z
  .object({
    ingredients: recipeStringListSchema.optional(),
    allergies: recipeStringListSchema.optional(),
    dietaryPreference: optionalRecipeTextSchema(100),
    dosha: optionalRecipeDoshaSchema,
    targetDosha: optionalRecipeDoshaSchema,
    category: optionalRecipeTextSchema(100),
    limit: z.preprocess(preprocessOptionalNumber, z.number().int().min(1).max(50).optional()),
  })
  .superRefine((value, ctx) => {
    if (value.dosha && value.targetDosha && value.dosha !== value.targetDosha) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'dosha and targetDosha must match when both are provided.',
        path: ['dosha'],
      });
    }
  });

export const recommendRecipesQuerySchema = recommendRecipesRequestSchema;

export const foodsQuerySchema = z.object({
  query: optionalRecipeTextSchema(100),
  search: optionalRecipeTextSchema(100),
  category: optionalRecipeTextSchema(100),
  maxCalories: z.preprocess(
    preprocessOptionalNumber,
    z.number().finite().min(0).max(100000).optional(),
  ),
  minProtein: z.preprocess(
    preprocessOptionalNumber,
    z.number().finite().min(0).max(10000).optional(),
  ),
  sort: optionalRecipeTextSchema(30),
  page: z.preprocess(preprocessOptionalNumber, z.number().int().min(1).optional()),
  pageSize: z.preprocess(preprocessOptionalNumber, z.number().int().min(1).max(100).optional()),
  limit: z.preprocess(preprocessOptionalNumber, z.number().int().min(1).max(100).optional()),
  offset: z.preprocess(preprocessOptionalNumber, z.number().int().min(0).optional()),
});

const savedIngredientSchema = z.union([
  z.string().trim().min(1).max(200),
  z
    .object({
      name: z.string().trim().min(1).max(200),
      amount: z.union([z.string(), z.number()]).optional(),
      qty: z.union([z.string(), z.number()]).optional(),
      quantity: z.union([z.string(), z.number()]).optional(),
      unit: z.string().trim().max(50).optional(),
      optional: z.boolean().optional(),
    })
    .passthrough(),
]);

export const savedRecipeSchema = z.object({
  recipeId: z.string().trim().min(1).max(100).optional(),
  id: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(1).max(255).optional(),
  recipeTitle: z.string().trim().min(1).max(255).optional(),
  description: z.string().trim().max(1000).optional(),
  prepTimeMinutes: z.number().finite().min(0).max(600).optional(),
  cookTimeMinutes: z.number().finite().min(0).max(600).optional(),
  servings: z.number().finite().int().min(1).max(50).optional(),
  caloriesPerServing: z.number().finite().min(0).max(5000).optional(),
  doshaAffinity: z.preprocess(
    (value) => {
      if (typeof value === 'string') {
        return value
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean);
      }
      return value;
    },
    z.array(z.string().trim().min(1).max(50)).max(10),
  ).optional(),
  category: z.string().trim().max(100).optional(),
  ingredients: z.array(savedIngredientSchema).max(100).optional(),
  instructions: z
    .union([
      z.array(z.string().trim().min(1).max(2000)).max(100),
      z.string().trim().min(1).max(10000),
    ])
    .optional(),
  ayurvedicBenefits: z.array(z.string().trim().min(1).max(500)).max(50).optional(),
  imageUrl: z.string().trim().max(2000).optional(),
});
