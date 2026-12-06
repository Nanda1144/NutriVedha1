import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { Card } from '@shared';
import { Input } from '@shared';
import { Button } from '@shared';
import { useToastStore } from '@shared';

export const ForgotPassword: React.FC = () => {
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const navigate = useNavigate();
  const pushToast = useToastStore((s) => s.push);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      pushToast({ variant: 'error', title: 'Enter a valid email', message: 'Please provide the email linked to your account.' });
      return;
    }
    setIsLoading(true);
    await new Promise((r) => setTimeout(r, 700));
    setIsLoading(false);
    setSent(true);
    pushToast({ variant: 'success', title: 'Reset link sent', message: 'Check your inbox for a secure password reset link.' });
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-forest text-white flex items-center justify-center mx-auto shadow-earth-md">
            <KeyRound className="w-6 h-6 text-mint-light" />
          </div>
          <h1 className="text-2xl font-display font-semibold text-ink">Forgot your password?</h1>
          <p className="text-sm text-ink-muted">
            Enter your registered email and we will send a secure link to reset your password.
          </p>
        </div>

        <Card className="p-6 sm:p-8 space-y-5">
          {sent ? (
            <div className="space-y-5 text-center">
              <div className="p-4 rounded-lg bg-teal-soft border border-mint/40 text-sm text-forest">
                <ShieldCheck className="w-5 h-5 mx-auto mb-2 text-teal" />
                A reset link has been dispatched to <span className="font-semibold">{email}</span>. The link expires in 30 minutes.
              </div>
              <Button className="w-full" onClick={() => navigate('/reset-password')} rightIcon={<ArrowRight className="w-4 h-4" />}>
                I have a reset code
              </Button>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="text-xs text-teal font-medium hover:underline"
              >
                Use a different email
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                label="Email Address"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                leftIcon={<Mail className="w-4 h-4" />}
              />
              <Button type="submit" size="lg" isLoading={isLoading} className="w-full" rightIcon={<ArrowRight className="w-4 h-4" />}>
                Send Reset Link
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
