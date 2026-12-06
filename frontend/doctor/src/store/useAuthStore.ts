import { create } from 'zustand';

const TOKEN_KEY = 'nv_doctor_token';

export const DEMO_DOCTOR_EMAIL = 'ananya.sharma@nutrivedha.demo';
export const DEMO_DOCTOR_PASSWORD = 'Doctor@Nutri2026';

const readToken = () => {
  try {
    return Boolean(localStorage.getItem(TOKEN_KEY));
  } catch {
    return false;
  }
};

interface AuthState {
  isAuthenticated: boolean;
  isLoggingIn: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  isAuthenticated: readToken(),
  isLoggingIn: false,
  error: null,

  login: async (email, password) => {
    set({ isLoggingIn: true, error: null });
    await new Promise((resolve) => setTimeout(resolve, 500));
    const normalized = email.trim().toLowerCase();
    if (normalized !== DEMO_DOCTOR_EMAIL || password !== DEMO_DOCTOR_PASSWORD) {
      set({
        isLoggingIn: false,
        error: 'Incorrect doctor credentials. Use the demo account shown on this page.',
      });
      throw new Error('Invalid credentials');
    }
    try {
      localStorage.setItem(TOKEN_KEY, `nv_doctor_demo_${Date.now()}`);
    } catch {
      // localStorage may be unavailable in private contexts.
    }
    set({ isAuthenticated: true, isLoggingIn: false, error: null });
  },

  logout: async () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // localStorage may be unavailable in private contexts.
    }
    set({ isAuthenticated: false, isLoggingIn: false, error: null });
  },

  clearError: () => set({ error: null }),
}));
