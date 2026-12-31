'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { CHART_PALETTE, sanitizeSpreadsheetCell } from '@eventora/contracts';

export interface TableColumn {
  key: string;
  label: string;
}

interface EChartCardProps {
  title: string;
  subtitle?: string;
  summaryText: string;
  option: echarts.EChartsOption | null;
  height?: number;
  loading?: boolean;
  empty?: boolean;
  emptyMessage?: string;
  error?: string | null;
  onRetry?: () => void;
  tableColumns?: TableColumn[];
  tableRows?: Record<string, string | number>[];
  onPointClick?: (params: { name?: string; seriesName?: string; data?: unknown }) => void;
  exportFilename?: string;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function EChartCard({
  title,
  subtitle,
  summaryText,
  option,
  height = 300,
  loading = false,
  empty = false,
  emptyMessage = 'No data available for the selected filters.',
  error = null,
  onRetry,
  tableColumns,
  tableRows,
  onPointClick,
  exportFilename,
}: EChartCardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fullRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const fullChartRef = useRef<echarts.ECharts | null>(null);

  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [fullscreen, setFullscreen] = useState(false);

  const mergedOption = useMemo<echarts.EChartsOption | null>(() => {
    if (!option) return null;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return {
      color: [...CHART_PALETTE],
      animation: !reducedMotion,
      animationDuration: reducedMotion ? 0 : 450,
      textStyle: { fontFamily: 'Inter, system-ui, sans-serif' },
      ...option,
    };
  }, [option]);

  useEffect(() => {
    if (viewMode !== 'chart' || loading || empty || error || !mergedOption || !containerRef.current) {
      return;
    }
    const isDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const instance = echarts.init(containerRef.current, isDark ? 'dark' : undefined, {
      renderer: 'canvas',
    });
    chartRef.current = instance;
    instance.setOption({ backgroundColor: 'transparent', ...mergedOption });

    if (onPointClick) {
      instance.on('click', (p: any) => {
        onPointClick({ name: p?.name, seriesName: p?.seriesName, data: p?.data });
      });
    }

    const ro = new ResizeObserver(() => instance.resize());
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, [mergedOption, viewMode, loading, empty, error, onPointClick]);

  useEffect(() => {
    if (!fullscreen || !mergedOption || !fullRef.current) return;
    const isDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const instance = echarts.init(fullRef.current, isDark ? 'dark' : undefined, {
      renderer: 'canvas',
    });
    fullChartRef.current = instance;
    instance.setOption({ backgroundColor: 'transparent', ...mergedOption });
    const ro = new ResizeObserver(() => instance.resize());
    ro.observe(fullRef.current);
    return () => {
      ro.disconnect();
      instance.dispose();
      fullChartRef.current = null;
    };
  }, [fullscreen, mergedOption]);

  const baseName = exportFilename ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  const handleDownloadPng = () => {
    const inst = fullscreen ? fullChartRef.current : chartRef.current;
    if (!inst) return;
    const dataUrl = inst.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#FFFFFF' });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${baseName}.png`;
    a.click();
  };

  const handleDownloadSvg = () => {
    if (!mergedOption) return;
    const temp = document.createElement('div');
    temp.style.width = '900px';
    temp.style.height = '480px';
    temp.style.position = 'fixed';
    temp.style.left = '-9999px';
    document.body.appendChild(temp);
    const svgInst = echarts.init(temp, undefined, { renderer: 'svg' });
    svgInst.setOption({ backgroundColor: '#FFFFFF', ...mergedOption, animation: false });
    const svg = temp.querySelector('svg')?.outerHTML;
    svgInst.dispose();
    document.body.removeChild(temp);
    if (svg) {
      downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${baseName}.svg`);
    }
  };

  const handleDownloadCsv = () => {
    if (!tableColumns || !tableRows) return;
    const esc = (v: unknown) => {
      const s = sanitizeSpreadsheetCell(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      tableColumns.map((c) => esc(c.label)).join(','),
      ...tableRows.map((r) => tableColumns.map((c) => esc(r[c.key])).join(',')),
    ];
    downloadBlob(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${baseName}.csv`);
  };

  return (
    <>
      <figure
        className="ev-card p-5 shadow-sm flex flex-col gap-3"
        aria-label={`${title}: ${summaryText}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-bold text-base leading-snug">{title}</h3>
            {subtitle && <p className="text-xs text-[var(--ev-muted)] mt-0.5">{subtitle}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {tableColumns && tableRows && (
              <button
                type="button"
                onClick={() => setViewMode((m) => (m === 'chart' ? 'table' : 'chart'))}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--ev-border)] text-xs font-medium hover:border-[var(--ev-blue)] min-h-[34px]"
                title="Toggle table view"
              >
                {viewMode === 'chart' ? 'Table' : 'Chart'}
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={loading || empty || viewMode !== 'chart'}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--ev-border)] text-xs font-medium hover:border-[var(--ev-blue)] disabled:opacity-40 min-h-[34px]"
              title="Download PNG"
            >
              PNG
            </button>
            <button
              type="button"
              onClick={handleDownloadSvg}
              disabled={loading || empty}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--ev-border)] text-xs font-medium hover:border-[var(--ev-blue)] disabled:opacity-40 min-h-[34px]"
              title="Download SVG"
            >
              SVG
            </button>
            {tableColumns && tableRows && (
              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={loading || empty}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--ev-border)] text-xs font-medium hover:border-[var(--ev-blue)] disabled:opacity-40 min-h-[34px]"
                title="Download CSV"
              >
                CSV
              </button>
            )}
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              disabled={loading || empty}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--ev-border)] text-xs font-medium hover:border-[var(--ev-blue)] disabled:opacity-40 min-h-[34px]"
              title="Full-screen view"
            >
              ⤢
            </button>
          </div>
        </div>

        <figcaption className="sr-only">{summaryText}</figcaption>

        {loading ? (
          <div style={{ height }} className="rounded-xl bg-[var(--ev-border)]/40 animate-pulse" />
        ) : error ? (
          <div className="rounded-xl border border-[#C62828]/40 bg-[#C62828]/10 p-4 text-sm flex items-center justify-between gap-3">
            <span className="text-[#C62828]">{error}</span>
            {onRetry && (
              <button type="button" onClick={onRetry} className="ev-btn-secondary text-xs !min-h-[34px]">
                Retry
              </button>
            )}
          </div>
        ) : empty ? (
          <div
            style={{ minHeight: Math.min(height, 180) }}
            className="rounded-xl bg-[var(--ev-surface)] flex items-center justify-center text-sm text-[var(--ev-muted)] p-6 text-center"
          >
            {emptyMessage}
          </div>
        ) : viewMode === 'table' && tableColumns && tableRows ? (
          <div className="overflow-x-auto max-h-80 border border-[var(--ev-border)] rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--ev-surface)] border-b border-[var(--ev-border)] sticky top-0">
                <tr>
                  {tableColumns.map((c) => (
                    <th key={c.key} className="px-3 py-2 font-semibold">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ev-border)]">
                {tableRows.map((r, idx) => (
                  <tr key={idx}>
                    {tableColumns.map((c) => (
                      <td key={c.key} className="px-3 py-2">
                        {r[c.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div ref={containerRef} style={{ width: '100%', height }} />
        )}
      </figure>

      {fullscreen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="ev-card w-full max-w-6xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-lg">{title}</h2>
                {subtitle && <p className="text-xs text-[var(--ev-muted)]">{subtitle}</p>}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={handleDownloadPng} className="ev-btn-secondary text-xs !min-h-[36px]">
                  Download PNG
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreen(false)}
                  className="ev-btn-primary text-xs !min-h-[36px]"
                >
                  Close
                </button>
              </div>
            </div>
            <div ref={fullRef} className="w-full h-[65vh]" />
          </div>
        </div>
      )}
    </>
  );
}

/**
 * KPI card with value, period-over-period delta, and an Apache ECharts sparkline (§2).
 */
export function KpiCard({
  label,
  value,
  deltaPct,
  sparkline,
  accent = '#0A6CF0',
  hint,
}: {
  label: string;
  value: string;
  deltaPct?: number | null;
  sparkline?: number[];
  accent?: string;
  hint?: string;
}) {
  const sparkRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sparkline || sparkline.length === 0 || !sparkRef.current) return;
    const inst = echarts.init(sparkRef.current, undefined, { renderer: 'canvas' });
    inst.setOption({
      animation: false,
      grid: { left: 2, right: 2, top: 4, bottom: 2 },
      xAxis: { type: 'category', show: false, data: sparkline.map((_, i) => i) },
      yAxis: { type: 'value', show: false },
      series: [
        {
          type: 'line',
          data: sparkline,
          smooth: true,
          symbol: 'none',
          lineStyle: { width: 2, color: accent },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: `${accent}44` },
              { offset: 1, color: `${accent}00` },
            ]),
          },
        },
      ],
    });
    const ro = new ResizeObserver(() => inst.resize());
    ro.observe(sparkRef.current);
    return () => {
      ro.disconnect();
      inst.dispose();
    };
  }, [sparkline, accent]);

  const positive = deltaPct !== undefined && deltaPct !== null && deltaPct >= 0;

  return (
    <div className="ev-card p-4 shadow-sm flex flex-col justify-between gap-2">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ev-muted)]">
          {label}
        </p>
        {deltaPct !== undefined && deltaPct !== null && (
          <span
            className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
              positive
                ? 'bg-[#12945A]/15 text-[#12945A]'
                : 'bg-[#C62828]/15 text-[#C62828]'
            }`}
          >
            {positive ? '▲' : '▼'} {Math.abs(deltaPct)}%
          </span>
        )}
      </div>
      <p className="text-2xl font-bold leading-tight">{value}</p>
      {hint && <p className="text-[11px] text-[var(--ev-muted)]">{hint}</p>}
      {sparkline && sparkline.length > 0 && <div ref={sparkRef} className="w-full h-10" />}
    </div>
  );
}
