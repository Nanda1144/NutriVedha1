import type {
  AttendanceRecord,
  Exercise,
  FitnessMember,
  FitnessNotification,
  FitnessProgressRecord,
  FitnessSession,
  FitnessTrainer,
  Gym,
  MemberMembership,
  MembershipPlan,
  PartnerProfile,
  TrainingHistoryRecord,
  WorkoutPlan,
  YogaClass,
} from '../types';

/**
 * Frontend-only service contract for the Fitness Partner Portal.
 *
 * Every method is intentionally unimplemented against a backend. Pages and
 * stores use mock data today; wiring these methods to REST endpoints later
 * requires no component changes.
 */
export interface FitnessServiceContract {
  getPartner(role: PartnerProfile['role']): Promise<PartnerProfile>;
  updatePartner(id: string, patch: Partial<PartnerProfile>): Promise<PartnerProfile>;

  getGym(): Promise<Gym>;
  updateGym(patch: Partial<Gym>): Promise<Gym>;

  getTrainers(): Promise<FitnessTrainer[]>;
  createTrainer(trainer: Omit<FitnessTrainer, 'id'>): Promise<FitnessTrainer>;
  updateTrainer(id: string, patch: Partial<FitnessTrainer>): Promise<FitnessTrainer>;

  getMembers(): Promise<FitnessMember[]>;
  getMember(id: string): Promise<FitnessMember>;
  createMember(member: Omit<FitnessMember, 'id'>): Promise<FitnessMember>;
  updateMember(id: string, patch: Partial<FitnessMember>): Promise<FitnessMember>;

  getExercises(): Promise<Exercise[]>;
  createExercise(exercise: Omit<Exercise, 'id'>): Promise<Exercise>;

  getWorkoutPlans(): Promise<WorkoutPlan[]>;
  createWorkoutPlan(plan: Omit<WorkoutPlan, 'id' | 'createdAt' | 'updatedAt'>): Promise<WorkoutPlan>;
  updateWorkoutPlan(id: string, patch: Partial<WorkoutPlan>): Promise<WorkoutPlan>;

  getYogaClasses(): Promise<YogaClass[]>;
  createYogaClass(item: Omit<YogaClass, 'id'>): Promise<YogaClass>;
  updateYogaClass(id: string, patch: Partial<YogaClass>): Promise<YogaClass>;

  getSessions(): Promise<FitnessSession[]>;
  createSession(session: Omit<FitnessSession, 'id'>): Promise<FitnessSession>;
  updateSession(id: string, patch: Partial<FitnessSession>): Promise<FitnessSession>;

  getMembershipPlans(): Promise<MembershipPlan[]>;
  getMemberships(): Promise<MemberMembership[]>;

  getAttendance(): Promise<AttendanceRecord[]>;
  getProgress(): Promise<FitnessProgressRecord[]>;
  getTrainingHistory(): Promise<TrainingHistoryRecord[]>;

  getNotifications(): Promise<FitnessNotification[]>;
  markNotificationRead(id: string): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
}

/**
 * TODO(backend): Replace the mock implementation with an axios client bound to
 * `/api/v1/fitness-partner`. Keep the method signatures stable so the store and
 * pages remain unchanged.
 */
export const fitnessServiceEndpointMap: Record<keyof FitnessServiceContract, string> = {
  getPartner: 'GET /fitness-partner/me',
  updatePartner: 'PUT /fitness-partner/me',
  getGym: 'GET /fitness-partner/gym',
  updateGym: 'PUT /fitness-partner/gym',
  getTrainers: 'GET /fitness-partner/trainers',
  createTrainer: 'POST /fitness-partner/trainers',
  updateTrainer: 'PUT /fitness-partner/trainers/:id',
  getMembers: 'GET /fitness-partner/members',
  getMember: 'GET /fitness-partner/members/:id',
  createMember: 'POST /fitness-partner/members',
  updateMember: 'PUT /fitness-partner/members/:id',
  getExercises: 'GET /fitness-partner/exercises',
  createExercise: 'POST /fitness-partner/exercises',
  getWorkoutPlans: 'GET /fitness-partner/workout-plans',
  createWorkoutPlan: 'POST /fitness-partner/workout-plans',
  updateWorkoutPlan: 'PUT /fitness-partner/workout-plans/:id',
  getYogaClasses: 'GET /fitness-partner/yoga-classes',
  createYogaClass: 'POST /fitness-partner/yoga-classes',
  updateYogaClass: 'PUT /fitness-partner/yoga-classes/:id',
  getSessions: 'GET /fitness-partner/sessions',
  createSession: 'POST /fitness-partner/sessions',
  updateSession: 'PUT /fitness-partner/sessions/:id',
  getMembershipPlans: 'GET /fitness-partner/membership-plans',
  getMemberships: 'GET /fitness-partner/memberships',
  getAttendance: 'GET /fitness-partner/attendance',
  getProgress: 'GET /fitness-partner/progress',
  getTrainingHistory: 'GET /fitness-partner/training-history',
  getNotifications: 'GET /fitness-partner/notifications',
  markNotificationRead: 'PATCH /fitness-partner/notifications/:id/read',
  markAllNotificationsRead: 'PATCH /fitness-partner/notifications/read-all',
};
