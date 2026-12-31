'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PublicHeader } from '@/components/shell';
import { ErrorBanner } from '@/components/states';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';

export default function RegisterPage() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFields({});
    try {
      await apiFetch('/auth/register', {
        method: 'POST',
        json: {
          name,
          email,
          mobile: mobile.trim() || null,
          password,
          acceptTerms,
        },
      });
      await refresh();
      router.push('/organizer');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.fields) setFields(err.fields);
      } else {
        setError('Could not create your account');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="ev-card p-8 w-full max-w-md space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold">Create your Evlentia account</h1>
            <p className="text-sm text-[var(--ev-muted)]">
              Organize events or manage all your registrations in one place.
            </p>
          </div>

          {error && <ErrorBanner message={error} />}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="name" className="block text-sm font-medium mb-1">
                Full name
              </label>
              <input
                id="name"
                className="ev-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              {fields.name && <p className="text-xs text-[#C62828] mt-1">{fields.name}</p>}
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium mb-1">
                Email address
              </label>
              <input
                id="email"
                type="email"
                className="ev-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              {fields.email && <p className="text-xs text-[#C62828] mt-1">{fields.email}</p>}
            </div>

            <div>
              <label htmlFor="mobile" className="block text-sm font-medium mb-1">
                Mobile number (optional, include country code)
              </label>
              <input
                id="mobile"
                type="tel"
                placeholder="+44 20 7946 0958"
                className="ev-input"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
              {fields.mobile && <p className="text-xs text-[#C62828] mt-1">{fields.mobile}</p>}
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium mb-1">
                Password (at least 10 characters with letters and numbers)
              </label>
              <input
                id="password"
                type="password"
                className="ev-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              {fields.password && <p className="text-xs text-[#C62828] mt-1">{fields.password}</p>}
            </div>

            <label className="flex items-start gap-2.5 text-xs text-[var(--ev-muted)]">
              <input
                type="checkbox"
                checked={acceptTerms}
                onChange={(e) => setAcceptTerms(e.target.checked)}
                required
                className="mt-0.5 h-4 w-4"
              />
              <span>I agree to the Evlentia Terms of Service and Privacy Policy.</span>
            </label>

            <button type="submit" disabled={submitting} className="ev-btn-cta w-full">
              {submitting ? 'Creating account...' : 'Create account'}
            </button>
          </form>

          <p className="text-sm text-center text-[var(--ev-muted)]">
            Already have an account?{' '}
            <Link href="/auth/login" className="text-[var(--ev-blue)] font-semibold hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
