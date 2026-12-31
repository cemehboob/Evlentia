'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import * as echarts from 'echarts';
import { currencyDecimals, formatMoney, type ReportKey } from '@eventora/contracts';
import { OrganizerShell } from '@/components/shell';
import { EmptyState, ErrorBanner, LoadingSkeleton, StatusBadge } from '@/components/states';
import { EChartCard, KpiCard } from '@/components/charts/echart-card';
import { useAuth } from '@/components/auth-provider';
import { API_BASE, apiFetch } from '@/lib/api';

type Tab = 'overview' | 'sales' | 'payments' | 'attendance' | 'delivery' | 'promoters' | 'exports';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`);

function toMajor(minor: number, currency: string) {
  return Number((minor / 10 ** currencyDecimals(currency)).toFixed(currencyDecimals(currency)));
}

function AnalyticsHubContent() {
  const router = useRouter();
  const search = useSearchParams();
  const { user, memberships, loading: authLoading } = useAuth();

  const [orgId, setOrgId] = useState(search?.get('orgId') ?? '');
  const [tab, setTab] = useState<Tab>((search?.get('tab') as Tab) || 'overview');
  const [preset, setPreset] = useState(search?.get('preset') ?? '30d');
  const [eventId, setEventId] = useState(search?.get('eventId') ?? '');
  const [categoryId, setCategoryId] = useState(search?.get('categoryId') ?? '');
  const [currency, setCurrency] = useState(search?.get('currency') ?? '');

  const [overview, setOverview] = useState<any>(null);
  const [sales, setSales] = useState<any>(null);
  const [payments, setPayments] = useState<any>(null);
  const [attendance, setAttendance] = useState<any>(null);
  const [delivery, setDelivery] = useState<any>(null);
  const [promoters, setPromoters] = useState<any>(null);
  const [exportsList, setExportsList] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [views, setViews] = useState<any[]>([]);
  const [liveConnected, setLiveConnected] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Export form state
  const [expReport, setExpReport] = useState<ReportKey>('sales');
  const [expFormat, setExpFormat] = useState<'PDF' | 'XLSX' | 'CSV'>('PDF');
  const [expPageSize, setExpPageSize] = useState<'A4' | 'LETTER'>('A4');
  const [expOrientation, setExpOrientation] = useState<'PORTRAIT' | 'LANDSCAPE'>('PORTRAIT');
  const [expMaskPii, setExpMaskPii] = useState(true);
  const [exporting, setExporting] = useState(false);

  // Schedule form state
  const [schedName, setSchedName] = useState('');
  const [schedFreq, setSchedFreq] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY'>('WEEKLY');
  const [schedFormat, setSchedFormat] = useState<'PDF' | 'XLSX' | 'CSV'>('PDF');
  const [schedEmail, setSchedEmail] = useState('');

  // Saved view name
  const [viewName, setViewName] = useState('');

  useEffect(() => {
    if (memberships.length > 0 && !orgId) {
      setOrgId(memberships[0].organization.id);
    }
  }, [memberships, orgId]);

  // Keep filters synced in URL (§4)
  useEffect(() => {
    if (!orgId) return;
    const sp = new URLSearchParams();
    sp.set('orgId', orgId);
    sp.set('tab', tab);
    sp.set('preset', preset);
    if (eventId) sp.set('eventId', eventId);
    if (categoryId) sp.set('categoryId', categoryId);
    if (currency) sp.set('currency', currency);
    router.replace(`/organizer/analytics?${sp.toString()}`, { scroll: false });
  }, [orgId, tab, preset, eventId, categoryId, currency, router]);

  const queryStr = useMemo(() => {
    const sp = new URLSearchParams({ preset });
    if (eventId) sp.set('eventId', eventId);
    if (categoryId) sp.set('categoryId', categoryId);
    if (currency) sp.set('currency', currency);
    return sp.toString();
  }, [preset, eventId, categoryId, currency]);

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const [ov, sl, pm, at, dl, pr, ex, sc, vw] = await Promise.all([
        apiFetch(`/orgs/${orgId}/analytics/overview?${queryStr}`),
        apiFetch(`/orgs/${orgId}/analytics/sales?${queryStr}`),
        apiFetch(`/orgs/${orgId}/analytics/payments?${queryStr}`),
        apiFetch(`/orgs/${orgId}/analytics/attendance?${queryStr}`),
        apiFetch(`/orgs/${orgId}/analytics/delivery?${queryStr}`),
        apiFetch(`/orgs/${orgId}/analytics/promoters?${queryStr}`),
        apiFetch<any[]>(`/orgs/${orgId}/analytics/exports`),
        apiFetch<any[]>(`/orgs/${orgId}/analytics/schedules`),
        apiFetch<any[]>(`/orgs/${orgId}/analytics/views`),
      ]);
      setOverview(ov);
      setSales(sl);
      setPayments(pm);
      setAttendance(at);
      setDelivery(dl);
      setPromoters(pr);
      setExportsList(ex);
      setSchedules(sc);
      setViews(vw);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load analytics');
    } finally {
      setLoading(false);
    }
  }, [orgId, queryStr]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live SSE attendance stream when Attendance tab is active (§8)
  useEffect(() => {
    if (!orgId || tab !== 'attendance') {
      setLiveConnected(false);
      return;
    }
    const qs = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
    const es = new EventSource(`${API_BASE}/orgs/${orgId}/analytics/attendance/stream${qs}`, {
      withCredentials: true,
    });
    es.onopen = () => setLiveConnected(true);
    es.onmessage = (ev) => {
      try {
        setAttendance(JSON.parse(ev.data));
      } catch {}
    };
    es.onerror = () => setLiveConnected(false);
    return () => {
      es.close();
      setLiveConnected(false);
    };
  }, [orgId, tab, eventId]);

  const activeCurrency = sales?.currency ?? overview?.primaryCurrency ?? 'USD';

  // ───────────── ECharts Options ─────────────

  const comboOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!sales?.timeSeries?.length) return null;
    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0 },
      grid: { left: 50, right: 56, top: 38, bottom: 56 },
      dataZoom: [
        { type: 'inside', start: 0, end: 100 },
        { type: 'slider', height: 20, bottom: 6 },
      ],
      xAxis: { type: 'category', data: sales.timeSeries.map((d: any) => d.date) },
      yAxis: [
        { type: 'value', name: 'Tickets' },
        { type: 'value', name: activeCurrency },
      ],
      series: [
        {
          name: 'Tickets Sold',
          type: 'bar',
          barMaxWidth: 28,
          itemStyle: { borderRadius: [6, 6, 0, 0] },
          data: sales.timeSeries.map((d: any) => d.tickets),
        },
        {
          name: `Revenue (${activeCurrency})`,
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(109,31,209,0.32)' },
              { offset: 1, color: 'rgba(109,31,209,0.02)' },
            ]),
          },
          data: sales.timeSeries.map((d: any) => toMajor(d.revenueMinor, activeCurrency)),
        },
      ],
    };
  }, [sales, activeCurrency]);

  const waterfallOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!sales?.waterfall?.length) return null;
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: 56, right: 20, top: 20, bottom: 40 },
      xAxis: { type: 'category', data: sales.waterfall.map((w: any) => w.name) },
      yAxis: { type: 'value', name: activeCurrency },
      series: [
        {
          name: activeCurrency,
          type: 'bar',
          barMaxWidth: 42,
          label: { show: true, position: 'top', fontSize: 10 },
          data: sales.waterfall.map((w: any) => ({
            value: toMajor(w.value, activeCurrency),
            itemStyle: {
              borderRadius: [6, 6, 0, 0],
              color:
                w.name === 'Net Revenue'
                  ? '#12945A'
                  : w.value < 0
                    ? '#C62828'
                    : '#0A6CF0',
            },
          })),
        },
      ],
    };
  }, [sales, activeCurrency]);

  const methodDonutOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!sales?.byPaymentMethod?.length) return null;
    return {
      tooltip: { trigger: 'item' },
      legend: { bottom: 0 },
      series: [
        {
          name: 'Payment Method',
          type: 'pie',
          radius: ['46%', '72%'],
          avoidLabelOverlap: true,
          itemStyle: { borderRadius: 6, borderColor: '#fff', borderWidth: 2 },
          data: sales.byPaymentMethod.map((m: any) => ({ name: m.name, value: m.count })),
        },
      ],
    };
  }, [sales]);

  const funnelOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!sales?.funnel?.length) return null;
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c}' },
      series: [
        {
          name: 'Conversion Funnel',
          type: 'funnel',
          left: '8%',
          top: 16,
          bottom: 16,
          width: '84%',
          sort: 'descending',
          gap: 4,
          label: { show: true, position: 'inside', formatter: '{b}: {c}' },
          data: sales.funnel.map((f: any) => ({ name: f.stage, value: f.value })),
        },
      ],
    };
  }, [sales]);

  const treemapOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!sales?.byEvent?.length) return null;
    return {
      tooltip: { trigger: 'item' },
      series: [
        {
          type: 'treemap',
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          data: sales.byEvent.map((e: any) => ({
            name: e.title,
            value: Math.max(1, toMajor(e.revenueMinor, activeCurrency) || e.tickets),
            eventId: e.eventId,
          })),
        },
      ],
    };
  }, [sales, activeCurrency]);

  const heatmapOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!sales?.heatmap?.length) return null;
    const maxVal = Math.max(1, ...sales.heatmap.map((h: any) => h[2]));
    return {
      tooltip: { position: 'top' },
      grid: { height: '66%', top: '8%', left: 48, right: 16 },
      xAxis: { type: 'category', data: HOURS, splitArea: { show: true } },
      yAxis: { type: 'category', data: DAYS, splitArea: { show: true } },
      visualMap: {
        min: 0,
        max: maxVal,
        calculable: true,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        inRange: { color: ['#E8F0FE', '#0A6CF0', '#0B2472'] },
      },
      series: [{ name: 'Tickets', type: 'heatmap', data: sales.heatmap }],
    };
  }, [sales]);

  const capacityGaugeOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!overview) return null;
    return {
      series: [
        {
          type: 'gauge',
          startAngle: 200,
          endAngle: -20,
          progress: { show: true, width: 14, roundCap: true },
          axisLine: { lineStyle: { width: 14 } },
          pointer: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          detail: { valueAnimation: true, fontSize: 24, formatter: '{value}%', offsetCenter: [0, '10%'] },
          data: [{ value: overview.kpis.capacityUsedPct, name: 'Capacity Sold' }],
        },
      ],
    };
  }, [overview]);

  const arrivalsOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!attendance?.arrivals15m?.length) return null;
    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0 },
      grid: { left: 44, right: 44, top: 36, bottom: 32 },
      xAxis: { type: 'category', data: attendance.arrivals15m.map((a: any) => a.time) },
      yAxis: [
        { type: 'value', name: '15m' },
        { type: 'value', name: 'Total' },
      ],
      series: [
        {
          name: 'Arrivals (15m)',
          type: 'bar',
          data: attendance.arrivals15m.map((a: any) => a.arrivals),
        },
        {
          name: 'Cumulative',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          data: attendance.arrivals15m.map((a: any) => a.cumulative),
        },
      ],
    };
  }, [attendance]);

  const deliveryOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!delivery?.byChannel?.length) return null;
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { top: 0 },
      grid: { left: 44, right: 16, top: 36, bottom: 32 },
      xAxis: { type: 'category', data: delivery.byChannel.map((c: any) => c.channel) },
      yAxis: { type: 'value' },
      series: [
        { name: 'Delivered', type: 'bar', stack: 'msg', itemStyle: { color: '#12945A' }, data: delivery.byChannel.map((c: any) => c.delivered) },
        { name: 'Read', type: 'bar', stack: 'msg', itemStyle: { color: '#0A6CF0' }, data: delivery.byChannel.map((c: any) => c.read) },
        { name: 'Failed', type: 'bar', stack: 'msg', itemStyle: { color: '#C62828' }, data: delivery.byChannel.map((c: any) => c.failed) },
      ],
    };
  }, [delivery]);

  const handleGenerateExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const rec = await apiFetch<{ id: string; filename: string }>(`/orgs/${orgId}/analytics/exports`, {
        method: 'POST',
        json: {
          reportKey: expReport,
          format: expFormat,
          pageSize: expPageSize,
          orientation: expOrientation,
          filters: { preset, eventId: eventId || undefined, currency: currency || undefined },
          maskPii: expMaskPii,
        },
      });
      setNotice(`Export ready: ${rec.filename}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setError(null);
    try {
      await apiFetch(`/orgs/${orgId}/analytics/schedules`, {
        method: 'POST',
        json: {
          reportKey: expReport,
          name: schedName,
          frequency: schedFreq,
          format: schedFormat,
          filters: { preset, eventId: eventId || undefined },
          recipients: [schedEmail],
          active: true,
        },
      });
      setSchedName('');
      setSchedEmail('');
      setNotice('Scheduled report saved.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save schedule');
    }
  };

  const handleSaveView = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !viewName.trim()) return;
    await apiFetch(`/orgs/${orgId}/analytics/views`, {
      method: 'POST',
      json: {
        reportKey: tab === 'exports' ? 'overview' : tab,
        name: viewName.trim(),
        filters: { preset, eventId, categoryId, currency },
      },
    });
    setViewName('');
    setNotice('View saved.');
    await loadData();
  };

  const selectedEventTitle = overview?.events?.find((e: any) => e.id === eventId)?.title;

  return (
    <OrganizerShell
      title="Analytics & Reports"
      actions={
        overview?.lastUpdated ? (
          <span className="text-xs text-[var(--ev-muted)]">
            {overview.timezone} · Updated {new Date(overview.lastUpdated).toLocaleTimeString()}
          </span>
        ) : null
      }
    >
      {!authLoading && !user && (
        <EmptyState
          message="Sign in to view your organization analytics and reports."
          actionLabel="Sign in"
          actionHref="/auth/login"
        />
      )}

      {!authLoading && user && memberships.length === 0 && (
        <EmptyState
          message="Create an organization first to access analytics."
          actionLabel="Go to dashboard"
          actionHref="/organizer"
        />
      )}

      {user && orgId && (
        <>
          {/* Filter bar (URL-synced) */}
          <section className="ev-card p-4 space-y-3">
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <select
                aria-label="Organization"
                className="ev-input"
                value={orgId}
                onChange={(e) => {
                  setOrgId(e.target.value);
                  setEventId('');
                  setCategoryId('');
                }}
              >
                {memberships.map((m) => (
                  <option key={m.organization.id} value={m.organization.id}>
                    {m.organization.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Date range"
                className="ev-input"
                value={preset}
                onChange={(e) => setPreset(e.target.value)}
              >
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
                <option value="90d">Last 90 days</option>
                <option value="365d">Last 12 months</option>
                <option value="all">All time</option>
              </select>

              <select
                aria-label="Filter by event"
                className="ev-input"
                value={eventId}
                onChange={(e) => {
                  setEventId(e.target.value);
                  setCategoryId('');
                }}
              >
                <option value="">All events</option>
                {overview?.events?.map((ev: any) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>

              <select
                aria-label="Currency"
                className="ev-input"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="">Default currency ({overview?.primaryCurrency ?? 'USD'})</option>
                {overview?.currencies?.map((c: any) => (
                  <option key={c.currency} value={c.currency}>
                    {c.currency}
                  </option>
                ))}
              </select>

              <form onSubmit={handleSaveView} className="flex gap-1.5">
                <input
                  className="ev-input text-xs"
                  placeholder="Save view..."
                  value={viewName}
                  onChange={(e) => setViewName(e.target.value)}
                />
                <button type="submit" className="ev-btn-secondary text-xs shrink-0">
                  Save
                </button>
              </form>
            </div>

            {/* Breadcrumbs & Saved Views */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <nav aria-label="Drill-down breadcrumbs" className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEventId('');
                    setCategoryId('');
                  }}
                  className="font-semibold text-[var(--ev-blue)] hover:underline"
                >
                  All Events
                </button>
                {selectedEventTitle && (
                  <>
                    <span className="text-[var(--ev-muted)]">/</span>
                    <button
                      type="button"
                      onClick={() => setCategoryId('')}
                      className="font-semibold text-[var(--ev-blue)] hover:underline"
                    >
                      {selectedEventTitle}
                    </button>
                  </>
                )}
                {categoryId && (
                  <>
                    <span className="text-[var(--ev-muted)]">/</span>
                    <span className="font-semibold">Category filtered</span>
                  </>
                )}
              </nav>

              {views.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {views.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setPreset(v.filters?.preset ?? '30d');
                        setEventId(v.filters?.eventId ?? '');
                        setCategoryId(v.filters?.categoryId ?? '');
                        setCurrency(v.filters?.currency ?? '');
                      }}
                      className="px-2.5 py-1 rounded-full bg-[var(--ev-surface)] border border-[var(--ev-border)] hover:border-[var(--ev-blue)]"
                    >
                      ★ {v.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Report Tabs */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['overview', 'Overview'],
                ['sales', 'Sales & Revenue'],
                ['payments', 'Payments & Refunds'],
                ['attendance', 'Attendance & Gates'],
                ['delivery', 'Delivery'],
                ['promoters', 'Coupons & Promoters'],
                ['exports', 'Exports & Schedules'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold min-h-[44px] transition ${
                  tab === k
                    ? 'bg-[var(--ev-blue)] text-white shadow-sm'
                    : 'bg-[var(--ev-card)] border border-[var(--ev-border)] hover:border-[var(--ev-blue)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {error && <ErrorBanner message={error} onRetry={loadData} />}
          {notice && (
            <div className="rounded-xl bg-[#12945A]/10 border border-[#12945A]/30 p-3 text-sm text-[#12945A] font-medium">
              ✓ {notice}
            </div>
          )}
          {loading && <LoadingSkeleton rows={4} />}

          {/* ── TAB 1: OVERVIEW ── */}
          {!loading && tab === 'overview' && overview && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard
                  label="Tickets Sold"
                  value={String(overview.kpis.ticketsSold.value)}
                  deltaPct={overview.kpis.ticketsSold.deltaPct}
                  sparkline={overview.kpis.ticketsSold.sparkline}
                  accent="#0A6CF0"
                />
                <KpiCard
                  label="Gross Revenue"
                  value={formatMoney(overview.kpis.grossRevenueMinor.value, overview.primaryCurrency)}
                  deltaPct={overview.kpis.grossRevenueMinor.deltaPct}
                  sparkline={overview.kpis.grossRevenueMinor.sparkline}
                  accent="#6D1FD1"
                />
                <KpiCard
                  label="Net Revenue"
                  value={formatMoney(overview.kpis.netRevenueMinor.value, overview.primaryCurrency)}
                  deltaPct={overview.kpis.netRevenueMinor.deltaPct}
                  sparkline={overview.kpis.netRevenueMinor.sparkline}
                  accent="#12945A"
                />
                <KpiCard
                  label="Cash Pending"
                  value={formatMoney(overview.kpis.pendingCashMinor.value, overview.primaryCurrency)}
                  accent="#FF9A00"
                  hint={`Refunds: ${formatMoney(overview.kpis.refundsMinor.value, overview.primaryCurrency)}`}
                />
                <KpiCard
                  label="Check-in Rate"
                  value={`${overview.kpis.checkIns.ratePct}%`}
                  hint={`${overview.kpis.checkIns.value} valid check-ins`}
                  accent="#12945A"
                />
                <KpiCard
                  label="Delivery Rate"
                  value={`${overview.kpis.deliveryRatePct}%`}
                  accent="#0A6CF0"
                />
                <KpiCard
                  label="Capacity Used"
                  value={`${overview.kpis.capacityUsedPct}%`}
                  hint={`${overview.kpis.totalSold} / ${overview.kpis.totalCapacity}`}
                  accent="#6D1FD1"
                />
                <KpiCard
                  label="Active Events"
                  value={String(overview.events.length)}
                  accent="#0B2472"
                />
              </div>

              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8">
                  <EChartCard
                    title="Tickets & Revenue Trend"
                    subtitle={`Zoom or brush dates · Currency: ${activeCurrency}`}
                    summaryText={`Showing ${sales?.timeSeries?.length ?? 0} days of ticket and revenue trends`}
                    option={comboOption}
                    empty={!sales?.timeSeries?.length}
                    tableColumns={[
                      { key: 'date', label: 'Date' },
                      { key: 'tickets', label: 'Tickets' },
                      { key: 'revenue', label: `Revenue (${activeCurrency})` },
                    ]}
                    tableRows={sales?.timeSeries?.map((d: any) => ({
                      date: d.date,
                      tickets: d.tickets,
                      revenue: formatMoney(d.revenueMinor, activeCurrency),
                    }))}
                  />
                </div>
                <div className="lg:col-span-4">
                  <EChartCard
                    title="Capacity Sold"
                    subtitle={`${overview.kpis.totalSold} of ${overview.kpis.totalCapacity} places`}
                    summaryText={`Capacity sold is ${overview.kpis.capacityUsedPct}%`}
                    option={capacityGaugeOption}
                    height={300}
                  />
                </div>
              </div>
            </div>
          )}

          {/* ── TAB 2: SALES & REVENUE ── */}
          {!loading && tab === 'sales' && sales && (
            <div className="space-y-6">
              <div className="grid lg:grid-cols-2 gap-6">
                <EChartCard
                  title="Tickets Sold & Revenue (Combo)"
                  subtitle={`Zoomable time series in ${sales.currency}`}
                  summaryText={`Total tickets ${sales.summary.totalTickets}, net revenue ${formatMoney(sales.summary.netMinor, sales.currency)}`}
                  option={comboOption}
                  empty={!sales.timeSeries.length}
                  tableColumns={[
                    { key: 'date', label: 'Date' },
                    { key: 'tickets', label: 'Tickets' },
                    { key: 'revenue', label: 'Revenue' },
                  ]}
                  tableRows={sales.timeSeries.map((d: any) => ({
                    date: d.date,
                    tickets: d.tickets,
                    revenue: formatMoney(d.revenueMinor, sales.currency),
                  }))}
                />

                <EChartCard
                  title="Gross to Net Revenue (Waterfall)"
                  subtitle="Reconciled breakdown: gross, discounts, taxes, refunds, fees to net"
                  summaryText={`Net revenue is ${formatMoney(sales.summary.netMinor, sales.currency)}`}
                  option={waterfallOption}
                  tableColumns={[
                    { key: 'name', label: 'Component' },
                    { key: 'amount', label: 'Amount' },
                  ]}
                  tableRows={sales.waterfall.map((w: any) => ({
                    name: w.name,
                    amount: formatMoney(w.value, sales.currency),
                  }))}
                />

                <EChartCard
                  title="Payment Method Share (Donut)"
                  subtitle="Maximum 6 slices · Cash, Online, Free"
                  summaryText={`Breakdown across ${sales.byPaymentMethod.length} payment methods`}
                  option={methodDonutOption}
                  empty={!sales.byPaymentMethod.length}
                  tableColumns={[
                    { key: 'name', label: 'Method' },
                    { key: 'count', label: 'Orders' },
                  ]}
                  tableRows={sales.byPaymentMethod.map((m: any) => ({ name: m.name, count: m.count }))}
                />

                <EChartCard
                  title="Booking Conversion Funnel"
                  subtitle={`Conversion rate: ${sales.summary.conversionRatePct}%`}
                  summaryText={`Funnel from page views to issued passes`}
                  option={funnelOption}
                  empty={!sales.funnel.length}
                  tableColumns={[
                    { key: 'stage', label: 'Stage' },
                    { key: 'value', label: 'Count' },
                  ]}
                  tableRows={sales.funnel}
                />

                <EChartCard
                  title="Revenue Share by Event (Treemap — Click to Drill Down)"
                  subtitle="Click any event block to filter all charts to that event"
                  summaryText={`Revenue share across ${sales.byEvent.length} events`}
                  option={treemapOption}
                  empty={!sales.byEvent.length}
                  onPointClick={(p) => {
                    const evId = (p.data as { eventId?: string } | undefined)?.eventId;
                    if (evId) setEventId(evId);
                  }}
                  tableColumns={[
                    { key: 'title', label: 'Event' },
                    { key: 'tickets', label: 'Tickets' },
                    { key: 'revenue', label: 'Revenue' },
                  ]}
                  tableRows={sales.byEvent.map((e: any) => ({
                    title: e.title,
                    tickets: e.tickets,
                    revenue: formatMoney(e.revenueMinor, sales.currency),
                  }))}
                />

                <EChartCard
                  title="Sales by Day & Hour (Heatmap)"
                  subtitle="UTC booking intensity across weekday and hour"
                  summaryText="Sales heatmap by weekday and hour"
                  option={heatmapOption}
                  empty={!sales.heatmap.length}
                />
              </div>

              {/* Drill-down Orders Table */}
              <div className="ev-card overflow-x-auto">
                <div className="p-4 border-b border-[var(--ev-border)] flex items-center justify-between">
                  <h3 className="font-bold">Orders ({sales.orders.length})</h3>
                  <span className="text-xs text-[var(--ev-muted)]">
                    Avg Order Value: {formatMoney(sales.summary.averageOrderValueMinor, sales.currency)}
                  </span>
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="bg-[var(--ev-surface)] border-b border-[var(--ev-border)] uppercase text-[var(--ev-muted)]">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Event</th>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5">Method</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ev-border)]">
                    {sales.orders.map((o: any) => (
                      <tr key={o.id}>
                        <td className="px-4 py-2.5">{new Date(o.createdAt).toLocaleString()}</td>
                        <td className="px-4 py-2.5 font-medium">{o.eventTitle}</td>
                        <td className="px-4 py-2.5">{o.categories}</td>
                        <td className="px-4 py-2.5">{o.provider}</td>
                        <td className="px-4 py-2.5"><StatusBadge status={o.status} /></td>
                        <td className="px-4 py-2.5 text-right font-semibold">
                          {formatMoney(o.totalMinor, o.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── TAB 3: PAYMENTS & REFUNDS ── */}
          {!loading && tab === 'payments' && payments && (
            <div className="space-y-6">
              <div
                className={`rounded-xl p-4 border text-sm font-medium ${
                  payments.reconciliation.reconciled
                    ? 'bg-[#12945A]/10 border-[#12945A]/30 text-[#12945A]'
                    : 'bg-[#FFF3CD] border-[#FF9A00]/50 text-[#664D03] dark:bg-[#FF9A00]/20 dark:text-[#FFE08A]'
                }`}
              >
                {payments.reconciliation.reconciled
                  ? '✓ Orders and payments reconcile with zero difference.'
                  : `⚠ Reconciliation difference detected: ${formatMoney(payments.reconciliation.differenceMinor, activeCurrency)}`}
              </div>

              <div className="ev-card overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[var(--ev-surface)] border-b uppercase text-[var(--ev-muted)]">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Event</th>
                      <th className="px-4 py-2.5">Provider</th>
                      <th className="px-4 py-2.5">Reference</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ev-border)]">
                    {payments.recent.map((p: any) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5">{new Date(p.createdAt).toLocaleString()}</td>
                        <td className="px-4 py-2.5 font-medium">{p.eventTitle}</td>
                        <td className="px-4 py-2.5">{p.provider}</td>
                        <td className="px-4 py-2.5 font-mono">{p.providerRef}</td>
                        <td className="px-4 py-2.5"><StatusBadge status={p.status} /></td>
                        <td className="px-4 py-2.5 text-right font-semibold">
                          {formatMoney(p.amountMinor, p.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── TAB 4: ATTENDANCE & GATES (LIVE SSE) ── */}
          {!loading && tab === 'attendance' && attendance && (
            <div className="space-y-6">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    liveConnected ? 'bg-[#12945A]' : 'bg-slate-400'
                  }`}
                />
                <span>
                  {liveConnected ? 'Live attendance stream connected (SSE)' : 'Snapshot mode'}
                </span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard label="Inside Now" value={String(attendance.kpis.insideNow)} accent="#12945A" />
                <KpiCard
                  label="Check-in Rate"
                  value={`${attendance.kpis.checkInRatePct}%`}
                  hint={`${attendance.kpis.checkedIn} / ${attendance.kpis.issuedTickets}`}
                  accent="#0A6CF0"
                />
                <KpiCard
                  label="No-Show Rate"
                  value={
                    attendance.kpis.noShowRatePct !== null
                      ? `${attendance.kpis.noShowRatePct}%`
                      : 'After session ends'
                  }
                  accent="#6D1FD1"
                />
                <KpiCard
                  label="Offline Conflicts"
                  value={String(attendance.kpis.offlineConflicts)}
                  hint={`Re-entries: ${attendance.kpis.reentries}`}
                  accent="#C62828"
                />
              </div>

              <EChartCard
                title="Arrivals Every 15 Minutes & Cumulative Attendance"
                subtitle="Live gate check-in flow"
                summaryText="15 minute arrival bars and cumulative attendance line"
                option={arrivalsOption}
                empty={!attendance.arrivals15m.length}
                emptyMessage="No gate check-ins recorded yet."
              />
            </div>
          )}

          {/* ── TAB 5: DELIVERY ── */}
          {!loading && tab === 'delivery' && delivery && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard label="Sent" value={String(delivery.summary.sent)} accent="#0A6CF0" />
                <KpiCard label="Delivered" value={String(delivery.summary.delivered)} accent="#12945A" />
                <KpiCard label="Opened / Read" value={String(delivery.summary.read)} accent="#6D1FD1" />
                <KpiCard label="Delivery Rate" value={`${delivery.summary.deliveryRatePct}%`} accent="#FF9A00" />
              </div>
              <EChartCard
                title="Delivery Status by Channel (Email, WhatsApp, SMS)"
                subtitle="Stacked status counts across messaging channels"
                summaryText={`Delivery rate ${delivery.summary.deliveryRatePct}% across channels`}
                option={deliveryOption}
                tableColumns={[
                  { key: 'channel', label: 'Channel' },
                  { key: 'sent', label: 'Sent' },
                  { key: 'delivered', label: 'Delivered' },
                  { key: 'failed', label: 'Failed' },
                ]}
                tableRows={delivery.byChannel}
              />
            </div>
          )}

          {/* ── TAB 6: COUPONS & PROMOTERS ── */}
          {!loading && tab === 'promoters' && promoters && (
            <div className="grid lg:grid-cols-2 gap-6">
              <div className="ev-card p-5 space-y-3">
                <h3 className="font-bold">Top Coupons</h3>
                {promoters.coupons.length === 0 ? (
                  <p className="text-sm text-[var(--ev-muted)]">No coupons created yet.</p>
                ) : (
                  promoters.coupons.map((c: any) => (
                    <div key={c.id} className="flex justify-between text-sm border-t pt-2">
                      <span className="font-mono font-semibold">{c.code}</span>
                      <span>{c.used} uses</span>
                    </div>
                  ))
                )}
              </div>
              <div className="ev-card p-5 space-y-3">
                <h3 className="font-bold">Top Promoters</h3>
                {promoters.promoters.length === 0 ? (
                  <p className="text-sm text-[var(--ev-muted)]">No promoter links created yet.</p>
                ) : (
                  promoters.promoters.map((p: any) => (
                    <div key={p.id} className="flex justify-between text-sm border-t pt-2">
                      <span>{p.name} ({p.code})</span>
                      <span>{p.salesCount} sales</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ── TAB 7: EXPORTS & SCHEDULES ── */}
          {!loading && tab === 'exports' && (
            <div className="grid lg:grid-cols-2 gap-6">
              <form onSubmit={handleGenerateExport} className="ev-card p-6 space-y-4">
                <h2 className="font-bold text-lg">Generate Branded Report Export</h2>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Report</label>
                    <select
                      className="ev-input"
                      value={expReport}
                      onChange={(e) => setExpReport(e.target.value as ReportKey)}
                    >
                      <option value="sales">Sales &amp; Revenue</option>
                      <option value="payments">Payments &amp; Reconciliation</option>
                      <option value="attendance">Attendance &amp; Gates</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Format</label>
                    <select
                      className="ev-input"
                      value={expFormat}
                      onChange={(e) => setExpFormat(e.target.value as 'PDF' | 'XLSX' | 'CSV')}
                    >
                      <option value="PDF">Branded PDF</option>
                      <option value="XLSX">Excel (.xlsx)</option>
                      <option value="CSV">Raw CSV (UTF-8)</option>
                    </select>
                  </div>
                  {expFormat === 'PDF' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium mb-1">Page size</label>
                        <select
                          className="ev-input"
                          value={expPageSize}
                          onChange={(e) => setExpPageSize(e.target.value as 'A4' | 'LETTER')}
                        >
                          <option value="A4">A4</option>
                          <option value="LETTER">US Letter</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Orientation</label>
                        <select
                          className="ev-input"
                          value={expOrientation}
                          onChange={(e) =>
                            setExpOrientation(e.target.value as 'PORTRAIT' | 'LANDSCAPE')
                          }
                        >
                          <option value="PORTRAIT">Portrait</option>
                          <option value="LANDSCAPE">Landscape</option>
                        </select>
                      </div>
                    </>
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={expMaskPii}
                    onChange={(e) => setExpMaskPii(e.target.checked)}
                  />
                  Mask personal contact data (email &amp; phone)
                </label>

                <button type="submit" disabled={exporting} className="ev-btn-cta w-full">
                  {exporting ? 'Generating...' : `Generate ${expFormat} report`}
                </button>

                <div className="border-t border-[var(--ev-border)] pt-4 space-y-2">
                  <h3 className="font-semibold text-sm">Recent exports</h3>
                  {exportsList.length === 0 ? (
                    <p className="text-xs text-[var(--ev-muted)]">No exports generated yet.</p>
                  ) : (
                    exportsList.map((ex) => (
                      <div key={ex.id} className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--ev-border)]/50">
                        <div>
                          <p className="font-semibold">{ex.filename}</p>
                          <p className="text-[var(--ev-muted)]">
                            {ex.format} · {ex.rowCount ?? 0} rows ·{' '}
                            {new Date(ex.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <a
                          href={`${API_BASE}/orgs/${orgId}/analytics/exports/${ex.id}/download`}
                          className="text-[var(--ev-blue)] font-semibold hover:underline"
                        >
                          Download
                        </a>
                      </div>
                    ))
                  )}
                </div>
              </form>

              <form onSubmit={handleCreateSchedule} className="ev-card p-6 space-y-4">
                <h2 className="font-bold text-lg">Schedule Recurring Email Reports</h2>
                <input
                  className="ev-input"
                  placeholder="Schedule name (e.g. Weekly Sales Digest)"
                  value={schedName}
                  onChange={(e) => setSchedName(e.target.value)}
                  required
                />
                <div className="grid sm:grid-cols-2 gap-3">
                  <select
                    className="ev-input"
                    value={schedFreq}
                    onChange={(e) => setSchedFreq(e.target.value as 'DAILY' | 'WEEKLY' | 'MONTHLY')}
                  >
                    <option value="DAILY">Daily</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="MONTHLY">Monthly</option>
                  </select>
                  <select
                    className="ev-input"
                    value={schedFormat}
                    onChange={(e) => setSchedFormat(e.target.value as 'PDF' | 'XLSX' | 'CSV')}
                  >
                    <option value="PDF">PDF</option>
                    <option value="XLSX">Excel</option>
                    <option value="CSV">CSV</option>
                  </select>
                </div>
                <input
                  type="email"
                  className="ev-input"
                  placeholder="Authorized recipient email"
                  value={schedEmail}
                  onChange={(e) => setSchedEmail(e.target.value)}
                  required
                />
                <button type="submit" className="ev-btn-primary w-full">
                  Create schedule
                </button>

                <div className="border-t border-[var(--ev-border)] pt-4 space-y-2">
                  <h3 className="font-semibold text-sm">Active schedules ({schedules.length})</h3>
                  {schedules.map((sc) => (
                    <div key={sc.id} className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--ev-border)]/50">
                      <div>
                        <p className="font-semibold">
                          {sc.name} ({sc.frequency} · {sc.format})
                        </p>
                        <p className="text-[var(--ev-muted)]">
                          Next run: {new Date(sc.nextRunAt).toLocaleDateString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/orgs/${orgId}/analytics/schedules/${sc.id}`, {
                            method: 'DELETE',
                          });
                          loadData();
                        }}
                        className="text-[#C62828] font-semibold hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              </form>
            </div>
          )}
        </>
      )}
    </OrganizerShell>
  );
}

export default function OrganizerAnalyticsPage() {
  return (
    <Suspense fallback={null}>
      <AnalyticsHubContent />
    </Suspense>
  );
}
