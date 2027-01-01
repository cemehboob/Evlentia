'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  COUNTRY_CODES,
  countryName,
  formatMoney,
  formatRange,
  LABELS,
  type CustomFieldType,
  type EventCategory,
  type PaymentMethod,
} from '@eventora/contracts';
import { PublicHeader } from '@/components/shell';
import { ErrorBanner, LoadingSkeleton, StatusBadge } from '@/components/states';
import { ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';

interface SessionItem {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  registeredCount: number;
  remainingCapacity: number | null;
}

interface CustomFieldItem {
  id: string;
  label: string;
  type: CustomFieldType;
  required: boolean;
  options: string[] | null;
}

interface TicketCategoryItem {
  id: string;
  name: string;
  priceMinor: number;
  capacity: number;
  sold: number;
  remaining: number;
  admitCount: number;
  maxPerOrder: number;
  audience?: string | null;
}

const AUDIENCE_BADGE: Record<string, { label: string; cls: string }> = {
  STUDENT: { label: 'Student Discount', cls: 'bg-[#12945A]/15 text-[#12945A]' },
  VIP: { label: 'VIP', cls: 'bg-[#6D1FD1]/15 text-[#6D1FD1]' },
  EARLY_BIRD: { label: 'Early Bird', cls: 'bg-[#FF9A00]/20 text-[#9A5B00]' },
  GROUP: { label: 'Group', cls: 'bg-[#0A6CF0]/15 text-[#0A6CF0]' },
  MEMBER: { label: 'Member', cls: 'bg-blue-100 text-blue-900 dark:bg-blue-500/25 dark:text-blue-200' },
};

interface PublicEventDetail {
  locked: boolean;
  id?: string;
  title: string;
  slug: string;
  summary?: string | null;
  description?: string | null;
  category: EventCategory;
  status?: string;
  timezone?: string;
  currency?: string;
  startsAt?: string;
  endsAt?: string;
  postponedFrom?: string | null;
  cancelledReason?: string | null;
  capacity?: number | null;
  remainingCapacity?: number | null;
  venueName?: string | null;
  addressLine?: string | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  onlineUrl?: string | null;
  mapUrl?: string | null;
  bannerUrl?: string | null;
  gallery?: string[];
  policies?: string | null;
  organization: { name: string; verificationStatus?: string; contactEmail?: string | null };
  registrationSettings?: {
    duplicateRule: string;
    requireEmail: boolean;
    requireMobile: boolean;
    requireAccount: boolean;
  };
  paymentSettings?: {
    allowCash: boolean;
    allowOnline: boolean;
    cashInstructions: string;
  };
  ticketCategories?: TicketCategoryItem[];
  sessions?: SessionItem[];
  customFields?: CustomFieldItem[];
}

export function EventPageClient({ slug }: { slug: string }) {
  const { user } = useAuth();
  const [event, setEvent] = useState<PublicEventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Password unlock state
  const [unlockToken, setUnlockToken] = useState<string | null>(null);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // Registration & payment form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [selectedSessions, setSelectedSessions] = useState<string[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    message: string;
    existingReference?: string;
    existingCount?: number;
  } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [favorited, setFavorited] = useState(false);
  const [reviews, setReviews] = useState<{
    average: number;
    count: number;
    items: { id: string; rating: number; comment: string | null; authorName: string; createdAt: string }[];
  }>({ average: 0, count: 0, items: [] });
  const [myRating, setMyRating] = useState(5);
  const [myComment, setMyComment] = useState('');
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [wlName, setWlName] = useState('');
  const [wlEmail, setWlEmail] = useState('');
  const [wlNotice, setWlNotice] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    reference: string;
    name: string;
    email?: string | null;
    mobile?: string | null;
    pass: {
      serial: string;
      categoryName: string;
      admitCount: number;
      ticketStatus: string;
      paymentMethod: string;
      paymentStatus: string;
      totalMinor: number;
      currency: string;
      cashInstructions: string | null;
      qrDataUrl: string;
      qrImageUrl: string;
      passUrl: string;
      passToken?: string;
    };
    sessions: { id: string; name: string }[];
  } | null>(null);

  // Viewer local timezone (show when different from event timezone)
  const [viewerTz, setViewerTz] = useState<string | null>(null);
  const [activePhoto, setActivePhoto] = useState<string | null>(null);
  const [descExpanded, setDescExpanded] = useState(false);

  useEffect(() => {
    setViewerTz(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);

  useEffect(() => {
    if (user) {
      if (!name) setName(user.name);
      if (!email) setEmail(user.email);
      if (!mobile && user.mobile) setMobile(user.mobile);
    }
  }, [user, name, email, mobile]);

  const load = useCallback(
    async (token?: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const headers: Record<string, string> = {};
        const tok = token ?? unlockToken;
        if (tok) headers['X-Event-Unlock'] = tok;
        const data = await apiFetch<PublicEventDetail>(`/public/events/${slug}`, { headers });
        setEvent(data);
        if (!data.locked && data.sessions && data.sessions.length > 0) {
          setSelectedSessions((prev) =>
            prev.length > 0 ? prev : [data.sessions![0].id],
          );
        }
        if (!data.locked && data.ticketCategories && data.ticketCategories.length > 0) {
          setCart((prev) => {
            if (Object.values(prev).some((q) => q > 0)) return prev;
            const firstAvailable = data.ticketCategories!.find((c) => c.remaining > 0) ?? data.ticketCategories![0];
            return firstAvailable && firstAvailable.remaining > 0 ? { [firstAvailable.id]: 1 } : {};
          });
        }
        if (!data.locked && data.paymentSettings) {
          if (!data.paymentSettings.allowCash && data.paymentSettings.allowOnline) {
            setPaymentMethod('ONLINE_SANDBOX');
          }
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unable to load event');
      } finally {
        setLoading(false);
      }
    },
    [slug, unlockToken],
  );

  useEffect(() => {
    load();
    apiFetch(`/public/events/${slug}/track`, {
      method: 'POST',
      json: { eventType: 'PAGE_VIEW', channel: 'web' },
    }).catch(() => {});
  }, [load, slug]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    try {
      const res = await apiFetch<{ unlockToken: string }>(`/public/events/${slug}/unlock`, {
        method: 'POST',
        json: { password: unlockPassword },
      });
      setUnlockToken(res.unlockToken);
      await load(res.unlockToken);
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Incorrect password');
    }
  };

  const toggleSession = (id: string) => {
    setSelectedSessions((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const cartItems = (event?.ticketCategories ?? [])
    .map((cat) => ({ cat, quantity: cart[cat.id] ?? 0 }))
    .filter((entry) => entry.quantity > 0);
  const totalTicketsInCart = cartItems.reduce((sum, entry) => sum + entry.quantity, 0);
  const totalMinor = cartItems.reduce(
    (sum, entry) => sum + entry.cat.priceMinor * entry.quantity,
    0,
  );
  const selectedCategory = cartItems[0]?.cat ?? event?.ticketCategories?.[0] ?? null;

  const updateCartQty = (catId: string, nextQty: number, maxAllowed: number) => {
    const clamped = Math.max(0, Math.min(maxAllowed, nextQty));
    setCart((prev) => ({ ...prev, [catId]: clamped }));
  };

  const submitRegistration = async (confirmDuplicate = false) => {
    if (event?.ticketCategories && event.ticketCategories.length > 0 && cartItems.length === 0) {
      setFormError('Please add at least one ticket to your cart.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    setDuplicatePrompt(null);
    setFieldErrors({});
    try {
      const headers: Record<string, string> = {};
      if (unlockToken) headers['X-Event-Unlock'] = unlockToken;
      const res = await apiFetch<{
        reference: string;
        name: string;
        email?: string | null;
        mobile?: string | null;
        pass: {
          serial: string;
          categoryName: string;
          admitCount: number;
          ticketStatus: string;
          paymentMethod: string;
          paymentStatus: string;
          totalMinor: number;
          currency: string;
          cashInstructions: string | null;
          qrDataUrl: string;
          qrImageUrl: string;
          passUrl: string;
        };
        sessions: { id: string; name: string }[];
      }>(`/public/events/${slug}/register`, {
        method: 'POST',
        headers,
        json: {
          name,
          email: email.trim() || null,
          mobile: mobile.trim() || null,
          sessionIds: selectedSessions,
          categoryId: selectedCategory?.id ?? null,
          quantity: totalTicketsInCart || 1,
          items:
            cartItems.length > 0
              ? cartItems.map((entry) => ({
                  categoryId: entry.cat.id,
                  quantity: entry.quantity,
                }))
              : undefined,
          paymentMethod: totalMinor > 0 ? paymentMethod : 'FREE',
          confirmDuplicate,
          answers,
          consent,
        },
      });
      setConfirmation(res);
      await load();
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.data?.code === 'ALREADY_REGISTERED_CONFIRM'
      ) {
        setDuplicatePrompt({
          message:
            (err.data.message as string) ||
            'You are already registered for this event. Do you still want to purchase another ticket?',
          existingReference: err.data.existingReference as string | undefined,
          existingCount: err.data.existingCount as number | undefined,
        });
      } else if (err instanceof ApiError) {
        setFormError(err.message);
        if (err.fields) setFieldErrors(err.fields);
      } else {
        setFormError('Registration failed. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitRegistration(false);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />

      <main className="max-w-5xl w-full mx-auto px-4 py-8 flex-1 space-y-6">
        {loading && <LoadingSkeleton rows={4} />}
        {error && <ErrorBanner message={error} onRetry={() => load()} />}

        {!loading && event?.locked && (
          <div className="ev-card p-8 max-w-md mx-auto space-y-4">
            <h1 className="text-2xl font-bold">{event.title}</h1>
            <p className="text-sm text-[var(--ev-muted)]">
              This event is password protected. Enter the access password provided by{' '}
              <strong>{event.organization.name}</strong>.
            </p>
            {unlockError && <ErrorBanner message={unlockError} />}
            <form onSubmit={handleUnlock} className="space-y-4">
              <div>
                <label htmlFor="ev-pw" className="block text-sm font-medium mb-1">
                  Event password
                </label>
                <input
                  id="ev-pw"
                  type="password"
                  className="ev-input"
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="ev-btn-primary w-full">
                Unlock event
              </button>
            </form>
          </div>
        )}

        {!loading && event && !event.locked && (
          <>
            {/* JSON-LD search metadata */}
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: JSON.stringify({
                  '@context': 'https://schema.org',
                  '@type': 'Event',
                  name: event.title,
                  description: event.summary ?? event.description ?? undefined,
                  startDate: event.startsAt,
                  endDate: event.endsAt,
                  organizer: { '@type': 'Organization', name: event.organization.name },
                  location: event.venueName
                    ? { '@type': 'Place', name: event.venueName }
                    : event.onlineUrl
                      ? { '@type': 'VirtualLocation', url: event.onlineUrl }
                      : undefined,
                }),
              }}
            />

            {/* Poster + Sample Pictures Gallery */}
            {(event.bannerUrl || (event.gallery && event.gallery.length > 0)) && (() => {
              const allPhotos = [
                ...(event.bannerUrl ? [event.bannerUrl] : []),
                ...(event.gallery ?? []),
              ];
              const mainPhoto = activePhoto && allPhotos.includes(activePhoto) ? activePhoto : allPhotos[0];
              return (
                <div className="space-y-3">
                  <div className="rounded-2xl overflow-hidden border border-[var(--ev-border)] bg-[#0B2472] aspect-[16/9] max-h-[420px] w-full">
                    <img
                      src={mainPhoto}
                      alt={event.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {allPhotos.length > 1 && (
                    <div className="flex gap-2.5 overflow-x-auto pb-1">
                      {allPhotos.map((photo, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setActivePhoto(photo)}
                          className={`shrink-0 w-28 aspect-[16/10] rounded-xl overflow-hidden border-2 transition ${
                            mainPhoto === photo
                              ? 'border-[var(--ev-blue)] ring-2 ring-[var(--ev-blue)]/40'
                              : 'border-[var(--ev-border)] opacity-75 hover:opacity-100'
                          }`}
                        >
                          <img src={photo} alt={`${event.title} photo ${idx + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="grid lg:grid-cols-12 gap-8 items-start">
              {/* Event details */}
              <div className="lg:col-span-7 space-y-6">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-[var(--ev-purple)]">
                        {LABELS.category[event.category]}
                      </span>
                      {event.status && <StatusBadge status={event.status} />}
                    </div>
                    {user && (
                      <button
                        type="button"
                        onClick={async () => {
                          const next = !favorited;
                          try {
                            await apiFetch(`/public/events/${slug}/favorite`, {
                              method: next ? 'POST' : 'DELETE',
                            });
                            setFavorited(next);
                          } catch {}
                        }}
                        className="ev-btn-secondary text-xs !py-1.5"
                      >
                        {favorited ? '♥ Saved' : '♡ Save event'}
                      </button>
                    )}
                  </div>
                  <h1 className="text-3xl font-bold">{event.title}</h1>
                  <p className="text-sm text-[var(--ev-muted)]">
                    Hosted by <strong>{event.organization.name}</strong>
                    {event.organization.verificationStatus === 'VERIFIED' && (
                      <span className="ml-2 text-[#12945A] font-semibold">✓ Verified organizer</span>
                    )}
                  </p>
                </div>

                {event.status === 'POSTPONED' && (
                  <div className="rounded-xl border border-[#6D1FD1]/40 bg-[#6D1FD1]/10 p-4 text-sm">
                    <strong>Event postponed.</strong> The schedule below reflects the updated dates.
                  </div>
                )}

                {event.status === 'CANCELLED' && (
                  <div className="rounded-xl border border-[#C62828]/40 bg-[#C62828]/10 p-4 text-sm text-[#C62828]">
                    <strong>Event cancelled.</strong>{' '}
                    {event.cancelledReason ?? 'Contact the organizer for details.'}
                  </div>
                )}

                {/* Time & location card */}
                <div className="ev-card p-5 space-y-4">
                  <div>
                    <h2 className="text-xs font-semibold uppercase text-[var(--ev-muted)]">
                      Date &amp; time ({event.timezone})
                    </h2>
                    <p className="font-semibold mt-1">
                      {event.startsAt && event.endsAt && event.timezone
                        ? formatRange(event.startsAt, event.endsAt, event.timezone)
                        : 'TBA'}
                    </p>
                    {viewerTz && event.timezone && viewerTz !== event.timezone && event.startsAt && event.endsAt && (
                      <p className="text-xs text-[var(--ev-muted)] mt-1">
                        Your local time ({viewerTz}):{' '}
                        {formatRange(event.startsAt, event.endsAt, viewerTz)}
                      </p>
                    )}
                  </div>

                  <div className="border-t border-[var(--ev-border)] pt-3">
                    <h2 className="text-xs font-semibold uppercase text-[var(--ev-muted)]">
                      Location
                    </h2>
                    {event.venueName || event.city ? (
                      <div className="mt-1 space-y-1">
                        <p className="font-semibold">{event.venueName ?? event.city}</p>
                        <p className="text-sm text-[var(--ev-muted)]">
                          {[
                            event.addressLine,
                            event.city,
                            event.region,
                            event.country ? countryName(event.country) : null,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </p>
                        {event.mapUrl && (
                          <a
                            href={event.mapUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sm text-[var(--ev-blue)] underline inline-block pt-1"
                          >
                            Open in map
                          </a>
                        )}
                      </div>
                    ) : event.onlineUrl ? (
                      <p className="mt-1 text-sm">
                        Online event · link shared upon registration
                      </p>
                    ) : (
                      <p className="mt-1 text-sm text-[var(--ev-muted)]">To be announced</p>
                    )}
                  </div>
                </div>

                {/* About / Expandable Description */}
                {event.description && (
                  <section id="event-description" className="ev-card p-6 space-y-3">
                    <h2 className="text-xl font-bold">Description</h2>
                    <p
                      className={`whitespace-pre-line text-sm leading-relaxed ${
                        !descExpanded && event.description.length > 360 ? 'line-clamp-6' : ''
                      }`}
                    >
                      {event.description}
                    </p>
                    {event.description.length > 360 && (
                      <button
                        type="button"
                        onClick={() => setDescExpanded((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[var(--ev-border)] bg-[var(--ev-surface)] text-xs font-semibold hover:border-[var(--ev-blue)]"
                      >
                        {descExpanded ? 'Show less ⌃' : 'Read more ⌄'}
                      </button>
                    )}
                  </section>
                )}

                {/* Address & Embedded Free Google Map */}
                {(event.latitude != null && event.longitude != null) ||
                event.venueName ||
                event.addressLine ||
                event.city ? (
                  <section id="event-map" className="ev-card p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-base font-bold">Address</h2>
                        <p className="text-sm text-[var(--ev-muted)] mt-0.5">
                          {[
                            event.venueName,
                            event.addressLine,
                            event.city,
                            event.region,
                            event.country ? countryName(event.country) : null,
                          ]
                            .filter(Boolean)
                            .join(', ') || `${event.latitude}, ${event.longitude}`}
                        </p>
                      </div>
                      <a
                        href={
                          event.latitude != null && event.longitude != null
                            ? `https://www.google.com/maps/search/?api=1&query=${event.latitude},${event.longitude}`
                            : event.mapUrl ||
                              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                                [event.venueName, event.addressLine, event.city, event.country]
                                  .filter(Boolean)
                                  .join(', '),
                              )}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0B2472] text-white text-xs font-bold hover:opacity-90 shrink-0"
                      >
                        🗺 View on map ↗
                      </a>
                    </div>
                    <div className="rounded-2xl overflow-hidden border border-[var(--ev-border)] h-72 w-full bg-[var(--ev-surface)]">
                      <iframe
                        title="Event Venue Google Map"
                        src={`https://maps.google.com/maps?q=${encodeURIComponent(
                          event.latitude != null && event.longitude != null
                            ? `${event.latitude},${event.longitude}`
                            : [event.venueName, event.addressLine, event.city, event.country]
                                .filter(Boolean)
                                .join(', '),
                        )}&z=15&output=embed`}
                        className="w-full h-full border-0"
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                      />
                    </div>
                  </section>
                ) : null}

                {/* Schedule */}
                {event.sessions && event.sessions.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-xl font-bold">Schedule</h2>
                    <div className="space-y-2">
                      {event.sessions.map((s) => (
                        <div key={s.id} className="ev-card p-4 flex flex-wrap justify-between gap-2">
                          <div>
                            <p className="font-semibold">{s.name}</p>
                            <p className="text-xs text-[var(--ev-muted)]">
                              {formatRange(s.startsAt, s.endsAt, event.timezone ?? 'UTC')}
                            </p>
                          </div>
                          {s.remainingCapacity !== null && (
                            <span className="text-xs font-medium text-[var(--ev-muted)]">
                              {s.remainingCapacity > 0
                                ? `${s.remainingCapacity} spots left`
                                : 'Full'}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Policies */}
                {event.policies && (
                  <section className="space-y-2">
                    <h2 className="text-lg font-bold">Event policies</h2>
                    <p className="text-sm text-[var(--ev-muted)] whitespace-pre-line">
                      {event.policies}
                    </p>
                  </section>
                )}
              </div>

              {/* Registration column */}
              <div className="lg:col-span-5">
                <div className="ev-card p-6 space-y-5 sticky top-20">
                  {confirmation ? (
                    <div className="space-y-4">
                      <div className="rounded-xl bg-[#12945A]/10 border border-[#12945A]/30 p-4 space-y-1">
                        <p className="text-[#12945A] font-bold text-base">
                          ✓ {confirmation.pass.paymentMethod === 'CASH'
                            ? 'Reserved — Cash due at venue'
                            : 'Booking confirmed & QR Pass ready'}
                        </p>
                        <p className="text-xs">
                          Serial: <code className="font-mono font-bold">{confirmation.pass.serial}</code> ·
                          Ref: <code className="font-mono font-bold">{confirmation.reference}</code>
                        </p>
                      </div>

                      {confirmation.pass.paymentMethod === 'CASH' && (
                        <div className="rounded-xl border border-[#FF9A00]/60 bg-[#FFF3CD] text-[#664D03] dark:bg-[#FF9A00]/20 dark:text-[#FFE08A] p-3 text-xs space-y-1">
                          <p className="font-bold">
                            Cash due:{' '}
                            {formatMoney(confirmation.pass.totalMinor, confirmation.pass.currency)}
                          </p>
                          {confirmation.pass.cashInstructions && (
                            <p className="opacity-90">{confirmation.pass.cashInstructions}</p>
                          )}
                        </div>
                      )}

                      <div className="flex flex-col items-center space-y-2 py-2">
                        <div className="p-2.5 bg-white rounded-2xl border border-[var(--ev-border)]">
                          <img
                            src={confirmation.pass.qrDataUrl}
                            alt={`QR Pass ${confirmation.pass.serial}`}
                            className="w-48 h-48"
                          />
                        </div>
                        <div className="flex gap-2">
                          <StatusBadge status={confirmation.pass.ticketStatus} />
                          <StatusBadge status={confirmation.pass.paymentStatus} />
                        </div>
                      </div>

                      <p className="text-xs text-[var(--ev-muted)]">
                        Your QR pass has been sent to{' '}
                        {[confirmation.email, confirmation.mobile].filter(Boolean).join(' and ') ||
                          'your account'}
                        .
                      </p>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <a
                          href={confirmation.pass.qrDataUrl}
                          download={`evlentia-pass-${confirmation.pass.serial}.png`}
                          className="ev-btn-primary text-xs flex-1"
                        >
                          Download QR PNG
                        </a>
                        <Link
                          href={
                            confirmation.pass.passToken
                              ? `/pass/${confirmation.reference}?t=${encodeURIComponent(confirmation.pass.passToken)}`
                              : `/pass/${confirmation.reference}`
                          }
                          className="ev-btn-secondary text-xs"
                        >
                          Open pass
                        </Link>
                      </div>
                    </div>
                  ) : event.status && ['PUBLISHED', 'SALES_OPEN'].includes(event.status) ? (
                    <form onSubmit={handleRegister} className="space-y-4">
                      <div>
                        <h2 className="text-xl font-bold">
                          {event.ticketCategories && event.ticketCategories.some((c) => c.priceMinor > 0)
                            ? 'Tickets & Booking'
                            : 'Free registration'}
                        </h2>
                        {event.remainingCapacity !== null && (
                          <p className="text-xs text-[var(--ev-muted)]">
                            {event.remainingCapacity} places remaining
                          </p>
                        )}
                      </div>

                      {formError && <ErrorBanner message={formError} />}

                      {duplicatePrompt && (
                        <div className="rounded-xl border-2 border-[#FF9A00] bg-[#FFF3CD] text-[#664D03] dark:bg-[#FF9A00]/20 dark:text-[#FFE08A] p-4 space-y-3 text-sm">
                          <div className="space-y-1">
                            <p className="font-bold">Already registered for this event</p>
                            <p className="text-xs opacity-90">
                              {duplicatePrompt.message}
                              {duplicatePrompt.existingReference && (
                                <>
                                  {' '}
                                  (Existing ref:{' '}
                                  <code className="font-mono font-bold">
                                    {duplicatePrompt.existingReference}
                                  </code>
                                  {duplicatePrompt.existingCount && duplicatePrompt.existingCount > 1
                                    ? ` · ${duplicatePrompt.existingCount} passes`
                                    : ''}
                                  )
                                </>
                              )}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => submitRegistration(true)}
                              className="ev-btn-primary text-xs"
                            >
                              {submitting ? 'Issuing new ticket...' : 'Yes, buy another ticket'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDuplicatePrompt(null)}
                              className="ev-btn-secondary text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Multi-tier Ticket Cart */}
                      {event.ticketCategories && event.ticketCategories.length > 0 && (
                        <fieldset className="space-y-2.5">
                          <legend className="text-sm font-semibold">
                            Select tickets (mix &amp; match pass types)
                          </legend>
                          {event.ticketCategories.map((cat) => {
                            const soldOut = cat.remaining <= 0;
                            const qty = cart[cat.id] ?? 0;
                            const maxAllowed = Math.min(cat.maxPerOrder ?? 10, cat.remaining, 20);
                            return (
                              <div
                                key={cat.id}
                                className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition ${
                                  qty > 0
                                    ? 'border-[var(--ev-blue)] bg-[var(--ev-blue)]/5'
                                    : 'border-[var(--ev-border)]'
                                } ${soldOut ? 'opacity-50' : ''}`}
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-sm flex items-center gap-1.5 flex-wrap">
                                    <span>{cat.name}</span>
                                    {cat.audience && AUDIENCE_BADGE[cat.audience] && (
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${AUDIENCE_BADGE[cat.audience].cls}`}
                                      >
                                        {AUDIENCE_BADGE[cat.audience].label}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[var(--ev-muted)] mt-0.5 flex items-center gap-2">
                                    <span className="font-bold text-[var(--ev-ink)]">
                                      {cat.priceMinor > 0
                                        ? formatMoney(cat.priceMinor, event.currency ?? 'USD')
                                        : 'Free'}
                                    </span>
                                    <span>·</span>
                                    <span>{soldOut ? 'Sold out' : `${cat.remaining} left`}</span>
                                  </div>
                                </div>

                                {!soldOut ? (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      aria-label={`Decrease ${cat.name} quantity`}
                                      disabled={qty <= 0}
                                      onClick={() => updateCartQty(cat.id, qty - 1, maxAllowed)}
                                      className="w-8 h-8 rounded-lg border border-[var(--ev-border)] bg-[var(--ev-surface)] font-bold text-sm disabled:opacity-35 hover:border-[var(--ev-blue)]"
                                    >
                                      −
                                    </button>
                                    <span className="w-7 text-center text-sm font-bold tabular-nums">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label={`Increase ${cat.name} quantity`}
                                      disabled={qty >= maxAllowed}
                                      onClick={() => updateCartQty(cat.id, qty + 1, maxAllowed)}
                                      className="w-8 h-8 rounded-lg border border-[var(--ev-border)] bg-[var(--ev-surface)] font-bold text-sm disabled:opacity-35 hover:border-[var(--ev-blue)]"
                                    >
                                      +
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-xs font-semibold text-[#C62828] shrink-0">
                                    Sold out
                                  </span>
                                )}
                              </div>
                            );
                          })}

                          {/* Live Cart Summary */}
                          <div className="rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)] p-3 space-y-1.5 text-xs">
                            <div className="font-bold uppercase tracking-wider text-[10px] text-[var(--ev-muted)]">
                              Your Ticket Cart ({totalTicketsInCart}{' '}
                              {totalTicketsInCart === 1 ? 'ticket' : 'tickets'})
                            </div>
                            {cartItems.length === 0 ? (
                              <p className="text-[var(--ev-muted)]">
                                Use the + button above to add one or more passes.
                              </p>
                            ) : (
                              <>
                                {cartItems.map(({ cat, quantity: q }) => (
                                  <div key={cat.id} className="flex justify-between gap-2">
                                    <span>
                                      {q} × {cat.name}
                                    </span>
                                    <span className="font-semibold">
                                      {cat.priceMinor > 0
                                        ? formatMoney(cat.priceMinor * q, event.currency ?? 'USD')
                                        : 'Free'}
                                    </span>
                                  </div>
                                ))}
                                <div className="pt-1.5 border-t border-[var(--ev-border)] flex justify-between font-bold text-sm">
                                  <span>Total</span>
                                  <span className="text-[var(--ev-blue)]">
                                    {totalMinor > 0
                                      ? formatMoney(totalMinor, event.currency ?? 'USD')
                                      : 'Free'}
                                  </span>
                                </div>
                              </>
                            )}
                          </div>
                        </fieldset>
                      )}

                      {/* Payment method when paid */}
                      {totalMinor > 0 && (
                        <fieldset className="space-y-2 border-t border-[var(--ev-border)] pt-3">
                          <legend className="text-sm font-semibold">Payment method</legend>
                          {event.paymentSettings?.allowCash !== false && (
                            <label
                              className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-sm ${
                                paymentMethod === 'CASH'
                                  ? 'border-[var(--ev-blue)] bg-[var(--ev-blue)]/5'
                                  : 'border-[var(--ev-border)]'
                              }`}
                            >
                              <input
                                type="radio"
                                name="pay-method"
                                checked={paymentMethod === 'CASH'}
                                onChange={() => setPaymentMethod('CASH')}
                                className="mt-1"
                              />
                              <span>
                                <span className="font-semibold block">Cash / Pay at venue</span>
                                <span className="text-xs text-[var(--ev-muted)]">
                                  {event.paymentSettings?.cashInstructions ??
                                    'Pay in cash at the venue desk upon arrival.'}
                                </span>
                              </span>
                            </label>
                          )}
                          {event.paymentSettings?.allowOnline !== false && (
                            <label
                              className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-sm ${
                                paymentMethod === 'ONLINE_SANDBOX'
                                  ? 'border-[var(--ev-blue)] bg-[var(--ev-blue)]/5'
                                  : 'border-[var(--ev-border)]'
                              }`}
                            >
                              <input
                                type="radio"
                                name="pay-method"
                                checked={paymentMethod === 'ONLINE_SANDBOX'}
                                onChange={() => setPaymentMethod('ONLINE_SANDBOX')}
                                className="mt-1"
                              />
                              <span>
                                <span className="font-semibold block">
                                  Online card payment (Sandbox)
                                </span>
                                <span className="text-xs text-[var(--ev-muted)]">
                                  Instant simulated confirmation — no real card is charged.
                                </span>
                              </span>
                            </label>
                          )}
                        </fieldset>
                      )}

                      {/* Session picker */}
                      {event.sessions && event.sessions.length > 0 && (
                        <fieldset className="space-y-2">
                          <legend className="text-sm font-semibold">Select sessions</legend>
                          {event.sessions.map((s) => {
                            const full = s.remainingCapacity === 0;
                            const checked = selectedSessions.includes(s.id);
                            return (
                              <label
                                key={s.id}
                                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${
                                  checked
                                    ? 'border-[var(--ev-blue)] bg-[var(--ev-blue)]/5'
                                    : 'border-[var(--ev-border)]'
                                } ${full ? 'opacity-50 cursor-not-allowed' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={full}
                                  checked={checked}
                                  onChange={() => toggleSession(s.id)}
                                  className="mt-1 h-4 w-4"
                                />
                                <span className="text-sm">
                                  <span className="font-medium block">{s.name}</span>
                                  <span className="text-xs text-[var(--ev-muted)]">
                                    {formatRange(s.startsAt, s.endsAt, event.timezone ?? 'UTC')}
                                    {full ? ' · Full' : ''}
                                  </span>
                                </span>
                              </label>
                            );
                          })}
                        </fieldset>
                      )}

                      <div>
                        <label htmlFor="reg-name" className="block text-sm font-medium mb-1">
                          Full name *
                        </label>
                        <input
                          id="reg-name"
                          className="ev-input"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          required
                        />
                        {fieldErrors.name && (
                          <p className="text-xs text-[#C62828] mt-1">{fieldErrors.name}</p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="reg-email" className="block text-sm font-medium mb-1">
                          Email address {event.registrationSettings?.requireEmail ? '*' : '(optional)'}
                        </label>
                        <input
                          id="reg-email"
                          type="email"
                          className="ev-input"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          required={event.registrationSettings?.requireEmail}
                        />
                        {fieldErrors.email && (
                          <p className="text-xs text-[#C62828] mt-1">{fieldErrors.email}</p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="reg-mobile" className="block text-sm font-medium mb-1">
                          Mobile number {event.registrationSettings?.requireMobile ? '*' : '(optional)'}
                        </label>
                        <input
                          id="reg-mobile"
                          type="tel"
                          placeholder="+44 20 7946 0958"
                          className="ev-input"
                          value={mobile}
                          onChange={(e) => setMobile(e.target.value)}
                          required={event.registrationSettings?.requireMobile}
                        />
                        {fieldErrors.mobile && (
                          <p className="text-xs text-[#C62828] mt-1">{fieldErrors.mobile}</p>
                        )}
                      </div>

                      {/* Custom fields */}
                      {event.customFields?.map((f) => {
                        const err = fieldErrors[`answers.${f.id}`];
                        const val = answers[f.id];
                        return (
                          <div key={f.id}>
                            <label
                              htmlFor={`cf-${f.id}`}
                              className="block text-sm font-medium mb-1"
                            >
                              {f.label} {f.required ? '*' : ''}
                            </label>
                            {f.type === 'TEXTAREA' ? (
                              <textarea
                                id={`cf-${f.id}`}
                                rows={3}
                                className="ev-input"
                                required={f.required}
                                value={String(val ?? '')}
                                onChange={(e) =>
                                  setAnswers((a) => ({ ...a, [f.id]: e.target.value }))
                                }
                              />
                            ) : f.type === 'SELECT' ? (
                              <select
                                id={`cf-${f.id}`}
                                className="ev-input"
                                required={f.required}
                                value={String(val ?? '')}
                                onChange={(e) =>
                                  setAnswers((a) => ({ ...a, [f.id]: e.target.value }))
                                }
                              >
                                <option value="">Choose an option</option>
                                {(f.options ?? []).map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : f.type === 'COUNTRY' ? (
                              <select
                                id={`cf-${f.id}`}
                                className="ev-input"
                                required={f.required}
                                value={String(val ?? '')}
                                onChange={(e) =>
                                  setAnswers((a) => ({ ...a, [f.id]: e.target.value }))
                                }
                              >
                                <option value="">Choose a country</option>
                                {COUNTRY_CODES.map((c) => (
                                  <option key={c} value={c}>
                                    {countryName(c)} ({c})
                                  </option>
                                ))}
                              </select>
                            ) : f.type === 'CHECKBOX' ? (
                              <label className="flex items-center gap-2 text-sm">
                                <input
                                  id={`cf-${f.id}`}
                                  type="checkbox"
                                  checked={Boolean(val)}
                                  onChange={(e) =>
                                    setAnswers((a) => ({ ...a, [f.id]: e.target.checked }))
                                  }
                                />
                                Yes
                              </label>
                            ) : (
                              <input
                                id={`cf-${f.id}`}
                                type={
                                  f.type === 'NUMBER'
                                    ? 'number'
                                    : f.type === 'DATE'
                                      ? 'date'
                                      : f.type === 'EMAIL'
                                        ? 'email'
                                        : 'text'
                                }
                                className="ev-input"
                                required={f.required}
                                value={String(val ?? '')}
                                onChange={(e) =>
                                  setAnswers((a) => ({ ...a, [f.id]: e.target.value }))
                                }
                              />
                            )}
                            {err && <p className="text-xs text-[#C62828] mt-1">{err}</p>}
                          </div>
                        );
                      })}

                      <label className="flex items-start gap-2.5 text-xs text-[var(--ev-muted)]">
                        <input
                          type="checkbox"
                          checked={consent}
                          onChange={(e) => setConsent(e.target.checked)}
                          required
                          className="mt-0.5 h-4 w-4"
                        />
                        <span>
                          I agree to the event policies and consent to the organizer processing my
                          registration details for this event.
                        </span>
                      </label>

                      {/* Clear Ticket Price & Order Summary */}
                      <div className="rounded-xl bg-[var(--ev-surface)] border border-[var(--ev-border)] p-3.5 text-sm space-y-1.5">
                        {cartItems.length > 0 ? (
                          cartItems.map(({ cat, quantity: q }) => (
                            <div
                              key={cat.id}
                              className="flex items-center justify-between text-xs text-[var(--ev-muted)]"
                            >
                              <span>
                                {cat.name} × {q}
                              </span>
                              <span>
                                {cat.priceMinor > 0
                                  ? formatMoney(cat.priceMinor * q, event.currency ?? 'USD')
                                  : 'Free'}
                              </span>
                            </div>
                          ))
                        ) : (
                          <div className="flex items-center justify-between text-xs text-[var(--ev-muted)]">
                            <span>General Admission × 1</span>
                            <span>Free</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between font-bold pt-1 border-t border-[var(--ev-border)]">
                          <span>Total due</span>
                          <span className="text-[var(--ev-blue)]">
                            {totalMinor > 0
                              ? formatMoney(totalMinor, event.currency ?? 'USD')
                              : 'Free'}
                          </span>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting || selectedSessions.length === 0}
                        className="ev-btn-cta w-full"
                      >
                        {submitting
                          ? 'Issuing QR pass...'
                          : totalMinor > 0
                            ? paymentMethod === 'CASH'
                              ? `Reserve & pay cash (${formatMoney(totalMinor, event.currency ?? 'USD')})`
                              : `Pay ${formatMoney(totalMinor, event.currency ?? 'USD')} & get QR pass`
                            : 'Complete registration & get QR pass'}
                      </button>
                    </form>
                  ) : (
                    <div className="py-4 space-y-4">
                      <div className="text-center space-y-1">
                        <p className="font-semibold">
                          {event.status === 'SOLD_OUT' ? 'Tickets are sold out' : 'Registration is closed'}
                        </p>
                        <p className="text-sm text-[var(--ev-muted)]">
                          Current status: {event.status?.replace(/_/g, ' ')}
                        </p>
                      </div>
                      {event.status === 'SOLD_OUT' && (
                        <div className="border-t border-[var(--ev-border)] pt-4 space-y-3">
                          <h3 className="text-sm font-bold">Join the Waitlist</h3>
                          <p className="text-xs text-[var(--ev-muted)]">
                            Get notified automatically if a spot opens up.
                          </p>
                          {wlNotice ? (
                            <p className="text-xs text-[#12945A] font-medium">✓ {wlNotice}</p>
                          ) : (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                try {
                                  await apiFetch(`/public/events/${slug}/waitlist`, {
                                    method: 'POST',
                                    json: { name: wlName.trim(), email: wlEmail.trim(), quantity: 1 },
                                  });
                                  setWlNotice('You have been added to the waitlist!');
                                } catch (err) {
                                  setFormError(err instanceof Error ? err.message : 'Unable to join waitlist');
                                }
                              }}
                              className="space-y-2"
                            >
                              <input
                                className="ev-input text-sm"
                                placeholder="Your full name"
                                value={wlName}
                                onChange={(e) => setWlName(e.target.value)}
                                required
                              />
                              <input
                                type="email"
                                className="ev-input text-sm"
                                placeholder="you@example.com"
                                value={wlEmail}
                                onChange={(e) => setWlEmail(e.target.value)}
                                required
                              />
                              <button type="submit" className="ev-btn-primary w-full text-sm">
                                Join waitlist
                              </button>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Attendee Reviews & Ratings */}
                <div className="ev-card p-5 mt-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-base">
                      Reviews {reviews.count > 0 ? `(${reviews.average} ★ · ${reviews.count})` : ''}
                    </h2>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const r = await apiFetch<typeof reviews>(`/public/events/${slug}/reviews`);
                          setReviews(r);
                        } catch {}
                      }}
                      className="text-xs text-[var(--ev-blue)] hover:underline"
                    >
                      Refresh
                    </button>
                  </div>
                  {reviews.items.length === 0 ? (
                    <p className="text-xs text-[var(--ev-muted)]">No reviews yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {reviews.items.slice(0, 5).map((r) => (
                        <div key={r.id} className="text-xs border-b border-[var(--ev-border)] pb-2">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">{r.authorName}</span>
                            <span className="text-[#FF9A00]">{'★'.repeat(r.rating)}</span>
                          </div>
                          {r.comment && <p className="text-[var(--ev-muted)] mt-0.5">{r.comment}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                  {user && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await apiFetch(`/public/events/${slug}/reviews`, {
                            method: 'POST',
                            json: { rating: myRating, comment: myComment.trim() || null },
                          });
                          setMyComment('');
                          setReviewNotice('Review posted!');
                          const r = await apiFetch<typeof reviews>(`/public/events/${slug}/reviews`);
                          setReviews(r);
                        } catch {}
                      }}
                      className="space-y-2 pt-2 border-t border-[var(--ev-border)]"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium">Your rating:</span>
                        <select
                          className="ev-input !w-auto !py-1 text-xs"
                          value={myRating}
                          onChange={(e) => setMyRating(Number(e.target.value))}
                        >
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              {n} ★
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        className="ev-input text-xs"
                        placeholder="Share your experience (optional)"
                        value={myComment}
                        onChange={(e) => setMyComment(e.target.value)}
                      />
                      <button type="submit" className="ev-btn-secondary text-xs w-full">
                        Post review
                      </button>
                      {reviewNotice && <p className="text-xs text-[#12945A]">✓ {reviewNotice}</p>}
                    </form>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
