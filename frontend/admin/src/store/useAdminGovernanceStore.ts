import { create } from 'zustand';
import {
  AdminAppointment,
  AppointmentStatus,
  CatalogCategory,
  CategoryStatus,
  ProviderStatus,
  ServiceProvider,
} from '../types';
import {
  MOCK_APPOINTMENTS,
  MOCK_CATEGORIES,
  MOCK_PROVIDERS,
} from '../services/mockData';

interface GovernanceState {
  providers: ServiceProvider[];
  categories: CatalogCategory[];
  appointments: AdminAppointment[];
  updateProviderStatus: (
    id: string,
    status: ProviderStatus,
    reason: string,
    adminName: string
  ) => void;
  updateProviderNotes: (id: string, notes: string) => void;
  toggleProviderDocumentVerified: (providerId: string, documentId: string) => void;
  addCategory: (category: Omit<CatalogCategory, 'id' | 'createdAt' | 'productCount'>) => void;
  updateCategory: (id: string, patch: Partial<CatalogCategory>) => void;
  toggleCategoryStatus: (id: string) => CategoryStatus;
  updateAppointmentStatus: (
    id: string,
    status: AppointmentStatus,
    reason?: string
  ) => void;
  rescheduleAppointment: (id: string, scheduledAt: string) => void;
}

export const useAdminGovernanceStore = create<GovernanceState>((set, get) => ({
  providers: MOCK_PROVIDERS,
  categories: MOCK_CATEGORIES,
  appointments: MOCK_APPOINTMENTS,

  updateProviderStatus: (id, status, reason, adminName) =>
    set((state) => ({
      providers: state.providers.map((provider) =>
        provider.id !== id
          ? provider
          : {
              ...provider,
              status,
              approvedAt: status === 'APPROVED' ? new Date().toISOString() : provider.approvedAt,
              statusHistory: [
                {
                  id: `hist_${Date.now()}`,
                  previousStatus: provider.status,
                  newStatus: status,
                  changedBy: adminName,
                  reason,
                  timestamp: new Date().toISOString(),
                },
                ...provider.statusHistory,
              ],
            }
      ),
    })),

  updateProviderNotes: (id, notes) =>
    set((state) => ({
      providers: state.providers.map((provider) =>
        provider.id === id ? { ...provider, notes } : provider
      ),
    })),

  toggleProviderDocumentVerified: (providerId, documentId) =>
    set((state) => ({
      providers: state.providers.map((provider) =>
        provider.id === providerId
          ? {
              ...provider,
              documents: provider.documents.map((doc) =>
                doc.id === documentId ? { ...doc, verified: !doc.verified } : doc
              ),
            }
          : provider
      ),
    })),

  addCategory: (category) =>
    set((state) => ({
      categories: [
        ...state.categories,
        {
          ...category,
          id: `cat_${Date.now()}`,
          productCount: 0,
          createdAt: new Date().toISOString(),
        },
      ],
    })),

  updateCategory: (id, patch) =>
    set((state) => ({
      categories: state.categories.map((category) =>
        category.id === id ? { ...category, ...patch } : category
      ),
    })),

  toggleCategoryStatus: (id) => {
    const category = get().categories.find((item) => item.id === id);
    const next: CategoryStatus = category?.status === 'ACTIVE' ? 'HIDDEN' : 'ACTIVE';
    set((state) => ({
      categories: state.categories.map((item) =>
        item.id === id ? { ...item, status: next } : item
      ),
    }));
    return next;
  },

  updateAppointmentStatus: (id, status, reason) =>
    set((state) => ({
      appointments: state.appointments.map((appointment) =>
        appointment.id === id
          ? {
              ...appointment,
              status,
              cancellationReason:
                status === 'CANCELLED' ? reason || appointment.cancellationReason : appointment.cancellationReason,
            }
          : appointment
      ),
    })),

  rescheduleAppointment: (id, scheduledAt) =>
    set((state) => ({
      appointments: state.appointments.map((appointment) =>
        appointment.id === id ? { ...appointment, scheduledAt, status: 'CONFIRMED' } : appointment
      ),
    })),
}));
