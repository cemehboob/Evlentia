'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PublicHeader } from '@/components/shell';
import { ErrorBanner } from '@/components/states';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';

type AuthStep = 'login' | 'forgot' | 'reset';

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, memberships, loading, refresh } = useAuth();

  const resolveLandingPath = (
    u: { platformRole?: string } | null | undefined,
    orgCount: number,
  ) => {
    if (u?.platformRole === 'SUPER_ADMIN' || u?.platformRole === 'SUPPORT') {
      return '/admin';
    }
    if (orgCount > 0) {
      return '/organizer';
    }
    return '/account/registrations';
  };

  const [step, setStep] = useState<AuthStep>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  // Reset password + setup new password states
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const mode = searchParams?.get('mode');
    const qEmail = searchParams?.get('email');
    const qCode = searchParams?.get('code');
    if (qEmail) setEmail(qEmail);
    if (qCode) setResetCode(qCode);
    if (mode === 'reset') setStep('reset');
    else if (mode === 'forgot') setStep('forgot');
  }, [searchParams]);

  useEffect(() => {
    if (!loading && user) {
      router.replace(resolveLandingPath(user, memberships.length));
    }
  }, [loading, user, memberships.length, router]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      if (mfaChallenge) {
        const verified = await apiFetch<{ user?: { platformRole?: string } }>('/auth/mfa/verify', {
          method: 'POST',
          json: { challengeToken: mfaChallenge, code: mfaCode },
        });
        await refresh();
        const me = await apiFetch<{ user?: { platformRole?: string }; memberships?: unknown[] }>(
          '/auth/me',
        ).catch(() => ({ user: verified?.user, memberships: [] }));
        router.push(resolveLandingPath(me?.user ?? verified?.user, me?.memberships?.length ?? 0));
        return;
      }

      const res = await apiFetch<{
        user?: { platformRole?: string };
        mfaRequired?: boolean;
        challengeToken?: string;
      }>('/auth/login', {
        method: 'POST',
        json: { email, password },
      });
      if (res.mfaRequired && res.challengeToken) {
        setMfaChallenge(res.challengeToken);
        return;
      }
      await refresh();
      const me = await apiFetch<{ user?: { platformRole?: string }; memberships?: unknown[] }>(
        '/auth/me',
      ).catch(() => ({ user: res?.user, memberships: [] }));
      router.push(resolveLandingPath(me?.user ?? res?.user, me?.memberships?.length ?? 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/auth/forgot-password', {
        method: 'POST',
        json: { email },
      });
      setNotice(
        `If an account exists for ${email}, a 6-digit reset code and email link have been sent. Check your inbox (or Dev Mailbox in local sandbox mode).`,
      );
      setStep('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset code');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        json: { email, code: resetCode.trim(), password: newPassword },
      });
      setPassword('');
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice('Your new password has been set! Sign in with your new password below.');
      setStep('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="ev-card p-6 sm:p-8 w-full max-w-md space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold">
              {mfaChallenge
                ? 'Two-factor authentication'
                : step === 'forgot'
                  ? 'Reset your password'
                  : step === 'reset'
                    ? 'Set up a new password'
                    : 'Sign in to Evlentia'}
            </h1>
            <p className="text-sm text-[var(--ev-muted)]">
              {mfaChallenge
                ? 'Enter the 6-digit code from your authenticator app.'
                : step === 'forgot'
                  ? 'Enter your account email and we will send you a 6-digit reset code and link.'
                  : step === 'reset'
                    ? 'Enter the 6-digit code sent to your email and choose your new password.'
                    : 'Manage your events or view your registrations.'}
            </p>
          </div>

          {error && <ErrorBanner message={error} />}
          {notice && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-100 text-emerald-950 dark:bg-emerald-500/15 dark:text-emerald-100 p-3 text-xs font-medium">
              ✓ {notice}
            </div>
          )}

          {step === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              {!mfaChallenge ? (
                <>
                  <div>
                    <label htmlFor="email" className="block text-sm font-medium mb-1">
                      Email address
                    </label>
                    <input
                      id="email"
                      type="email"
                      autoComplete="email"
                      className="ev-input"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="password" className="block text-sm font-medium">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setNotice(null);
                          setStep('forgot');
                        }}
                        className="text-xs text-[var(--ev-blue)] hover:underline font-medium"
                      >
                        Forgot / Reset password?
                      </button>
                    </div>
                    <input
                      id="password"
                      type="password"
                      autoComplete="current-password"
                      className="ev-input"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label htmlFor="mfa" className="block text-sm font-medium mb-1">
                    6-digit code
                  </label>
                  <input
                    id="mfa"
                    inputMode="numeric"
                    maxLength={6}
                    className="ev-input font-mono text-center text-lg tracking-widest"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    required
                  />
                </div>
              )}

              <button type="submit" disabled={submitting} className="ev-btn-primary w-full">
                {submitting ? 'Signing in...' : mfaChallenge ? 'Verify code' : 'Sign in'}
              </button>
            </form>
          )}

          {step === 'forgot' && (
            <form onSubmit={handleRequestReset} className="space-y-4">
              <div>
                <label htmlFor="forgot-email" className="block text-sm font-medium mb-1">
                  Account email address
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  className="ev-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <button type="submit" disabled={submitting} className="ev-btn-primary w-full">
                {submitting ? 'Sending email...' : 'Send reset code to email'}
              </button>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep('login');
                  }}
                  className="text-[var(--ev-muted)] hover:underline"
                >
                  ← Back to sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep('reset');
                  }}
                  className="text-[var(--ev-blue)] hover:underline font-medium"
                >
                  Already have a code?
                </button>
              </div>
            </form>
          )}

          {step === 'reset' && (
            <form onSubmit={handleSetNewPassword} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className="block text-sm font-medium mb-1">
                  Email address
                </label>
                <input
                  id="reset-email"
                  type="email"
                  className="ev-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="reset-code" className="block text-sm font-medium mb-1">
                  6-digit email verification code
                </label>
                <input
                  id="reset-code"
                  inputMode="numeric"
                  maxLength={6}
                  className="ev-input font-mono text-center text-lg tracking-widest"
                  placeholder="000000"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="new-pw" className="block text-sm font-medium mb-1">
                  New password
                </label>
                <input
                  id="new-pw"
                  type="password"
                  minLength={10}
                  autoComplete="new-password"
                  className="ev-input"
                  placeholder="At least 10 characters with letters & a number"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="confirm-pw" className="block text-sm font-medium mb-1">
                  Confirm new password
                </label>
                <input
                  id="confirm-pw"
                  type="password"
                  minLength={10}
                  autoComplete="new-password"
                  className="ev-input"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
              <button type="submit" disabled={submitting} className="ev-btn-primary w-full">
                {submitting ? 'Updating password...' : 'Save new password'}
              </button>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep('forgot');
                  }}
                  className="text-[var(--ev-blue)] hover:underline"
                >
                  Resend code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep('login');
                  }}
                  className="text-[var(--ev-muted)] hover:underline"
                >
                  ← Back to sign in
                </button>
              </div>
            </form>
          )}

          {step === 'login' && (
            <p className="text-sm text-center text-[var(--ev-muted)]">
              New to Evlentia?{' '}
              <Link href="/auth/register" className="text-[var(--ev-blue)] font-semibold hover:underline">
                Create an account
              </Link>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginContent />
    </Suspense>
  );
}
