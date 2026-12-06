import { create } from 'zustand';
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
import {
  aiPlans as seedAiPlans,
  consultations as seedConsultations,
  dateWithOffset,
  dietaryProfiles as seedDietaryProfiles,
  dietPlans as seedDietPlans,
  foods as seedFoods,
  newId,
  notifications as seedNotifications,
  nutritionistProfile as seedNutritionist,
  nutritionLogs as seedNutritionLogs,
  patients as seedPatients,
  progressRecords as seedProgressRecords,
  recipes as seedRecipes,
} from '../services/nutritionistMockData';

interface NutritionistState {
  nutritionist: Nutritionist;
  patients: Patient[];
  dietaryProfiles: DietaryProfile[];
  dietPlans: DietPlan[];
  aiPlans: AiPlan[];
  foods: Food[];
  recipes: Recipe[];
  nutritionLogs: NutritionLog[];
  progressRecords: ProgressRecord[];
  consultations: Consultation[];
  notifications: NutritionistNotification[];

  updateProfile: (patch: Partial<Nutritionist>) => void;
  updateNotificationPreferences: (patch: Partial<Nutritionist['notificationPreferences']>) => void;
  setVerificationStatus: (status: VerificationStatus, remarks?: string) => void;
  addVerificationDocument: (document: Omit<VerificationDocument, 'id' | 'uploadedAt'>) => void;

  addDietPlan: (plan: Omit<DietPlan, 'id' | 'createdAt' | 'updatedAt'>) => DietPlan;
  updateDietPlan: (id: string, patch: Partial<DietPlan>) => void;
  deleteDietPlan: (id: string) => void;
  setDietPlanStatus: (id: string, status: PlanStatus) => void;

  updateAiPlan: (id: string, patch: Partial<AiPlan>) => void;
  setAiPlanStatus: (id: string, status: AiPlanStatus, comments?: string) => void;
  requestAiRegeneration: (id: string) => void;

  addFood: (food: Omit<Food, 'id'>) => void;
  updateFood: (id: string, patch: Partial<Food>) => void;

  recommendRecipe: (recipeId: string, patientId: string) => void;

  addNotification: (notification: Omit<NutritionistNotification, 'id' | 'createdAt' | 'read'>) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  addConsultationNote: (consultationId: string, note: string) => void;
  addConsultation: (consultation: Omit<Consultation, 'id'>) => void;
  addProgressNote: (patientId: string, note: string) => void;

  resetDemoData: () => void;
}

const initialData = {
  nutritionist: seedNutritionist,
  patients: seedPatients,
  dietaryProfiles: seedDietaryProfiles,
  dietPlans: seedDietPlans,
  aiPlans: seedAiPlans,
  foods: seedFoods,
  recipes: seedRecipes,
  nutritionLogs: seedNutritionLogs,
  progressRecords: seedProgressRecords,
  consultations: seedConsultations,
  notifications: seedNotifications,
};

export const useNutritionistStore = create<NutritionistState>((set, get) => ({
  ...initialData,

  updateProfile: (patch) =>
    set({ nutritionist: { ...get().nutritionist, ...patch } }),

  updateNotificationPreferences: (patch) =>
    set({
      nutritionist: {
        ...get().nutritionist,
        notificationPreferences: {
          ...get().nutritionist.notificationPreferences,
          ...patch,
        },
      },
    }),

  setVerificationStatus: (status, remarks) =>
    set({
      nutritionist: {
        ...get().nutritionist,
        verificationStatus: status,
        verificationRemarks: remarks ?? get().nutritionist.verificationRemarks,
      },
    }),

  addVerificationDocument: (document) =>
    set({
      nutritionist: {
        ...get().nutritionist,
        documents: [
          {
            ...document,
            id: newId('doc'),
            uploadedAt: dateWithOffset(0),
          },
          ...get().nutritionist.documents,
        ],
      },
    }),

  addDietPlan: (plan) => {
    const newPlan: DietPlan = {
      ...plan,
      id: `DP-${Math.floor(3000 + Math.random() * 6000)}`,
      createdAt: dateWithOffset(0),
      updatedAt: dateWithOffset(0),
    };
    set({ dietPlans: [newPlan, ...get().dietPlans] });
    return newPlan;
  },

  updateDietPlan: (id, patch) =>
    set({
      dietPlans: get().dietPlans.map((plan) =>
        plan.id === id ? { ...plan, ...patch, updatedAt: dateWithOffset(0) } : plan
      ),
    }),

  deleteDietPlan: (id) =>
    set({ dietPlans: get().dietPlans.filter((plan) => plan.id !== id) }),

  setDietPlanStatus: (id, status) =>
    set({
      dietPlans: get().dietPlans.map((plan) =>
        plan.id === id ? { ...plan, status, updatedAt: dateWithOffset(0) } : plan
      ),
    }),

  updateAiPlan: (id, patch) =>
    set({
      aiPlans: get().aiPlans.map((plan) => (plan.id === id ? { ...plan, ...patch } : plan)),
    }),

  setAiPlanStatus: (id, status, comments) =>
    set({
      aiPlans: get().aiPlans.map((plan) =>
        plan.id === id
          ? {
              ...plan,
              status,
              nutritionistComments: comments ?? plan.nutritionistComments,
              reviewedAt: status === 'Approved' ? dateWithOffset(0) : plan.reviewedAt,
            }
          : plan
      ),
    }),

  requestAiRegeneration: (id) =>
    set({
      aiPlans: get().aiPlans.map((plan) =>
        plan.id === id
          ? {
              ...plan,
              status: 'AI Generated',
              generatedAt: dateWithOffset(0),
              confidence: Math.min(96, plan.confidence + 2),
            }
          : plan
      ),
    }),

  addFood: (food) =>
    set({
      foods: [{ ...food, id: newId('food'), custom: true }, ...get().foods],
    }),

  updateFood: (id, patch) =>
    set({
      foods: get().foods.map((food) => (food.id === id ? { ...food, ...patch } : food)),
    }),

  recommendRecipe: (recipeId, patientId) => {
    const recipe = get().recipes.find((item) => item.id === recipeId);
    const patient = get().patients.find((item) => item.id === patientId);
    if (!recipe || !patient) return;
    set({
      notifications: [
        {
          id: newId('not'),
          type: 'Plan Review',
          title: 'Recipe recommended',
          message: `${recipe.name} was added to the recommendation queue for ${patient.name}.`,
          createdAt: dateWithOffset(0),
          read: false,
        },
        ...get().notifications,
      ],
    });
  },

  addNotification: (notification) =>
    set({
      notifications: [
        {
          ...notification,
          id: newId('not'),
          createdAt: dateWithOffset(0),
          read: false,
        },
        ...get().notifications,
      ],
    }),

  markNotificationRead: (id) =>
    set({
      notifications: get().notifications.map((item) =>
        item.id === id ? { ...item, read: true } : item
      ),
    }),

  markAllNotificationsRead: () =>
    set({
      notifications: get().notifications.map((item) => ({ ...item, read: true })),
    }),

  addConsultationNote: (consultationId, note) =>
    set({
      consultations: get().consultations.map((item) =>
        item.id === consultationId
          ? { ...item, notes: [item.notes, note].filter(Boolean).join(' ') }
          : item
      ),
    }),

  addConsultation: (consultation) =>
    set({
      consultations: [
        { ...consultation, id: `CON-${Math.floor(5000 + Math.random() * 4000)}` },
        ...get().consultations,
      ],
    }),

  addProgressNote: (patientId, note) => {
    const latest = get()
      .progressRecords.filter((record) => record.patientId === patientId)
      .sort((a, b) => (a.date < b.date ? 1 : -1))[0];

    if (!latest) return;
    set({
      progressRecords: [
        {
          ...latest,
          id: newId('progress'),
          date: dateWithOffset(0),
          note,
        },
        ...get().progressRecords,
      ],
    });
  },

  resetDemoData: () => set({ ...initialData }),
}));

export const selectUnreadNotificationCount = (state: NutritionistState) =>
  state.notifications.filter((item) => !item.read).length;

export const selectPatientById = (state: NutritionistState, id: string) =>
  state.patients.find((patient) => patient.id === id);

export const selectDietaryProfile = (state: NutritionistState, patientId: string) =>
  state.dietaryProfiles.find((profile) => profile.patientId === patientId);

export const selectPatientPlans = (state: NutritionistState, patientId: string) =>
  state.dietPlans.filter((plan) => plan.patientId === patientId);

export const selectPatientProgress = (state: NutritionistState, patientId: string) =>
  state.progressRecords
    .filter((record) => record.patientId === patientId)
    .sort((a, b) => (a.date < b.date ? 1 : -1));

export const selectPatientLogs = (state: NutritionistState, patientId: string) =>
  state.nutritionLogs
    .filter((log) => log.patientId === patientId)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
