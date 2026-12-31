'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { formatMoney } from '@eventora/contracts';
import { adminFetch } from '@/lib/admin-api';

export function AdminCreditsPanel() {
  const [policy, setPolicy] = useState<any>(null);
  const [packs, setPacks] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New pack form
  const [packName, setPackName] = useState('');
  const [packCredits, setPackCredits] = useState('500');
  const [packPriceMinor, setPackPriceMinor] = useState('20000');
  const [packCurrency, setPackCurrency] = useState('BHD');
  const [packTaxBps, setPackTaxBps] = useState('0');

  // Manual adjust form
  const [adjOrgId, setAdjOrgId] = useState('');
  const [adjBucket, setAdjBucket] = useState<'PROMOTIONAL' | 'PURCHASED'>('PROMOTIONAL');
  const [adjAmount, setAdjAmount] = useState('100');
  const [adjReason, setAdjReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pol, pk, rep] = await Promise.all([
        adminFetch<{ global: any }>('/admin/credit-policies'),
        adminFetch<any[]>('/admin/credit-packs'),
        adminFetch<any>('/admin/credits/report'),
      ]);
      setPolicy(pol.global);
      setPacks(pk);
      setReport(rep);
      if (!adjOrgId && rep?.organizations?.[0]?.id) {
        setAdjOrgId(rep.organizations[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load Ticket Credits data');
    } finally {
      setLoading(false);
    }
  }, [adjOrgId]);

  useEffect(() => {
    load();
  }, [load]);

  const savePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await adminFetch('/admin/credit-policies', {
        method: 'PUT',
        json: {
          unitMode: policy.unitMode,
          dailyFreeEnabled: Boolean(policy.dailyFreeEnabled),
          dailyFreeQuota: Number(policy.dailyFreeQuota),
          consumptionOrder: policy.consumptionOrder,
          resetTimezone: policy.resetTimezone,
          lowBalanceThreshold: Number(policy.lowBalanceThreshold),
          refundReturnEnabled: Boolean(policy.refundReturnEnabled),
          welcomeBonusCredits: Number(policy.welcomeBonusCredits),
          welcomeBonusDays: Number(policy.welcomeBonusDays),
          referralBonusCredits: Number(policy.referralBonusCredits),
          referralMinCheckins: Number(policy.referralMinCheckins),
          firstPurchaseBonusPct: Number(policy.firstPurchaseBonusPct),
          communityDailyBonus: Number(policy.communityDailyBonus),
        },
      });
      setNotice('Global ticket credit policy saved.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save policy');
    } finally {
      setBusy(false);
    }
  };

  const createPack = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await adminFetch('/admin/credit-packs', {
        method: 'POST',
        json: {
          name: packName.trim(),
          credits: Number(packCredits),
          priceMinor: Number(packPriceMinor),
          currency: packCurrency,
          taxRateBps: Number(packTaxBps),
          active: true,
        },
      });
      setPackName('');
      setNotice('Credit pack created.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to create credit pack');
    } finally {
      setBusy(false);
    }
  };

  const submitAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjOrgId || !adjReason.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await adminFetch(`/admin/orgs/${adjOrgId}/credits/adjustments`, {
        method: 'POST',
        json: {
          bucket: adjBucket,
          amount: Number(adjAmount),
          reason: adjReason.trim(),
        },
      });
      setAdjReason('');
      setNotice('Manual credit adjustment recorded in immutable ledger.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Adjustment failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="ev-card p-6 text-sm text-[var(--ev-muted)]">Loading Ticket Credits &amp; Quotas...</div>;
  }

  return (
    <div className="space-y-6">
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

      {/* A-23 Report KPIs */}
      {report?.kpis && (
        <div className="grid sm:grid-cols-4 gap-3">
          <div className="ev-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[var(--ev-muted)]">Free / Paid Orgs</div>
            <div className="text-2xl font-bold mt-1">
              {report.kpis.freeOrganizations} / {report.kpis.paidOrganizations}
            </div>
            <div className="text-xs text-[var(--ev-muted)] mt-1">
              Conversion: <strong>{report.kpis.freeToPaidConversionPct}%</strong>
            </div>
          </div>
          <div className="ev-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[var(--ev-muted)]">Daily Free Used / Expired</div>
            <div className="text-2xl font-bold mt-1">
              {report.kpis.freeUsed} / {report.kpis.freeExpired}
            </div>
            <div className="text-xs text-[var(--ev-muted)] mt-1">Non-accumulating daily quota</div>
          </div>
          <div className="ev-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[var(--ev-muted)]">Purchased / Consumed</div>
            <div className="text-2xl font-bold mt-1">
              {report.kpis.purchasedCredits} / {report.kpis.purchasedConsumed}
            </div>
            <div className="text-xs text-[var(--ev-muted)] mt-1">
              Outstanding total: <strong>{report.kpis.outstandingBalance}</strong>
            </div>
          </div>
          <div className="ev-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[var(--ev-muted)]">Pack Revenue</div>
            <div className="text-lg font-bold mt-1">
              {Object.keys(report.kpis.revenueByCurrency).length === 0
                ? '0'
                : Object.entries(report.kpis.revenueByCurrency)
                    .map(([c, amt]) => formatMoney(Number(amt), c))
                    .join(' · ')}
            </div>
            <div className="text-xs text-[var(--ev-muted)] mt-1">Completed credit pack sales</div>
          </div>
        </div>
      )}

      {/* Global Policy Form (A-17, A-18, A-19, A-22, 11B) */}
      {policy && (
        <form onSubmit={savePolicy} className="ev-card p-5 space-y-4">
          <h2 className="font-bold text-base">Global Ticket Credit Policy &amp; Growth Offers</h2>
          {policy.consumptionOrder === 'PAID_FIRST' && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs font-semibold text-amber-800 dark:text-amber-200">
              ⚠ Warning: PAID_FIRST spends organizers&apos; purchased credits before daily free credits, which means daily free credits may expire unused. Notify organizers before enabling this rule.
            </div>
          )}
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Unit Mode (A-17)</label>
              <select
                className="ev-input text-sm"
                value={policy.unitMode}
                onChange={(e) => setPolicy({ ...policy, unitMode: e.target.value })}
              >
                <option value="TICKETS">TICKETS (1 credit = 1 ticket)</option>
                <option value="CREDITS">CREDITS (weighted per tier)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Consumption Order (A-19)</label>
              <select
                className="ev-input text-sm"
                value={policy.consumptionOrder}
                onChange={(e) => setPolicy({ ...policy, consumptionOrder: e.target.value })}
              >
                <option value="FREE_FIRST">FREE_FIRST (Daily Free → Promo → Purchased)</option>
                <option value="PAID_FIRST">PAID_FIRST (Purchased → Daily Free → Promo)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Reset Timezone (A-22)</label>
              <input
                className="ev-input text-sm"
                value={policy.resetTimezone}
                onChange={(e) => setPolicy({ ...policy, resetTimezone: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Daily Free Quota (A-18)</label>
              <input
                type="number"
                min={0}
                className="ev-input text-sm"
                value={policy.dailyFreeQuota}
                onChange={(e) => setPolicy({ ...policy, dailyFreeQuota: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Welcome Bonus Credits (11B)</label>
              <input
                type="number"
                min={0}
                className="ev-input text-sm"
                value={policy.welcomeBonusCredits}
                onChange={(e) => setPolicy({ ...policy, welcomeBonusCredits: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Welcome Bonus Validity (Days)</label>
              <input
                type="number"
                min={1}
                className="ev-input text-sm"
                value={policy.welcomeBonusDays}
                onChange={(e) => setPolicy({ ...policy, welcomeBonusDays: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Referral Bonus Credits</label>
              <input
                type="number"
                min={0}
                className="ev-input text-sm"
                value={policy.referralBonusCredits}
                onChange={(e) => setPolicy({ ...policy, referralBonusCredits: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">First-Purchase Bonus (%)</label>
              <input
                type="number"
                min={0}
                max={200}
                className="ev-input text-sm"
                value={policy.firstPurchaseBonusPct}
                onChange={(e) => setPolicy({ ...policy, firstPurchaseBonusPct: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Low-Balance Alert Threshold</label>
              <input
                type="number"
                min={0}
                className="ev-input text-sm"
                value={policy.lowBalanceThreshold}
                onChange={(e) => setPolicy({ ...policy, lowBalanceThreshold: Number(e.target.value) })}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-6 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(policy.dailyFreeEnabled)}
                onChange={(e) => setPolicy({ ...policy, dailyFreeEnabled: e.target.checked })}
              />
              Enable Daily Free Quota
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(policy.refundReturnEnabled)}
                onChange={(e) => setPolicy({ ...policy, refundReturnEnabled: e.target.checked })}
              />
              Return credits on pre-check-in cancellation
            </label>
          </div>
          <button type="submit" disabled={busy} className="ev-btn-primary text-xs">
            {busy ? 'Saving...' : 'Save Global Policy'}
          </button>
        </form>
      )}

      {/* Credit Packs CRUD (A-20) */}
      <div className="ev-card p-5 space-y-4">
        <h2 className="font-bold text-base">Credit Packs (A-20)</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          {packs.map((p) => (
            <div key={p.id} className="rounded-xl border border-[var(--ev-border)] p-3 flex flex-col justify-between gap-2">
              <div>
                <div className="font-bold text-sm">{p.name}</div>
                <div className="text-xs text-[var(--ev-muted)]">
                  {p.credits.toLocaleString()} credits · {formatMoney(p.priceMinor, p.currency)} · {p.active ? 'Active' : 'Inactive'}
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await adminFetch(`/admin/credit-packs/${p.id}`, {
                      method: 'PATCH',
                      json: { active: !p.active },
                    });
                    await load();
                  } finally {
                    setBusy(false);
                  }
                }}
                className="ev-btn-secondary text-xs"
              >
                {p.active ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          ))}
        </div>

        <form onSubmit={createPack} className="grid sm:grid-cols-6 gap-2 pt-3 border-t border-[var(--ev-border)]">
          <input
            className="ev-input text-xs sm:col-span-2"
            placeholder="Pack name (e.g. Pro 1,000)"
            value={packName}
            onChange={(e) => setPackName(e.target.value)}
            required
          />
          <input
            type="number"
            min={1}
            className="ev-input text-xs"
            placeholder="Credits"
            value={packCredits}
            onChange={(e) => setPackCredits(e.target.value)}
            required
          />
          <input
            type="number"
            min={0}
            className="ev-input text-xs"
            placeholder="Price (minor units)"
            value={packPriceMinor}
            onChange={(e) => setPackPriceMinor(e.target.value)}
            required
          />
          <input
            className="ev-input text-xs"
            placeholder="Currency (BHD)"
            value={packCurrency}
            onChange={(e) => setPackCurrency(e.target.value.toUpperCase())}
            required
          />
          <button type="submit" disabled={busy} className="ev-btn-primary text-xs">
            + Add Pack
          </button>
        </form>
      </div>

      {/* Manual Grant / Deduction (A-21) & Org Wallets */}
      <div className="ev-card p-5 space-y-4">
        <h2 className="font-bold text-base">Manual Grant / Deduction (A-21) &amp; Organization Wallets</h2>
        <form onSubmit={submitAdjust} className="grid sm:grid-cols-5 gap-2">
          <select
            className="ev-input text-xs"
            value={adjOrgId}
            onChange={(e) => setAdjOrgId(e.target.value)}
            required
          >
            <option value="">Select organization...</option>
            {(report?.organizations ?? []).map((o: any) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.accountType})
              </option>
            ))}
          </select>
          <select
            className="ev-input text-xs"
            value={adjBucket}
            onChange={(e) => setAdjBucket(e.target.value as 'PROMOTIONAL' | 'PURCHASED')}
          >
            <option value="PROMOTIONAL">PROMOTIONAL</option>
            <option value="PURCHASED">PURCHASED</option>
          </select>
          <input
            type="number"
            className="ev-input text-xs"
            placeholder="+100 or -50"
            value={adjAmount}
            onChange={(e) => setAdjAmount(e.target.value)}
            required
          />
          <input
            className="ev-input text-xs"
            placeholder="Mandatory audit reason..."
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            required
          />
          <button type="submit" disabled={busy} className="ev-btn-primary text-xs">
            Apply Adjustment
          </button>
        </form>

        {(report?.organizations?.length ?? 0) > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--ev-border)] text-left text-[var(--ev-muted)]">
                  <th className="py-2 pr-3">Organization</th>
                  <th className="py-2 pr-3">Account</th>
                  <th className="py-2 pr-3 text-right">Daily Free</th>
                  <th className="py-2 pr-3 text-right">Promo</th>
                  <th className="py-2 pr-3 text-right">Purchased</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {report.organizations.map((o: any) => (
                  <tr key={o.id} className="border-b border-[var(--ev-border)]/50">
                    <td className="py-2 pr-3 font-medium">{o.name}</td>
                    <td className="py-2 pr-3">{o.accountType}</td>
                    <td className="py-2 pr-3 text-right">{o.dailyFreeRemaining}</td>
                    <td className="py-2 pr-3 text-right">{o.promotionalBalance}</td>
                    <td className="py-2 pr-3 text-right">{o.purchasedBalance}</td>
                    <td className="py-2 text-right font-bold">{o.totalAvailable}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
