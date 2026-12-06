import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Mail, ArrowRight, ShieldCheck, AlertCircle } from 'lucide-react';
import { BrandLogo, Input } from '@shared';
import { Button } from '@shared';
import { Card } from '@shared';
import { useAuthStore } from '../store/useAuthStore';

export const Login: React.FC = () => {
  const [identifier, setIdentifier] = useState('pavan.verma@ayurai.health');
  const [password, setPassword] = useState('password123');
  const [rememberMe, setRememberMe] = useState(true);
  const [useOtp, setUseOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();
  const { login, isLoading, error, clearError } = useAuthStore();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    try {
      await login({
        identifier,
        password: useOtp ? undefined : password,
        otp: useOtp ? '881920' : undefined,
        rememberMe,
      });
      const redirectTo = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
      navigate(redirectTo || '/dashboard', { replace: true });
    } catch {
      // Error handled by store
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 sm:px-6 lg:px-8 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <BrandLogo className="h-14 w-14 mx-auto" />
          <h1 className="text-2xl font-display font-semibold text-ink">Sign in to NutriVedha</h1>
          <p className="text-sm text-ink-muted">
            Access your personalised health dashboard and secure records.
          </p>
        </div>

        <Card className="p-6 sm:p-8 space-y-5 bg-white">
          {error && (
            <div className="p-3 bg-state-error/10 border border-state-error/30 rounded-xl flex items-center gap-2.5 text-xs text-[#A9443D]">
              <AlertCircle className="w-4 h-4 shrink-0 text-state-error" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex border-b border-soft-beige pb-3 text-xs font-semibold">
            <button
              type="button"
              onClick={() => { setUseOtp(false); clearError(); }}
              className={`flex-1 pb-1 text-center transition-colors ${!useOtp ? 'text-forest border-b-2 border-forest' : 'text-warm-brown hover:text-charcoal'}`}
            >
              Password Login
            </button>
            <button
              type="button"
              onClick={() => { setUseOtp(true); clearError(); }}
              className={`flex-1 pb-1 text-center transition-colors ${useOtp ? 'text-forest border-b-2 border-forest' : 'text-warm-brown hover:text-charcoal'}`}
            >
              Mobile OTP Login
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label={useOtp ? 'Mobile Number' : 'Email or Mobile'}
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={useOtp ? '+91 98765 43210' : 'name@example.com'}
              leftIcon={<Mail className="w-4 h-4" />}
            />

            {!useOtp ? (
              <Input
                label="Password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                leftIcon={<Lock className="w-4 h-4" />}
              />
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-charcoal uppercase tracking-wider">Verification OTP</label>
                  <button
                    type="button"
                    onClick={() => setOtpSent(true)}
                    className="text-xs text-forest hover:underline font-semibold"
                  >
                    {otpSent ? 'Resend OTP' : 'Send Code'}
                  </button>
                </div>
                <Input
                  type="text"
                  placeholder="Enter 6-digit OTP (e.g. 881920)"
                  leftIcon={<ShieldCheck className="w-4 h-4" />}
                />
              </div>
            )}

            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-charcoal">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-soft-beige text-forest focus:ring-forest"
                />
                <span>Remember session</span>
              </label>

              <Link to="/forgot-password" className="text-forest hover:underline font-medium">
                Forgot password?
              </Link>
            </div>

            <Button type="submit" size="lg" isLoading={isLoading} className="w-full mt-2" rightIcon={<ArrowRight className="w-4 h-4" />}>
              Sign In
            </Button>
          </form>

          <div className="pt-4 border-t border-surface-border text-center text-xs text-ink-muted">
            Don't have an account yet?{' '}
            <Link to="/signup" className="text-forest font-semibold hover:underline">
              Create a free account
            </Link>
          </div>

          <div className="rounded-xl border border-surface-border bg-surface-base px-3 py-2.5 text-center text-[11px] text-ink-muted">
            <Link to="/doctor" className="text-forest font-semibold hover:underline">
              Open Doctor Dashboard
            </Link>
            <span className="mx-1.5 text-surface-border">·</span>
            <Link to="/doctor/register" className="text-forest font-semibold hover:underline">
              Register as a doctor
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
};
