export type FitnessRole = 'GYM_OWNER' | 'FITNESS_TRAINER';

export type VerificationStatus =
  | 'NOT_SUBMITTED'
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'ADDITIONAL_DOCUMENTS'
  | 'SUSPENDED';

export type PlanStatus = 'Draft' | 'Active' | 'Completed' | 'Archived';

export type MemberStatus = 'Active' | 'Inactive' | 'Frozen';

export type TrainerStatus = 'Active' | 'On Leave' | 'Inactive';

export type FitnessGoal =
  | 'Weight Loss'
  | 'Muscle Gain'
  | 'Strength'
  | 'Endurance'
  | 'Flexibility'
  | 'General Fitness'
  | 'Rehabilitation';

export type FitnessLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export type ExerciseCategory =
  | 'Strength'
  | 'Cardio'
  | 'Flexibility'
  | 'Balance'
  | 'Core'
  | 'Yoga'
  | 'Mobility';

export type YogaStyle =
  | 'Hatha'
  | 'Vinyasa'
  | 'Ashtanga'
  | 'Yin'
  | 'Power'
  | 'Restorative'
  | 'Pranayama';

export type ScheduleStatus = 'Scheduled' | 'Ongoing' | 'Completed' | 'Cancelled';

export type SessionType = 'Workout' | 'Yoga' | 'Assessment' | 'Consultation' | 'Group Class';

export type SessionStatus = 'Scheduled' | 'Completed' | 'Cancelled' | 'No Show';

export type PaymentStatus = 'Paid' | 'Pending' | 'Overdue';

export type MembershipStatus = 'Active' | 'Expired' | 'Frozen' | 'Cancelled';

export type AttendanceStatus = 'Present' | 'Late' | 'Absent' | 'Excused';

export type FitnessNotificationType =
  | 'Assignment'
  | 'Session'
  | 'Membership'
  | 'Progress'
  | 'Announcement'
  | 'Verification';

export interface NotificationPreferences {
  newAssignments: boolean;
  sessions: boolean;
  membershipRenewals: boolean;
  progressUpdates: boolean;
  announcements: boolean;
}

export interface VerificationDocument {
  id: string;
  name: string;
  type: string;
  uploadedAt: string;
  status: 'Submitted' | 'Requested' | 'Approved' | 'Rejected';
}

export interface PartnerProfile {
  id: string;
  role: FitnessRole;
  fullName: string;
  email: string;
  mobile: string;
  avatar: string;
  photoUrl?: string;
  designation: string;
  bio: string;
  languages: string[];
  linkedTrainerId?: string;
  experienceYears?: number;
  specializations?: string[];
  certifications?: string;
  trainingModes?: string[];
  trainingFees?: string;
  availability?: string;
  trainingPreferences?: string[];
  privacy?: {
    publicProfile: boolean;
    showProgress: boolean;
    allowDirectContact: boolean;
  };
  verificationStatus: VerificationStatus;
  verificationRemarks: string;
  documents: VerificationDocument[];
  notificationPreferences: NotificationPreferences;
}

export interface Gym {
  id: string;
  name: string;
  ownerName: string;
  email: string;
  phone: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  description: string;
  logo?: string;
  photos: string[];
  facilities: string[];
  equipment: string[];
  trainingPrograms: string[];
  openingHours: string;
  foundedYear: number;
  verificationStatus: VerificationStatus;
  verificationRemarks: string;
  documents: VerificationDocument[];
}

export interface FitnessTrainer {
  id: string;
  name: string;
  initials: string;
  email: string;
  phone: string;
  specialization: string;
  experienceYears: number;
  certifications: string;
  availability: string;
  status: TrainerStatus;
  rating: number;
  bio: string;
  joinedDate: string;
}

export interface FitnessMember {
  id: string;
  referenceId: string;
  name: string;
  initials: string;
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  goal: FitnessGoal;
  fitnessLevel: FitnessLevel;
  assignedTrainerId: string;
  assignedTrainerName: string;
  membershipPlanId: string;
  membershipPlanName: string;
  joinedDate: string;
  status: MemberStatus;
  medicalNotes: string;
  restrictions: string[];
  phone: string;
  email: string;
  nextSession?: string;
}

export interface Exercise {
  id: string;
  name: string;
  category: ExerciseCategory;
  muscleGroups: string[];
  equipment: string;
  difficulty: FitnessLevel;
  instructions: string;
  durationMinutes: number;
  caloriesPerMin: number;
  image: string;
  custom?: boolean;
}

export interface WorkoutExercise {
  id: string;
  exerciseId: string;
  exerciseName: string;
  sets: number;
  reps: string;
  restSeconds: number;
  durationMinutes: number;
  notes: string;
}

export interface WorkoutDay {
  id: string;
  day: string;
  focus: string;
  exercises: WorkoutExercise[];
}

export interface WorkoutPlan {
  id: string;
  name: string;
  memberId: string;
  memberName: string;
  trainerId: string;
  trainerName: string;
  goal: FitnessGoal;
  level: FitnessLevel;
  status: PlanStatus;
  durationWeeks: number;
  daysPerWeek: number;
  days: WorkoutDay[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface YogaClass {
  id: string;
  name: string;
  instructor: string;
  style: YogaStyle;
  day: string;
  startTime: string;
  durationMinutes: number;
  level: FitnessLevel;
  capacity: number;
  enrolled: number;
  location: string;
  description: string;
  status: ScheduleStatus;
}

export interface FitnessSession {
  id: string;
  title: string;
  type: SessionType;
  memberId?: string;
  memberName?: string;
  trainerId: string;
  trainerName: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  location: string;
  status: SessionStatus;
  notes: string;
}

export interface MembershipPlan {
  id: string;
  name: string;
  description: string;
  price: number;
  durationMonths: number;
  benefits: string[];
  status: 'Active' | 'Archived';
  popular?: boolean;
}

export interface MemberMembership {
  id: string;
  memberId: string;
  memberName: string;
  planId: string;
  planName: string;
  startDate: string;
  endDate: string;
  amountPaid: number;
  paymentStatus: PaymentStatus;
  status: MembershipStatus;
}

export interface AttendanceRecord {
  id: string;
  memberId: string;
  memberName: string;
  date: string;
  checkIn: string;
  checkOut?: string;
  sessionType: SessionType;
  status: AttendanceStatus;
}

export interface FitnessProgressRecord {
  id: string;
  memberId: string;
  memberName: string;
  date: string;
  weightKg: number;
  bodyFatPercent: number;
  bmi: number;
  chestCm: number;
  waistCm: number;
  hipsCm: number;
  armsCm: number;
  attendancePercent: number;
  strengthScore: number;
  note?: string;
}

export interface TrainingHistoryRecord {
  id: string;
  memberId: string;
  memberName: string;
  trainerId: string;
  trainerName: string;
  date: string;
  sessionType: SessionType;
  durationMinutes: number;
  exercisesCompleted: number;
  totalExercises: number;
  caloriesBurned: number;
  rating: number;
  status: SessionStatus;
  notes: string;
}

export interface FitnessNotification {
  id: string;
  type: FitnessNotificationType;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
}
