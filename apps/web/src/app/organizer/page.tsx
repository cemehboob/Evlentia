'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  COUNTRY_CODES,
  countryName,
  DEFAULT_CURRENCIES,
  formatRange,
  LABELS,
  type EventCategory,
} from '@eventora/contracts';
import { OrganizerShell } from '@/components/shell';
import { EmptyState, ErrorBanner, LoadingSkeleton, StatusBadge } from '@/components/states';
import { useAuth } from '@/components/auth-provider';
import { apiFetch } from '@/lib/api';

interface OrgEvent {
  id: string;
  title: string;
  slug: string;
  category: EventCategory;
  visibility: string;
  status: string;
  timezone: string;
  startsAt: string;
  endsAt: string;
  _count: { sessions: number; attendees: number };
}

export default function OrganizerDashboardPage() {
  const { user, memberships, loading: authLoading, refresh } = useAuth();
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [events, setEvents] = useState<OrgEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // First-org creation form
  const [orgName, setOrgName] = useState('');
  const [country, setCountry] = useState('US');
  const [currency, setCurrency] = useState('USD');
  const [creatingOrg, setCreatingOrg] = useState(false);

  useEffect(() => {
    if (memberships.length > 0 && !selectedOrgId) {
      setSelectedOrgId(memberships[0].organization.id);
    }
  }, [memberships, selectedOrgId]);

  const loadEvents = useCallback(async () => {
    if (!selectedOrgId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ total: number; items: OrgEvent[] }>(
        `/orgs/${selectedOrgId}/events?page=1&pageSize=20`,
      );
      setEvents(res.items);
      setTotal(res.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load events');
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const createOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingOrg(true);
    setError(null);
    try {
      const created = await apiFetch<{ id: string }>('/orgs', {
        method: 'POST',
        json: { name: orgName, country, currency },
      });
      await refresh();
      setSelectedOrgId(created.id);
      setOrgName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create organization');
    } finally {
      setCreatingOrg(false);
    }
  };

  const currentOrg = memberships.find((m) => m.organization.id === selectedOrgId)?.organization;

  return (
    <OrganizerShell
      title="Organizer dashboard"
      actions={
        selectedOrgId ? (
          <Link href={`/organizer/events/new?orgId=${selectedOrgId}`} className="ev-btn-cta text-sm">
            + New event
          </Link>
        ) : null
      }
    >
      {authLoading && <LoadingSkeleton rows={3} />}

      {!authLoading && !user && (
        <EmptyState
          message="Sign in to create and manage your events."
          actionLabel="Sign in"
          actionHref="/auth/login"
        />
      )}

      {!authLoading && user && memberships.length === 0 && (
        <div className="ev-card p-6 max-w-lg mx-auto space-y-4">
          <h2 className="text-xl font-bold">Create your organization</h2>
          <p className="text-sm text-[var(--ev-muted)]">
            Every event belongs to an organization. Set up your organizer workspace to publish your
            first event.
          </p>
          {error && <ErrorBanner message={error} />}
          <form onSubmit={createOrg} className="space-y-4">
            <div>
              <label htmlFor="org-name" className="block text-sm font-medium mb-1">
                Organization name
              </label>
              <input
                id="org-name"
                className="ev-input"
                placeholder="e.g. Horizon Events Ltd"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                required
              />
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="org-country" className="block text-sm font-medium mb-1">
                  Country
                </label>
                <select
                  id="org-country"
                  className="ev-input"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c} value={c}>
                      {countryName(c)} ({c})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="org-currency" className="block text-sm font-medium mb-1">
                  Default currency
                </label>
                <select
                  id="org-currency"
                  className="ev-input"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  {DEFAULT_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button type="submit" disabled={creatingOrg} className="ev-btn-cta w-full">
              {creatingOrg ? 'Creating...' : 'Create organization'}
            </button>
          </form>
        </div>
      )}

      {!authLoading && user && memberships.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 ev-card p-4">
            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="org-switch" className="text-sm font-medium text-[var(--ev-muted)]">
                Organization:
              </label>
              <select
                id="org-switch"
                className="ev-input !w-auto min-w-[220px]"
                value={selectedOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
              >
                {memberships.map((m) => (
                  <option key={m.organization.id} value={m.organization.id}>
                    {m.organization.name} ({m.role})
                  </option>
                ))}
              </select>
              {currentOrg && <StatusBadge status={currentOrg.verificationStatus} />}
            </div>
            <Link
              href={`/organizer/organization?orgId=${selectedOrgId}`}
              className="text-sm text-[var(--ev-blue)] font-medium hover:underline"
            >
              Manage team &amp; verification →
            </Link>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="ev-card p-5">
              <p className="text-xs uppercase text-[var(--ev-muted)] font-semibold">Events</p>
              <p className="text-3xl font-bold mt-1">{total}</p>
            </div>
            <div className="ev-card p-5">
              <p className="text-xs uppercase text-[var(--ev-muted)] font-semibold">Live</p>
              <p className="text-3xl font-bold mt-1 text-[#12945A]">
                {events.filter((e) => ['PUBLISHED', 'SALES_OPEN'].includes(e.status)).length}
              </p>
            </div>
            <div className="ev-card p-5 col-span-2 lg:col-span-1">
              <p className="text-xs uppercase text-[var(--ev-muted)] font-semibold">
                Total registrations
              </p>
              <p className="text-3xl font-bold mt-1 text-[var(--ev-blue)]">
                {events.reduce((sum, e) => sum + e._count.attendees, 0)}
              </p>
            </div>
          </div>

          {error && <ErrorBanner message={error} onRetry={loadEvents} />}
          {loading && <LoadingSkeleton rows={3} />}

          {!loading && !error && events.length === 0 && (
            <EmptyState
              message="No events in this organization yet."
              actionLabel="Create your first event"
              actionHref={`/organizer/events/new?orgId=${selectedOrgId}`}
            />
          )}

          {!loading && !error && events.length > 0 && (
            <>
              {/* Mobile cards (< 1024px) */}
              <div className="lg:hidden space-y-3">
                {events.map((ev) => (
                  <Link
                    key={ev.id}
                    href={`/organizer/events/${ev.id}?orgId=${selectedOrgId}`}
                    className="ev-card p-4 block space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold">{ev.title}</h3>
                      <StatusBadge status={ev.status} />
                    </div>
                    <p className="text-xs text-[var(--ev-muted)]">
                      {formatRange(ev.startsAt, ev.endsAt, ev.timezone)}
                    </p>
                    <p className="text-xs text-[var(--ev-muted)]">
                      {ev._count.sessions} session(s) · {ev._count.attendees} registered ·{' '}
                      {ev.visibility}
                    </p>
                  </Link>
                ))}
              </div>

              {/* Desktop table (>= 1024px) */}
              <div className="hidden lg:block ev-card overflow-hidden">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[var(--ev-surface)] border-b border-[var(--ev-border)] text-xs uppercase text-[var(--ev-muted)]">
                    <tr>
                      <th className="px-5 py-3">Event</th>
                      <th className="px-5 py-3">Schedule</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Visibility</th>
                      <th className="px-5 py-3">Registrations</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ev-border)]">
                    {events.map((ev) => (
                      <tr key={ev.id} className="hover:bg-[var(--ev-surface)]/50">
                        <td className="px-5 py-4">
                          <p className="font-semibold">{ev.title}</p>
                          <p className="text-xs text-[var(--ev-muted)]">
                            {LABELS.category[ev.category]} · {ev._count.sessions} session(s)
                          </p>
                        </td>
                        <td className="px-5 py-4 text-xs">
                          {formatRange(ev.startsAt, ev.endsAt, ev.timezone)}
                        </td>
                        <td className="px-5 py-4">
                          <StatusBadge status={ev.status} />
                        </td>
                        <td className="px-5 py-4 text-xs">{ev.visibility}</td>
                        <td className="px-5 py-4 font-semibold">{ev._count.attendees}</td>
                        <td className="px-5 py-4 text-right space-x-3">
                          <Link
                            href={`/organizer/events/${ev.id}?orgId=${selectedOrgId}`}
                            className="text-[var(--ev-blue)] font-semibold hover:underline"
                          >
                            Manage
                          </Link>
                          <Link
                            href={`/e/${ev.slug}`}
                            className="text-[var(--ev-muted)] hover:underline"
                          >
                            Public page
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </OrganizerShell>
  );
}
