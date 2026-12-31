'use client';

import React, { useEffect, useState } from 'react';
import { PublicHeader } from '@/components/shell';
import { EmptyState, ErrorBanner } from '@/components/states';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';

export default function ProfilePage() {
  const { user, loading, refresh } = useAuth();
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confPw, setConfPw] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setMobile(user.mobile ?? '');
    }
  }, [user]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiFetch('/auth/profile', {
        method: 'PATCH',
        json: { name, mobile: mobile.trim() || null },
      });
      await refresh();
      setMsg('Profile saved.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save profile');
    }
  };

  const confirmEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiFetch('/auth/verify-email/confirm', { method: 'POST', json: { code: emailCode } });
      await refresh();
      setEmailCode('');
      setMsg('Email address verified.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Verification failed');
    }
  };

  const startMfa = async () => {
    setErr(null);
    try {
      const res = await apiFetch<{ secret: string; qrDataUrl: string }>('/auth/mfa/setup', {
        method: 'POST',
      });
      setMfaSetup(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to start MFA setup');
    }
  };

  const enableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await apiFetch('/auth/mfa/enable', { method: 'POST', json: { code: mfaCode } });
      setMfaSetup(null);
      setMfaCode('');
      await refresh();
      setMsg('Two-factor authentication enabled.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not enable MFA');
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />
      <main className="flex-1 max-w-5xl mx-auto w-full px-4 py-8 space-y-6">
        <h1 className="text-2xl font-bold">Profile &amp; security</h1>
      {!loading && !user && (
        <EmptyState message="Sign in to manage your profile." actionLabel="Sign in" actionHref="/auth/login" />
      )}
      {err && <ErrorBanner message={err} />}
      {msg && (
        <div className="rounded-xl bg-[#12945A]/10 border border-[#12945A]/30 p-4 text-sm text-[#12945A] font-medium">
          ✓ {msg}
        </div>
      )}

      {user && (
        <div className="grid lg:grid-cols-2 gap-6">
          <form onSubmit={saveProfile} className="ev-card p-6 space-y-4">
            <h2 className="text-lg font-bold">Account details</h2>
            <div>
              <label htmlFor="p-name" className="block text-sm font-medium mb-1">
                Full name
              </label>
              <input
                id="p-name"
                className="ev-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Email</label>
              <p className="text-sm">
                {user.email}{' '}
                {user.emailVerifiedAt ? (
                  <span className="text-[#12945A] font-semibold">✓ Verified</span>
                ) : (
                  <span className="text-[#FF9A00] font-semibold">Unverified</span>
                )}
              </p>
            </div>
            <div>
              <label htmlFor="p-mobile" className="block text-sm font-medium mb-1">
                Mobile (E.164, e.g. +973 3600 1234)
              </label>
              <input
                id="p-mobile"
                className="ev-input"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
            </div>
            <button type="submit" className="ev-btn-primary">
              Save changes
            </button>
          </form>

          <div className="space-y-6">
            {!user.emailVerifiedAt && (
              <form onSubmit={confirmEmail} className="ev-card p-6 space-y-3">
                <h2 className="text-lg font-bold">Verify your email</h2>
                <p className="text-xs text-[var(--ev-muted)]">
                  Enter the 6-digit code sent to {user.email} (check Sandbox Mailbox in dev).
                </p>
                <div className="flex gap-2">
                  <input
                    className="ev-input font-mono"
                    placeholder="6-digit code"
                    maxLength={6}
                    value={emailCode}
                    onChange={(e) => setEmailCode(e.target.value)}
                    required
                  />
                  <button type="submit" className="ev-btn-primary shrink-0">
                    Verify
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => apiFetch('/auth/verify-email/request', { method: 'POST' }).then(() => setMsg('New code sent.'))}
                  className="text-xs text-[var(--ev-blue)] underline"
                >
                  Resend verification code
                </button>
              </form>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setErr(null);
                setMsg(null);
                if (newPw !== confPw) {
                  setErr('New password and confirmation do not match.');
                  return;
                }
                try {
                  await apiFetch('/auth/change-password', {
                    method: 'POST',
                    json: { currentPassword: curPw, newPassword: newPw },
                  });
                  setCurPw('');
                  setNewPw('');
                  setConfPw('');
                  setMsg('Password changed successfully. Other active sessions were signed out.');
                } catch (e) {
                  setErr(e instanceof Error ? e.message : 'Unable to change password');
                }
              }}
              className="ev-card p-6 space-y-4"
            >
              <h2 className="text-lg font-bold">Change Password</h2>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Current password</label>
                  <input
                    type="password"
                    className="ev-input"
                    value={curPw}
                    onChange={(e) => setCurPw(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    New password (min 10 characters, letters &amp; a number)
                  </label>
                  <input
                    type="password"
                    minLength={10}
                    className="ev-input"
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Confirm new password</label>
                  <input
                    type="password"
                    minLength={10}
                    className="ev-input"
                    value={confPw}
                    onChange={(e) => setConfPw(e.target.value)}
                    required
                  />
                </div>
              </div>
              <button type="submit" className="ev-btn-primary">
                Update password
              </button>
            </form>

            <div className="ev-card p-6 space-y-4">
              <h2 className="text-lg font-bold">Two-factor authentication (TOTP)</h2>
              {user.mfaEnabled ? (
                <p className="text-sm text-[#12945A] font-medium">
                  ✓ MFA is enabled on your account.
                </p>
              ) : mfaSetup ? (
                <form onSubmit={enableMfa} className="space-y-3">
                  <p className="text-xs text-[var(--ev-muted)]">
                    Scan this QR code with Google Authenticator, 1Password, or Authy, then enter the
                    6-digit code.
                  </p>
                  <img
                    src={mfaSetup.qrDataUrl}
                    alt="MFA QR code"
                    className="w-44 h-44 rounded-lg border bg-white p-2"
                  />
                  <p className="text-xs font-mono break-all text-[var(--ev-muted)]">
                    Secret: {mfaSetup.secret}
                  </p>
                  <div className="flex gap-2">
                    <input
                      className="ev-input font-mono"
                      placeholder="6-digit code"
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      required
                    />
                    <button type="submit" className="ev-btn-primary shrink-0">
                      Enable MFA
                    </button>
                  </div>
                </form>
              ) : (
                <button type="button" onClick={startMfa} className="ev-btn-secondary">
                  Set up authenticator app
                </button>
              )}
            </div>

            <div className="ev-card p-6 space-y-3">
              <h2 className="text-lg font-bold">Privacy &amp; Personal Data</h2>
              <p className="text-xs text-[var(--ev-muted)]">
                Download a complete copy of your Evlentia account data or permanently delete and
                anonymize your account.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const data = await apiFetch('/auth/me/export');
                    const blob = new Blob([JSON.stringify(data, null, 2)], {
                      type: 'application/json',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `evlentia-personal-data-${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    setMsg('Personal data exported as JSON.');
                  }}
                  className="ev-btn-secondary text-xs"
                >
                  Export my data (JSON)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      !window.confirm(
                        'Are you sure you want to permanently delete and anonymize your account? This cannot be undone.',
                      )
                    ) {
                      return;
                    }
                    try {
                      await apiFetch('/auth/me/delete-account', {
                        method: 'POST',
                        json: { reason: 'User self-service deletion' },
                      });
                      window.location.href = '/';
                    } catch (err) {
                      setErr(err instanceof Error ? err.message : 'Account deletion failed');
                    }
                  }}
                  className="ev-btn-secondary text-xs text-[#C62828]"
                >
                  Delete my account
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </main>
    </div>
  );
}
