export type VerificationStatus =
  | 'NOT_SUBMITTED'
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'ADDITIONAL_DOCUMENTS'
  | 'SUSPENDED';

export type DietaryPreference =
  | 'Vegetarian'
  | 'Vegan'
  | 'Non-Vegetarian'
  | 'Eggetarian'
  | 'Pescatarian'
  | 'Jain';

export type NutritionGoal =
  | 'Weight Loss'
  | 'Weight Gain'
  | 'Muscle Gain'
  | 'Healthy Eating'
  | 'Balanced Nutrition'
  | 'Condition Support';

export type ProgressStatus = 'Excellent' | 'On Track' | 'Needs Attention' | 'At Risk';

export type PlanStatus = 'Draft' | 'Active' | 'Completed' | 'Archived';

export type AiPlanStatus =
  | 'AI Generated'
  | 'Pending Review'
  | 'Changes Required'
  | 'Approved'
  | 'Rejected'
  | 'Shared with Patient';

export type ConsultationType = 'Video' | 'In-person' | 'Phone' | 'Chat';

export type MealSlot =
  | 'breakfast'
  | 'midMorning'
  | 'lunch'
  | 'eveningSnack'
  | 'dinner'
  | 'additional';

export type FoodCategory =
  | 'Fruits'
  | 'Vegetables'
  | 'Grains'
  | 'Millets'
  | 'Dairy'
  | 'Pulses & Legumes'
  | 'Nuts & Seeds'
  | 'Meat & Seafood'
  | 'Beverages';

export type AccessLevel = 'Full access' | 'Limited access' | 'Consent pending';

export interface Nutritionist {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  avatar: string;
  photoUrl?: string;
  specialization: string;
  qualifications: string;
  certifications: string;
  registrationNumber: string;
  experienceYears: number;
  clinic: string;
  languages: string[];
  bio: string;
  verificationStatus: VerificationStatus;
  verificationRemarks: string;
  documents: VerificationDocument[];
  availability: string;
  notificationPreferences: {
    newAssignments: boolean;
    consultations: boolean;
    planReviews: boolean;
    progressUpdates: boolean;
    announcements: boolean;
  };
}

export interface VerificationDocument {
  id: string;
  name: string;
  type: string;
  uploadedAt: string;
  status: 'Submitted' | 'Requested' | 'Approved' | 'Rejected';
}

export interface Patient {
  id: string;
  referenceId: string;
  name: string;
  initials: string;
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  dietaryPreference: DietaryPreference;
  nutritionGoal: NutritionGoal;
  restrictions: string[];
  assignedDate: string;
  planStatus: PlanStatus | 'No plan';
  progressStatus: ProgressStatus;
  accessLevel: AccessLevel;
  authorizedFields: string[];
  phone: string;
  email: string;
  nextConsultation?: string;
}

export interface DietaryProfile {
  patientId: string;
  heightCm: number;
  weightKg: number;
  activityLevel: 'Sedentary' | 'Lightly active' | 'Moderately active' | 'Very active';
  allergies: string[];
  intolerances: string[];
  dislikes: string[];
  restrictions: string[];
  preferredCuisines: string[];
  mealTimings: {
    breakfast: string;
    lunch: string;
    dinner: string;
  };
  waterIntakeLitres: number;
  goals: NutritionGoal[];
  healthConditions: string[];
  clinicianRestrictions: string[];
  notes: string;
}

export interface MealItem {
  id: string;
  foodName: string;
  quantity: string;
  servingSize: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fibre: number;
  vitamins: string;
  minerals: string;
  instructions: string;
  notes: string;
}

export type MealMap = Record<MealSlot, MealItem[]>;

export interface DailyTargets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fibre: number;
  waterLitres: number;
}

export interface DietPlan {
  id: string;
  patientId: string;
  patientName: string;
  goal: NutritionGoal;
  status: PlanStatus;
  preferences: DietaryPreference[];
  targets: DailyTargets;
  mealTimings: {
    breakfast: string;
    midMorning: string;
    lunch: string;
    eveningSnack: string;
    dinner: string;
  };
  meals: MealMap;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiPlan {
  id: string;
  patientId: string;
  patientName: string;
  goal: NutritionGoal;
  status: AiPlanStatus;
  generatedAt: string;
  model: string;
  confidence: number;
  explanation: string;
  recommendations: string[];
  targets: DailyTargets;
  meals: MealMap;
  nutritionistComments: string;
  reviewedAt?: string;
}

export interface Food {
  id: string;
  name: string;
  image: string;
  category: FoodCategory;
  servingSize: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fibre: number;
  vitamins: string;
  minerals: string;
  custom?: boolean;
}

export interface Recipe {
  id: string;
  name: string;
  image: string;
  category: FoodCategory;
  dietaryPreference: DietaryPreference[];
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fibre: number;
  prepTimeMinutes: number;
  servings: number;
  ingredients: string[];
  steps: string[];
  tags: string[];
}

export interface MealIntake {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fibre: number;
}

export interface NutritionLog {
  id: string;
  patientId: string;
  date: string;
  meals: Record<'breakfast' | 'lunch' | 'dinner' | 'snacks', MealIntake>;
  waterLitres: number;
  vitamins: string[];
  minerals: string[];
}

export interface ProgressRecord {
  id: string;
  patientId: string;
  date: string;
  weightKg: number;
  bmi: number;
  calories: number;
  targetCalories: number;
  adherence: number;
  waterLitres: number;
  goalCompletion: number;
  note?: string;
}

export interface Consultation {
  id: string;
  patientId: string;
  patientName: string;
  date: string;
  type: ConsultationType;
  goals: string[];
  summary: string;
  recommendedPlan: string;
  followUpDate?: string;
  notes?: string;
}

export interface NutritionistNotification {
  id: string;
  type: 'Assignment' | 'Consultation' | 'Plan Review' | 'Progress' | 'Announcement' | 'Verification';
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
}
