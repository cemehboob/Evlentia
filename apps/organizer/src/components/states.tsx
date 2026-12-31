'use client';

import React from 'react';
import Link from 'next/link';

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3 animate-pulse" role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-20 rounded-xl bg-[var(--ev-border)]/50"
        />
      ))}
    </div>
  );
}

export function EmptyState({
  message,
  actionLabel,
  actionHref,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
}) {
  return (
    <div className="ev-card p-8 text-center space-y-4">
      <p className="text-[var(--ev-muted)] text-base">{message}</p>
      {actionLabel && actionHref && (
        <Link href={actionHref} className="ev-btn-cta">
          {actionLabel}
        </Link>
      )}
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className="ev-btn-cta">
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-[#C62828]/40 bg-[#C62828]/10 p-4 text-sm flex flex-wrap items-center justify-between gap-3"
    >
      <span className="text-[#C62828] font-medium">{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="ev-btn-secondary text-xs !min-h-[36px] px-3"
        >
          Try again
        </button>
      )}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    DRAFT: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
    PUBLISHED: 'bg-blue-100 text-blue-900 dark:bg-blue-500/25 dark:text-blue-200',
    SALES_OPEN: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/25 dark:text-emerald-200',
    SOLD_OUT: 'bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200',
    POSTPONED: 'bg-purple-100 text-purple-900 dark:bg-purple-500/25 dark:text-purple-200',
    CANCELLED: 'bg-red-100 text-red-800 dark:bg-red-500/25 dark:text-red-200',
    COMPLETED: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
    REGISTERED: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/25 dark:text-emerald-200',
    VERIFIED: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/25 dark:text-emerald-200',
    PENDING: 'bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200',
    UNVERIFIED: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
    REJECTED: 'bg-red-100 text-red-800 dark:bg-red-500/25 dark:text-red-200',
    ACTIVE: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/25 dark:text-emerald-200',
    PAID: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/25 dark:text-emerald-200',
    PENDING_PAYMENT: 'bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200',
    PENDING_CASH: 'bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
        styles[status] ?? 'bg-slate-200 text-slate-800'
      }`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}
