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
  summaryStatus?: 'ACCEPTED' | 'PENDING' | 'REJECTED';
  orderStatus?: string | null;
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
  paymentProof?: {
    status: string;
    matchResult: string;
    enteredReference: string;
    reviewNote?: string | null;
    reviewedAt?: string | null;
  } | null;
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

type FilterTab = 'ALL' | 'ACCEPTED' | 'PENDING' | 'REJECTED';

export default function FindGuestTicketsPage() {
  const [contact, setContact] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [maskedTarget, setMaskedTarget] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [items, setItems] = useState<LookupPassItem[] | null>(null);
  const [filter, setFilter] = useState<FilterTab>('ALL');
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
      setFilter('ALL');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setSubmitting(false);
    }
  };

  const getSummary = (item: LookupPassItem): 'ACCEPTED' | 'PENDING' | 'REJECTED' => {
    if (item.summaryStatus) return item.summaryStatus;
    if (
      item.paymentProof?.status === 'REJECTED' ||
      item.pass?.paymentStatus === 'REJECTED' ||
      item.pass?.ticketStatus === 'CANCELLED' ||
      item.pass?.ticketStatus === 'REVOKED' ||
      item.status === 'CANCELLED'
    ) {
      return 'REJECTED';
    }
    if (
      item.orderStatus === 'PENDING_VERIFICATION' ||
      item.pass?.ticketStatus === 'PENDING_PAYMENT' ||
      item.pass?.paymentStatus === 'PENDING' ||
      item.pass?.paymentStatus === 'PENDING_CASH'
    ) {
      return 'PENDING';
    }
    return 'ACCEPTED';
  };

  const counts = (items ?? []).reduce(
    (acc, item) => {
      const s = getSummary(item);
      acc.ALL += 1;
      acc[s] += 1;
      return acc;
    },
    { ALL: 0, ACCEPTED: 0, PENDING: 0, REJECTED: 0 },
  );

  const visibleItems = (items ?? []).filter(
    (item) => filter === 'ALL' || getSummary(item) === filter,
  );

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />
      <main className="max-w-2xl w-full mx-auto px-4 py-10 flex-1 space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">Find my tickets</h1>
          <p className="text-sm text-[var(--ev-muted)]">
            Purchased as a guest? Verify your email or mobile number with a one-time code to view
            all your accepted, paid, pending, and rejected ticket requests.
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">
                {items.length} ticket request{items.length === 1 ? '' : 's'} found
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

            {/* Status Filter Pills: All / Accepted & Paid / Pending / Rejected */}
            {items.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['ALL', `All (${counts.ALL})`],
                    ['ACCEPTED', `Accepted / Paid (${counts.ACCEPTED})`],
                    ['PENDING', `Pending (${counts.PENDING})`],
                    ['REJECTED', `Rejected (${counts.REJECTED})`],
                  ] as [FilterTab, string][]
                ).map(([tab, label]) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilter(tab)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                      filter === tab
                        ? 'bg-[var(--ev-blue)] text-white border-[var(--ev-blue)]'
                        : 'border-[var(--ev-border)] text-[var(--ev-muted)] hover:border-[var(--ev-blue)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {visibleItems.length === 0 ? (
              <div className="ev-card p-6 text-sm text-[var(--ev-muted)]">
                No ticket requests match this filter.
              </div>
            ) : (
              visibleItems.map((item) => {
                const summary = getSummary(item);
                const isRejected = summary === 'REJECTED';
                const isPending = summary === 'PENDING';
                return (
                  <div
                    key={item.reference}
                    className={`ev-card p-5 space-y-3 ${
                      isRejected ? 'border-red-500/40' : isPending ? 'border-amber-500/40' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1 min-w-0">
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
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {isRejected ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-500/20 text-red-400 border border-red-500/30">
                              REJECTED
                            </span>
                          ) : isPending ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              {item.paymentProof?.status === 'NEEDS_INFO'
                                ? 'NEEDS INFO'
                                : 'PENDING APPROVAL'}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              ACCEPTED
                            </span>
                          )}
                          {item.pass && (
                            <>
                              <StatusBadge status={item.pass.ticketStatus} />
                              <StatusBadge status={item.pass.paymentStatus} />
                            </>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0">
                        {isRejected ? (
                          <Link
                            href={`/e/${item.event.slug}`}
                            className="ev-btn-secondary text-xs"
                          >
                            Book again
                          </Link>
                        ) : (
                          <Link
                            href={`/pass/${item.reference}?t=${encodeURIComponent(item.passToken)}`}
                            className="ev-btn-primary text-xs"
                          >
                            {isPending ? 'View status' : 'Open pass'}
                          </Link>
                        )}
                      </div>
                    </div>

                    {item.paymentProof && (
                      <div
                        className={`rounded-lg px-3 py-2 text-xs ${
                          isRejected
                            ? 'bg-red-500/10 border border-red-500/30 text-red-300'
                            : isPending
                              ? 'bg-amber-500/10 border border-amber-500/30 text-amber-200'
                              : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                        }`}
                      >
                        <span className="font-semibold">
                          Payment Slip ({item.paymentProof.enteredReference}): {item.paymentProof.status}
                        </span>
                        {item.paymentProof.reviewNote && (
                          <p className="mt-0.5 opacity-90">
                            Organizer note: {item.paymentProof.reviewNote}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </main>
    </div>
  );
}
