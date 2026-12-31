'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { PublicHeader } from '@/components/shell';
import { ErrorBanner } from '@/components/states';
import { apiFetch } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/auth/forgot-password', { method: 'POST', json: { email } });
      setStep('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset code');
    } finally {
      setSubmitting(false);
    }
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        json: { email, code, password },
      });
      setStep('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="ev-card p-8 w-full max-w-md space-y-5">
          <h1 className="text-2xl font-bold">Reset password</h1>
          {error && <ErrorBanner message={error} />}

          {step === 'request' && (
            <form onSubmit={requestCode} className="space-y-4">
              <p className="text-sm text-[var(--ev-muted)]">
                Enter your email address and we will send a 6-digit reset code.
              </p>
              <input
                type="email"
                className="ev-input"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <button type="submit" disabled={submitting} className="ev-btn-primary w-full">
                {submitting ? 'Sending...' : 'Send reset code'}
              </button>
            </form>
          )}

          {step === 'reset' && (
            <form onSubmit={reset} className="space-y-4">
              <p className="text-sm text-[var(--ev-muted)]">
                Enter the 6-digit code sent to <strong>{email}</strong> and your new password.
              </p>
              <input
                className="ev-input font-mono text-center tracking-widest"
                placeholder="000000"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
              <input
                type="password"
                className="ev-input"
                placeholder="New password (10+ chars, letters & numbers)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button type="submit" disabled={submitting} className="ev-btn-primary w-full">
                {submitting ? 'Updating...' : 'Set new password'}
              </button>
            </form>
          )}

          {step === 'done' && (
            <div className="space-y-4">
              <p className="text-sm text-[#12945A] font-medium">
                ✓ Your password has been updated. Sign in with your new password.
              </p>
              <Link href="/auth/login" className="ev-btn-primary w-full">
                Go to sign in
              </Link>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
