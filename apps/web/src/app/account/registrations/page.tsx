'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatRange } from '@eventora/contracts';
import { PublicHeader } from '@/components/shell';
import { EmptyState, ErrorBanner, LoadingSkeleton, StatusBadge } from '@/components/states';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';

interface MyReg {
  id: string;
  reference: string;
  status: string;
  createdAt: string;
  event: {
    id: string;
    title: string;
    slug: string;
    timezone: string;
    startsAt: string;
    endsAt: string;
    venueName: string | null;
    city: string | null;
    organization: { name: string };
  };
  sessions: { id: string; name: string; startsAt: string; endsAt: string }[];
  pass?: {
    serial: string;
    categoryName: string;
    ticketStatus: string;
    paymentMethod: string;
    paymentStatus: string;
    totalMinor: number;
    currency: string;
    qrImageUrl: string;
  } | null;
}

export default function MyRegistrationsPage() {
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<MyReg[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<MyReg[]>('/public/me/registrations');
      setItems(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load your registrations');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading && user) load();
    else if (!authLoading) setLoading(false);
  }, [authLoading, user]);

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />
      <main className="flex-1 max-w-5xl mx-auto w-full px-4 py-8 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-2xl font-bold">My registrations</h1>
        </div>
      {!authLoading && !user && (
        <EmptyState
          message="Sign in to view all your event registrations."
          actionLabel="Sign in"
          actionHref="/auth/login"
        />
      )}
      {loading && <LoadingSkeleton rows={3} />}
      {error && <ErrorBanner message={error} onRetry={load} />}
      {!loading && user && !error && items.length === 0 && (
        <EmptyState
          message="You haven't registered for any events yet."
          actionLabel="Explore events"
          actionHref="/explore"
        />
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        {items.map((reg) => (
          <div key={reg.id} className="ev-card p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <Link
                  href={`/e/${reg.event.slug}`}
                  className="font-bold text-lg hover:text-[var(--ev-blue)]"
                >
                  {reg.event.title}
                </Link>
                <p className="text-xs text-[var(--ev-muted)]">By {reg.event.organization.name}</p>
              </div>
              <StatusBadge status={reg.status} />
            </div>
            <div className="flex items-start justify-between gap-3">
              <div className="text-sm space-y-1">
                <p>
                  Reference: <code className="font-mono font-bold">{reg.reference}</code>
                </p>
                {reg.pass && (
                  <p className="text-xs">
                    Pass: <code className="font-mono font-semibold">{reg.pass.serial}</code> ·{' '}
                    {reg.pass.categoryName} ({reg.pass.paymentStatus})
                  </p>
                )}
                <p className="text-xs text-[var(--ev-muted)]">
                  {formatRange(reg.event.startsAt, reg.event.endsAt, reg.event.timezone)}
                </p>
                <p className="text-xs text-[var(--ev-muted)]">
                  Sessions: {reg.sessions.map((s) => s.name).join(', ')}
                </p>
                <div className="pt-2">
                  <Link href={`/pass/${reg.reference}`} className="ev-btn-primary text-xs !min-h-[36px]">
                    Open QR Pass
                  </Link>
                </div>
              </div>
              {reg.pass?.qrImageUrl && (
                <img
                  src={reg.pass.qrImageUrl}
                  alt={`QR ${reg.pass.serial}`}
                  className="w-24 h-24 rounded-lg border bg-white p-1 shrink-0"
                />
              )}
            </div>
          </div>
        ))}
      </div>
      </main>
    </div>
  );
}
