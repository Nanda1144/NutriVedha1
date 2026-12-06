import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { Card } from '@shared';
import { Input } from '@shared';
import { Button } from '@shared';
import { useToastStore } from '@shared';

export const ResetPassword: React.FC = () => {
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [done, setDone] = useState(false);
  const navigate = useNavigate();
  const pushToast = useToastStore((s) => s.push);

  const strength = password.length >= 12 ? 3 : password.length >= 8 ? 2 : password.length > 0 ? 1 : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.trim().length < 4) {
      pushToast({ variant: 'error', title: 'Reset code required', message: 'Enter the code sent to your email.' });
      return;
    }
    if (password.length < 8) {
      pushToast({ variant: 'error', title: 'Password too short', message: 'Use at least 8 characters.' });
      return;
    }
    if (password !== confirmPassword) {
      pushToast({ variant: 'error', title: 'Passwords do not match', message: 'Re-enter your new password.' });
      return;
    }
    setIsLoading(true);
    await new Promise((r) => setTimeout(r, 800));
    setIsLoading(false);
    setDone(true);
    pushToast({ variant: 'success', title: 'Password updated', message: 'You can now sign in with your new password.' });
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-forest text-white flex items-center justify-center mx-auto shadow-earth-md">
            <ShieldCheck className="w-6 h-6 text-mint-light" />
          </div>
          <h1 className="text-2xl font-display font-semibold text-ink">Reset your password</h1>
          <p className="text-sm text-ink-muted">Choose a strong password you have not used before.</p>
        </div>

        <Card className="p-6 sm:p-8 space-y-5">
          {done ? (
            <div className="space-y-5 text-center">
              <CheckCircle2 className="w-12 h-12 text-state-success mx-auto" />
              <p className="text-sm text-ink">Your password has been reset successfully.</p>
              <Button className="w-full" onClick={() => navigate('/login')} rightIcon={<ArrowRight className="w-4 h-4" />}>
                Continue to Sign In
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                label="Reset Code"
                required
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                placeholder="Enter 6-digit code"
                leftIcon={<ShieldCheck className="w-4 h-4" />}
              />
              <div>
                <Input
                  label="New Password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  leftIcon={<Lock className="w-4 h-4" />}
                  helperText="Use 8+ characters with letters, numbers and a symbol."
                />
                <div className="mt-2 flex gap-1.5" aria-hidden="true">
                  {[1, 2, 3].map((step) => (
                    <span
                      key={step}
                      className={`h-1.5 flex-1 rounded-full ${
                        strength >= step ? (strength >= 3 ? 'bg-state-success' : strength === 2 ? 'bg-state-warning' : 'bg-state-error') : 'bg-surface-border'
                      }`}
                    />
                  ))}
                </div>
              </div>
              <Input
                label="Confirm New Password"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                leftIcon={<Lock className="w-4 h-4" />}
                error={confirmPassword.length > 0 && password !== confirmPassword ? 'Passwords do not match.' : undefined}
              />
              <Button type="submit" size="lg" isLoading={isLoading} className="w-full" rightIcon={<ArrowRight className="w-4 h-4" />}>
                Update Password
              </Button>
            </form>
          )}

          <div className="pt-4 border-t border-surface-border text-center">
            <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal hover:underline">
              <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
};
