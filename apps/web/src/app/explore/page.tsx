'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { EVENT_CATEGORIES, formatRange, LABELS, type EventCategory } from '@eventora/contracts';
import { PublicHeader } from '@/components/shell';
import { EmptyState, ErrorBanner, LoadingSkeleton, StatusBadge } from '@/components/states';
import { apiFetch } from '@/lib/api';

interface EventItem {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  category: EventCategory;
  status: string;
  timezone: string;
  startsAt: string;
  endsAt: string;
  venueName: string | null;
  city: string | null;
  country: string | null;
  onlineUrl: boolean;
  bannerUrl: string | null;
  organization: { name: string };
}

function ExploreContent() {
  const searchParams = useSearchParams();
  const [q, setQ] = useState(searchParams?.get('q') ?? '');
  const [category, setCategory] = useState(searchParams?.get('category') ?? '');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams({ page: String(page), pageSize: '12' });
      if (q.trim()) sp.set('q', q.trim());
      if (category) sp.set('category', category);
      const res = await apiFetch<{ total: number; items: EventItem[] }>(`/public/events?${sp}`);
      setItems(res.items);
      setTotal(res.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load events');
    } finally {
      setLoading(false);
    }
  }, [page, q, category]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / 12));

  return (
    <main className="max-w-6xl w-full mx-auto px-4 py-8 flex-1 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold">Explore events</h1>
        <p className="text-sm text-[var(--ev-muted)]">
          Find public events worldwide and register in seconds.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          load();
        }}
        className="ev-card p-4 grid sm:grid-cols-12 gap-3"
      >
        <div className="sm:col-span-6">
          <label htmlFor="explore-q" className="sr-only">
            Search events
          </label>
          <input
            id="explore-q"
            className="ev-input"
            placeholder="Search by title, venue, or city..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="sm:col-span-4">
          <label htmlFor="explore-cat" className="sr-only">
            Category
          </label>
          <select
            id="explore-cat"
            className="ev-input"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All categories</option>
            {EVENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {LABELS.category[c]}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <button type="submit" className="ev-btn-primary w-full">
            Search
          </button>
        </div>
      </form>

      {loading && <LoadingSkeleton rows={4} />}
      {error && <ErrorBanner message={error} onRetry={load} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState
          message="No events match your current search filters."
          actionLabel="Clear filters"
          onAction={() => {
            setQ('');
            setCategory('');
            setPage(1);
          }}
        />
      )}

      {!loading && !error && items.length > 0 && (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((ev) => (
              <Link
                key={ev.id}
                href={`/e/${ev.slug}`}
                className="ev-card overflow-hidden flex flex-col hover:border-[var(--ev-blue)] transition"
              >
                <div className="h-36 bg-gradient-to-br from-[#0B2472] to-[#0A6CF0] relative">
                  {ev.bannerUrl && (
                    <img src={ev.bannerUrl} alt={ev.title} className="w-full h-full object-cover" />
                  )}
                  <div className="absolute top-3 left-3">
                    <StatusBadge status={ev.status} />
                  </div>
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-[var(--ev-purple)] uppercase">
                      {LABELS.category[ev.category]}
                    </span>
                    <h2 className="font-bold text-lg">{ev.title}</h2>
                    {ev.summary && (
                      <p className="text-sm text-[var(--ev-muted)] line-clamp-2">{ev.summary}</p>
                    )}
                  </div>
                  <div className="text-xs text-[var(--ev-muted)] pt-2 border-t border-[var(--ev-border)] space-y-0.5">
                    <p className="font-medium text-[var(--ev-navy)] dark:text-white">
                      {formatRange(ev.startsAt, ev.endsAt, ev.timezone)}
                    </p>
                    <p>
                      {[ev.venueName, ev.city, ev.country].filter(Boolean).join(', ') ||
                        (ev.onlineUrl ? 'Online event' : 'Location TBA')}
                    </p>
                  </div>
                </div>
              </Link>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-4">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="ev-btn-secondary text-sm"
              >
                Previous
              </button>
              <span className="text-sm text-[var(--ev-muted)]">
                Page {page} of {totalPages} ({total} events)
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="ev-btn-secondary text-sm"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </main>
  );
}

export default function ExplorePage() {
  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />
      <Suspense fallback={<div className="max-w-6xl mx-auto p-8"><LoadingSkeleton /></div>}>
        <ExploreContent />
      </Suspense>
    </div>
  );
}
