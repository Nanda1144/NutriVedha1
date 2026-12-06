import type {
  AttendanceRecord,
  Exercise,
  FitnessGoal,
  FitnessLevel,
  FitnessMember,
  FitnessNotification,
  FitnessProgressRecord,
  FitnessSession,
  FitnessTrainer,
  Gym,
  MemberMembership,
  MembershipPlan,
  PartnerProfile,
  SessionStatus,
  TrainingHistoryRecord,
  WorkoutDay,
  WorkoutExercise,
  WorkoutPlan,
  YogaClass,
} from '../types';

let seq = 0;
const nextId = (prefix: string) => `${prefix}_${++seq}`;

export const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export const FITNESS_GOALS: FitnessGoal[] = [
  'Weight Loss',
  'Muscle Gain',
  'Strength',
  'Endurance',
  'Flexibility',
  'General Fitness',
  'Rehabilitation',
];

export const FITNESS_LEVELS: FitnessLevel[] = ['Beginner', 'Intermediate', 'Advanced'];

export const EXERCISE_CATEGORIES = [
  'Strength',
  'Cardio',
  'Flexibility',
  'Balance',
  'Core',
  'Yoga',
  'Mobility',
] as const;

export const YOGA_STYLES = [
  'Hatha',
  'Vinyasa',
  'Ashtanga',
  'Yin',
  'Power',
  'Restorative',
  'Pranayama',
] as const;

export const SESSION_TYPES = ['Workout', 'Yoga', 'Assessment', 'Consultation', 'Group Class'] as const;

export const dateWithOffset = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const formatDate = (iso: string): string => {
  if (!iso) return '-';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const formatDateTime = (iso: string): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const formatCurrency = (value: number): string =>
  `INR ${value.toLocaleString('en-IN')}`;

export const initialsOf = (name: string): string =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

export const bmiOf = (weightKg: number, heightCm: number): number =>
  Number((weightKg / Math.pow(heightCm / 100, 2)).toFixed(1));

export const newId = (prefix: string): string =>
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

export const daysUntil = (iso: string): number => {
  const target = new Date(`${iso}T00:00:00`).getTime();
  const today = new Date(`${dateWithOffset(0)}T00:00:00`).getTime();
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
};

const workoutExercise = (
  exerciseId: string,
  exerciseName: string,
  sets: number,
  reps: string,
  restSeconds: number,
  durationMinutes: number,
  notes = ''
): WorkoutExercise => ({
  id: nextId('wex'),
  exerciseId,
  exerciseName,
  sets,
  reps,
  restSeconds,
  durationMinutes,
  notes,
});

const workoutDay = (day: string, focus: string, exercises: WorkoutExercise[]): WorkoutDay => ({
  id: nextId('wday'),
  day,
  focus,
  exercises,
});

export const gymOwnerProfile: PartnerProfile = {
  id: 'partner_owner_01',
  role: 'GYM_OWNER',
  fullName: 'Arjun Nair',
  email: 'arjun.nair@nutrivedha.fitness',
  mobile: '+91 98450 45610',
  avatar: 'AN',
  designation: 'Founder & Gym Owner',
  bio: 'Owner of NutriVedha Strength & Wellness Studio, focused on coach-led strength training and Ayurveda-informed recovery.',
  languages: ['English', 'Hindi', 'Kannada'],
  trainingModes: ['Offline', 'Online'],
  availability: 'Mon-Sat, 6:00 AM - 9:00 PM',
  trainingPreferences: ['Strength training', 'Functional fitness', 'Recovery & mobility'],
  privacy: { publicProfile: true, showProgress: false, allowDirectContact: true },
  verificationStatus: 'APPROVED',
  verificationRemarks:
    'Business registration and facility documents verified by the NutriVedha partner governance team. Demonstration account only.',
  documents: [
    { id: 'odoc_1', name: 'Business Registration Certificate', type: 'Registration', uploadedAt: dateWithOffset(-180), status: 'Approved' },
    { id: 'odoc_2', name: 'Gym Facility Safety Certificate', type: 'Facility', uploadedAt: dateWithOffset(-175), status: 'Approved' },
    { id: 'odoc_3', name: 'Owner Identity Proof', type: 'Identity', uploadedAt: dateWithOffset(-175), status: 'Approved' },
  ],
  notificationPreferences: {
    newAssignments: true,
    sessions: true,
    membershipRenewals: true,
    progressUpdates: true,
    announcements: false,
  },
};

export const fitnessTrainerProfile: PartnerProfile = {
  id: 'partner_trainer_01',
  role: 'FITNESS_TRAINER',
  fullName: 'Priya Menon',
  email: 'priya.menon@nutrivedha.fitness',
  mobile: '+91 98860 78221',
  avatar: 'PM',
  designation: 'Senior Fitness Trainer',
  bio: 'Certified functional training and yoga coach working with members on strength, mobility and sustainable fat loss.',
  languages: ['English', 'Hindi', 'Tamil'],
  linkedTrainerId: 'trn_02',
  experienceYears: 8,
  specializations: ['Functional Training', 'Yoga', 'Fat Loss'],
  certifications: 'K11 Certified Personal Trainer, Yoga Instructor Certification',
  trainingModes: ['Offline', 'Online'],
  trainingFees: 'INR 1,200 / session',
  availability: 'Mon-Sat, 6:00 AM - 2:00 PM',
  trainingPreferences: ['Strength & conditioning', 'Yoga & mobility', 'Sustainable fat loss'],
  privacy: { publicProfile: true, showProgress: true, allowDirectContact: true },
  verificationStatus: 'APPROVED',
  verificationRemarks:
    'Training certifications verified by the NutriVedha fitness governance team. Demonstration account only.',
  documents: [
    { id: 'tdoc_1', name: 'K11 Certified Personal Trainer', type: 'Certification', uploadedAt: dateWithOffset(-140), status: 'Approved' },
    { id: 'tdoc_2', name: 'Yoga Instructor Certification', type: 'Certification', uploadedAt: dateWithOffset(-138), status: 'Approved' },
    { id: 'tdoc_3', name: 'Trainer Identity Proof', type: 'Identity', uploadedAt: dateWithOffset(-138), status: 'Approved' },
  ],
  notificationPreferences: {
    newAssignments: true,
    sessions: true,
    membershipRenewals: false,
    progressUpdates: true,
    announcements: true,
  },
};

export const partnerProfiles: PartnerProfile[] = [gymOwnerProfile, fitnessTrainerProfile];

export const gym: Gym = {
  id: 'gym_01',
  name: 'NutriVedha Strength & Wellness Studio',
  ownerName: 'Arjun Nair',
  email: 'studio@nutrivedha.fitness',
  phone: '+91 80 4123 8890',
  addressLine: '2nd Floor, 14 Indiranagar 100 Feet Road',
  city: 'Bengaluru',
  state: 'Karnataka',
  pincode: '560038',
  description:
    'A coach-led strength and wellness studio combining traditional resistance training with yoga and Ayurveda-informed recovery.',
  logo: '',
  photos: [],
  facilities: ['Strength floor', 'Cardio zone', 'Yoga studio', 'Functional turf', 'Recovery room', 'Locker rooms'],
  equipment: ['Barbells & plates', 'Dumbbells', 'Cable machines', 'Treadmills', 'Rowers', 'Yoga props'],
  trainingPrograms: ['Strength & conditioning', 'Weight loss', 'Yoga & mobility', 'Rehabilitation support'],
  openingHours: 'Mon-Sat, 5:30 AM - 10:00 PM; Sun, 6:00 AM - 2:00 PM',
  foundedYear: 2019,
  verificationStatus: 'APPROVED',
  verificationRemarks: 'Facility and business documents verified for the demonstration workspace.',
  documents: [
    { id: 'gdoc_1', name: 'Gym License', type: 'License', uploadedAt: dateWithOffset(-180), status: 'Approved' },
    { id: 'gdoc_2', name: 'Fire Safety Certificate', type: 'Safety', uploadedAt: dateWithOffset(-120), status: 'Approved' },
  ],
};

export const trainers: FitnessTrainer[] = [
  {
    id: 'trn_01',
    name: 'Rahul Verma',
    initials: 'RV',
    email: 'rahul.verma@nutrivedha.fitness',
    phone: '+91 99001 22334',
    specialization: 'Strength & Conditioning',
    experienceYears: 9,
    certifications: 'NSCA-CSCS, K11 Certified Trainer',
    availability: 'Mon-Sat, 6:00 AM - 2:00 PM',
    status: 'Active',
    rating: 4.8,
    bio: 'Powerlifting background with a focus on progressive overload and injury-safe barbell technique.',
    joinedDate: dateWithOffset(-900),
  },
  {
    id: 'trn_02',
    name: 'Priya Menon',
    initials: 'PM',
    email: 'priya.menon@nutrivedha.fitness',
    phone: '+91 98860 78221',
    specialization: 'Functional Training & Yoga',
    experienceYears: 7,
    certifications: 'K11 CPT, RYT-500 Yoga Alliance',
    availability: 'Mon-Fri, 7:00 AM - 4:00 PM; Sat, 7:00 AM - 12:00 PM',
    status: 'Active',
    rating: 4.9,
    bio: 'Blends functional strength circuits with mobility and yoga for sustainable, pain-free progress.',
    joinedDate: dateWithOffset(-640),
  },
  {
    id: 'trn_03',
    name: 'Vikram Rao',
    initials: 'VR',
    email: 'vikram.rao@nutrivedha.fitness',
    phone: '+91 97400 33445',
    specialization: 'HIIT & Metabolic Conditioning',
    experienceYears: 6,
    certifications: 'ACE-CPT, Precision Nutrition L1',
    availability: 'Mon-Sat, 5:30 AM - 1:00 PM',
    status: 'Active',
    rating: 4.7,
    bio: 'High-energy conditioning coach specialising in fat loss and endurance for busy professionals.',
    joinedDate: dateWithOffset(-520),
  },
  {
    id: 'trn_04',
    name: 'Sneha Pillai',
    initials: 'SP',
    email: 'sneha.pillai@nutrivedha.fitness',
    phone: '+91 90080 44556',
    specialization: 'Yoga & Mobility',
    experienceYears: 10,
    certifications: 'RYT-500, Yin Yoga Specialist',
    availability: 'Tue-Sun, 6:00 AM - 12:00 PM',
    status: 'Active',
    rating: 4.9,
    bio: 'Therapeutic yoga teacher focusing on flexibility, breath work and stress recovery.',
    joinedDate: dateWithOffset(-1100),
  },
  {
    id: 'trn_05',
    name: 'Karan Malhotra',
    initials: 'KM',
    email: 'karan.malhotra@nutrivedha.fitness',
    phone: '+91 99450 55667',
    specialization: 'Rehabilitation & Corrective Exercise',
    experienceYears: 8,
    certifications: 'NASM-CES, FMS Level 2',
    availability: 'Mon-Fri, 9:00 AM - 6:00 PM',
    status: 'On Leave',
    rating: 4.6,
    bio: 'Corrective exercise specialist supporting members returning from injury with graded programming.',
    joinedDate: dateWithOffset(-780),
  },
  {
    id: 'trn_06',
    name: 'Divya Suresh',
    initials: 'DS',
    email: 'divya.suresh@nutrivedha.fitness',
    phone: '+91 98450 66778',
    specialization: 'Pilates & Core Training',
    experienceYears: 5,
    certifications: 'BASI Pilates, Core Stability Specialist',
    availability: 'Wed-Sun, 8:00 AM - 4:00 PM',
    status: 'Active',
    rating: 4.8,
    bio: 'Pilates instructor building core strength, posture and body awareness.',
    joinedDate: dateWithOffset(-410),
  },
];

const memberSeed: Array<{
  id: string;
  name: string;
  age: number;
  gender: FitnessMember['gender'];
  goal: FitnessGoal;
  level: FitnessLevel;
  trainerId: string;
  planId: string;
  joinedOffset: number;
  status: FitnessMember['status'];
  medicalNotes: string;
  restrictions: string[];
}> = [
  { id: 'mem_01', name: 'Aarav Sharma', age: 34, gender: 'Male', goal: 'Weight Loss', level: 'Intermediate', trainerId: 'trn_02', planId: 'plan_02', joinedOffset: -92, status: 'Active', medicalNotes: 'Borderline high LDL; desk-based work.', restrictions: ['Avoid heavy overhead pressing'] },
  { id: 'mem_02', name: 'Meera Iyer', age: 46, gender: 'Female', goal: 'General Fitness', level: 'Beginner', trainerId: 'trn_02', planId: 'plan_01', joinedOffset: -140, status: 'Active', medicalNotes: 'Type 2 diabetes (managed); glucose monitoring.', restrictions: ['Monitor intensity; hydrate frequently'] },
  { id: 'mem_03', name: 'Rohan Patel', age: 29, gender: 'Male', goal: 'Muscle Gain', level: 'Advanced', trainerId: 'trn_01', planId: 'plan_03', joinedOffset: -210, status: 'Active', medicalNotes: 'No reported conditions.', restrictions: [] },
  { id: 'mem_04', name: 'Ananya Rao', age: 38, gender: 'Female', goal: 'Flexibility', level: 'Beginner', trainerId: 'trn_04', planId: 'plan_04', joinedOffset: -60, status: 'Active', medicalNotes: 'Iron-deficiency anaemia (monitored).', restrictions: ['Avoid prolonged inversions'] },
  { id: 'mem_05', name: 'Vikram Singh', age: 52, gender: 'Male', goal: 'Rehabilitation', level: 'Beginner', trainerId: 'trn_05', planId: 'plan_05', joinedOffset: -168, status: 'Frozen', medicalNotes: 'Hypertension (managed); lower-back strain recovery.', restrictions: ['No heavy deadlifts', 'Low-impact only'] },
  { id: 'mem_06', name: 'Sneha Kulkarni', age: 31, gender: 'Female', goal: 'Weight Loss', level: 'Intermediate', trainerId: 'trn_02', planId: 'plan_02', joinedOffset: -35, status: 'Active', medicalNotes: 'PCOS (managed).', restrictions: ['Nut-free environment'] },
  { id: 'mem_07', name: 'Kabir Menon', age: 41, gender: 'Male', goal: 'Endurance', level: 'Intermediate', trainerId: 'trn_03', planId: 'plan_06', joinedOffset: -120, status: 'Active', medicalNotes: 'No reported conditions.', restrictions: [] },
  { id: 'mem_08', name: 'Isha Deshpande', age: 26, gender: 'Female', goal: 'Muscle Gain', level: 'Beginner', trainerId: 'trn_02', planId: 'plan_03', joinedOffset: -22, status: 'Active', medicalNotes: 'Lactose intolerance.', restrictions: [] },
  { id: 'mem_09', name: 'Aditya Kulkarni', age: 35, gender: 'Male', goal: 'Strength', level: 'Advanced', trainerId: 'trn_06', planId: 'plan_03', joinedOffset: -300, status: 'Active', medicalNotes: 'No reported conditions.', restrictions: [] },
  { id: 'mem_10', name: 'Nisha Nair', age: 27, gender: 'Female', goal: 'General Fitness', level: 'Beginner', trainerId: 'trn_02', planId: 'plan_01', joinedOffset: -14, status: 'Inactive', medicalNotes: 'No reported conditions.', restrictions: [] },
];

export const membershipPlans: MembershipPlan[] = [
  {
    id: 'mp_01',
    name: 'Monthly Flex',
    description: 'Full studio access for one month with guided onboarding.',
    price: 2500,
    durationMonths: 1,
    benefits: ['Full gym floor access', 'Group class access', 'Onboarding assessment'],
    status: 'Active',
  },
  {
    id: 'mp_02',
    name: 'Quarterly Strength',
    description: 'Three months of coach-led strength programming.',
    price: 6500,
    durationMonths: 3,
    benefits: ['Full gym floor access', 'All group classes', 'Monthly progress review', 'Personal training credit'],
    status: 'Active',
    popular: true,
  },
  {
    id: 'mp_03',
    name: 'Half-Yearly Transform',
    description: 'Six month transformation track with nutrition guidance.',
    price: 11000,
    durationMonths: 6,
    benefits: ['Full gym floor access', 'All group classes', 'Bi-weekly progress review', 'Nutrition guidance'],
    status: 'Active',
  },
  {
    id: 'mp_04',
    name: 'Annual Elite',
    description: 'Twelve months of elite access with priority coaching.',
    price: 18000,
    durationMonths: 12,
    benefits: ['Unlimited access', 'Priority personal training slots', 'Quarterly fitness testing', 'Recovery room access'],
    status: 'Active',
  },
];

const planName = (id: string) => membershipPlans.find((plan) => plan.id === id)?.name ?? 'Membership';
const trainerName = (id: string) => trainers.find((trainer) => trainer.id === id)?.name ?? 'Unassigned';

export const members: FitnessMember[] = memberSeed.map((seed, index) => ({
  id: seed.id,
  referenceId: `NV-FM-${1001 + index}`,
  name: seed.name,
  initials: initialsOf(seed.name),
  age: seed.age,
  gender: seed.gender,
  goal: seed.goal,
  fitnessLevel: seed.level,
  assignedTrainerId: seed.trainerId,
  assignedTrainerName: trainerName(seed.trainerId),
  membershipPlanId: seed.planId,
  membershipPlanName: planName(seed.planId),
  joinedDate: dateWithOffset(seed.joinedOffset),
  status: seed.status,
  medicalNotes: seed.medicalNotes,
  restrictions: seed.restrictions,
  phone: `+91 9${8000 + index}${String(11223 + index * 7).slice(-5)}`,
  email: `${seed.name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
  nextSession: index % 3 === 0 ? dateWithOffset(1 + (index % 4)) : undefined,
}));

export const exercises: Exercise[] = [
  { id: 'ex_01', name: 'Barbell Back Squat', category: 'Strength', muscleGroups: ['Quads', 'Glutes', 'Core'], equipment: 'Barbell', difficulty: 'Intermediate', instructions: 'Brace the core, sit back into the hips and descend to parallel before driving up.', durationMinutes: 12, caloriesPerMin: 7, image: 'SQ' },
  { id: 'ex_02', name: 'Conventional Deadlift', category: 'Strength', muscleGroups: ['Hamstrings', 'Glutes', 'Back'], equipment: 'Barbell', difficulty: 'Advanced', instructions: 'Hinge at the hips with a neutral spine, drive through the floor and lock out tall.', durationMinutes: 14, caloriesPerMin: 8, image: 'DL' },
  { id: 'ex_03', name: 'Bench Press', category: 'Strength', muscleGroups: ['Chest', 'Triceps', 'Shoulders'], equipment: 'Barbell', difficulty: 'Intermediate', instructions: 'Retract the shoulder blades, lower to the chest and press without flaring the elbows.', durationMinutes: 12, caloriesPerMin: 6, image: 'BP' },
  { id: 'ex_04', name: 'Overhead Press', category: 'Strength', muscleGroups: ['Shoulders', 'Triceps', 'Core'], equipment: 'Barbell', difficulty: 'Intermediate', instructions: 'Brace the core and press overhead in a straight line, finishing with biceps by the ears.', durationMinutes: 10, caloriesPerMin: 6, image: 'OP' },
  { id: 'ex_05', name: 'Bent-over Row', category: 'Strength', muscleGroups: ['Back', 'Biceps'], equipment: 'Barbell', difficulty: 'Intermediate', instructions: 'Hinge to around 45 degrees and row the bar toward the lower ribs.', durationMinutes: 11, caloriesPerMin: 6, image: 'BR' },
  { id: 'ex_06', name: 'Lat Pulldown', category: 'Strength', muscleGroups: ['Lats', 'Biceps'], equipment: 'Cable machine', difficulty: 'Beginner', instructions: 'Pull the bar to the upper chest, leading with the elbows and controlling the return.', durationMinutes: 10, caloriesPerMin: 5, image: 'LP' },
  { id: 'ex_07', name: 'Dumbbell Bicep Curl', category: 'Strength', muscleGroups: ['Biceps'], equipment: 'Dumbbells', difficulty: 'Beginner', instructions: 'Curl with the elbows pinned to the sides and lower under control.', durationMinutes: 8, caloriesPerMin: 4, image: 'BC' },
  { id: 'ex_08', name: 'Triceps Pushdown', category: 'Strength', muscleGroups: ['Triceps'], equipment: 'Cable machine', difficulty: 'Beginner', instructions: 'Keep the elbows fixed and extend the arms fully before returning.', durationMinutes: 8, caloriesPerMin: 4, image: 'TP' },
  { id: 'ex_09', name: 'Leg Press', category: 'Strength', muscleGroups: ['Quads', 'Glutes'], equipment: 'Machine', difficulty: 'Beginner', instructions: 'Lower the sled under control without letting the lower back round off the pad.', durationMinutes: 11, caloriesPerMin: 6, image: 'LG' },
  { id: 'ex_10', name: 'Walking Lunges', category: 'Strength', muscleGroups: ['Quads', 'Glutes', 'Hamstrings'], equipment: 'Dumbbells', difficulty: 'Intermediate', instructions: 'Step forward into a lunge, keep the torso tall and drive through the front foot.', durationMinutes: 10, caloriesPerMin: 7, image: 'WL' },
  { id: 'ex_11', name: 'Push-Up', category: 'Strength', muscleGroups: ['Chest', 'Core', 'Triceps'], equipment: 'Bodyweight', difficulty: 'Beginner', instructions: 'Maintain a straight line from head to heels and lower the chest toward the floor.', durationMinutes: 6, caloriesPerMin: 6, image: 'PU' },
  { id: 'ex_12', name: 'Pull-Up', category: 'Strength', muscleGroups: ['Lats', 'Biceps', 'Core'], equipment: 'Pull-up bar', difficulty: 'Advanced', instructions: 'Start from a dead hang and pull the chin over the bar without swinging.', durationMinutes: 9, caloriesPerMin: 7, image: 'PL' },
  { id: 'ex_13', name: 'Forearm Plank', category: 'Core', muscleGroups: ['Core'], equipment: 'Bodyweight', difficulty: 'Beginner', instructions: 'Keep the hips level, squeeze the glutes and hold a neutral spine.', durationMinutes: 5, caloriesPerMin: 4, image: 'PK' },
  { id: 'ex_14', name: 'Russian Twist', category: 'Core', muscleGroups: ['Obliques', 'Core'], equipment: 'Medicine ball', difficulty: 'Intermediate', instructions: 'Rotate the torso side to side while keeping the chest lifted.', durationMinutes: 6, caloriesPerMin: 5, image: 'RT' },
  { id: 'ex_15', name: 'Mountain Climbers', category: 'Cardio', muscleGroups: ['Core', 'Hip flexors'], equipment: 'Bodyweight', difficulty: 'Intermediate', instructions: 'Drive the knees toward the chest in a controlled running plank.', durationMinutes: 6, caloriesPerMin: 9, image: 'MC' },
  { id: 'ex_16', name: 'Burpees', category: 'Cardio', muscleGroups: ['Full body'], equipment: 'Bodyweight', difficulty: 'Advanced', instructions: 'Drop to a push-up, jump the feet in and finish with a vertical jump.', durationMinutes: 6, caloriesPerMin: 12, image: 'BU' },
  { id: 'ex_17', name: 'Treadmill Intervals', category: 'Cardio', muscleGroups: ['Legs', 'Cardio'], equipment: 'Treadmill', difficulty: 'Intermediate', instructions: 'Alternate 60 seconds fast with 90 seconds easy for the prescribed rounds.', durationMinutes: 25, caloriesPerMin: 11, image: 'TR' },
  { id: 'ex_18', name: 'Stationary Cycling', category: 'Cardio', muscleGroups: ['Legs', 'Cardio'], equipment: 'Bike', difficulty: 'Beginner', instructions: 'Maintain a steady cadence with a relaxed grip and upright posture.', durationMinutes: 30, caloriesPerMin: 8, image: 'CY' },
  { id: 'ex_19', name: 'Rowing Machine', category: 'Cardio', muscleGroups: ['Back', 'Legs', 'Cardio'], equipment: 'Rower', difficulty: 'Intermediate', instructions: 'Drive with the legs, then lean back and finish with the arms.', durationMinutes: 20, caloriesPerMin: 10, image: 'RW' },
  { id: 'ex_20', name: 'Jump Rope', category: 'Cardio', muscleGroups: ['Calves', 'Cardio'], equipment: 'Skipping rope', difficulty: 'Beginner', instructions: 'Keep the elbows close and jump just high enough to clear the rope.', durationMinutes: 10, caloriesPerMin: 12, image: 'JR' },
  { id: 'ex_21', name: 'Sun Salutation', category: 'Yoga', muscleGroups: ['Full body'], equipment: 'Mat', difficulty: 'Beginner', instructions: 'Flow through the sequence with steady breath and controlled transitions.', durationMinutes: 12, caloriesPerMin: 4, image: 'SS' },
  { id: 'ex_22', name: 'Downward Dog', category: 'Yoga', muscleGroups: ['Hamstrings', 'Shoulders', 'Back'], equipment: 'Mat', difficulty: 'Beginner', instructions: 'Press the hands down, lift the hips and lengthen the spine.', durationMinutes: 5, caloriesPerMin: 3, image: 'DD' },
  { id: 'ex_23', name: 'Warrior II', category: 'Balance', muscleGroups: ['Legs', 'Core'], equipment: 'Mat', difficulty: 'Beginner', instructions: 'Set a wide stance, bend the front knee and extend the arms with a stable gaze.', durationMinutes: 6, caloriesPerMin: 3, image: 'W2' },
  { id: 'ex_24', name: 'Cat-Cow', category: 'Mobility', muscleGroups: ['Spine', 'Core'], equipment: 'Mat', difficulty: 'Beginner', instructions: 'Move segment by segment through spinal flexion and extension with the breath.', durationMinutes: 4, caloriesPerMin: 2, image: 'CC' },
  { id: 'ex_25', name: 'Hip Flexor Stretch', category: 'Flexibility', muscleGroups: ['Hip flexors'], equipment: 'Mat', difficulty: 'Beginner', instructions: 'Kneel in a half-lunge and gently shift forward, keeping the ribs down.', durationMinutes: 4, caloriesPerMin: 2, image: 'HF' },
  { id: 'ex_26', name: 'Foam Rolling', category: 'Mobility', muscleGroups: ['Full body'], equipment: 'Foam roller', difficulty: 'Beginner', instructions: 'Roll slowly over tight areas and pause on tender points for 20 seconds.', durationMinutes: 8, caloriesPerMin: 2, image: 'FR' },
];

const exName = (id: string) => exercises.find((exercise) => exercise.id === id)?.name ?? 'Exercise';

export const workoutPlans: WorkoutPlan[] = [
  {
    id: 'plan_01',
    name: 'Foundational Full-Body',
    memberId: 'mem_02',
    memberName: 'Meera Iyer',
    trainerId: 'trn_02',
    trainerName: 'Priya Menon',
    goal: 'General Fitness',
    level: 'Beginner',
    status: 'Active',
    durationWeeks: 8,
    daysPerWeek: 2,
    days: [
      workoutDay('Monday', 'Full body strength', [
        workoutExercise('ex_09', exName('ex_09'), 3, '10-12', 90, 12),
        workoutExercise('ex_06', exName('ex_06'), 3, '10-12', 90, 10),
        workoutExercise('ex_11', exName('ex_11'), 2, '8-10', 60, 6),
        workoutExercise('ex_13', exName('ex_13'), 3, '30 sec hold', 45, 5),
      ]),
      workoutDay('Thursday', 'Mobility & cardio', [
        workoutExercise('ex_18', exName('ex_18'), 1, '20 min', 0, 20),
        workoutExercise('ex_24', exName('ex_24'), 2, '10 reps', 30, 4),
        workoutExercise('ex_25', exName('ex_25'), 2, '30 sec each side', 30, 4),
      ]),
    ],
    notes: 'Keep intensity moderate; monitor glucose before and after sessions.',
    createdAt: dateWithOffset(-70),
    updatedAt: dateWithOffset(-4),
  },
  {
    id: 'plan_02',
    name: 'Fat Loss Conditioning',
    memberId: 'mem_01',
    memberName: 'Aarav Sharma',
    trainerId: 'trn_02',
    trainerName: 'Priya Menon',
    goal: 'Weight Loss',
    level: 'Intermediate',
    status: 'Active',
    durationWeeks: 10,
    daysPerWeek: 4,
    days: [
      workoutDay('Monday', 'Strength circuit', [
        workoutExercise('ex_01', exName('ex_01'), 4, '8-10', 90, 12),
        workoutExercise('ex_05', exName('ex_05'), 3, '10', 75, 11),
        workoutExercise('ex_10', exName('ex_10'), 3, '12 each leg', 60, 10),
        workoutExercise('ex_13', exName('ex_13'), 3, '40 sec hold', 45, 5),
      ]),
      workoutDay('Tuesday', 'Conditioning', [
        workoutExercise('ex_17', exName('ex_17'), 6, '60s fast / 90s easy', 90, 25),
        workoutExercise('ex_15', exName('ex_15'), 3, '30 sec', 45, 6),
      ]),
      workoutDay('Thursday', 'Upper body', [
        workoutExercise('ex_03', exName('ex_03'), 4, '8-10', 90, 12),
        workoutExercise('ex_06', exName('ex_06'), 3, '10-12', 75, 10),
        workoutExercise('ex_08', exName('ex_08'), 3, '12-15', 60, 8),
      ]),
      workoutDay('Saturday', 'Active recovery', [
        workoutExercise('ex_18', exName('ex_18'), 1, '25 min', 0, 25),
        workoutExercise('ex_26', exName('ex_26'), 2, '8 min', 0, 8),
      ]),
    ],
    notes: 'Target a modest calorie deficit; keep dinner before 8:30 PM.',
    createdAt: dateWithOffset(-60),
    updatedAt: dateWithOffset(-2),
  },
  {
    id: 'plan_03',
    name: 'Progressive Hypertrophy',
    memberId: 'mem_08',
    memberName: 'Isha Deshpande',
    trainerId: 'trn_02',
    trainerName: 'Priya Menon',
    goal: 'Muscle Gain',
    level: 'Beginner',
    status: 'Active',
    durationWeeks: 12,
    daysPerWeek: 3,
    days: [
      workoutDay('Monday', 'Push', [
        workoutExercise('ex_03', exName('ex_03'), 3, '8-10', 90, 12),
        workoutExercise('ex_04', exName('ex_04'), 3, '8-10', 90, 10),
        workoutExercise('ex_08', exName('ex_08'), 3, '12', 60, 8),
      ]),
      workoutDay('Wednesday', 'Pull', [
        workoutExercise('ex_05', exName('ex_05'), 3, '8-10', 90, 11),
        workoutExercise('ex_06', exName('ex_06'), 3, '10-12', 75, 10),
        workoutExercise('ex_07', exName('ex_07'), 3, '12', 60, 8),
      ]),
      workoutDay('Friday', 'Legs & core', [
        workoutExercise('ex_01', exName('ex_01'), 3, '8-10', 120, 12),
        workoutExercise('ex_09', exName('ex_09'), 3, '10-12', 90, 11),
        workoutExercise('ex_13', exName('ex_13'), 3, '40 sec hold', 45, 5),
      ]),
    ],
    notes: 'Prioritise progressive overload and protein intake; sleep 7-8 hours.',
    createdAt: dateWithOffset(-20),
    updatedAt: dateWithOffset(-1),
  },
  {
    id: 'plan_04',
    name: 'Mobility & Yoga Reset',
    memberId: 'mem_04',
    memberName: 'Ananya Rao',
    trainerId: 'trn_04',
    trainerName: 'Sneha Pillai',
    goal: 'Flexibility',
    level: 'Beginner',
    status: 'Active',
    durationWeeks: 6,
    daysPerWeek: 3,
    days: [
      workoutDay('Tuesday', 'Yoga flow', [
        workoutExercise('ex_21', exName('ex_21'), 1, '4 rounds', 0, 12),
        workoutExercise('ex_22', exName('ex_22'), 3, '30 sec hold', 30, 5),
        workoutExercise('ex_23', exName('ex_23'), 2, '30 sec each side', 30, 6),
      ]),
      workoutDay('Thursday', 'Mobility', [
        workoutExercise('ex_24', exName('ex_24'), 2, '10 reps', 30, 4),
        workoutExercise('ex_25', exName('ex_25'), 2, '30 sec each side', 30, 4),
        workoutExercise('ex_26', exName('ex_26'), 2, '8 min', 0, 8),
      ]),
      workoutDay('Saturday', 'Restorative', [
        workoutExercise('ex_22', exName('ex_22'), 2, '45 sec hold', 30, 5),
        workoutExercise('ex_24', exName('ex_24'), 2, '10 reps', 30, 4),
      ]),
    ],
    notes: 'Avoid prolonged inversions; focus on breath and gentle range of motion.',
    createdAt: dateWithOffset(-40),
    updatedAt: dateWithOffset(-3),
  },
  {
    id: 'plan_05',
    name: 'Low-Back Rehab Recovery',
    memberId: 'mem_05',
    memberName: 'Vikram Singh',
    trainerId: 'trn_05',
    trainerName: 'Karan Malhotra',
    goal: 'Rehabilitation',
    level: 'Beginner',
    status: 'Completed',
    durationWeeks: 8,
    daysPerWeek: 2,
    days: [
      workoutDay('Monday', 'Core & stability', [
        workoutExercise('ex_13', exName('ex_13'), 3, '20-30 sec hold', 45, 5),
        workoutExercise('ex_24', exName('ex_24'), 2, '10 reps', 30, 4),
        workoutExercise('ex_26', exName('ex_26'), 2, '8 min', 0, 8),
      ]),
      workoutDay('Thursday', 'Low-impact conditioning', [
        workoutExercise('ex_18', exName('ex_18'), 1, '20 min', 0, 20),
        workoutExercise('ex_25', exName('ex_25'), 2, '30 sec each side', 30, 4),
      ]),
    ],
    notes: 'Avoid heavy deadlifts and high-impact work; progress only if pain-free.',
    createdAt: dateWithOffset(-150),
    updatedAt: dateWithOffset(-20),
  },
  {
    id: 'plan_06',
    name: 'Endurance Builder',
    memberId: 'mem_07',
    memberName: 'Kabir Menon',
    trainerId: 'trn_03',
    trainerName: 'Vikram Rao',
    goal: 'Endurance',
    level: 'Intermediate',
    status: 'Draft',
    durationWeeks: 10,
    daysPerWeek: 4,
    days: [
      workoutDay('Monday', 'Aerobic base', [
        workoutExercise('ex_17', exName('ex_17'), 1, '30 min steady', 0, 30),
      ]),
      workoutDay('Wednesday', 'Rowing intervals', [
        workoutExercise('ex_19', exName('ex_19'), 5, '500 m / 2 min rest', 120, 20),
      ]),
      workoutDay('Friday', 'Strength support', [
        workoutExercise('ex_01', exName('ex_01'), 3, '10', 90, 12),
        workoutExercise('ex_13', exName('ex_13'), 3, '40 sec hold', 45, 5),
      ]),
      workoutDay('Sunday', 'Recovery', [
        workoutExercise('ex_26', exName('ex_26'), 2, '8 min', 0, 8),
      ]),
    ],
    notes: 'Draft plan pending final review with the member.',
    createdAt: dateWithOffset(-9),
    updatedAt: dateWithOffset(-9),
  },
];

export const yogaClasses: YogaClass[] = [
  { id: 'yg_01', name: 'Morning Hatha Flow', instructor: 'Sneha Pillai', style: 'Hatha', day: 'Monday', startTime: '06:30', durationMinutes: 60, level: 'Beginner', capacity: 20, enrolled: 14, location: 'Yoga Studio', description: 'Grounding morning practice with foundational postures and breath work.', status: 'Scheduled' },
  { id: 'yg_02', name: 'Power Vinyasa', instructor: 'Priya Menon', style: 'Vinyasa', day: 'Tuesday', startTime: '07:00', durationMinutes: 45, level: 'Intermediate', capacity: 18, enrolled: 16, location: 'Yoga Studio', description: 'Dynamic flow linking breath to movement for strength and stamina.', status: 'Scheduled' },
  { id: 'yg_03', name: 'Yin & Restore', instructor: 'Sneha Pillai', style: 'Yin', day: 'Wednesday', startTime: '18:30', durationMinutes: 60, level: 'Beginner', capacity: 16, enrolled: 9, location: 'Recovery Room', description: 'Slow, supported holds for deep fascial release and relaxation.', status: 'Scheduled' },
  { id: 'yg_04', name: 'Ashtanga Foundations', instructor: 'Priya Menon', style: 'Ashtanga', day: 'Thursday', startTime: '06:30', durationMinutes: 75, level: 'Advanced', capacity: 12, enrolled: 11, location: 'Yoga Studio', description: 'Structured primary series practice for experienced students.', status: 'Scheduled' },
  { id: 'yg_05', name: 'Pranayama & Meditation', instructor: 'Sneha Pillai', style: 'Pranayama', day: 'Friday', startTime: '07:00', durationMinutes: 30, level: 'Beginner', capacity: 25, enrolled: 12, location: 'Yoga Studio', description: 'Breathing techniques and guided meditation for stress recovery.', status: 'Scheduled' },
  { id: 'yg_06', name: 'Sunrise Mobility', instructor: 'Priya Menon', style: 'Hatha', day: 'Saturday', startTime: '06:30', durationMinutes: 45, level: 'Beginner', capacity: 20, enrolled: 15, location: 'Functional Turf', description: 'Gentle mobility and sun salutations to start the weekend.', status: 'Scheduled' },
  { id: 'yg_07', name: 'Evening Restorative', instructor: 'Sneha Pillai', style: 'Restorative', day: 'Sunday', startTime: '17:00', durationMinutes: 60, level: 'Beginner', capacity: 16, enrolled: 7, location: 'Recovery Room', description: 'Restorative postures with props to close the week calmly.', status: 'Scheduled' },
  { id: 'yg_08', name: 'Core & Balance', instructor: 'Divya Suresh', style: 'Power', day: 'Wednesday', startTime: '07:00', durationMinutes: 45, level: 'Intermediate', capacity: 18, enrolled: 18, location: 'Functional Turf', description: 'Balance-focused power flow building core stability.', status: 'Completed' },
];

export const sessions: FitnessSession[] = [
  { id: 'ses_01', title: 'Fat loss strength session', type: 'Workout', memberId: 'mem_01', memberName: 'Aarav Sharma', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(0), startTime: '08:00', durationMinutes: 60, location: 'Strength Floor', status: 'Scheduled', notes: 'Week 4 lower-body focus.' },
  { id: 'ses_02', title: 'Beginner full-body coaching', type: 'Workout', memberId: 'mem_02', memberName: 'Meera Iyer', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(1), startTime: '09:00', durationMinutes: 45, location: 'Strength Floor', status: 'Scheduled', notes: 'Check glucose before the session.' },
  { id: 'ses_03', title: 'Hypertrophy push day', type: 'Workout', memberId: 'mem_08', memberName: 'Isha Deshpande', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(2), startTime: '10:00', durationMinutes: 60, location: 'Strength Floor', status: 'Scheduled', notes: 'Progressive overload on bench press.' },
  { id: 'ses_04', title: 'Yoga mobility session', type: 'Yoga', memberId: 'mem_04', memberName: 'Ananya Rao', trainerId: 'trn_04', trainerName: 'Sneha Pillai', date: dateWithOffset(1), startTime: '18:30', durationMinutes: 60, location: 'Yoga Studio', status: 'Scheduled', notes: 'Focus on hip opening.' },
  { id: 'ses_05', title: 'Monthly fitness assessment', type: 'Assessment', memberId: 'mem_01', memberName: 'Aarav Sharma', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(-2), startTime: '08:30', durationMinutes: 30, location: 'Assessment Room', status: 'Completed', notes: 'Body composition improved; waist down 2 cm.' },
  { id: 'ses_06', title: 'Strength coaching', type: 'Workout', memberId: 'mem_03', memberName: 'Rohan Patel', trainerId: 'trn_01', trainerName: 'Rahul Verma', date: dateWithOffset(-1), startTime: '07:00', durationMinutes: 75, location: 'Strength Floor', status: 'Completed', notes: 'Squat and deadlift technique review.' },
  { id: 'ses_07', title: 'Rehab check-in', type: 'Consultation', memberId: 'mem_05', memberName: 'Vikram Singh', trainerId: 'trn_05', trainerName: 'Karan Malhotra', date: dateWithOffset(-3), startTime: '11:00', durationMinutes: 30, location: 'Recovery Room', status: 'Completed', notes: 'Pain-free range improving; continue low-impact work.' },
  { id: 'ses_08', title: 'Endurance intervals', type: 'Workout', memberId: 'mem_07', memberName: 'Kabir Menon', trainerId: 'trn_03', trainerName: 'Vikram Rao', date: dateWithOffset(-4), startTime: '06:00', durationMinutes: 45, location: 'Cardio Zone', status: 'Completed', notes: 'Treadmill intervals at target pace.' },
  { id: 'ses_09', title: 'Onboarding assessment', type: 'Assessment', memberId: 'mem_10', memberName: 'Nisha Nair', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(-7), startTime: '10:00', durationMinutes: 30, location: 'Assessment Room', status: 'No Show', notes: 'Member did not attend; follow up to reschedule.' },
  { id: 'ses_10', title: 'Core & balance class', type: 'Group Class', trainerId: 'trn_06', trainerName: 'Divya Suresh', date: dateWithOffset(-1), startTime: '07:00', durationMinutes: 45, location: 'Functional Turf', status: 'Cancelled', notes: 'Cancelled due to instructor availability.' },
];

const membershipSeed: Array<{ memberId: string; planId: string; startOffset: number; paid: number; payment: MemberMembership['paymentStatus']; status: MemberMembership['status'] }> = [
  { memberId: 'mem_01', planId: 'mp_02', startOffset: -50, paid: 6500, payment: 'Paid', status: 'Active' },
  { memberId: 'mem_02', planId: 'mp_01', startOffset: -20, paid: 2500, payment: 'Paid', status: 'Active' },
  { memberId: 'mem_03', planId: 'mp_04', startOffset: -200, paid: 18000, payment: 'Paid', status: 'Active' },
  { memberId: 'mem_04', planId: 'mp_02', startOffset: -55, paid: 6500, payment: 'Paid', status: 'Active' },
  { memberId: 'mem_05', planId: 'mp_03', startOffset: -140, paid: 5000, payment: 'Overdue', status: 'Frozen' },
  { memberId: 'mem_06', planId: 'mp_02', startOffset: -30, paid: 6500, payment: 'Paid', status: 'Active' },
  { memberId: 'mem_07', planId: 'mp_03', startOffset: -110, paid: 11000, payment: 'Paid', status: 'Active' },
  { memberId: 'mem_08', planId: 'mp_01', startOffset: -10, paid: 0, payment: 'Pending', status: 'Active' },
];

const addMonths = (iso: string, months: number): string => {
  const d = new Date(`${iso}T00:00:00`);
  d.setMonth(d.getMonth() + months);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const memberships: MemberMembership[] = membershipSeed.map((seed, index) => {
  const member = members.find((item) => item.id === seed.memberId);
  const plan = membershipPlans.find((item) => item.id === seed.planId);
  const startDate = dateWithOffset(seed.startOffset);
  return {
    id: `ms_${String(index + 1).padStart(3, '0')}`,
    memberId: seed.memberId,
    memberName: member?.name ?? 'Member',
    planId: seed.planId,
    planName: plan?.name ?? 'Membership',
    startDate,
    endDate: addMonths(startDate, plan?.durationMonths ?? 1),
    amountPaid: seed.paid,
    paymentStatus: seed.payment,
    status: seed.status,
  };
});

const attendanceActiveMembers = ['mem_01', 'mem_02', 'mem_03', 'mem_04', 'mem_06', 'mem_07', 'mem_08', 'mem_09'];

export const attendanceRecords: AttendanceRecord[] = attendanceActiveMembers.flatMap((memberId, memberIndex) =>
  Array.from({ length: 5 }).map((_, index) => {
    const member = members.find((item) => item.id === memberId);
    const dayOffset = -(index * 2 + (memberIndex % 3));
    const status: AttendanceRecord['status'] =
      index === 2 && memberIndex % 4 === 1 ? 'Late' : memberIndex === 3 && index === 4 ? 'Excused' : 'Present';
    return {
      id: nextId('att'),
      memberId,
      memberName: member?.name ?? 'Member',
      date: dateWithOffset(dayOffset),
      checkIn: status === 'Excused' ? '-' : status === 'Late' ? '07:35' : '07:05',
      checkOut: status === 'Excused' ? undefined : '08:20',
      sessionType: index % 2 === 0 ? 'Workout' : 'Group Class',
      status,
    };
  })
);

const progressSeeds: Array<{ memberId: string; heightCm: number; startWeight: number; trend: number; startFat: number; fatTrend: number; startStrength: number; attendance: number }> = [
  { memberId: 'mem_01', heightCm: 176, startWeight: 84.5, trend: -0.6, startFat: 24.5, fatTrend: -0.35, startStrength: 52, attendance: 82 },
  { memberId: 'mem_02', heightCm: 160, startWeight: 68.2, trend: -0.2, startFat: 30.1, fatTrend: -0.15, startStrength: 38, attendance: 88 },
  { memberId: 'mem_03', heightCm: 182, startWeight: 74.1, trend: 0.5, startFat: 14.2, fatTrend: 0.1, startStrength: 78, attendance: 91 },
  { memberId: 'mem_04', heightCm: 165, startWeight: 61.8, trend: -0.1, startFat: 27.5, fatTrend: -0.1, startStrength: 32, attendance: 64 },
  { memberId: 'mem_05', heightCm: 170, startWeight: 78.6, trend: -0.3, startFat: 28.9, fatTrend: -0.2, startStrength: 30, attendance: 48 },
  { memberId: 'mem_06', heightCm: 158, startWeight: 66.4, trend: -0.4, startFat: 32.0, fatTrend: -0.25, startStrength: 35, attendance: 76 },
  { memberId: 'mem_07', heightCm: 174, startWeight: 72.0, trend: -0.1, startFat: 18.4, fatTrend: -0.05, startStrength: 60, attendance: 89 },
  { memberId: 'mem_08', heightCm: 162, startWeight: 49.5, trend: 0.3, startFat: 22.1, fatTrend: -0.1, startStrength: 28, attendance: 87 },
  { memberId: 'mem_09', heightCm: 178, startWeight: 81.0, trend: 0.2, startFat: 16.5, fatTrend: 0.05, startStrength: 82, attendance: 94 },
  { memberId: 'mem_10', heightCm: 160, startWeight: 58.0, trend: 0, startFat: 26.0, fatTrend: 0, startStrength: 30, attendance: 40 },
];

export const progressRecords: FitnessProgressRecord[] = progressSeeds.flatMap((seed) => {
  const member = members.find((item) => item.id === seed.memberId);
  return Array.from({ length: 5 }).map((_, index) => {
    const weightKg = Number((seed.startWeight + seed.trend * index).toFixed(1));
    const bodyFatPercent = Number((seed.startFat + seed.fatTrend * index).toFixed(1));
    return {
      id: nextId('fprog'),
      memberId: seed.memberId,
      memberName: member?.name ?? 'Member',
      date: dateWithOffset(-(4 - index) * 14),
      weightKg,
      bodyFatPercent,
      bmi: bmiOf(weightKg, seed.heightCm),
      chestCm: Number((92 + index * 0.5).toFixed(1)),
      waistCm: Number((88 + seed.trend * index * 2).toFixed(1)),
      hipsCm: Number((96 + index * 0.2).toFixed(1)),
      armsCm: Number((32 + index * 0.15).toFixed(1)),
      attendancePercent: Math.min(98, seed.attendance + index * 2 - 2),
      strengthScore: Math.min(100, seed.startStrength + index * 3),
      note: index === 4 ? 'Latest monthly review recorded in the demo workspace.' : undefined,
    };
  });
});

export const trainingHistory: TrainingHistoryRecord[] = [
  { id: 'th_01', memberId: 'mem_01', memberName: 'Aarav Sharma', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(-1), sessionType: 'Workout', durationMinutes: 60, exercisesCompleted: 4, totalExercises: 4, caloriesBurned: 420, rating: 5, notes: 'Completed all sets; form consistent.' },
  { id: 'th_02', memberId: 'mem_02', memberName: 'Meera Iyer', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(-2), sessionType: 'Workout', durationMinutes: 45, exercisesCompleted: 4, totalExercises: 4, caloriesBurned: 280, rating: 4, notes: 'Good control; kept intensity moderate.' },
  { id: 'th_03', memberId: 'mem_08', memberName: 'Isha Deshpande', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(-3), sessionType: 'Workout', durationMinutes: 60, exercisesCompleted: 3, totalExercises: 4, caloriesBurned: 360, rating: 4, notes: 'Missed the last core set; follow up next session.' },
  { id: 'th_04', memberId: 'mem_03', memberName: 'Rohan Patel', trainerId: 'trn_01', trainerName: 'Rahul Verma', date: dateWithOffset(-1), sessionType: 'Workout', durationMinutes: 75, exercisesCompleted: 5, totalExercises: 5, caloriesBurned: 560, rating: 5, notes: 'New squat personal best with clean form.' },
  { id: 'th_05', memberId: 'mem_04', memberName: 'Ananya Rao', trainerId: 'trn_04', trainerName: 'Sneha Pillai', date: dateWithOffset(-2), sessionType: 'Yoga', durationMinutes: 60, exercisesCompleted: 3, totalExercises: 3, caloriesBurned: 180, rating: 5, notes: 'Improved hamstring range.' },
  { id: 'th_06', memberId: 'mem_06', memberName: 'Sneha Kulkarni', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(-4), sessionType: 'Workout', durationMinutes: 50, exercisesCompleted: 4, totalExercises: 4, caloriesBurned: 340, rating: 4, notes: 'Consistent effort on intervals.' },
  { id: 'th_07', memberId: 'mem_07', memberName: 'Kabir Menon', trainerId: 'trn_03', trainerName: 'Vikram Rao', date: dateWithOffset(-4), sessionType: 'Workout', durationMinutes: 45, exercisesCompleted: 2, totalExercises: 2, caloriesBurned: 390, rating: 5, notes: 'Interval pace improved.' },
  { id: 'th_08', memberId: 'mem_09', memberName: 'Aditya Kulkarni', trainerId: 'trn_06', trainerName: 'Divya Suresh', date: dateWithOffset(-5), sessionType: 'Group Class', durationMinutes: 45, exercisesCompleted: 6, totalExercises: 6, caloriesBurned: 300, rating: 5, notes: 'Strong engagement in the core class.' },
  { id: 'th_09', memberId: 'mem_01', memberName: 'Aarav Sharma', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(-8), sessionType: 'Workout', durationMinutes: 60, exercisesCompleted: 4, totalExercises: 4, caloriesBurned: 410, rating: 4, notes: 'Steady progression on lower-body strength.' },
  { id: 'th_10', memberId: 'mem_02', memberName: 'Meera Iyer', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(-9), sessionType: 'Workout', durationMinutes: 45, exercisesCompleted: 3, totalExercises: 4, caloriesBurned: 260, rating: 4, notes: 'Fatigue noted; reduced one set.' },
  { id: 'th_11', memberId: 'mem_05', memberName: 'Vikram Singh', trainerId: 'trn_05', trainerName: 'Karan Malhotra', date: dateWithOffset(-10), sessionType: 'Consultation', durationMinutes: 30, exercisesCompleted: 0, totalExercises: 0, caloriesBurned: 0, rating: 4, notes: 'Rehab check: pain reduced, continue programme.' },
  { id: 'th_12', memberId: 'mem_08', memberName: 'Isha Deshpande', trainerId: 'trn_02', trainerName: 'Priya Menon', date: dateWithOffset(-11), sessionType: 'Workout', durationMinutes: 55, exercisesCompleted: 3, totalExercises: 3, caloriesBurned: 320, rating: 5, notes: 'Push day completed with good technique.' },
].map((record) => ({ ...record, status: 'Completed' as SessionStatus })) as TrainingHistoryRecord[];

export const notifications: FitnessNotification[] = [
  { id: 'fnot_01', type: 'Session', title: 'Session starting today', message: 'Fat loss strength session with Aarav Sharma is scheduled at 8:00 AM.', createdAt: dateWithOffset(0), read: false },
  { id: 'fnot_02', type: 'Membership', title: 'Payment pending', message: 'Isha Deshpande has a pending membership payment of INR 2,500.', createdAt: dateWithOffset(0), read: false },
  { id: 'fnot_03', type: 'Assignment', title: 'New member assigned', message: 'Nisha Nair has been assigned to Priya Menon for onboarding.', createdAt: dateWithOffset(-1), read: false },
  { id: 'fnot_04', type: 'Progress', title: 'Monthly progress recorded', message: 'Aarav Sharma completed the monthly assessment with improved body composition.', createdAt: dateWithOffset(-2), read: false },
  { id: 'fnot_05', type: 'Session', title: 'Session marked no show', message: 'Nisha Nair did not attend the onboarding assessment. Please reschedule.', createdAt: dateWithOffset(-3), read: true },
  { id: 'fnot_06', type: 'Membership', title: 'Membership overdue', message: 'Vikram Singh has an overdue balance on the Half-Yearly Transform plan.', createdAt: dateWithOffset(-3), read: false },
  { id: 'fnot_07', type: 'Verification', title: 'Gym verification approved', message: 'NutriVedha Strength & Wellness Studio documents are approved for the demo.', createdAt: dateWithOffset(-5), read: true },
  { id: 'fnot_08', type: 'Announcement', title: 'New yoga schedule', message: 'A new Pranayama & Meditation class has been added on Friday mornings.', createdAt: dateWithOffset(-6), read: true },
  { id: 'fnot_09', type: 'Progress', title: 'Attendance follow-up', message: 'Vikram Singh attendance is below 50%. Consider a re-engagement call.', createdAt: dateWithOffset(-7), read: true },
  { id: 'fnot_10', type: 'Session', title: 'Class cancelled', message: 'Core & Balance class was cancelled due to instructor availability.', createdAt: dateWithOffset(-8), read: true },
];
