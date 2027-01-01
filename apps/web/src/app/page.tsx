'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  EVENT_CATEGORIES,
  formatMoney,
  LABELS,
  type EventCategory,
} from '@eventora/contracts';
import { PublicHeader } from '@/components/shell';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '@/components/states';
import { apiFetch } from '@/lib/api';

interface PublicEventCard {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  category: EventCategory;
  status: string;
  timezone: string;
  currency: string;
  startsAt: string;
  endsAt: string;
  minPriceMinor?: number;
  isOngoing?: boolean;
  isSoldOut?: boolean;
  discountPercent?: number | null;
  hasSpecialDiscount?: boolean;
  venueName: string | null;
  city: string | null;
  country: string | null;
  onlineUrl: boolean;
  bannerUrl: string | null;
  organization: { name: string; verificationStatus: string };
}

interface Announcement {
  id: string;
  title: string;
  body: string;
}

type SortOption = 'upcoming' | 'ongoing' | 'price_asc' | 'price_desc' | 'family' | 'recommended';

const SORT_LABELS: Record<SortOption, string> = {
  upcoming: 'Upcoming',
  ongoing: 'Ongoing Now',
  price_asc: 'Price: Low to High',
  price_desc: 'Price: High to Low',
  family: 'Family',
  recommended: 'Recommended',
};

function toDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatOverlayDate(startsAt: string, endsAt: string, timeZone: string) {
  try {
    const s = new Date(startsAt);
    const e = new Date(endsAt);
    const dayFmt = new Intl.DateTimeFormat('en-US', { day: '2-digit', timeZone });
    const monFmt = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone });
    const sDay = dayFmt.format(s);
    const sMon = monFmt.format(s);
    const eDay = dayFmt.format(e);
    const eMon = monFmt.format(e);
    const multiDay = sDay !== eDay || sMon !== eMon;
    return { sDay, sMon, eDay, eMon, multiDay };
  } catch {
    return { sDay: '01', sMon: 'Jan', eDay: '01', eMon: 'Jan', multiDay: false };
  }
}

function formatCardSubline(startsAt: string, timeZone: string, venue: string | null, city: string | null, online: boolean) {
  try {
    const s = new Date(startsAt);
    const wk = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone }).format(s);
    const tm = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).format(s);
    const place = venue || city || (online ? 'Online event' : 'Venue TBA');
    return `${wk}, ${tm} • ${place}`;
  } catch {
    return venue || city || 'Venue TBA';
  }
}

export default function HomePage() {
  const [events, setEvents] = useState<PublicEventCard[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [heroVideoEnabled, setHeroVideoEnabled] = useState(true);
  const [heroVideoUrl, setHeroVideoUrl] = useState('/hero-bg.mp4');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Date strip & sort filter state
  const [stripOffsetDays, setStripOffsetDays] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [sortOption, setSortOption] = useState<SortOption>('upcoming');
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const todayKey = useMemo(() => toDayKey(new Date()), []);

  const stripDays = useMemo(() => {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    base.setDate(base.getDate() + stripOffsetDays);
    return Array.from({ length: 13 }, (_, idx) => {
      const d = new Date(base);
      d.setDate(base.getDate() + idx);
      const key = toDayKey(d);
      const dow = d.getDay();
      const isWeekend = dow === 0 || dow === 6;
      const isToday = key === todayKey;
      const label = isToday
        ? 'Today'
        : new Intl.DateTimeFormat('en-US', {
            weekday: dow === 1 || dow === 5 ? 'long' : 'short',
          }).format(d);
      return {
        key,
        dayNum: d.getDate(),
        label,
        isWeekend,
        monthName: new Intl.DateTimeFormat('en-US', { month: 'long' }).format(d),
      };
    });
  }, [stripOffsetDays, todayKey]);

  const activeMonthLabel = stripDays[0]?.monthName ?? '';

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: '1',
        pageSize: '12',
        sort: sortOption,
      });
      if (selectedDate) qs.set('date', selectedDate);
      const ev = await apiFetch<{ items: PublicEventCard[] }>(`/public/events?${qs.toString()}`);
      setEvents(ev.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load events');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, sortOption]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    Promise.all([
      apiFetch<Announcement[]>('/public/announcements').catch(() => []),
      apiFetch<{ heroVideoEnabled?: boolean; heroVideoUrl?: string }>('/public/site-config').catch(
        () => ({ heroVideoEnabled: true, heroVideoUrl: '/hero-bg.mp4' }),
      ),
    ]).then(([ann, siteCfg]) => {
      setAnnouncements(ann);
      setHeroVideoEnabled(siteCfg.heroVideoEnabled !== false);
      if (siteCfg.heroVideoUrl && siteCfg.heroVideoUrl.trim()) {
        setHeroVideoUrl(siteCfg.heroVideoUrl.trim());
      }
    });
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />

      {announcements.length > 0 && (
        <div className="bg-[#0B2472] text-white text-sm py-2.5 px-4 text-center">
          <strong className="mr-2">{announcements[0].title}:</strong>
          <span>{announcements[0].body}</span>
        </div>
      )}

      {/* Hero with cinematic midnight-navy background video */}
      <section className="relative overflow-hidden bg-[#04091A] text-white">
        {heroVideoEnabled && heroVideoUrl && (
          <video
            key={heroVideoUrl}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover motion-reduce:hidden pointer-events-none"
          >
            <source src={heroVideoUrl} />
          </video>
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#04091A]/75 via-[#0B2472]/50 to-[#04091A]/70 pointer-events-none"
        />
        <div className="relative z-10 max-w-6xl mx-auto px-4 py-14 lg:py-20 grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <span className="inline-block text-xs font-semibold uppercase tracking-widest bg-white/15 backdrop-blur-sm px-3 py-1 rounded-full">
              One Platform. Every Event.
            </span>
            <h1 className="text-4xl lg:text-5xl font-bold leading-tight">
              Run international events from registration to gate check-in.
            </h1>
            <p className="text-base lg:text-lg text-white/85 max-w-xl">
              Multi-day schedules, per-event timezones and currencies, custom registration forms,
              and enterprise tenant isolation — built for conferences, concerts, weddings, sports,
              and community gatherings.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/organizer" className="ev-btn-cta">
                Create an event
              </Link>
              <Link
                href="/explore"
                className="ev-btn-secondary !bg-white/10 !text-white !border-white/30 hover:!bg-white/20"
              >
                Explore public events
              </Link>
            </div>
          </div>
          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-white/10 backdrop-blur border border-white/15 p-6 space-y-4">
              <p className="text-sm font-semibold text-white/90">Built for every category</p>
              <div className="flex flex-wrap gap-2">
                {EVENT_CATEGORIES.map((cat) => (
                  <Link
                    key={cat}
                    href={`/explore?category=${cat}`}
                    className="text-xs font-medium px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 transition"
                  >
                    {LABELS.category[cat]}
                  </Link>
                ))}
              </div>
              <p className="text-xs text-white/75 pt-2 border-t border-white/15">
                Every event stores times in UTC and displays both event time and the attendee&apos;s
                local timezone.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Date-Filtered Event Discovery Grid (Upcoming & Ongoing) */}
      <main className="max-w-7xl mx-auto w-full px-4 py-10 flex-1 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Tickets for Concerts, Festivals, and Live Events
            </h2>
            <p className="text-sm text-[var(--ev-muted)] mt-1">{activeMonthLabel}</p>
          </div>
          <Link href="/explore" className="ev-btn-secondary text-xs !min-h-[36px]">
            View all events →
          </Link>
        </div>

        {/* Date Strip + Right-Side Sort/Filter Dropdown */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {/* Calendar jump button */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (dateInputRef.current?.showPicker) {
                    dateInputRef.current.showPicker();
                  } else {
                    dateInputRef.current?.click();
                  }
                }}
                className={`w-11 h-11 rounded-2xl border flex items-center justify-center shadow-sm transition ${
                  selectedDate
                    ? 'border-[var(--ev-blue)] bg-[var(--ev-blue)] text-white'
                    : 'border-[var(--ev-border)] bg-[var(--ev-card)] hover:border-[var(--ev-blue)]'
                }`}
                title="Pick any date"
                aria-label="Pick a date"
              >
                📅
              </button>
              <input
                ref={dateInputRef}
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="sr-only"
                tabIndex={-1}
              />
            </div>

            {/* Previous week chevron */}
            <button
              type="button"
              onClick={() => setStripOffsetDays((d) => Math.max(0, d - 7))}
              disabled={stripOffsetDays === 0}
              aria-label="Previous dates"
              className="w-9 h-11 rounded-2xl border border-[var(--ev-border)] bg-[var(--ev-card)] flex items-center justify-center text-sm font-bold shrink-0 disabled:opacity-35 hover:border-[var(--ev-blue)]"
            >
              ‹
            </button>

            {/* Horizontal 13-day strip */}
            <div className="flex items-center gap-1">
              {stripDays.map((d) => {
                const active = selectedDate === d.key;
                return (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setSelectedDate((prev) => (prev === d.key ? '' : d.key))}
                    className={`min-w-[54px] px-2 py-1.5 rounded-xl text-center transition shrink-0 ${
                      active
                        ? 'bg-[var(--ev-blue)] text-white shadow-sm'
                        : 'hover:bg-[var(--ev-card)]'
                    }`}
                  >
                    <span
                      className={`block text-[11px] font-medium leading-tight ${
                        active
                          ? 'text-white/90'
                          : d.isWeekend
                            ? 'text-[#E11D48]'
                            : 'text-[var(--ev-muted)]'
                      }`}
                    >
                      {d.label}
                    </span>
                    <span className="block text-sm font-bold leading-snug mt-0.5">{d.dayNum}</span>
                  </button>
                );
              })}
            </div>

            {/* Next week chevron */}
            <button
              type="button"
              onClick={() => setStripOffsetDays((d) => d + 7)}
              aria-label="Next dates"
              className="w-9 h-11 rounded-2xl border border-[var(--ev-border)] bg-[var(--ev-card)] flex items-center justify-center text-sm font-bold shrink-0 hover:border-[var(--ev-blue)]"
            >
              ›
            </button>

            {selectedDate && (
              <button
                type="button"
                onClick={() => setSelectedDate('')}
                className="text-xs font-semibold text-[var(--ev-blue)] hover:underline px-2 shrink-0"
              >
                Clear date
              </button>
            )}
          </div>

          {/* Right-side Sort / Filter Dropdown Pill */}
          <div className="flex items-center gap-2 shrink-0 self-start lg:self-auto">
            <label htmlFor="home-sort" className="sr-only">
              Filter and sort events
            </label>
            <div className="relative inline-flex items-center rounded-full border border-[var(--ev-border)] bg-[var(--ev-card)] px-4 h-11 shadow-sm">
              <span aria-hidden="true" className="text-sm mr-2 text-[var(--ev-muted)]">
                ≡
              </span>
              <select
                id="home-sort"
                value={sortOption}
                onChange={(e) => setSortOption(e.target.value as SortOption)}
                className="bg-transparent text-sm font-semibold focus:outline-none pr-2 cursor-pointer"
              >
                {(Object.keys(SORT_LABELS) as SortOption[]).map((key) => (
                  <option key={key} value={key} className="bg-[var(--ev-card)] text-[var(--ev-ink)]">
                    {SORT_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {loading && <LoadingSkeleton rows={4} />}
        {error && <ErrorBanner message={error} onRetry={loadEvents} />}
        {!loading && !error && events.length === 0 && (
          <EmptyState
            message={
              selectedDate
                ? `No upcoming or ongoing events found on ${selectedDate}. Try another date or clear the date filter.`
                : 'No public events are open right now. Create your first event in the Organizer Portal.'
            }
            actionLabel={selectedDate ? 'Show all upcoming events' : 'Create an event'}
            actionHref={selectedDate ? undefined : '/organizer'}
            onAction={selectedDate ? () => setSelectedDate('') : undefined}
          />
        )}

        {/* 4-Column Event Cards matching screenshot proportions */}
        {!loading && !error && events.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {events.map((ev) => {
              const dt = formatOverlayDate(ev.startsAt, ev.endsAt, ev.timezone);
              const priceLabel =
                typeof ev.minPriceMinor === 'number' && ev.minPriceMinor > 0
                  ? `From ${formatMoney(ev.minPriceMinor, ev.currency)}`
                  : 'Free';
              const subline = formatCardSubline(
                ev.startsAt,
                ev.timezone,
                ev.venueName,
                ev.city,
                ev.onlineUrl,
              );

              return (
                <Link
                  key={ev.id}
                  href={`/e/${ev.slug}`}
                  className="group flex flex-col gap-2.5 rounded-2xl transition focus:outline-none"
                >
                  {/* 16:10 Poster Image with Date + Status/Discount Overlays */}
                  <div className="relative aspect-[16/10] w-full rounded-2xl overflow-hidden bg-gradient-to-br from-[#0B2472] via-[#1D3E9E] to-[#6D1FD1] border border-[var(--ev-border)] shadow-sm">
                    {ev.bannerUrl ? (
                      <img
                        src={ev.bannerUrl}
                        alt={ev.title}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-4 text-center">
                        <span className="text-white/90 font-bold text-base line-clamp-2">
                          {ev.title}
                        </span>
                      </div>
                    )}

                    {/* Top-Left Dark Date Overlay */}
                    <div className="absolute top-2.5 left-2.5 bg-black/75 backdrop-blur-sm text-white rounded-xl px-2.5 py-1.5 leading-tight shadow">
                      {dt.multiDay ? (
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <div className="text-center">
                            <span className="block font-extrabold text-xs">{dt.sDay}</span>
                            <span className="block text-[10px] text-white/85">{dt.sMon}</span>
                          </div>
                          <span className="text-white/70">-</span>
                          <div className="text-center">
                            <span className="block font-extrabold text-xs">{dt.eDay}</span>
                            <span className="block text-[10px] text-white/85">{dt.eMon}</span>
                          </div>
                        </div>
                      ) : (
                        <div className="text-center min-w-[44px]">
                          <span className="block font-extrabold text-sm">{dt.sDay}</span>
                          <span className="block text-[10px] text-white/85">{dt.sMon}</span>
                        </div>
                      )}
                    </div>

                    {/* Top-Right Status / Discount Pill */}
                    {ev.isSoldOut ? (
                      <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-[#D92D20] text-white text-[11px] font-bold shadow">
                        Sold Out
                      </span>
                    ) : ev.isOngoing ? (
                      <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-[#12945A] text-white text-[11px] font-bold shadow">
                        ● Ongoing
                      </span>
                    ) : ev.discountPercent && ev.discountPercent > 0 ? (
                      <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-[#C026D3] text-white text-[11px] font-bold shadow">
                        -{ev.discountPercent}%
                      </span>
                    ) : ev.hasSpecialDiscount ? (
                      <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-[#C026D3] text-white text-[11px] font-bold shadow">
                        Discount
                      </span>
                    ) : null}
                  </div>

                  {/* Card Footer: Title + Price on Row 1, Day/Time/Venue on Row 2 */}
                  <div className="px-0.5 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-sm leading-snug line-clamp-2 group-hover:text-[var(--ev-blue)] transition">
                        {ev.title}
                      </h3>
                      <span className="text-sm font-bold text-[var(--ev-blue)] whitespace-nowrap shrink-0">
                        {priceLabel}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--ev-muted)] truncate">{subline}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>

      <footer className="border-t border-[var(--ev-border)] bg-[var(--ev-card)] py-6 text-center text-xs text-[var(--ev-muted)]">
        <div className="max-w-6xl mx-auto px-4 space-y-1">
          <p>Evlentia · One Platform. Every Event. · English (International)</p>
          <p>
            Hosting an event?{' '}
            <Link href="/organizer" className="text-[var(--ev-blue)] hover:underline">
              Open Organizer Portal →
            </Link>
          </p>
        </div>
      </footer>
    </div>
  );
}
