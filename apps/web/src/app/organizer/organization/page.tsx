'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'next/navigation';
import { formatMoney } from '@eventora/contracts';
import { OrganizerShell } from '@/components/shell';
import { EmptyState, ErrorBanner, LoadingSkeleton, StatusBadge } from '@/components/states';
import { useAuth } from '@/components/auth-provider';
import { API_BASE, apiFetch } from '@/lib/api';
import { OrganizerCreditsWallet } from '@/components/organizer/credits-wallet';

interface OrgDetail {
  id: string;
  name: string;
  slug: string;
  country: string;
  currency: string;
  logoKey?: string | null;
  verificationStatus: string;
  verificationNote: string | null;
  contactEmail: string | null;
}

interface Member {
  id: string;
  role: string;
  user: { id: string; name: string; email: string };
}

function OrgSettingsContent() {
  const search = useSearchParams();
  const { memberships, refresh } = useAuth();
  const orgId = search?.get('orgId') ?? memberships[0]?.organization.id ?? '';

  const [org, setOrg] = useState<OrgDetail | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'MANAGER' | 'PROMOTER'>('MANAGER');

  const [legalName, setLegalName] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [address, setAddress] = useState('');
  const [contactName, setContactName] = useState('');

  // Organization logo & Ticket License Wallet state
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [showReceiptPreview, setShowReceiptPreview] = useState(false);
  const [licenseData, setLicenseData] = useState<any>(null);
  const [customCount, setCustomCount] = useState('500');
  const [customQuote, setCustomQuote] = useState<any>(null);
  const [purchaseMethod, setPurchaseMethod] = useState<'ONLINE' | 'CASH' | 'BANK_TRANSFER'>('ONLINE');
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [newKeyName, setNewKeyName] = useState('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confPw, setConfPw] = useState('');

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const [o, m, lic, keys, wh] = await Promise.all([
        apiFetch<OrgDetail>(`/orgs/${orgId}`),
        apiFetch<Member[]>(`/orgs/${orgId}/members`),
        apiFetch<any>(`/orgs/${orgId}/license`).catch(() => null),
        apiFetch<{ items: any[] }>(`/orgs/${orgId}/api-keys`).catch(() => ({ items: [] })),
        apiFetch<{ items: any[] }>(`/orgs/${orgId}/webhooks`).catch(() => ({ items: [] })),
      ]);
      setOrg(o);
      setMembers(m);
      setLicenseData(lic);
      setApiKeys(keys.items);
      setWebhooks(wh.items);
      if (o.logoKey) {
        setLogoPreviewUrl(
          o.logoKey.startsWith('data:') ? o.logoKey : `${API_BASE}/media/${o.logoKey}?v=${Date.now()}`,
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load organization');
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    if (!orgId || !org) return;
    const qty = Number(customCount);
    if (!Number.isInteger(qty) || qty < 1) {
      setCustomQuote(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch(`/orgs/${orgId}/license/quote?tickets=${qty}&currency=${org.currency}`)
        .then(setCustomQuote)
        .catch(() => setCustomQuote(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [orgId, org, customCount]);

  useEffect(() => {
    load();
  }, [load]);

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(`/orgs/${orgId}/members`, {
        method: 'POST',
        json: { email: inviteEmail, role: inviteRole },
      });
      setInviteEmail('');
      setNotice('Team member added.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to add member');
    }
  };

  const submitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(`/orgs/${orgId}/verification`, {
        method: 'POST',
        json: {
          legalName,
          registrationNumber: regNumber,
          address,
          contactName,
        },
      });
      setNotice('Verification request submitted for admin review.');
      await refresh();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to submit verification');
    }
  };

  if (!orgId) {
    return (
      <EmptyState
        message="Create an organization from the dashboard first."
        actionLabel="Go to dashboard"
        actionHref="/organizer"
      />
    );
  }

  return (
    <div className="space-y-6">
      {loading && <LoadingSkeleton rows={3} />}
      {error && <ErrorBanner message={error} onRetry={load} />}
      {notice && (
        <div className="rounded-xl bg-[#12945A]/10 border border-[#12945A]/30 p-3 text-sm text-[#12945A] font-medium">
          ✓ {notice}
        </div>
      )}

      {org && <OrganizerCreditsWallet orgId={orgId} />}

      {org && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="ev-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg">Team members</h2>
              <span className="text-xs text-[var(--ev-muted)]">{members.length} member(s)</span>
            </div>
            <div className="divide-y divide-[var(--ev-border)]">
              {members.map((m) => (
                <div key={m.id} className="py-3 flex items-center justify-between gap-2 text-sm">
                  <div>
                    <p className="font-medium">{m.user.name}</p>
                    <p className="text-xs text-[var(--ev-muted)]">{m.user.email}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold">{m.role}</span>
                    {m.role !== 'OWNER' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/orgs/${orgId}/members/${m.id}`, { method: 'DELETE' });
                          await load();
                        }}
                        className="text-xs text-[#C62828] hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={addMember} className="pt-3 border-t border-[var(--ev-border)] space-y-3">
              <h3 className="text-sm font-bold">Add existing Evlentia user</h3>
              <div className="flex flex-wrap gap-2">
                <input
                  type="email"
                  className="ev-input flex-1"
                  placeholder="teammate@company.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  required
                />
                <select
                  className="ev-input !w-auto"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'ADMIN' | 'MANAGER' | 'PROMOTER')}
                >
                  <option value="ADMIN">Admin</option>
                  <option value="MANAGER">Manager</option>
                  <option value="PROMOTER">Promoter</option>
                </select>
                <button type="submit" className="ev-btn-primary">
                  Add
                </button>
              </div>
            </form>
          </div>

          <div className="ev-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg">Organizer verification</h2>
              <StatusBadge status={org.verificationStatus} />
            </div>
            {org.verificationNote && (
              <p className="text-sm text-[var(--ev-muted)]">Reviewer note: {org.verificationNote}</p>
            )}
            {org.verificationStatus === 'VERIFIED' ? (
              <p className="text-sm text-[#12945A] font-medium">
                ✓ Your organization is verified.
              </p>
            ) : (
              <form onSubmit={submitVerification} className="space-y-3">
                <input
                  className="ev-input"
                  placeholder="Legal business or organizer name"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  required
                />
                <input
                  className="ev-input"
                  placeholder="Registration / ID number"
                  value={regNumber}
                  onChange={(e) => setRegNumber(e.target.value)}
                  required
                />
                <input
                  className="ev-input"
                  placeholder="Registered address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  required
                />
                <input
                  className="ev-input"
                  placeholder="Primary contact full name"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  required
                />
                <button type="submit" className="ev-btn-primary w-full">
                  Submit for verification
                </button>
              </form>
            )}
          </div>

          {/* Organization Logo Upload for Dual-Corner Co-Branded Receipts & Passes */}
          <div className="ev-card p-6 space-y-4">
            <div>
              <h2 className="font-bold text-lg">Receipt &amp; Pass Co-Branding Logo</h2>
              <p className="text-xs text-[var(--ev-muted)] mt-0.5">
                Your logo appears in the opposite corner from the Evlentia logo on every attendee
                PDF receipt, tax invoice, and printable digital pass.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowReceiptPreview(true)}
              className="w-full flex items-center justify-between gap-4 p-4 rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)] hover:border-[var(--ev-blue)] hover:ring-1 hover:ring-[var(--ev-blue)]/40 transition text-left cursor-pointer"
              title="Click to preview full sample receipt template"
            >
              <img
                src="/EvlentiaLogo.png"
                alt="Evlentia"
                className="h-9 w-auto bg-white rounded px-1.5 py-0.5 border shrink-0"
              />
              <span className="text-center">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--ev-blue)] underline underline-offset-2">
                  Receipt Header Preview
                </span>
                <span className="block text-[10px] text-[var(--ev-muted)] mt-0.5">
                  Click to view sample receipt
                </span>
              </span>
              {logoPreviewUrl ? (
                <img
                  src={logoPreviewUrl}
                  alt={org.name}
                  className="h-10 max-w-[140px] object-contain bg-white rounded-lg px-2 py-1 border-2 border-white ring-1 ring-white/40 shadow-sm shrink-0"
                />
              ) : (
                <span className="text-xs font-semibold text-[var(--ev-muted)] shrink-0">
                  Your logo here
                </span>
              )}
            </button>

            {showReceiptPreview &&
              typeof document !== 'undefined' &&
              createPortal(
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto"
                  onClick={() => setShowReceiptPreview(false)}
                >
                  <div
                    className="w-full max-w-xl rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 overflow-hidden my-auto"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Modal top bar */}
                    <div className="bg-[#0B2472] text-white px-5 py-3 flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider">
                        Sample Co-Branded Attendee Receipt Preview
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowReceiptPreview(false)}
                        className="text-white/80 hover:text-white text-sm font-bold px-2 py-0.5 rounded"
                      >
                        ✕ Close
                      </button>
                    </div>

                    {/* Dual-Corner Co-Branded Receipt Paper */}
                    <div className="p-6 space-y-5">
                      {/* Dual-Corner Logo Header */}
                      <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
                        <div className="flex items-center gap-2">
                          <img
                            src="/EvlentiaLogo.png"
                            alt="Evlentia"
                            className="h-10 w-auto object-contain rounded border border-slate-200 bg-white p-1"
                          />
                        </div>
                        <div className="text-right">
                          {logoPreviewUrl ? (
                            <img
                              src={logoPreviewUrl}
                              alt={org.name}
                              className="h-11 max-w-[160px] object-contain rounded border border-slate-200 bg-white p-1 ml-auto"
                            />
                          ) : (
                            <div className="inline-block px-3 py-1.5 rounded border border-dashed border-slate-300 text-xs font-bold text-slate-600">
                              {org.name}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Receipt Title & Metadata */}
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-lg font-extrabold text-[#0B2472]">
                            OFFICIAL TICKET RECEIPT
                          </p>
                          <p className="text-xs text-slate-500">
                            Hosted by <strong className="text-slate-800">{org.name}</strong>
                          </p>
                        </div>
                        <div className="text-right text-xs space-y-0.5">
                          <p>
                            <span className="text-slate-500">Receipt #:</span>{' '}
                            <span className="font-mono font-bold">EVL-RCPT-2027-0001</span>
                          </p>
                          <p>
                            <span className="text-slate-500">Date:</span>{' '}
                            {new Date().toLocaleDateString()}
                          </p>
                          <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                            PAID · CONFIRMED
                          </span>
                        </div>
                      </div>

                      {/* Sample Event & Attendee Box */}
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 grid sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-[10px] uppercase font-bold text-slate-400">Event</p>
                          <p className="font-bold text-slate-900 mt-0.5">
                            Sample Annual Summit 2027
                          </p>
                          <p className="text-slate-500">15 Mar 2027 · 09:00 – 17:00 UTC</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase font-bold text-slate-400">Attendee</p>
                          <p className="font-bold text-slate-900 mt-0.5">Alex Rivera</p>
                          <p className="text-slate-500 font-mono">Pass Ref: EVR-SAMPLE01</p>
                        </div>
                      </div>

                      {/* Line Items Table */}
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 text-left">
                            <th className="py-2">Ticket Category</th>
                            <th className="py-2 text-center">Qty</th>
                            <th className="py-2 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="border-b border-slate-100">
                            <td className="py-2.5 font-medium text-slate-800">VIP Pass</td>
                            <td className="py-2.5 text-center">1</td>
                            <td className="py-2.5 text-right font-semibold">
                              {formatMoney(org.currency === 'BHD' || org.currency === 'KWD' || org.currency === 'OMR' ? 25000 : 2500, org.currency)}
                            </td>
                          </tr>
                        </tbody>
                        <tfoot>
                          <tr>
                            <td colSpan={2} className="pt-3 font-bold text-right text-slate-700">
                              Total Paid ({org.currency})
                            </td>
                            <td className="pt-3 text-right font-extrabold text-sm text-[#0B2472]">
                              {formatMoney(org.currency === 'BHD' || org.currency === 'KWD' || org.currency === 'OMR' ? 25000 : 2500, org.currency)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>

                      {/* Sample Footer */}
                      <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3 text-[11px] text-slate-500">
                        <span>Verified by Evlentia Ed25519 QR Security</span>
                        <span className="font-semibold text-slate-700">
                          Evlentia × {org.name}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>,
                document.body,
              )}
            <div className="flex flex-wrap items-center gap-3">
              <label className="ev-btn-primary cursor-pointer inline-flex items-center gap-2 text-xs">
                <span>Choose Logo File</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setError(null);
                    const fd = new FormData();
                    fd.append('file', f);
                    try {
                      const res = await apiFetch<{ logoUrl: string }>(`/orgs/${orgId}/logo`, {
                        method: 'POST',
                        body: fd,
                      });
                      setLogoPreviewUrl(
                        res.logoUrl.startsWith('data:')
                          ? res.logoUrl
                          : `${res.logoUrl}?v=${Date.now()}`,
                      );
                      await refresh();
                      setNotice('Organization logo uploaded for Organizer Portal header and dual-corner receipts & passes.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Logo upload failed');
                    }
                  }}
                />
              </label>
              <span className="text-xs text-[var(--ev-muted)]">PNG, JPG, or WebP (max 2 MB)</span>
            </div>
          </div>

          {/* Ticket License Wallet — Buy Preset Packages OR Custom Number of Tickets */}
          {licenseData && (
            <div className="ev-card p-6 space-y-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-lg">Ticket License Balance</h2>
                  <p className="text-xs text-[var(--ev-muted)]">
                    Buy preset ticket packages or any custom number of tickets priced by
                    Admin-configured volume rates (auto-converted from USD to {org.currency}).
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-extrabold text-[var(--ev-blue)]">
                    {licenseData.wallet.ticketsRemaining.toLocaleString()} left
                  </p>
                  <p className="text-xs text-[var(--ev-muted)]">
                    {licenseData.wallet.ticketsUsed.toLocaleString()} used /{' '}
                    {licenseData.wallet.ticketsAllocated.toLocaleString()} allocated
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold">Payment method:</span>
                {(['ONLINE', 'CASH', 'BANK_TRANSFER'] as const).map((m) => (
                  <label key={m} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="lic-pay"
                      checked={purchaseMethod === m}
                      onChange={() => setPurchaseMethod(m)}
                    />
                    {m.replace(/_/g, ' ')}
                  </label>
                ))}
              </div>

              {/* Custom Number-Based Ticket Purchase */}
              <div className="p-4 rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)]/50 space-y-3">
                <h3 className="font-bold text-sm">Buy Custom Number of Tickets</h3>
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Number of tickets (min {licenseData.policy.minCustomTicketPurchase})
                    </label>
                    <input
                      type="number"
                      min={licenseData.policy.minCustomTicketPurchase}
                      className="ev-input !w-44"
                      value={customCount}
                      onChange={(e) => setCustomCount(e.target.value)}
                    />
                  </div>
                  {customQuote && (
                    <div className="text-xs space-y-0.5 flex-1">
                      <p className="font-bold text-sm text-[var(--ev-blue)]">
                        Total: {formatMoney(customQuote.localAmountMinor, customQuote.currency)}
                        {customQuote.currency !== 'USD' && (
                          <span className="text-xs font-normal text-[var(--ev-muted)] ml-2">
                            ({formatMoney(customQuote.totalUsdMinor, 'USD')} @ 1 USD ={' '}
                            {customQuote.exchangeRateUsed} {customQuote.currency})
                          </span>
                        )}
                      </p>
                      <p className="text-[var(--ev-muted)]">
                        Rate: {formatMoney(customQuote.unitRateUsdMinor, 'USD')} / ticket
                      </p>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={!customQuote}
                    onClick={async () => {
                      if (!customQuote) return;
                      setError(null);
                      try {
                        await apiFetch(`/orgs/${orgId}/license/purchase`, {
                          method: 'POST',
                          json: {
                            ticketCount: Number(customCount),
                            currency: org.currency,
                            paymentMethod: purchaseMethod,
                          },
                        });
                        setNotice(
                          purchaseMethod === 'ONLINE'
                            ? `Added ${customCount} ticket credits to your balance.`
                            : `Submitted ${customCount}-ticket purchase (${purchaseMethod}) for Admin approval.`,
                        );
                        await load();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Purchase failed');
                      }
                    }}
                    className="ev-btn-cta text-sm disabled:opacity-50"
                  >
                    Buy {customCount} tickets
                  </button>
                </div>
                {licenseData.rateTiers?.length > 0 && (
                  <p className="text-[11px] text-[var(--ev-muted)]">
                    Volume rates:{' '}
                    {licenseData.rateTiers
                      .map(
                        (t: any) =>
                          `${t.minTickets}${t.maxTickets ? `–${t.maxTickets}` : '+'}: ${formatMoney(t.pricePerTicketUsdMinor, 'USD')}/ticket`,
                      )
                      .join(' · ')}
                  </p>
                )}
              </div>

              {/* Preset Packages */}
              {licenseData.packages?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="font-bold text-sm">Or Choose a Preset Package</h3>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {licenseData.packages.map((p: any) => (
                      <div
                        key={p.id}
                        className="p-4 rounded-xl border border-[var(--ev-border)] flex flex-col justify-between gap-3"
                      >
                        <div>
                          <p className="font-bold text-sm">{p.name}</p>
                          <p className="text-xs text-[var(--ev-muted)]">
                            {p.ticketCount.toLocaleString()} tickets
                          </p>
                          <p className="text-base font-extrabold text-[var(--ev-blue)] mt-1">
                            {formatMoney(p.localAmountMinor, p.localCurrency)}
                          </p>
                          {p.localCurrency !== 'USD' && (
                            <p className="text-[11px] text-[var(--ev-muted)]">
                              ({formatMoney(p.priceUsdMinor, 'USD')})
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            setError(null);
                            try {
                              await apiFetch(`/orgs/${orgId}/license/purchase`, {
                                method: 'POST',
                                json: {
                                  packageId: p.id,
                                  currency: org.currency,
                                  paymentMethod: purchaseMethod,
                                },
                              });
                              setNotice(
                                purchaseMethod === 'ONLINE'
                                  ? `Purchased ${p.name} (${p.ticketCount} tickets added).`
                                  : `Submitted ${p.name} (${purchaseMethod}) for Admin approval.`,
                              );
                              await load();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Purchase failed');
                            }
                          }}
                          className="ev-btn-primary text-xs w-full"
                        >
                          Buy package
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Developer API Keys & Outbound Webhooks */}
          <div className="ev-card p-6 space-y-5 lg:col-span-2">
            <h2 className="font-bold text-lg">Developer API Keys &amp; Webhooks</h2>
            {revealedKey && (
              <div className="rounded-xl bg-[#0A6CF0]/10 border border-[#0A6CF0]/30 p-3 text-xs space-y-1">
                <p className="font-bold text-[#0A6CF0]">Copy this secret now — it will not be shown again:</p>
                <code className="block font-mono break-all select-all">{revealedKey}</code>
              </div>
            )}
            <div className="grid md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <h3 className="font-bold text-sm">API Keys ({apiKeys.length})</h3>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const r = await apiFetch<{ apiKey: string }>(`/orgs/${orgId}/api-keys`, {
                        method: 'POST',
                        json: { name: newKeyName.trim() },
                      });
                      setRevealedKey(r.apiKey);
                      setNewKeyName('');
                      await load();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Failed to create API key');
                    }
                  }}
                  className="flex gap-2"
                >
                  <input
                    className="ev-input flex-1 text-xs"
                    placeholder="Key label (e.g. CRM Sync)"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    required
                  />
                  <button type="submit" className="ev-btn-primary text-xs">
                    Generate
                  </button>
                </form>
                <div className="divide-y divide-[var(--ev-border)] text-xs">
                  {apiKeys.map((k) => (
                    <div key={k.id} className="py-2 flex items-center justify-between">
                      <div>
                        <p className="font-semibold">{k.name}</p>
                        <p className="font-mono text-[var(--ev-muted)]">
                          {k.keyPrefix}•••• {k.revokedAt ? '(Revoked)' : ''}
                        </p>
                      </div>
                      {!k.revokedAt && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/orgs/${orgId}/api-keys/${k.id}`, { method: 'DELETE' });
                            await load();
                          }}
                          className="text-[#C62828] hover:underline"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="font-bold text-sm">Outbound Webhooks ({webhooks.length})</h3>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const r = await apiFetch<{ secret: string }>(`/orgs/${orgId}/webhooks`, {
                        method: 'POST',
                        json: {
                          url: webhookUrl.trim(),
                          events: ['order.paid', 'ticket.issued', 'checkin.created'],
                        },
                      });
                      setRevealedKey(r.secret);
                      setWebhookUrl('');
                      await load();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Failed to create webhook');
                    }
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="url"
                    className="ev-input flex-1 text-xs"
                    placeholder="https://your-app.com/webhooks/evlentia"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    required
                  />
                  <button type="submit" className="ev-btn-primary text-xs">
                    Add
                  </button>
                </form>
                <div className="divide-y divide-[var(--ev-border)] text-xs">
                  {webhooks.map((w) => (
                    <div key={w.id} className="py-2 flex items-center justify-between gap-2">
                      <p className="font-mono truncate">{w.url}</p>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/orgs/${orgId}/webhooks/${w.id}`, { method: 'DELETE' });
                          await load();
                        }}
                        className="text-[#C62828] hover:underline shrink-0"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Organizer Account Security — Change Password */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              setNotice(null);
              if (newPw !== confPw) {
                setError('New password and confirmation do not match.');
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
                setNotice('Your password has been updated. Other active sessions were signed out.');
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Unable to change password');
              }
            }}
            className="ev-card p-6 space-y-4 lg:col-span-2"
          >
            <div>
              <h2 className="font-bold text-lg">Account Security — Change Password</h2>
              <p className="text-xs text-[var(--ev-muted)]">
                Update your Organizer login password. All other active sessions will be signed out.
              </p>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <input
                type="password"
                className="ev-input text-sm"
                placeholder="Current password"
                value={curPw}
                onChange={(e) => setCurPw(e.target.value)}
                required
              />
              <input
                type="password"
                minLength={10}
                className="ev-input text-sm"
                placeholder="New password (min 10 chars)"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                required
              />
              <input
                type="password"
                minLength={10}
                className="ev-input text-sm"
                placeholder="Confirm new password"
                value={confPw}
                onChange={(e) => setConfPw(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="ev-btn-primary text-sm">
              Change password
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export default function OrganizationPage() {
  return (
    <OrganizerShell title="Organization settings">
      <Suspense fallback={null}>
        <OrgSettingsContent />
      </Suspense>
    </OrganizerShell>
  );
}
