'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { EVENT_CATEGORIES, formatRange, LABELS, type EventCategory } from '@eventora/contracts';
import { PublicHeader } from '@/components/shell';
import { EmptyState, ErrorBanner, LoadingSkeleton, StatusBadge } from '@/components/states';
import { apiFetch } from '@/lib/api';

interface PublicEventCard {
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
  organization: { name: string; verificationStatus: string };
}

interface Announcement {
  id: string;
  title: string;
  body: string;
}

export default function HomePage() {
  const [events, setEvents] = useState<PublicEventCard[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [heroVideoEnabled, setHeroVideoEnabled] = useState(true);
  const [heroVideoUrl, setHeroVideoUrl] = useState('/hero-bg.mp4');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ev, ann, siteCfg] = await Promise.all([
        apiFetch<{ items: PublicEventCard[] }>('/public/events?page=1&pageSize=6'),
        apiFetch<Announcement[]>('/public/announcements').catch(() => []),
        apiFetch<{ heroVideoEnabled?: boolean; heroVideoUrl?: string }>('/public/site-config').catch(
          () => ({ heroVideoEnabled: true, heroVideoUrl: '/hero-bg.mp4' }),
        ),
      ]);
      setEvents(ev.items);
      setAnnouncements(ann);
      setHeroVideoEnabled(siteCfg.heroVideoEnabled !== false);
      if (siteCfg.heroVideoUrl && siteCfg.heroVideoUrl.trim()) {
        setHeroVideoUrl(siteCfg.heroVideoUrl.trim());
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load events');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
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
        <div className="relative z-10 max-w-6xl mx-auto px-4 py-16 lg:py-24 grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <span className="inline-block px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm text-xs font-semibold tracking-wide uppercase">
              One Platform. Every Event.
            </span>
            <h1 className="text-3xl sm:text-5xl font-bold leading-tight drop-shadow-sm">
              Run international events from registration to gate check-in.
            </h1>
            <p className="text-white/90 text-base sm:text-lg max-w-xl">
              Multi-day schedules, per-event timezones and currencies, custom registration forms,
              and enterprise tenant isolation — built for conferences, concerts, weddings, sports,
              and community gatherings.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <a href="/organizer/events/new" className="ev-btn-cta">
                Create an event
              </a>
              <Link
                href="/explore"
                className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-[10px] border border-white/40 font-semibold hover:bg-white/10 backdrop-blur-sm"
              >
                Explore public events
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-white/10 backdrop-blur border border-white/20 p-6 space-y-4">
              <h2 className="font-semibold text-lg">Built for every category</h2>
              <div className="flex flex-wrap gap-2">
                {EVENT_CATEGORIES.map((cat) => (
                  <Link
                    key={cat}
                    href={`/explore?category=${cat}`}
                    className="px-3 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-medium min-h-[36px] inline-flex items-center"
                  >
                    {LABELS.category[cat]}
                  </Link>
                ))}
              </div>
              <p className="text-xs text-white/75 pt-2">
                Every event stores times in UTC and displays both event time and the attendee&apos;s
                local timezone.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Upcoming events */}
      <main className="max-w-6xl w-full mx-auto px-4 py-12 flex-1 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold">Upcoming public events</h2>
            <p className="text-sm text-[var(--ev-muted)]">
              Open events currently accepting registrations
            </p>
          </div>
          <Link href="/explore" className="ev-btn-secondary text-sm">
            View all events
          </Link>
        </div>

        {loading && <LoadingSkeleton rows={3} />}
        {error && <ErrorBanner message={error} onRetry={load} />}
        {!loading && !error && events.length === 0 && (
          <EmptyState
            message="No public events have been published yet."
            actionLabel="Publish the first event"
            actionHref="/organizer/events/new"
          />
        )}

        {!loading && !error && events.length > 0 && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {events.map((ev) => (
              <Link
                key={ev.id}
                href={`/e/${ev.slug}`}
                className="ev-card overflow-hidden flex flex-col hover:border-[var(--ev-blue)] transition"
              >
                <div className="h-40 bg-gradient-to-br from-[#0B2472] to-[#0A6CF0] relative">
                  {ev.bannerUrl && (
                    <img
                      src={ev.bannerUrl}
                      alt={ev.title}
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute top-3 left-3">
                    <StatusBadge status={ev.status} />
                  </div>
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--ev-purple)] uppercase tracking-wide">
                      {LABELS.category[ev.category]}
                    </p>
                    <h3 className="font-bold text-lg line-clamp-2">{ev.title}</h3>
                    {ev.summary && (
                      <p className="text-sm text-[var(--ev-muted)] line-clamp-2">{ev.summary}</p>
                    )}
                  </div>
                  <div className="text-xs text-[var(--ev-muted)] space-y-1 pt-2 border-t border-[var(--ev-border)]">
                    <p className="font-medium text-[var(--ev-navy)] dark:text-white">
                      {formatRange(ev.startsAt, ev.endsAt, ev.timezone)}
                    </p>
                    <p>
                      {[ev.venueName, ev.city, ev.country].filter(Boolean).join(', ') ||
                        (ev.onlineUrl ? 'Online event' : 'Location TBA')}
                    </p>
                    <p>By {ev.organization.name}</p>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>

      <footer className="border-t border-[var(--ev-border)] py-8 px-4 text-center text-xs text-[var(--ev-muted)] space-y-2">
        <p>Evlentia · One Platform. Every Event. · English (International)</p>
        <p>
          Hosting an event?{' '}
          <a
            href="/organizer"
            className="text-[var(--ev-blue)] font-semibold hover:underline"
          >
            Open Organizer Portal →
          </a>
        </p>
      </footer>
    </div>
  );
}
