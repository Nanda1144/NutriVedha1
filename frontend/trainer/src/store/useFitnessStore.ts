import { create } from 'zustand';
import type {
  AttendanceRecord,
  Exercise,
  FitnessMember,
  FitnessNotification,
  FitnessProgressRecord,
  FitnessRole,
  FitnessSession,
  FitnessTrainer,
  Gym,
  MemberMembership,
  MembershipPlan,
  PartnerProfile,
  PlanStatus,
  ScheduleStatus,
  SessionStatus,
  TrainerStatus,
  TrainingHistoryRecord,
  VerificationDocument,
  VerificationStatus,
  WorkoutPlan,
  YogaClass,
} from '../types';
import {
  attendanceRecords as seedAttendance,
  dateWithOffset,
  exercises as seedExercises,
  fitnessTrainerProfile,
  gym as seedGym,
  gymOwnerProfile,
  initialsOf,
  members as seedMembers,
  membershipPlans as seedMembershipPlans,
  memberships as seedMemberships,
  newId,
  notifications as seedNotifications,
  progressRecords as seedProgress,
  sessions as seedSessions,
  trainers as seedTrainers,
  trainingHistory as seedHistory,
  workoutPlans as seedWorkoutPlans,
  yogaClasses as seedYoga,
} from '../services/fitnessMockData';

export interface FitnessState {
  currentRole: FitnessRole;
  profiles: Record<FitnessRole, PartnerProfile>;
  gym: Gym;
  trainers: FitnessTrainer[];
  members: FitnessMember[];
  exercises: Exercise[];
  workoutPlans: WorkoutPlan[];
  yogaClasses: YogaClass[];
  sessions: FitnessSession[];
  membershipPlans: MembershipPlan[];
  memberships: MemberMembership[];
  attendance: AttendanceRecord[];
  progressRecords: FitnessProgressRecord[];
  trainingHistory: TrainingHistoryRecord[];
  notifications: FitnessNotification[];

  switchRole: (role: FitnessRole) => void;

  updatePartner: (role: FitnessRole, patch: Partial<PartnerProfile>) => void;
  updateNotificationPreferences: (
    role: FitnessRole,
    patch: Partial<PartnerProfile['notificationPreferences']>
  ) => void;
  setVerificationStatus: (role: FitnessRole, status: VerificationStatus, remarks?: string) => void;
  addVerificationDocument: (
    role: FitnessRole,
    document: Omit<VerificationDocument, 'id' | 'uploadedAt'>
  ) => void;

  updateGym: (patch: Partial<Gym>) => void;

  addTrainer: (trainer: Omit<FitnessTrainer, 'id' | 'initials'>) => void;
  updateTrainer: (id: string, patch: Partial<FitnessTrainer>) => void;
  setTrainerStatus: (id: string, status: TrainerStatus) => void;

  addMember: (
    member: Omit<
      FitnessMember,
      'id' | 'referenceId' | 'initials' | 'assignedTrainerName' | 'membershipPlanName'
    >
  ) => void;
  updateMember: (id: string, patch: Partial<FitnessMember>) => void;
  assignTrainer: (memberId: string, trainerId: string) => void;
  setMemberStatus: (id: string, status: FitnessMember['status']) => void;

  addExercise: (exercise: Omit<Exercise, 'id' | 'custom'>) => void;
  updateExercise: (id: string, patch: Partial<Exercise>) => void;
  deleteExercise: (id: string) => void;

  addWorkoutPlan: (
    plan: Omit<WorkoutPlan, 'id' | 'createdAt' | 'updatedAt'>
  ) => WorkoutPlan;
  updateWorkoutPlan: (id: string, patch: Partial<WorkoutPlan>) => void;
  deleteWorkoutPlan: (id: string) => void;
  setWorkoutPlanStatus: (id: string, status: PlanStatus) => void;

  addYogaClass: (item: Omit<YogaClass, 'id'>) => void;
  updateYogaClass: (id: string, patch: Partial<YogaClass>) => void;
  setYogaClassStatus: (id: string, status: ScheduleStatus) => void;

  addSession: (session: Omit<FitnessSession, 'id'>) => void;
  updateSession: (id: string, patch: Partial<FitnessSession>) => void;
  setSessionStatus: (id: string, status: SessionStatus) => void;

  addMembershipPlan: (plan: Omit<MembershipPlan, 'id'>) => void;
  updateMembershipPlan: (id: string, patch: Partial<MembershipPlan>) => void;
  toggleMembershipPlanStatus: (id: string) => void;
  deleteMembershipPlan: (id: string) => void;

  addMembership: (membership: Omit<MemberMembership, 'id'>) => void;
  updateMembership: (id: string, patch: Partial<MemberMembership>) => void;
  deleteMembership: (id: string) => void;

  addAttendance: (record: Omit<AttendanceRecord, 'id'>) => void;
  updateAttendanceStatus: (id: string, status: AttendanceRecord['status']) => void;

  addProgressRecord: (
    record: Omit<FitnessProgressRecord, 'id' | 'memberName'>
  ) => void;

  addTrainingHistory: (record: Omit<TrainingHistoryRecord, 'id'>) => void;
  updateTrainingHistory: (id: string, patch: Partial<TrainingHistoryRecord>) => void;

  addNotification: (
    notification: Omit<FitnessNotification, 'id' | 'createdAt' | 'read'>
  ) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  resetDemoData: () => void;
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const buildInitialState = () => ({
  currentRole: 'GYM_OWNER' as FitnessRole,
  profiles: {
    GYM_OWNER: clone(gymOwnerProfile),
    FITNESS_TRAINER: clone(fitnessTrainerProfile),
  } as Record<FitnessRole, PartnerProfile>,
  gym: clone(seedGym),
  trainers: clone(seedTrainers),
  members: clone(seedMembers),
  exercises: clone(seedExercises),
  workoutPlans: clone(seedWorkoutPlans),
  yogaClasses: clone(seedYoga),
  sessions: clone(seedSessions),
  membershipPlans: clone(seedMembershipPlans),
  memberships: clone(seedMemberships),
  attendance: clone(seedAttendance),
  progressRecords: clone(seedProgress),
  trainingHistory: clone(seedHistory),
  notifications: clone(seedNotifications),
});

export const useFitnessStore = create<FitnessState>((set, get) => ({
  ...buildInitialState(),

  switchRole: (role) => set({ currentRole: role }),

  updatePartner: (role, patch) =>
    set({
      profiles: {
        ...get().profiles,
        [role]: { ...get().profiles[role], ...patch },
      },
    }),

  updateNotificationPreferences: (role, patch) =>
    set({
      profiles: {
        ...get().profiles,
        [role]: {
          ...get().profiles[role],
          notificationPreferences: {
            ...get().profiles[role].notificationPreferences,
            ...patch,
          },
        },
      },
    }),

  setVerificationStatus: (role, status, remarks) =>
    set({
      profiles: {
        ...get().profiles,
        [role]: {
          ...get().profiles[role],
          verificationStatus: status,
          verificationRemarks: remarks ?? get().profiles[role].verificationRemarks,
        },
      },
    }),

  addVerificationDocument: (role, document) =>
    set({
      profiles: {
        ...get().profiles,
        [role]: {
          ...get().profiles[role],
          documents: [
            { ...document, id: newId('doc'), uploadedAt: dateWithOffset(0) },
            ...get().profiles[role].documents,
          ],
        },
      },
    }),

  updateGym: (patch) => set({ gym: { ...get().gym, ...patch } }),

  addTrainer: (trainer) =>
    set({
      trainers: [
        { ...trainer, id: newId('trn'), initials: initialsOf(trainer.name) },
        ...get().trainers,
      ],
    }),

  updateTrainer: (id, patch) =>
    set({
      trainers: get().trainers.map((trainer) =>
        trainer.id === id
          ? {
              ...trainer,
              ...patch,
              initials: patch.name ? initialsOf(patch.name) : trainer.initials,
            }
          : trainer
      ),
    }),

  setTrainerStatus: (id, status) =>
    set({
      trainers: get().trainers.map((trainer) =>
        trainer.id === id ? { ...trainer, status } : trainer
      ),
    }),

  addMember: (member) => {
    const trainer = get().trainers.find((item) => item.id === member.assignedTrainerId);
    const plan = get().membershipPlans.find((item) => item.id === member.membershipPlanId);
    const created: FitnessMember = {
      ...member,
      id: newId('mem'),
      referenceId: `NV-FM-${1001 + get().members.length}`,
      initials: initialsOf(member.name),
      assignedTrainerName: trainer?.name ?? 'Unassigned',
      membershipPlanName: plan?.name ?? 'No plan',
    };
    set({
      members: [created, ...get().members],
      notifications: [
        {
          id: newId('fnot'),
          type: 'Assignment',
          title: 'New member added',
          message: `${created.name} was added to the studio roster.`,
          createdAt: dateWithOffset(0),
          read: false,
        },
        ...get().notifications,
      ],
    });
  },

  updateMember: (id, patch) =>
    set({
      members: get().members.map((member) => {
        if (member.id !== id) return member;
        const next = { ...member, ...patch };
        if (patch.assignedTrainerId) {
          next.assignedTrainerName =
            get().trainers.find((trainer) => trainer.id === patch.assignedTrainerId)?.name ??
            'Unassigned';
        }
        if (patch.membershipPlanId) {
          next.membershipPlanName =
            get().membershipPlans.find((plan) => plan.id === patch.membershipPlanId)?.name ??
            'No plan';
        }
        if (patch.name) next.initials = initialsOf(patch.name);
        return next;
      }),
    }),

  assignTrainer: (memberId, trainerId) => {
    const trainer = get().trainers.find((item) => item.id === trainerId);
    set({
      members: get().members.map((member) =>
        member.id === memberId
          ? {
              ...member,
              assignedTrainerId: trainerId,
              assignedTrainerName: trainer?.name ?? 'Unassigned',
            }
          : member
      ),
    });
  },

  setMemberStatus: (id, status) =>
    set({
      members: get().members.map((member) =>
        member.id === id ? { ...member, status } : member
      ),
    }),

  addExercise: (exercise) =>
    set({
      exercises: [{ ...exercise, id: newId('ex'), custom: true }, ...get().exercises],
    }),

  updateExercise: (id, patch) =>
    set({
      exercises: get().exercises.map((exercise) =>
        exercise.id === id ? { ...exercise, ...patch } : exercise
      ),
    }),

  deleteExercise: (id) =>
    set({ exercises: get().exercises.filter((exercise) => exercise.id !== id) }),

  addWorkoutPlan: (plan) => {
    const created: WorkoutPlan = {
      ...plan,
      id: `plan_${Date.now()}`,
      createdAt: dateWithOffset(0),
      updatedAt: dateWithOffset(0),
    };
    set({ workoutPlans: [created, ...get().workoutPlans] });
    return created;
  },

  updateWorkoutPlan: (id, patch) =>
    set({
      workoutPlans: get().workoutPlans.map((plan) =>
        plan.id === id ? { ...plan, ...patch, updatedAt: dateWithOffset(0) } : plan
      ),
    }),

  deleteWorkoutPlan: (id) =>
    set({ workoutPlans: get().workoutPlans.filter((plan) => plan.id !== id) }),

  setWorkoutPlanStatus: (id, status) =>
    set({
      workoutPlans: get().workoutPlans.map((plan) =>
        plan.id === id ? { ...plan, status, updatedAt: dateWithOffset(0) } : plan
      ),
    }),

  addYogaClass: (item) =>
    set({ yogaClasses: [{ ...item, id: newId('yg') }, ...get().yogaClasses] }),

  updateYogaClass: (id, patch) =>
    set({
      yogaClasses: get().yogaClasses.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }),

  setYogaClassStatus: (id, status) =>
    set({
      yogaClasses: get().yogaClasses.map((item) =>
        item.id === id ? { ...item, status } : item
      ),
    }),

  addSession: (session) =>
    set({ sessions: [{ ...session, id: newId('ses') }, ...get().sessions] }),

  updateSession: (id, patch) =>
    set({
      sessions: get().sessions.map((session) =>
        session.id === id ? { ...session, ...patch } : session
      ),
    }),

  setSessionStatus: (id, status) =>
    set({
      sessions: get().sessions.map((session) =>
        session.id === id ? { ...session, status } : session
      ),
    }),

  addMembershipPlan: (plan) =>
    set({ membershipPlans: [{ ...plan, id: newId('mp') }, ...get().membershipPlans] }),

  updateMembershipPlan: (id, patch) =>
    set({
      membershipPlans: get().membershipPlans.map((plan) =>
        plan.id === id ? { ...plan, ...patch } : plan
      ),
    }),

  toggleMembershipPlanStatus: (id) =>
    set({
      membershipPlans: get().membershipPlans.map((plan) =>
        plan.id === id
          ? { ...plan, status: plan.status === 'Active' ? 'Archived' : 'Active' }
          : plan
      ),
    }),

  deleteMembershipPlan: (id) =>
    set({
      membershipPlans: get().membershipPlans.filter((plan) => plan.id !== id),
    }),

  addMembership: (membership) =>
    set({
      memberships: [{ ...membership, id: newId('ms') }, ...get().memberships],
      members: get().members.map((member) =>
        member.id === membership.memberId
          ? {
              ...member,
              membershipPlanId: membership.planId,
              membershipPlanName: membership.planName,
            }
          : member
      ),
    }),

  updateMembership: (id, patch) =>
    set({
      memberships: get().memberships.map((membership) =>
        membership.id === id ? { ...membership, ...patch } : membership
      ),
    }),

  deleteMembership: (id) =>
    set({ memberships: get().memberships.filter((membership) => membership.id !== id) }),

  addAttendance: (record) => {
    const member = get().members.find((item) => item.id === record.memberId);
    set({
      attendance: [{ ...record, id: newId('att') }, ...get().attendance],
      notifications: member
        ? [
            {
              id: newId('fnot'),
              type: 'Session' as const,
              title: 'Attendance recorded',
              message: `${member.name} was marked ${record.status} for the ${record.sessionType} session.`,
              createdAt: dateWithOffset(0),
              read: false,
            },
            ...get().notifications,
          ]
        : get().notifications,
    });
  },

  updateAttendanceStatus: (id, status) =>
    set({
      attendance: get().attendance.map((record) =>
        record.id === id ? { ...record, status } : record
      ),
    }),

  addProgressRecord: (record) => {
    const member = get().members.find((item) => item.id === record.memberId);
    set({
      progressRecords: [
        {
          ...record,
          id: newId('fprog'),
          memberName: member?.name ?? record.memberId,
        },
        ...get().progressRecords,
      ],
    });
  },

  addTrainingHistory: (record) =>
    set({ trainingHistory: [{ ...record, id: newId('th') }, ...get().trainingHistory] }),

  updateTrainingHistory: (id, patch) =>
    set({
      trainingHistory: get().trainingHistory.map((record) =>
        record.id === id ? { ...record, ...patch } : record
      ),
    }),

  addNotification: (notification) =>
    set({
      notifications: [
        {
          ...notification,
          id: newId('fnot'),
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
    set({ notifications: get().notifications.map((item) => ({ ...item, read: true })) }),

  resetDemoData: () => set({ ...buildInitialState() }),
}));

export const selectUnreadNotificationCount = (state: FitnessState) =>
  state.notifications.filter((item) => !item.read).length;

export const getCurrentPartner = (state: FitnessState): PartnerProfile =>
  state.profiles[state.currentRole];

export const getCurrentTrainerId = (state: FitnessState): string | undefined =>
  state.profiles[state.currentRole].linkedTrainerId;

export const isTrainerRole = (state: FitnessState) => state.currentRole === 'FITNESS_TRAINER';

const trainerScope = (state: FitnessState) => getCurrentTrainerId(state);

export const scopeMembers = (state: FitnessState): FitnessMember[] => {
  const trainerId = trainerScope(state);
  if (state.currentRole === 'GYM_OWNER' || !trainerId) return state.members;
  return state.members.filter((member) => member.assignedTrainerId === trainerId);
};

const scopedMemberIds = (state: FitnessState) => new Set(scopeMembers(state).map((m) => m.id));

export const scopeWorkoutPlans = (state: FitnessState): WorkoutPlan[] => {
  const trainerId = trainerScope(state);
  if (state.currentRole === 'GYM_OWNER' || !trainerId) return state.workoutPlans;
  return state.workoutPlans.filter(
    (plan) => plan.trainerId === trainerId || scopedMemberIds(state).has(plan.memberId)
  );
};

export const scopeSessions = (state: FitnessState): FitnessSession[] => {
  const trainerId = trainerScope(state);
  if (state.currentRole === 'GYM_OWNER' || !trainerId) return state.sessions;
  return state.sessions.filter((session) => session.trainerId === trainerId);
};

export const scopeAttendance = (state: FitnessState): AttendanceRecord[] => {
  if (state.currentRole === 'GYM_OWNER') return state.attendance;
  const ids = scopedMemberIds(state);
  return state.attendance.filter((record) => ids.has(record.memberId));
};

export const scopeProgress = (state: FitnessState): FitnessProgressRecord[] => {
  if (state.currentRole === 'GYM_OWNER') return state.progressRecords;
  const ids = scopedMemberIds(state);
  return state.progressRecords.filter((record) => ids.has(record.memberId));
};

export const scopeTrainingHistory = (state: FitnessState): TrainingHistoryRecord[] => {
  const trainerId = trainerScope(state);
  if (state.currentRole === 'GYM_OWNER' || !trainerId) return state.trainingHistory;
  return state.trainingHistory.filter(
    (record) => record.trainerId === trainerId || scopedMemberIds(state).has(record.memberId)
  );
};
