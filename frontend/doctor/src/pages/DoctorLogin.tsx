import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Leaf,
  Lock,
  Mail,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { Button } from '@shared';
import {
  DEMO_DOCTOR_EMAIL,
  DEMO_DOCTOR_PASSWORD,
  useAuthStore,
} from '../store/useAuthStore';

export const DoctorLogin: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, isLoggingIn, error, clearError } = useAuthStore();

  const [email, setEmail] = useState(DEMO_DOCTOR_EMAIL);
  const [password, setPassword] = useState(DEMO_DOCTOR_PASSWORD);
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const redirectTo =
    (location.state as { from?: string } | null)?.from ?? '/doctor';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    clearError();
    if (!email.trim() || !password) {
      setLocalError('Enter your registered email and password.');
      return;
    }
    try {
      await login(email, password);
      navigate(redirectTo, { replace: true });
    } catch {
      // The store exposes the user-facing error.
    }
  };

  const message = localError ?? error;

  return (
    <div className="min-h-screen bg-surface-base flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <div className="w-12 h-12 rounded-xl bg-forest text-white flex items-center justify-center mx-auto shadow-earth-md mb-3">
          <Stethoscope className="w-6 h-6" />
        </div>
        <h1 className="font-display text-2xl font-semibold text-forest tracking-tight">
          NutriVedha Doctor Portal
        </h1>
        <p className="text-xs text-ink-muted mt-1">
          Clinical workspace for verified practitioners
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 sm:px-10 rounded-2xl border border-surface-border shadow-earth-lg space-y-5">
          <div className="border-b border-surface-border pb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-ink">Sign in</h2>
              <p className="text-xs text-ink-muted">Use your registered practitioner credentials.</p>
            </div>
            <ShieldCheck className="w-6 h-6 text-forest" />
          </div>

          {message && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-state-error/10 border border-state-error/30 text-state-error text-xs flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{message}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="doctor-email" className="block text-xs font-semibold text-ink/80 uppercase tracking-wider">
                Registered email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
                <input
                  id="doctor-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="w-full rounded-lg border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink focus:border-forest focus:ring-1 focus:ring-forest focus:outline-none"
                  placeholder="doctor@nutrivedha.demo"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="doctor-password" className="block text-xs font-semibold text-ink/80 uppercase tracking-wider">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
                <input
                  id="doctor-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full rounded-lg border border-surface-border bg-white pl-9 pr-10 py-2 text-sm text-ink focus:border-forest focus:ring-1 focus:ring-forest focus:outline-none"
                  placeholder="••••••••••"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-ink-muted hover:text-ink cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <Button type="submit" variant="primary" size="md" className="w-full" isLoading={isLoggingIn}>
              Sign in to workspace
            </Button>
          </form>

          <div className="rounded-lg border border-mint/50 bg-mint-soft/40 p-3 text-[11px] text-ink space-y-1.5">
            <p className="font-semibold text-forest">Demo credentials</p>
            <p className="break-all">{DEMO_DOCTOR_EMAIL}</p>
            <p className="font-mono">{DEMO_DOCTOR_PASSWORD}</p>
            <button
              type="button"
              onClick={() => {
                setEmail(DEMO_DOCTOR_EMAIL);
                setPassword(DEMO_DOCTOR_PASSWORD);
                setLocalError(null);
                clearError();
              }}
              className="inline-flex items-center gap-1 font-semibold text-teal hover:text-forest hover:underline cursor-pointer"
            >
              Fill demo credentials <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="flex items-center justify-between text-xs pt-1">
            <Link to="/register" className="text-teal hover:text-forest hover:underline font-medium">
              New practitioner? Register
            </Link>
            <span className="inline-flex items-center gap-1 text-ink-muted">
              <Leaf className="w-3 h-3" /> Mock data only
            </span>
          </div>
        </div>

        <p className="mt-6 text-center text-[11px] text-ink-muted">
          Frontend demonstration · No real credentials or clinical records are stored.
        </p>
      </div>
    </div>
  );
};
