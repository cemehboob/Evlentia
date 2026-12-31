'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { formatMoney, formatRange } from '@eventora/contracts';
import { PublicHeader } from '@/components/shell';
import { ErrorBanner, StatusBadge } from '@/components/states';
import { apiFetch } from '@/lib/api';

interface LookupPassItem {
  reference: string;
  name: string;
  status: string;
  passToken: string;
  event: {
    title: string;
    slug: string;
    timezone: string;
    startsAt: string;
    endsAt: string;
    venueName: string | null;
    city: string | null;
  };
  pass: {
    serial: string;
    categoryName: string;
    ticketStatus: string;
    paymentMethod: string;
    paymentStatus: string;
    totalMinor: number;
    currency: string;
  } | null;
}

export default function FindGuestTicketsPage() {
  const [contact, setContact] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [maskedTarget, setMaskedTarget] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [items, setItems] = useState<LookupPassItem[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiFetch<{
        challengeToken: string | null;
        maskedTarget: string;
      }>('/public/passes/lookup/request-otp', {
        method: 'POST',
        json: { contact: contact.trim() },
      });
      setMaskedTarget(res.maskedTarget);
      if (res.challengeToken) {
        setChallengeToken(res.challengeToken);
        setInfo(`A 6-digit verification code was sent to ${res.maskedTarget}.`);
      } else {
        setInfo(
          `If tickets exist for ${res.maskedTarget}, a 6-digit verification code has been sent.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification code');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: LookupPassItem[] }>('/public/passes/lookup/verify-otp', {
        method: 'POST',
        json: { challengeToken, code: code.trim() },
      });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />
      <main className="max-w-xl w-full mx-auto px-4 py-10 flex-1 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">Find my tickets</h1>
          <p className="text-sm text-[var(--ev-muted)]">
            Purchased as a guest? Verify your email or mobile number with a one-time code to access
            only your own passes.
          </p>
        </div>

        {error && <ErrorBanner message={error} />}
        {info && (
          <div className="rounded-xl border border-[#12945A]/30 bg-[#12945A]/10 text-[#12945A] p-3 text-sm">
            {info}
          </div>
        )}

        {items === null ? (
          <div className="ev-card p-6 space-y-5">
            {!challengeToken ? (
              <form onSubmit={handleRequest} className="space-y-4">
                <div>
                  <label htmlFor="contact" className="block text-sm font-medium mb-1">
                    Email address or mobile number
                  </label>
                  <input
                    id="contact"
                    className="ev-input"
                    placeholder="you@example.com or +973..."
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    required
                  />
                </div>
                <button type="submit" disabled={submitting} className="ev-btn-primary w-full">
                  {submitting ? 'Sending code...' : 'Send 6-digit verification code'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerify} className="space-y-4">
                <div>
                  <label htmlFor="code" className="block text-sm font-medium mb-1">
                    Enter 6-digit code sent to {maskedTarget}
                  </label>
                  <input
                    id="code"
                    inputMode="numeric"
                    maxLength={6}
                    className="ev-input font-mono text-center text-lg tracking-widest"
                    placeholder="000000"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    required
                  />
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={submitting} className="ev-btn-primary flex-1">
                    {submitting ? 'Verifying...' : 'Show my tickets'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChallengeToken(null);
                      setCode('');
                    }}
                    className="ev-btn-secondary text-xs"
                  >
                    Back
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">
                {items.length} ticket{items.length === 1 ? '' : 's'} found
              </p>
              <button
                type="button"
                onClick={() => {
                  setItems(null);
                  setChallengeToken(null);
                  setCode('');
                }}
                className="text-xs text-[var(--ev-blue)] hover:underline"
              >
                Search another contact
              </button>
            </div>

            {items.length === 0 ? (
              <div className="ev-card p-6 text-sm text-[var(--ev-muted)]">
                No tickets were found for that contact.
              </div>
            ) : (
              items.map((item) => (
                <div key={item.reference} className="ev-card p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h2 className="font-bold">{item.event.title}</h2>
                    <p className="text-xs text-[var(--ev-muted)]">
                      {formatRange(item.event.startsAt, item.event.endsAt, item.event.timezone)}
                    </p>
                    <p className="text-xs font-mono text-[var(--ev-muted)]">
                      Ref: {item.reference}
                      {item.pass ? ` · ${item.pass.categoryName}` : ''}
                      {item.pass && item.pass.totalMinor > 0
                        ? ` · ${formatMoney(item.pass.totalMinor, item.pass.currency)}`
                        : ' · Free'}
                    </p>
                    {item.pass && (
                      <div className="flex gap-1.5 pt-1">
                        <StatusBadge status={item.pass.ticketStatus} />
                        <StatusBadge status={item.pass.paymentStatus} />
                      </div>
                    )}
                  </div>
                  <Link
                    href={`/pass/${item.reference}?t=${encodeURIComponent(item.passToken)}`}
                    className="ev-btn-primary text-xs"
                  >
                    Open pass
                  </Link>
                </div>
              ))
            )}
          </div>
        )}
      </main>
    </div>
  );
}
