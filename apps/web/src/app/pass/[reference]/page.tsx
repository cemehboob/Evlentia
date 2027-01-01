'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { formatMoney, formatRange, type GuestPassSecurityMode } from '@eventora/contracts';
import { PublicHeader } from '@/components/shell';
import { ErrorBanner, LoadingSkeleton, StatusBadge } from '@/components/states';
import { API_BASE, ApiError, apiFetch } from '@/lib/api';

interface PassData {
  reference: string;
  name: string;
  email: string | null;
  mobile: string | null;
  status: string;
  securityMode?: GuestPassSecurityMode;
  event: {
    title: string;
    slug: string;
    timezone: string;
    currency: string;
    startsAt: string;
    endsAt: string;
    venueName: string | null;
    city: string | null;
    onlineUrl: string | null;
    organization: { name: string; logoUrl?: string | null };
  };
  sessions: { id: string; name: string; startsAt: string; endsAt: string }[];
  pass: {
    ticketId: string;
    serial: string;
    categoryName: string;
    admitCount: number;
    ticketStatus: string;
    paymentMethod: string;
    paymentStatus: string;
    totalMinor: number;
    currency: string;
    cashInstructions: string | null;
    qrImageUrl: string | null;
  } | null;
  passes?: {
    ticketId: string;
    serial: string;
    categoryName: string;
    admitCount: number;
    ticketStatus: string;
    paymentMethod: string;
    paymentStatus: string;
    totalMinor: number;
    currency: string;
    cashInstructions: string | null;
    qrImageUrl: string | null;
  }[];
}

interface VerificationGate {
  securityMode: GuestPassSecurityMode;
  hasEmail: boolean;
  hasMobile: boolean;
  maskedEmail: string | null;
  maskedMobile: string | null;
}

export default function DigitalPassPage() {
  const routeParams = useParams<{ reference: string }>();
  const reference = routeParams?.reference ?? '';
  const searchParams = useSearchParams();
  const token = searchParams?.get('t') ?? '';
  const transferToken = searchParams?.get('transfer') ?? '';

  const [data, setData] = useState<PassData | null>(null);
  const [gate, setGate] = useState<VerificationGate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Verification form states
  const [contact, setContact] = useState('');
  const [otpChannel, setOtpChannel] = useState<'email' | 'sms'>('email');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [sentTarget, setSentTarget] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showRefund, setShowRefund] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [refundNotice, setRefundNotice] = useState<string | null>(null);
  const [showTransfer, setShowTransfer] = useState(false);
  const [transferName, setTransferName] = useState('');
  const [transferEmail, setTransferEmail] = useState('');
  const [transferNotice, setTransferNotice] = useState<string | null>(null);

  const loadPass = useCallback(async () => {
    if (!reference) return;
    setLoading(true);
    setError(null);
    try {
      const qs = token ? `?t=${encodeURIComponent(token)}` : '';
      const res = await apiFetch<PassData>(`/public/passes/${encodeURIComponent(reference)}${qs}`);
      setData(res);
      setGate(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403 && e.data?.code === 'PASS_VERIFICATION_REQUIRED') {
        const g: VerificationGate = {
          securityMode: (e.data.securityMode as GuestPassSecurityMode) ?? 'SIGNED_LINK_OTP',
          hasEmail: Boolean(e.data.hasEmail),
          hasMobile: Boolean(e.data.hasMobile),
          maskedEmail: (e.data.maskedEmail as string | null) ?? null,
          maskedMobile: (e.data.maskedMobile as string | null) ?? null,
        };
        setGate(g);
        if (!g.hasEmail && g.hasMobile) setOtpChannel('sms');
      } else {
        setError(e instanceof Error ? e.message : 'Pass not found');
      }
    } finally {
      setLoading(false);
    }
  }, [reference, token]);

  useEffect(() => {
    loadPass();
  }, [loadPass]);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reference) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{
        challengeToken: string;
        channel: 'email' | 'sms';
        maskedTarget: string;
      }>(`/public/passes/${encodeURIComponent(reference)}/request-otp`, {
        method: 'POST',
        json: {
          channel: otpChannel,
          ...(contact.trim() ? { contact: contact.trim() } : {}),
        },
      });
      setChallengeToken(res.challengeToken);
      setSentTarget(res.maskedTarget);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification code');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reference || !challengeToken) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/public/passes/${encodeURIComponent(reference)}/verify-otp`, {
        method: 'POST',
        json: { challengeToken, code: otpCode.trim() },
      });
      await loadPass();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reference) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/public/passes/${encodeURIComponent(reference)}/verify-contact`, {
        method: 'POST',
        json: { contact: contact.trim() },
      });
      await loadPass();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />
      <main className="max-w-lg w-full mx-auto px-4 py-8 flex-1 space-y-5">
        {loading && <LoadingSkeleton rows={3} />}
        {error && <ErrorBanner message={error} />}

        {!loading && gate && !data && (
          <div className="ev-card p-6 space-y-5">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ev-blue)]">
                Protected Guest Pass · {reference}
              </p>
              <h1 className="text-xl font-bold">Verify your pass ownership</h1>
              <p className="text-sm text-[var(--ev-muted)]">
                {gate.securityMode === 'CONTACT_MATCH'
                  ? 'Confirm the email address or mobile number (or last 4 digits) used when purchasing this ticket.'
                  : gate.securityMode === 'OTP_REQUIRED'
                    ? 'For your privacy, a 6-digit verification code sent to your registered contact is required to view this pass.'
                    : 'This pass link is missing or has an invalid security token. Verify via a 6-digit code sent to your registered contact.'}
              </p>
            </div>

            {gate.securityMode === 'CONTACT_MATCH' ? (
              <form onSubmit={handleVerifyContact} className="space-y-4">
                <div>
                  <label htmlFor="contact" className="block text-sm font-medium mb-1">
                    Registered email or mobile number
                  </label>
                  <input
                    id="contact"
                    className="ev-input"
                    placeholder={gate.maskedEmail ?? gate.maskedMobile ?? 'you@example.com'}
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    required
                  />
                </div>
                <button type="submit" disabled={submitting} className="ev-btn-primary w-full">
                  {submitting ? 'Verifying...' : 'Unlock my pass'}
                </button>
              </form>
            ) : !challengeToken ? (
              <form onSubmit={handleRequestOtp} className="space-y-4">
                {gate.hasEmail && gate.hasMobile && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setOtpChannel('email')}
                      className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold ${
                        otpChannel === 'email'
                          ? 'border-[var(--ev-blue)] bg-[var(--ev-blue)]/10 text-[var(--ev-blue)]'
                          : 'border-[var(--ev-border)]'
                      }`}
                    >
                      Email ({gate.maskedEmail})
                    </button>
                    <button
                      type="button"
                      onClick={() => setOtpChannel('sms')}
                      className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold ${
                        otpChannel === 'sms'
                          ? 'border-[var(--ev-blue)] bg-[var(--ev-blue)]/10 text-[var(--ev-blue)]'
                          : 'border-[var(--ev-border)]'
                      }`}
                    >
                      SMS ({gate.maskedMobile})
                    </button>
                  </div>
                )}

                {(!gate.hasEmail || !gate.hasMobile) && (
                  <p className="text-xs text-[var(--ev-muted)] bg-[var(--ev-surface)] rounded-xl p-3">
                    Code will be sent to{' '}
                    <strong>{gate.maskedEmail ?? gate.maskedMobile ?? 'your registered contact'}</strong>.
                  </p>
                )}

                <button type="submit" disabled={submitting} className="ev-btn-primary w-full">
                  {submitting ? 'Sending code...' : 'Send 6-digit verification code'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <p className="text-xs text-[#12945A] bg-[#12945A]/10 rounded-xl p-3">
                  A 6-digit code was sent to <strong>{sentTarget}</strong>.
                </p>
                <div>
                  <label htmlFor="otp" className="block text-sm font-medium mb-1">
                    6-digit verification code
                  </label>
                  <input
                    id="otp"
                    inputMode="numeric"
                    maxLength={6}
                    className="ev-input font-mono text-center text-lg tracking-widest"
                    placeholder="000000"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    required
                  />
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={submitting} className="ev-btn-primary flex-1">
                    {submitting ? 'Verifying...' : 'Verify & view pass'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChallengeToken(null);
                      setOtpCode('');
                    }}
                    className="ev-btn-secondary text-xs"
                  >
                    Resend
                  </button>
                </div>
              </form>
            )}

            <div className="pt-3 border-t border-[var(--ev-border)] flex items-center justify-between text-xs text-[var(--ev-muted)]">
              <Link href="/pass/find" className="text-[var(--ev-blue)] hover:underline font-medium">
                Find all my tickets
              </Link>
              <Link href="/auth/login" className="hover:underline">
                Have an account? Sign in
              </Link>
            </div>
          </div>
        )}

        {data && (
          <div className="ev-card overflow-hidden">
            {/* Dual-Corner Co-Branded Header: Evlentia Logo (Corner 1) + Organizer Logo (Opposite Corner) */}
            <div className="bg-gradient-to-r from-[#0B2472] to-[#0A6CF0] text-white p-6 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <img
                  src="/EvlentiaLogo.png"
                  alt="Evlentia"
                  className="h-8 w-auto bg-white rounded px-1.5 py-0.5"
                />
                {data.event.organization.logoUrl ? (
                  <img
                    src={data.event.organization.logoUrl}
                    alt={data.event.organization.name}
                    className="h-8 max-w-[130px] object-contain bg-white rounded px-1.5 py-0.5"
                  />
                ) : (
                  <span className="text-xs font-semibold text-white/90 text-right">
                    {data.event.organization.name}
                  </span>
                )}
              </div>
              <div className="space-y-1">
                <p className="text-xs uppercase tracking-wider text-white/80 font-semibold">
                  Evlentia Digital Pass
                </p>
                <h1 className="text-2xl font-bold">{data.event.title}</h1>
                <p className="text-xs text-white/85">
                  {formatRange(data.event.startsAt, data.event.endsAt, data.event.timezone)}
                </p>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {data.pass?.paymentStatus === 'PENDING_CASH' && (
                <div className="rounded-xl border border-[#FF9A00]/60 bg-[#FFF3CD] text-[#664D03] dark:bg-[#FF9A00]/20 dark:text-[#FFE08A] p-4 text-sm space-y-1">
                  <p className="font-bold">
                    Cash payment due:{' '}
                    {formatMoney(data.pass.totalMinor, data.pass.currency)}
                  </p>
                  {data.pass.cashInstructions && (
                    <p className="text-xs opacity-90">{data.pass.cashInstructions}</p>
                  )}
                </div>
              )}

              {/* Render EVERY issued pass separately (different categories always get separate QR passes) */}
              {(() => {
                const allPasses =
                  data.passes && data.passes.length > 0
                    ? data.passes
                    : data.pass
                      ? [data.pass]
                      : [];
                return (
                  <div className="space-y-4">
                    {allPasses.length > 1 && (
                      <div className="rounded-xl bg-[var(--ev-blue)]/10 border border-[var(--ev-blue)]/30 px-3.5 py-2 text-xs font-semibold text-[var(--ev-blue)] text-center">
                        {allPasses.length} Separate Passes Issued for this Booking
                      </div>
                    )}
                    {allPasses.map((p, idx) => (
                      <div
                        key={p.ticketId || p.serial || idx}
                        className="rounded-2xl border border-[var(--ev-border)] bg-[var(--ev-surface)]/50 p-4 flex flex-col items-center space-y-2.5"
                      >
                        <div className="w-full flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[var(--ev-blue)]">
                            {p.categoryName} (Admits {p.admitCount})
                          </span>
                          <span className="font-mono font-bold">{p.serial}</span>
                        </div>
                        {p.qrImageUrl && (
                          <div className="p-2.5 bg-white rounded-2xl border border-[var(--ev-border)] shadow-sm">
                            <img
                              src={p.qrImageUrl}
                              alt={`QR code for pass ${p.serial}`}
                              className="w-48 h-48"
                            />
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2 justify-center items-center">
                          <StatusBadge status={p.ticketStatus} />
                          <StatusBadge status={p.paymentStatus} />
                          {p.qrImageUrl && (
                            <a
                              href={p.qrImageUrl}
                              download={`pass-${p.serial}.png`}
                              className="text-xs font-semibold text-[var(--ev-blue)] hover:underline ml-1"
                            >
                              Download PNG
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              <dl className="grid grid-cols-2 gap-3 text-sm border-t border-[var(--ev-border)] pt-4">
                <div>
                  <dt className="text-xs text-[var(--ev-muted)]">Attendee</dt>
                  <dd className="font-semibold">{data.name}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ev-muted)]">Reference</dt>
                  <dd className="font-mono font-semibold">{data.reference}</dd>
                </div>
                {data.email && (
                  <div>
                    <dt className="text-xs text-[var(--ev-muted)]">Email</dt>
                    <dd className="text-xs font-medium">{data.email}</dd>
                  </div>
                )}
                {data.mobile && (
                  <div>
                    <dt className="text-xs text-[var(--ev-muted)]">Mobile</dt>
                    <dd className="text-xs font-medium">{data.mobile}</dd>
                  </div>
                )}
                {data.pass && (
                  <>
                    <div>
                      <dt className="text-xs text-[var(--ev-muted)]">Ticket</dt>
                      <dd className="font-semibold">
                        {data.pass.categoryName} (Admits {data.pass.admitCount})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[var(--ev-muted)]">Amount</dt>
                      <dd className="font-semibold">
                        {data.pass.totalMinor > 0
                          ? `${formatMoney(data.pass.totalMinor, data.pass.currency)} (${data.pass.paymentMethod})`
                          : 'Free'}
                      </dd>
                    </div>
                  </>
                )}
                <div className="col-span-2">
                  <dt className="text-xs text-[var(--ev-muted)]">Venue</dt>
                  <dd className="font-medium">
                    {[data.event.venueName, data.event.city].filter(Boolean).join(', ') ||
                      (data.event.onlineUrl ? 'Online event' : 'TBA')}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-[var(--ev-muted)]">Sessions</dt>
                  <dd className="text-xs">{data.sessions.map((s) => s.name).join(', ')}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-2 pt-2">
                {data.pass?.qrImageUrl && (
                  <a
                    href={data.pass.qrImageUrl}
                    download={`evlentia-pass-${data.pass.serial}.png`}
                    className="ev-btn-primary flex-1 text-sm"
                  >
                    Download QR PNG
                  </a>
                )}
                <a
                  href={`${API_BASE}/public/invoices/${encodeURIComponent(data.reference)}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="ev-btn-secondary text-sm"
                >
                  PDF Receipt
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="ev-btn-secondary text-sm"
                >
                  Print
                </button>
                <Link href={`/e/${data.event.slug}`} className="ev-btn-secondary text-sm">
                  Event page
                </Link>
              </div>

              {refundNotice && (
                <div className="rounded-xl bg-[#12945A]/10 border border-[#12945A]/30 p-3 text-xs text-[#12945A] font-medium">
                  ✓ {refundNotice}
                </div>
              )}
              {transferNotice && (
                <div className="rounded-xl bg-[#0A6CF0]/10 border border-[#0A6CF0]/30 p-3 text-xs text-[#0A6CF0] font-medium">
                  ✓ {transferNotice}
                </div>
              )}

              {transferToken && (
                <div className="rounded-xl border border-[#0A6CF0]/40 bg-[#0A6CF0]/10 p-4 space-y-2">
                  <p className="text-sm font-bold">Incoming Ticket Transfer</p>
                  <p className="text-xs text-[var(--ev-muted)]">
                    Accepting will issue a brand-new QR code to you and revoke the sender&apos;s previous pass.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const r = await apiFetch<{ passUrl?: string }>(
                            `/public/transfers/${encodeURIComponent(transferToken)}/respond`,
                            { method: 'POST', json: { action: 'ACCEPT' } },
                          );
                          setTransferNotice('Transfer accepted! Your new QR pass has been issued.');
                          if (r.passUrl) window.location.href = r.passUrl;
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Unable to accept transfer');
                        }
                      }}
                      className="ev-btn-primary text-xs"
                    >
                      Accept ticket
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiFetch(
                            `/public/transfers/${encodeURIComponent(transferToken)}/respond`,
                            { method: 'POST', json: { action: 'DECLINE' } },
                          );
                          setTransferNotice('Transfer declined.');
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Unable to decline transfer');
                        }
                      }}
                      className="ev-btn-secondary text-xs"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              )}

              {data.status !== 'CANCELLED' && (
                <div className="pt-2 border-t border-[var(--ev-border)] space-y-3">
                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setShowTransfer((v) => !v)}
                      className="text-xs text-[var(--ev-blue)] hover:underline font-medium"
                    >
                      Transfer ticket to someone else
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRefund((v) => !v)}
                      className="text-xs text-[#C62828] hover:underline font-medium"
                    >
                      Cancel or request a refund
                    </button>
                  </div>

                  {showTransfer && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setError(null);
                        try {
                          await apiFetch(`/public/passes/${encodeURIComponent(data.reference)}/transfer`, {
                            method: 'POST',
                            json: { toName: transferName.trim(), toEmail: transferEmail.trim() },
                          });
                          setTransferNotice(
                            `Transfer invitation sent to ${transferEmail.trim()}. Your QR stays active until they accept.`,
                          );
                          setShowTransfer(false);
                          setTransferName('');
                          setTransferEmail('');
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Transfer failed');
                        }
                      }}
                      className="space-y-2"
                    >
                      <input
                        className="ev-input text-xs"
                        placeholder="Recipient full name"
                        value={transferName}
                        onChange={(e) => setTransferName(e.target.value)}
                        required
                      />
                      <input
                        type="email"
                        className="ev-input text-xs"
                        placeholder="recipient@example.com"
                        value={transferEmail}
                        onChange={(e) => setTransferEmail(e.target.value)}
                        required
                      />
                      <div className="flex gap-2">
                        <button type="submit" className="ev-btn-primary text-xs">
                          Send transfer invite
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowTransfer(false)}
                          className="ev-btn-secondary text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  {showRefund && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setError(null);
                        try {
                          await apiFetch(`/public/passes/${encodeURIComponent(data.reference)}/refund-request`, {
                            method: 'POST',
                            json: { reason: refundReason.trim() },
                          });
                          setRefundNotice('Refund / cancellation request submitted to the organizer.');
                          setShowRefund(false);
                          setRefundReason('');
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Request failed');
                        }
                      }}
                      className="space-y-2"
                    >
                      <input
                        className="ev-input text-xs"
                        placeholder="Reason for refund or cancellation..."
                        value={refundReason}
                        onChange={(e) => setRefundReason(e.target.value)}
                        required
                      />
                      <div className="flex gap-2">
                        <button type="submit" className="ev-btn-primary text-xs">
                          Submit request
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowRefund(false)}
                          className="ev-btn-secondary text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
