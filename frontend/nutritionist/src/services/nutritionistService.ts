import type {
  AiPlan,
  AiPlanStatus,
  Consultation,
  DietaryProfile,
  DietPlan,
  Food,
  Nutritionist,
  NutritionistNotification,
  NutritionLog,
  Patient,
  PlanStatus,
  ProgressRecord,
  Recipe,
  VerificationDocument,
  VerificationStatus,
} from '../types';

/**
 * Frontend-only service contract for the Nutritionist Portal.
 *
 * Every method is intentionally unimplemented against a backend. Pages and
 * stores use mock data today; wiring these methods to REST endpoints later
 * requires no component changes.
 */
export interface NutritionistServiceContract {
  getNutritionist(): Promise<Nutritionist>;
  updateNutritionist(patch: Partial<Nutritionist>): Promise<Nutritionist>;
  getVerification(): Promise<{
    status: VerificationStatus;
    remarks: string;
    documents: VerificationDocument[];
  }>;
  submitVerificationDocument(document: Omit<VerificationDocument, 'id' | 'uploadedAt'>): Promise<VerificationDocument>;

  getPatients(): Promise<Patient[]>;
  getPatient(patientId: string): Promise<Patient>;
  getDietaryProfile(patientId: string): Promise<DietaryProfile>;

  getDietPlans(): Promise<DietPlan[]>;
  createDietPlan(plan: Omit<DietPlan, 'id' | 'createdAt' | 'updatedAt'>): Promise<DietPlan>;
  updateDietPlan(id: string, patch: Partial<DietPlan>): Promise<DietPlan>;
  setDietPlanStatus(id: string, status: PlanStatus): Promise<DietPlan>;

  getAiPlans(): Promise<AiPlan[]>;
  reviewAiPlan(id: string, status: AiPlanStatus, comments?: string): Promise<AiPlan>;
  regenerateAiPlan(id: string): Promise<AiPlan>;

  getFoods(): Promise<Food[]>;
  createFood(food: Omit<Food, 'id'>): Promise<Food>;
  updateFood(id: string, patch: Partial<Food>): Promise<Food>;

  getRecipes(): Promise<Recipe[]>;
  recommendRecipe(recipeId: string, patientId: string): Promise<void>;

  getNutritionLogs(patientId?: string): Promise<NutritionLog[]>;
  getProgress(patientId?: string): Promise<ProgressRecord[]>;
  getConsultations(): Promise<Consultation[]>;

  getNotifications(): Promise<NutritionistNotification[]>;
  markNotificationRead(id: string): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
}

/**
 * TODO(backend): Replace the mock implementation with an axios client bound to
 * `/api/v1/nutritionist`. Keep the method signatures stable so the store and
 * pages remain unchanged.
 */
export const nutritionistServiceEndpointMap: Record<keyof NutritionistServiceContract, string> = {
  getNutritionist: 'GET /nutritionist/me',
  updateNutritionist: 'PUT /nutritionist/me',
  getVerification: 'GET /nutritionist/verification',
  submitVerificationDocument: 'POST /nutritionist/verification/documents',
  getPatients: 'GET /nutritionist/patients',
  getPatient: 'GET /nutritionist/patients/:id',
  getDietaryProfile: 'GET /nutritionist/patients/:id/dietary-profile',
  getDietPlans: 'GET /nutritionist/diet-plans',
  createDietPlan: 'POST /nutritionist/diet-plans',
  updateDietPlan: 'PUT /nutritionist/diet-plans/:id',
  setDietPlanStatus: 'PATCH /nutritionist/diet-plans/:id/status',
  getAiPlans: 'GET /nutritionist/ai-plans',
  reviewAiPlan: 'PATCH /nutritionist/ai-plans/:id/review',
  regenerateAiPlan: 'POST /nutritionist/ai-plans/:id/regenerate',
  getFoods: 'GET /nutritionist/foods',
  createFood: 'POST /nutritionist/foods',
  updateFood: 'PUT /nutritionist/foods/:id',
  getRecipes: 'GET /nutritionist/recipes',
  recommendRecipe: 'POST /nutritionist/recipes/:id/recommend',
  getNutritionLogs: 'GET /nutritionist/nutrition-logs',
  getProgress: 'GET /nutritionist/progress',
  getConsultations: 'GET /nutritionist/consultations',
  getNotifications: 'GET /nutritionist/notifications',
  markNotificationRead: 'PATCH /nutritionist/notifications/:id/read',
  markAllNotificationsRead: 'PATCH /nutritionist/notifications/read-all',
};
