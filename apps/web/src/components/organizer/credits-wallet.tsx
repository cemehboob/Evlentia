'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { formatMoney } from '@eventora/contracts';
import { apiFetch } from '@/lib/api';

interface CreditPack {
  id: string;
  name: string;
  description: string | null;
  credits: number;
  priceMinor: number;
  currency: string;
  taxRateBps: number;
  validityDays: number | null;
}

interface WalletResponse {
  wallet: {
    accountType: 'FREE' | 'PAID';
    dailyFreeRemaining: number;
    dailyFreeGranted: number;
    dailyFreeDate: string | null;
    promotionalBalance: number;
    purchasedBalance: number;
    totalAvailable: number;
    lowBalance: boolean;
    zeroBalance: boolean;
    welcomeBonusClaimedAt: string | null;
    firstPurchaseBonusClaimedAt: string | null;
  };
  policy: {
    unitMode: 'TICKETS' | 'CREDITS';
    consumptionOrder: 'FREE_FIRST' | 'PAID_FIRST';
    dailyFreeEnabled: boolean;
    dailyFreeQuota: number;
    resetTimezone: string;
    welcomeBonusCredits: number;
    welcomeBonusDays: number;
    referralBonusCredits: number;
    referralMinCheckins: number;
    firstPurchaseBonusPct: number;
  };
  nextResetAt: string;
  referralCode: string | null;
  referredByOrgId: string | null;
  communityVerified: boolean;
  activeGrants: {
    id: string;
    bucket: string;
    source: string;
    initialAmount: number;
    remainingAmount: number;
    expiresAt: string | null;
    note: string | null;
  }[];
  recentTransactions: {
    id: string;
    bucket: string;
    type: string;
    amount: number;
    balanceAfter: number;
    reason: string | null;
    createdAt: string;
  }[];
}

export function OrganizerCreditsWallet({
  orgId,
  orgCurrency = 'BHD',
}: {
  orgId: string;
  orgCurrency?: string;
}) {
  const [data, setData] = useState<WalletResponse | null>(null);
  const [packs, setPacks] = useState<CreditPack[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [estCapacity, setEstCapacity] = useState('200');
  const [estimate, setEstimate] = useState<any>(null);
  const [refInput, setRefInput] = useState('');
  const [customCount, setCustomCount] = useState('500');
  const [customQuote, setCustomQuote] = useState<any>(null);
  const [purchaseMethod, setPurchaseMethod] = useState<'ONLINE' | 'CASH' | 'BANK_TRANSFER'>('ONLINE');

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const [w, p] = await Promise.all([
        apiFetch<WalletResponse>(`/orgs/${orgId}/credits`),
        apiFetch<CreditPack[]>('/credit-packs'),
      ]);
      setData(w);
      setPacks(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load ticket credits wallet');
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const qty = Number(customCount);
    if (!orgId || !Number.isFinite(qty) || qty < 25) {
      setCustomQuote(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch(`/orgs/${orgId}/license/quote?tickets=${qty}&currency=${orgCurrency}`)
        .then(setCustomQuote)
        .catch(() => setCustomQuote(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [orgId, orgCurrency, customCount]);

  const buyCustomCredits = async () => {
    const qty = Number(customCount);
    if (!Number.isFinite(qty) || qty < 25) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ invoiceNumber: string; credits: number; bonusCredits: number }>(
        `/orgs/${orgId}/credits/custom-purchase`,
        {
          method: 'POST',
          json: { ticketCount: qty, currency: orgCurrency, paymentMethod: purchaseMethod },
        },
      );
      setNotice(
        `Added ${res.credits.toLocaleString()} purchased credits${
          res.bonusCredits > 0 ? ` (+${res.bonusCredits.toLocaleString()} first-purchase bonus!)` : ''
        }. Invoice: ${res.invoiceNumber}`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Custom purchase failed');
    } finally {
      setBusy(false);
    }
  };

  const runEstimate = async () => {
    try {
      const res = await apiFetch(`/orgs/${orgId}/credits/estimate?capacity=${Number(estCapacity) || 0}`);
      setEstimate(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Estimate failed');
    }
  };

  const claimWelcome = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ granted: number }>(`/orgs/${orgId}/credits/welcome-bonus`, {
        method: 'POST',
      });
      setNotice(`Welcome bonus claimed: +${res.granted} promotional credits added!`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to claim welcome bonus');
    } finally {
      setBusy(false);
    }
  };

  const buyPack = async (pack: CreditPack) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ invoiceNumber: string; credits: number; bonusCredits: number }>(
        `/orgs/${orgId}/credits/purchases`,
        { method: 'POST', json: { packId: pack.id, paymentMethod: 'SANDBOX_CARD' } },
      );
      setNotice(
        `Purchased ${res.credits} credits${res.bonusCredits > 0 ? ` (+${res.bonusCredits} first-purchase bonus!)` : ''}. Invoice: ${res.invoiceNumber}`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Purchase failed');
    } finally {
      setBusy(false);
    }
  };

  const applyReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refInput.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string }>(`/orgs/${orgId}/credits/referral`, {
        method: 'POST',
        json: { referralCode: refInput.trim() },
      });
      setNotice(res.message);
      setRefInput('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to apply referral code');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="ev-card p-6 text-sm text-[var(--ev-muted)]">Loading Ticket Credits Wallet...</div>;
  }

  if (!data) return null;

  const { wallet, policy } = data;
  const resetTimeStr = new Date(data.nextResetAt).toLocaleString();

  return (
    <section className="ev-card p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold">Ticket Credits &amp; Daily Quota Wallet</h2>
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                wallet.accountType === 'PAID'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
              }`}
            >
              {wallet.accountType} ACCOUNT
            </span>
            {data.communityVerified && (
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-purple-500/15 text-purple-700 dark:text-purple-300">
                COMMUNITY BONUS
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--ev-muted)] mt-1">
            Unit mode: <strong>{policy.unitMode}</strong> · Consumption order:{' '}
            <strong>{policy.consumptionOrder === 'FREE_FIRST' ? 'Free First (Daily Free → Promo → Purchased)' : 'Paid First (Purchased → Daily Free → Promo)'}</strong>{' '}
            · Daily reset: <strong>{resetTimeStr}</strong> ({policy.resetTimezone})
          </p>
        </div>
        {!wallet.welcomeBonusClaimedAt && policy.welcomeBonusCredits > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={claimWelcome}
            className="ev-btn-cta text-xs"
          >
            Claim +{policy.welcomeBonusCredits} Welcome Credits
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-200">
          ✓ {notice}
        </div>
      )}
      {wallet.zeroBalance && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs font-semibold text-red-700 dark:text-red-300">
          ⚠ Zero ticket credits remaining — new ticket issuance is paused until your daily free quota resets or you purchase a credit pack. Existing tickets, scanning, and reports continue normally.
        </div>
      )}
      {!wallet.zeroBalance && wallet.lowBalance && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs font-semibold text-amber-800 dark:text-amber-200">
          ⚠ Low credit balance ({wallet.totalAvailable} remaining). Consider purchasing a credit pack before launching your next event.
        </div>
      )}

      {/* 3 Bucket Cards */}
      <div className="grid sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)] p-4">
          <div className="text-[11px] font-semibold uppercase text-[var(--ev-muted)]">Daily Free Today</div>
          <div className="text-2xl font-bold mt-1">
            {wallet.dailyFreeRemaining} <span className="text-xs font-normal text-[var(--ev-muted)]">/ {wallet.dailyFreeGranted}</span>
          </div>
          <div className="text-[11px] text-[var(--ev-muted)] mt-1">Non-accumulating · expires end of day</div>
        </div>
        <div className="rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)] p-4">
          <div className="text-[11px] font-semibold uppercase text-[var(--ev-muted)]">Promotional Credits</div>
          <div className="text-2xl font-bold mt-1 text-purple-600 dark:text-purple-300">
            {wallet.promotionalBalance}
          </div>
          <div className="text-[11px] text-[var(--ev-muted)] mt-1">Welcome, referral &amp; bonus grants</div>
        </div>
        <div className="rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)] p-4">
          <div className="text-[11px] font-semibold uppercase text-[var(--ev-muted)]">Purchased Balance</div>
          <div className="text-2xl font-bold mt-1 text-emerald-600 dark:text-emerald-300">
            {wallet.purchasedBalance}
          </div>
          <div className="text-[11px] text-[var(--ev-muted)] mt-1">Accumulates · no expiry by default</div>
        </div>
        <div className="rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)] p-4">
          <div className="text-[11px] font-semibold uppercase text-[var(--ev-muted)]">Total Available</div>
          <div className="text-2xl font-bold mt-1 text-[var(--ev-blue)]">
            {wallet.totalAvailable}
          </div>
          <div className="text-[11px] text-[var(--ev-muted)] mt-1">Ready for ticket issuance</div>
        </div>
      </div>

      {/* Buy Credit Packs (O-24) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-sm">Buy Ticket Credit Packs</h3>
          {!wallet.firstPurchaseBonusClaimedAt && policy.firstPurchaseBonusPct > 0 && (
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-200 text-xs font-bold">
              🎁 First purchase gets +{policy.firstPurchaseBonusPct}% bonus credits!
            </span>
          )}
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          {packs.map((pack) => (
            <div key={pack.id} className="rounded-xl border border-[var(--ev-border)] p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="font-bold text-sm">{pack.name}</div>
                <div className="text-2xl font-extrabold mt-1">
                  {pack.credits.toLocaleString()} <span className="text-xs font-normal text-[var(--ev-muted)]">credits</span>
                </div>
                <div className="text-sm font-semibold text-[var(--ev-blue)] mt-1">
                  {formatMoney(pack.priceMinor, pack.currency)}
                  {pack.taxRateBps > 0 ? ` + ${(pack.taxRateBps / 100).toFixed(1)}% tax` : ''}
                </div>
                {pack.description && (
                  <p className="text-xs text-[var(--ev-muted)] mt-1">{pack.description}</p>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => buyPack(pack)}
                className="ev-btn-primary text-xs w-full"
              >
                {busy ? 'Processing...' : `Buy ${pack.credits.toLocaleString()} credits`}
              </button>
            </div>
          ))}
        </div>

        {/* Custom Number-Based Volume Purchase (Unified into Purchased Credits) */}
        <div className="rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-xs uppercase tracking-wider text-[var(--ev-muted)]">
              Or Buy a Custom Number of Ticket Credits (Volume Rates)
            </h4>
            <div className="flex items-center gap-3 text-xs">
              {(['ONLINE', 'CASH', 'BANK_TRANSFER'] as const).map((m) => (
                <label key={m} className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="unifiedPayMethod"
                    checked={purchaseMethod === m}
                    onChange={() => setPurchaseMethod(m)}
                  />
                  <span>{m.replace('_', ' ')}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-40">
              <label className="block text-[11px] text-[var(--ev-muted)] mb-1">
                Ticket count (min 25)
              </label>
              <input
                type="number"
                min={25}
                max={1000000}
                className="ev-input text-sm"
                value={customCount}
                onChange={(e) => setCustomCount(e.target.value)}
              />
            </div>
            <div className="flex-1 min-w-[180px] text-xs">
              {customQuote && typeof customQuote.localAmountMinor === 'number' ? (
                <>
                  <p className="font-bold text-sm text-[var(--ev-blue)]">
                    Total:{' '}
                    {formatMoney(
                      customQuote.localAmountMinor,
                      customQuote.currency || orgCurrency || 'USD',
                    )}
                  </p>
                  <p className="text-[var(--ev-muted)]">
                    Rate: {formatMoney(customQuote.unitRateUsdMinor ?? 0, 'USD')} / ticket
                  </p>
                </>
              ) : (
                <p className="text-[var(--ev-muted)]">Enter 25 or more tickets for a live quote.</p>
              )}
            </div>
            <button
              type="button"
              disabled={busy || Number(customCount) < 25}
              onClick={buyCustomCredits}
              className="ev-btn-cta text-xs disabled:opacity-50"
            >
              {busy ? 'Processing...' : `Buy ${Number(customCount || 0).toLocaleString()} credits`}
            </button>
          </div>
        </div>
      </div>

      {/* Pre-Publish Credit Estimator (O-25) & Referral (11B) */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[var(--ev-border)] p-4 space-y-3">
          <h3 className="font-bold text-sm">Pre-Publish Event Credit Estimator</h3>
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              className="ev-input text-sm"
              placeholder="Event capacity"
              value={estCapacity}
              onChange={(e) => setEstCapacity(e.target.value)}
            />
            <button type="button" onClick={runEstimate} className="ev-btn-secondary text-xs shrink-0">
              Estimate
            </button>
          </div>
          {estimate && (
            <div className="text-xs space-y-1">
              <p>
                Needed: <strong>{estimate.creditsNeeded}</strong> · Available: <strong>{estimate.totalAvailable}</strong>
              </p>
              {estimate.sufficient ? (
                <p className="text-emerald-600 dark:text-emerald-300 font-semibold">
                  ✓ Your current balance covers this event capacity.
                </p>
              ) : (
                <p className="text-amber-700 dark:text-amber-300 font-semibold">
                  Shortfall: {estimate.shortfall} credits
                  {estimate.recommendedPack ? ` — recommended: ${estimate.recommendedPack.name}` : ''}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[var(--ev-border)] p-4 space-y-3">
          <h3 className="font-bold text-sm">
            Referral Programme (+{policy.referralBonusCredits} credits each)
          </h3>
          <p className="text-xs text-[var(--ev-muted)]">
            Share your code: <code className="font-mono font-bold px-2 py-0.5 rounded bg-[var(--ev-surface)]">{data.referralCode ?? '—'}</code>
          </p>
          {!data.referredByOrgId ? (
            <form onSubmit={applyReferral} className="flex gap-2">
              <input
                className="ev-input text-sm"
                placeholder="Enter a referral code (EVL-...)"
                value={refInput}
                onChange={(e) => setRefInput(e.target.value)}
              />
              <button type="submit" disabled={busy} className="ev-btn-secondary text-xs shrink-0">
                Apply
              </button>
            </form>
          ) : (
            <p className="text-xs text-emerald-600 dark:text-emerald-300">
              ✓ Referral linked — bonus unlocks after your first event reaches {policy.referralMinCheckins} check-ins.
            </p>
          )}
        </div>
      </div>

      {/* Recent Immutable Credit Transactions */}
      {data.recentTransactions.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-bold text-sm">Recent Credit Activity</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--ev-border)] text-left text-[var(--ev-muted)]">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Bucket</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2">Reason</th>
                </tr>
              </thead>
              <tbody>
                {data.recentTransactions.slice(0, 15).map((tx) => (
                  <tr key={tx.id} className="border-b border-[var(--ev-border)]/50">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 pr-3">{tx.bucket}</td>
                    <td className="py-2 pr-3 font-mono">{tx.type}</td>
                    <td
                      className={`py-2 pr-3 text-right font-bold ${
                        tx.amount >= 0 ? 'text-emerald-600 dark:text-emerald-300' : 'text-red-600 dark:text-red-300'
                      }`}
                    >
                      {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                    </td>
                    <td className="py-2 text-[var(--ev-muted)]">{tx.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
