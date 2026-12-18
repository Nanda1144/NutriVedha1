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

export const assistantAiSchema = z.object({
  message: z.string().min(1).max(4000),
  suggestedActions: z.array(z.string().min(1).max(120)).max(6).default([]),
});

export const mealItemSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(200),
  timeSlot: z.enum(['Breakfast', 'Lunch', 'Snacks', 'Dinner']),
  description: z.string().max(500).default(''),
  calories: z.number().min(0).max(5000),
  herbsUsed: z.array(z.string().max(120)).max(10).default([]),
  doshaSuitability: doshaArraySchema.default([]),
  prepTimeMinutes: z.number().min(0).max(600).default(15),
});

export const dayPlanSchema = z.object({
  dayName: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']),
  meals: z.array(mealItemSchema).min(1).max(8),
  totalCalories: z.number().min(0).max(10000),
  waterIntakeLiters: z.number().min(0).max(10),
  dailyHerbalTea: z.string().max(200).default(''),
});

export const dietPlanAiSchema = z.object({
  title: z.string().min(1).max(255),
  targetDosha: doshaSchema,
  weeklyPlan: z.array(dayPlanSchema).length(7),
  groceryList: z.array(z.string().max(200)).max(100),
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

export const signLanguageSchema = z.object({
  detectedGesture: z.string().min(1).max(200),
  translatedText: z.string().min(1).max(2000),
  confidence: z.number().min(0).max(100).optional().default(90),
  timestamp: z.string().optional(),
});

export const savedRecipeSchema = z.object({
  recipeId: z.string().optional(),
  title: z.string().min(1).max(255).optional(),
  recipeTitle: z.string().min(1).max(255).optional(),
  description: z.string().max(1000).optional(),
  prepTimeMinutes: z.number().min(0).max(600).optional(),
  cookTimeMinutes: z.number().min(0).max(600).optional(),
  servings: z.number().min(1).max(50).optional(),
  caloriesPerServing: z.number().min(0).max(5000).optional(),
  doshaAffinity: z.array(z.string()).optional(),
  category: z.string().max(100).optional(),
  ingredients: z.array(z.union([z.string(), z.object({ name: z.string(), amount: z.string().optional(), optional: z.boolean().optional() })])).optional(),
  instructions: z.array(z.string()).optional(),
  ayurvedicBenefits: z.array(z.string()).optional(),
  imageUrl: z.string().optional(),
});
