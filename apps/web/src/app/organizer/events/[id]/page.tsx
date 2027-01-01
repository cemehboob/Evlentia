'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  COUNTRY_CODES,
  countryName,
  currencyDecimals,
  CUSTOM_FIELD_TYPES,
  DEFAULT_CURRENCIES,
  EVENT_CATEGORIES,
  EVENT_VISIBILITIES,
  formatMoney,
  formatRange,
  LABELS,
  maxEventEndLocal,
  STATUS_TRANSITIONS,
  validateEventDateRange,
  zonedTimeToUtc,
  type CustomFieldType,
  type EventCategory,
  type EventStatus,
} from '@eventora/contracts';

const COMMON_TIMEZONES = [
  'UTC',
  'Asia/Bahrain',
  'Asia/Dubai',
  'Asia/Riyadh',
  'Asia/Kuwait',
  'Asia/Qatar',
  'Asia/Karachi',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
];
import { OrganizerShell } from '@/components/shell';
import { EmptyState, ErrorBanner, LoadingSkeleton, StatusBadge } from '@/components/states';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';

interface EventDetail {
  id: string;
  title: string;
  slug: string;
  category: EventCategory;
  summary: string | null;
  description: string | null;
  status: EventStatus;
  visibility: string;
  timezone: string;
  currency: string;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  venueName: string | null;
  addressLine: string | null;
  city: string | null;
  country: string | null;
  latitude?: number | null;
  longitude?: number | null;
  onlineUrl: string | null;
  policies: string | null;
  bannerUrl: string | null;
  gallery?: string[];
  settings?: {
    payment?: { allowCash?: boolean; allowOnline?: boolean; cashInstructions?: string };
  };
  ticketCategories: {
    id: string;
    name: string;
    priceMinor: number;
    capacity: number;
    sold: number;
    admitCount: number;
    maxPerOrder: number;
    audience?: string | null;
  }[];
  sessions: {
    id: string;
    name: string;
    startsAt: string;
    endsAt: string;
    capacity: number | null;
    _count: { registrations: number };
  }[];
  customFields: {
    id: string;
    label: string;
    type: CustomFieldType;
    required: boolean;
    options: string[] | null;
  }[];
  _count: { attendees: number };
}

interface AttendeeRow {
  id: string;
  reference: string;
  name: string;
  email: string | null;
  mobile: string | null;
  status: string;
  createdAt: string;
  registrations: { session: { id: string; name: string } }[];
  tickets?: {
    id: string;
    serial: string;
    status: string;
    category: { name: string; priceMinor: number };
    orderItem?: {
      order: {
        id: string;
        status: string;
        currency: string;
        totalMinor: number;
        payments: { provider: string; status: string }[];
      };
    } | null;
  }[];
}

function utcToLocalInput(iso: string, timeZone: string): string {
  try {
    const d = new Date(iso);
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
    const hh = get('hour') === '24' ? '00' : get('hour');
    return `${get('year')}-${get('month')}-${get('day')}T${hh}:${get('minute')}`;
  } catch {
    return iso.slice(0, 16);
  }
}

export default function ManageEventPage() {
  const routeParams = useParams<{ id: string }>();
  const id = routeParams?.id ?? '';
  const search = useSearchParams();
  const { memberships } = useAuth();
  const orgId = search?.get('orgId') ?? memberships[0]?.organization.id ?? '';

  const [tab, setTab] = useState<
    'overview' | 'edit' | 'tickets' | 'sessions' | 'fields' | 'attendees' | 'checkin' | 'growth'
  >('overview');
  const [gates, setGates] = useState<any[]>([]);
  const [occupancy, setOccupancy] = useState<any>(null);
  const [waitlist, setWaitlist] = useState<any[]>([]);
  const [promoters, setPromoters] = useState<any[]>([]);
  const [draws, setDraws] = useState<any[]>([]);
  const [seatMap, setSeatMap] = useState<any>(null);
  const [promoCode, setPromoCode] = useState('');
  const [promoBps, setPromoBps] = useState('500');
  const [campName, setCampName] = useState('');
  const [campBody, setCampBody] = useState('');
  const [seatSection, setSeatSection] = useState('Main');
  const [seatRows, setSeatRows] = useState('5');
  const [seatCols, setSeatCols] = useState('10');
  const [gateName, setGateName] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [scanResult, setScanResult] = useState<any>(null);
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [attendees, setAttendees] = useState<AttendeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Edit event details state
  const [eTitle, setETitle] = useState('');
  const [eCategory, setECategory] = useState<EventCategory>('CORPORATE');
  const [eSummary, setESummary] = useState('');
  const [eDescription, setEDescription] = useState('');
  const [eTimezone, setETimezone] = useState('UTC');
  const [eCurrency, setECurrency] = useState('USD');
  const [eStartLocal, setEStartLocal] = useState('');
  const [eEndLocal, setEEndLocal] = useState('');
  const [eVenueName, setEVenueName] = useState('');
  const [eAddressLine, setEAddressLine] = useState('');
  const [eCity, setECity] = useState('');
  const [eCountry, setECountry] = useState('');
  const [eLatitude, setELatitude] = useState('');
  const [eLongitude, setELongitude] = useState('');
  const [eOnlineUrl, setEOnlineUrl] = useState('');
  const [eCapacity, setECapacity] = useState('');
  const [ePolicies, setEPolicies] = useState('');
  const [eVisibility, setEVisibility] = useState('PUBLIC');
  const [savingDetails, setSavingDetails] = useState(false);

  // Add ticket category state
  const [catName, setCatName] = useState('');
  const [catAudience, setCatAudience] = useState('GENERAL');
  const [catPrice, setCatPrice] = useState('0');
  const [catCap, setCatCap] = useState('100');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatPrice, setEditCatPrice] = useState('0');
  const [editCatCapacity, setEditCatCapacity] = useState('100');
  const [savingCat, setSavingCat] = useState(false);
  const [allowCash, setAllowCash] = useState(true);
  const [allowOnline, setAllowOnline] = useState(true);
  const [cashNotes, setCashNotes] = useState('Pay in cash at the venue desk upon arrival.');

  // Add session state
  const [sessName, setSessName] = useState('');
  const [sessStart, setSessStart] = useState('2027-06-16T09:00');
  const [sessEnd, setSessEnd] = useState('2027-06-16T12:00');
  const [sessCap, setSessCap] = useState('');

  // Add custom field state
  const [fLabel, setFLabel] = useState('');
  const [fType, setFType] = useState<CustomFieldType>('TEXT');
  const [fReq, setFReq] = useState(false);
  const [fOpts, setFOpts] = useState('');

  const load = useCallback(async () => {
    if (!orgId || !id) return;
    setLoading(true);
    setError(null);
    try {
      const [ev, att, g, occ, wl, pr, dr, sm] = await Promise.all([
        apiFetch<EventDetail>(`/orgs/${orgId}/events/${id}`),
        apiFetch<{ items: AttendeeRow[] }>(`/orgs/${orgId}/events/${id}/attendees?page=1&pageSize=50`),
        apiFetch<any[]>(`/orgs/${orgId}/events/${id}/gates`).catch(() => []),
        apiFetch<any>(`/orgs/${orgId}/events/${id}/checkin/occupancy`).catch(() => null),
        apiFetch<{ items: any[] }>(`/orgs/${orgId}/events/${id}/waitlist`).catch(() => ({ items: [] })),
        apiFetch<{ items: any[] }>(`/orgs/${orgId}/events/${id}/promoters`).catch(() => ({ items: [] })),
        apiFetch<{ items: any[] }>(`/orgs/${orgId}/events/${id}/draws`).catch(() => ({ items: [] })),
        apiFetch<any>(`/orgs/${orgId}/events/${id}/seat-map`).catch(() => null),
      ]);
      setEvent(ev);
      setAttendees(att.items);
      setGates(g);
      setOccupancy(occ);
      setWaitlist(wl.items);
      setPromoters(pr.items);
      setDraws(dr.items);
      setSeatMap(sm);
      setETitle(ev.title);
      setECategory(ev.category);
      setESummary(ev.summary ?? '');
      setEDescription(ev.description ?? '');
      setETimezone(ev.timezone);
      setECurrency(ev.currency);
      setEStartLocal(utcToLocalInput(ev.startsAt, ev.timezone));
      setEEndLocal(utcToLocalInput(ev.endsAt, ev.timezone));
      setEVenueName(ev.venueName ?? '');
      setEAddressLine(ev.addressLine ?? '');
      setECity(ev.city ?? '');
      setECountry(ev.country ?? '');
      setELatitude(ev.latitude != null ? String(ev.latitude) : '');
      setELongitude(ev.longitude != null ? String(ev.longitude) : '');
      setEOnlineUrl(ev.onlineUrl ?? '');
      setECapacity(ev.capacity ? String(ev.capacity) : '');
      setEPolicies(ev.policies ?? '');
      setEVisibility(ev.visibility);
      if (ev.settings?.payment) {
        setAllowCash(ev.settings.payment.allowCash ?? true);
        setAllowOnline(ev.settings.payment.allowOnline ?? true);
        if (ev.settings.payment.cashInstructions) setCashNotes(ev.settings.payment.cashInstructions);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load event');
    } finally {
      setLoading(false);
    }
  }, [orgId, id]);

  useEffect(() => {
    load();
  }, [load]);

  const changeStatus = async (status: EventStatus) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/orgs/${orgId}/events/${id}/status`, {
        method: 'POST',
        json: { status, notify: true },
      });
      setNotice(`Event status changed to ${LABELS.status[status]}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Status update failed');
    }
  };

  const uploadBanner = async (file: File) => {
    setError(null);
    const fd = new FormData();
    fd.append('file', file);
    try {
      await apiFetch(`/orgs/${orgId}/events/${id}/banner`, { method: 'POST', body: fd });
      setNotice('Poster uploaded.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Poster upload failed');
    }
  };

  const addSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event) return;
    setError(null);
    try {
      await apiFetch(`/orgs/${orgId}/events/${id}/sessions`, {
        method: 'POST',
        json: {
          name: sessName,
          startsAt: zonedTimeToUtc(sessStart, event.timezone).toISOString(),
          endsAt: zonedTimeToUtc(sessEnd, event.timezone).toISOString(),
          capacity: sessCap ? Number(sessCap) : null,
        },
      });
      setSessName('');
      setSessCap('');
      setNotice('Session added.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add session');
    }
  };

  const addField = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const options = ['SELECT', 'MULTISELECT'].includes(fType)
        ? fOpts
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : null;
      await apiFetch(`/orgs/${orgId}/events/${id}/fields`, {
        method: 'POST',
        json: { label: fLabel, type: fType, required: fReq, options },
      });
      setFLabel('');
      setFOpts('');
      setFReq(false);
      setNotice('Registration question added.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add question');
    }
  };

  const addCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event) return;
    setError(null);
    try {
      const dec = currencyDecimals(event.currency);
      const priceMinor = Math.round(Number(catPrice || 0) * 10 ** dec);
      await apiFetch(`/orgs/${orgId}/events/${id}/categories`, {
        method: 'POST',
        json: {
          name: catName,
          priceMinor,
          capacity: Number(catCap || 100),
          admitCount: 1,
          maxPerOrder: 5,
          audience: catAudience,
        },
      });
      setCatName('');
      setCatAudience('GENERAL');
      setCatPrice('0');
      setNotice('Ticket category added.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add category');
    }
  };

  const savePaymentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(`/orgs/${orgId}/events/${id}`, {
        method: 'PATCH',
        json: { payment: { allowCash, allowOnline, cashInstructions: cashNotes } },
      });
      setNotice('Payment settings saved.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save payment settings');
    }
  };

  const isEventPassedOrFinished = Boolean(
    event && (event.status === 'COMPLETED' || new Date(event.endsAt) <= new Date()),
  );
  const canOrganizerEditDetails = Boolean(
    event &&
      !isEventPassedOrFinished &&
      ['DRAFT', 'PUBLISHED', 'POSTPONED'].includes(event.status),
  );
  const editDateCheck = validateEventDateRange(eStartLocal, eEndLocal);
  const isEditDateInvalid = Boolean(editDateCheck.error);

  const saveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event || !canOrganizerEditDetails) return;
    if (!eStartLocal || !eEndLocal || editDateCheck.error) {
      setError(editDateCheck.error ?? 'End date and time must be after start date and time.');
      return;
    }
    if (editDateCheck.warning) {
      const ok = window.confirm(
        `${editDateCheck.warning}\n\nAre you sure you want to save this end date?`,
      );
      if (!ok) return;
    }
    setSavingDetails(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/orgs/${orgId}/events/${id}`, {
        method: 'PATCH',
        json: {
          title: eTitle.trim(),
          category: eCategory,
          summary: eSummary.trim() || null,
          description: eDescription.trim() || null,
          timezone: eTimezone,
          currency: eCurrency,
          startsAt: zonedTimeToUtc(eStartLocal, eTimezone).toISOString(),
          endsAt: zonedTimeToUtc(eEndLocal, eTimezone).toISOString(),
          venueName: eVenueName.trim() || null,
          addressLine: eAddressLine.trim() || null,
          city: eCity.trim() || null,
          country: eCountry || null,
          latitude: eLatitude.trim() ? Number(eLatitude) : null,
          longitude: eLongitude.trim() ? Number(eLongitude) : null,
          onlineUrl: eOnlineUrl.trim() || null,
          capacity: eCapacity ? Number(eCapacity) : null,
          policies: ePolicies.trim() || null,
          visibility: eVisibility,
        },
      });
      setNotice('Event details updated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update event details');
    } finally {
      setSavingDetails(false);
    }
  };

  return (
    <OrganizerShell
      title={event?.title ?? 'Manage event'}
      actions={
        event ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const cloned = await apiFetch<{ id: string; title: string }>(
                    `/orgs/${orgId}/events/${id}/duplicate`,
                    { method: 'POST' },
                  );
                  setNotice(`Duplicated as "${cloned.title}" (Draft).`);
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'Duplicate failed');
                }
              }}
              className="ev-btn-secondary text-sm"
            >
              Duplicate event
            </button>
            <a
              href={`/e/${event.slug}`}
              target="_blank"
              rel="noreferrer"
              className="ev-btn-secondary text-sm"
            >
              View public page ↗
            </a>
          </div>
        ) : null
      }
    >
      {loading && <LoadingSkeleton rows={3} />}
      {error && <ErrorBanner message={error} onRetry={load} />}
      {notice && (
        <div className="rounded-xl bg-[#12945A]/10 border border-[#12945A]/30 p-3 text-sm text-[#12945A] font-medium">
          ✓ {notice}
        </div>
      )}

      {event && (
        <>
          {/* Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-[var(--ev-border)] pb-3">
            {(
              [
                ['overview', 'Overview & Status'],
                ['edit', 'Edit details'],
                ['tickets', `Tickets & Cash (${event.ticketCategories?.length ?? 0})`],
                ['sessions', `Sessions (${event.sessions.length})`],
                ['fields', `Questions (${event.customFields.length})`],
                ['attendees', `Attendees (${event._count.attendees})`],
                ['checkin', `Gate Check-In (${gates.length})`],
                ['growth', 'Growth & Tools'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-4 py-2 rounded-lg text-sm font-semibold min-h-[44px] ${
                  tab === k
                    ? 'bg-[var(--ev-blue)] text-white'
                    : 'bg-[var(--ev-card)] border border-[var(--ev-border)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <div className="grid lg:grid-cols-2 gap-6">
              <div className="ev-card p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-lg">Lifecycle</h2>
                  <StatusBadge status={event.status} />
                </div>
                <p className="text-sm text-[var(--ev-muted)]">
                  {formatRange(event.startsAt, event.endsAt, event.timezone)} · Visibility:{' '}
                  <strong>{event.visibility}</strong>
                </p>
                <div className="flex flex-wrap gap-2">
                  {STATUS_TRANSITIONS[event.status].map((next) => (
                    <button
                      key={next}
                      type="button"
                      onClick={() => changeStatus(next)}
                      className={
                        next === 'SALES_OPEN' || next === 'PUBLISHED'
                          ? 'ev-btn-cta text-sm'
                          : 'ev-btn-secondary text-sm'
                      }
                    >
                      Mark as {LABELS.status[next]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ev-card p-6 space-y-4">
                <h2 className="font-bold text-lg">Event poster &amp; sample pictures</h2>
                {event.bannerUrl && (
                  <img
                    src={event.bannerUrl}
                    alt={event.title}
                    className="w-full h-40 object-cover rounded-xl border border-[var(--ev-border)]"
                  />
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <label className="ev-btn-primary cursor-pointer inline-flex items-center gap-2 text-xs">
                    <span>Choose Poster Image</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadBanner(f);
                      }}
                      className="hidden"
                    />
                  </label>
                  <label className="ev-btn-secondary cursor-pointer inline-flex items-center gap-2 text-xs">
                    <span>+ Add Sample Picture</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        setError(null);
                        const fd = new FormData();
                        fd.append('file', f);
                        try {
                          await apiFetch(`/orgs/${orgId}/events/${id}/gallery`, {
                            method: 'POST',
                            body: fd,
                          });
                          setNotice('Sample picture added to event gallery.');
                          await load();
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Unable to upload photo');
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
                {event.gallery && event.gallery.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 pt-2">
                    {event.gallery.map((imgUrl, idx) => (
                      <div key={idx} className="relative group rounded-lg overflow-hidden border border-[var(--ev-border)] aspect-[16/10]">
                        <img src={imgUrl} alt={`Sample ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/orgs/${orgId}/events/${id}/gallery/${idx}`, {
                              method: 'DELETE',
                            }).catch((err) => setError(err.message));
                            await load();
                          }}
                          className="absolute top-1 right-1 bg-black/75 text-white text-[10px] font-bold px-1.5 py-0.5 rounded hover:bg-[#C62828]"
                          title="Remove photo"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-xs text-[var(--ev-muted)]">
                  Upload 1 main poster and up to 6 sample pictures (PNG, JPG, WebP, max 5 MB each).
                </p>
              </div>
            </div>
          )}

          {tab === 'edit' && (
            <form onSubmit={saveDetails} className="ev-card p-6 space-y-5 max-w-3xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold text-lg">Edit event details</h2>
                  <p className="text-xs text-[var(--ev-muted)]">
                    Organizers can edit event details before registration opens. Platform
                    administrators can update event details anytime before the event finishes.
                  </p>
                </div>
                <StatusBadge status={event.status} />
              </div>

              {!canOrganizerEditDetails && (
                <div className="rounded-xl border border-[#FF9A00]/50 bg-[#FFF3CD] text-[#664D03] dark:bg-[#FF9A00]/20 dark:text-[#FFE08A] p-3 text-xs">
                  {isEventPassedOrFinished
                    ? 'This event has already passed or finished and can no longer be edited.'
                    : 'Registration is already open for this event. Core details are locked for organizers — contact a platform administrator if changes are needed.'}
                </div>
              )}

              <fieldset disabled={!canOrganizerEditDetails} className="space-y-4 disabled:opacity-60">
                <div>
                  <label className="block text-sm font-medium mb-1">Event title *</label>
                  <input
                    className="ev-input"
                    value={eTitle}
                    onChange={(e) => setETitle(e.target.value)}
                    minLength={3}
                    required
                  />
                </div>

                <div className="grid sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Category</label>
                    <select
                      className="ev-input"
                      value={eCategory}
                      onChange={(e) => setECategory(e.target.value as EventCategory)}
                    >
                      {EVENT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {LABELS.category[c]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Currency</label>
                    <select
                      className="ev-input"
                      value={eCurrency}
                      onChange={(e) => setECurrency(e.target.value)}
                    >
                      {DEFAULT_CURRENCIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Visibility</label>
                    <select
                      className="ev-input"
                      value={eVisibility}
                      onChange={(e) => setEVisibility(e.target.value)}
                    >
                      {EVENT_VISIBILITIES.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Event timezone</label>
                  <select
                    className="ev-input"
                    value={eTimezone}
                    onChange={(e) => setETimezone(e.target.value)}
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Starts (in event timezone)</label>
                    <input
                      type="datetime-local"
                      className="ev-input"
                      value={eStartLocal}
                      onChange={(e) => setEStartLocal(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Ends (in event timezone)</label>
                    <input
                      type="datetime-local"
                      min={eStartLocal || undefined}
                      max={maxEventEndLocal(eStartLocal)}
                      className={`ev-input ${isEditDateInvalid ? 'border-[#C62828] ring-1 ring-[#C62828]' : ''}`}
                      value={eEndLocal}
                      onChange={(e) => setEEndLocal(e.target.value)}
                      required
                    />
                    {editDateCheck.error && (
                      <p className="text-xs text-[#C62828] mt-1">{editDateCheck.error}</p>
                    )}
                    {!editDateCheck.error && editDateCheck.warning && (
                      <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
                        ⚠ {editDateCheck.warning}
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Short summary</label>
                  <input
                    className="ev-input"
                    maxLength={280}
                    value={eSummary}
                    onChange={(e) => setESummary(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Description</label>
                  <textarea
                    rows={4}
                    className="ev-input"
                    value={eDescription}
                    onChange={(e) => setEDescription(e.target.value)}
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Venue name</label>
                    <input
                      className="ev-input"
                      value={eVenueName}
                      onChange={(e) => setEVenueName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Street address</label>
                    <input
                      className="ev-input"
                      value={eAddressLine}
                      onChange={(e) => setEAddressLine(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">City</label>
                    <input
                      className="ev-input"
                      value={eCity}
                      onChange={(e) => setECity(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Country</label>
                    <select
                      className="ev-input"
                      value={eCountry}
                      onChange={(e) => setECountry(e.target.value)}
                    >
                      <option value="">Select country</option>
                      {COUNTRY_CODES.map((code) => (
                        <option key={code} value={code}>
                          {countryName(code)} ({code})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold">Venue Coordinates (Google Map Pin)</label>
                    <span className="text-[11px] text-[var(--ev-muted)]">
                      Paste Google Maps link or lat, lng
                    </span>
                  </div>
                  <input
                    className="ev-input text-xs"
                    placeholder="Paste Google Maps URL or '26.2285, 50.5860' to auto-fill coordinates..."
                    onChange={(e) => {
                      const m = /(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/.exec(e.target.value);
                      if (m) {
                        setELatitude(m[1]);
                        setELongitude(m[2]);
                      }
                    }}
                  />
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[var(--ev-muted)] mb-1">Latitude</label>
                      <input
                        type="number"
                        step="any"
                        min={-90}
                        max={90}
                        className="ev-input text-sm"
                        placeholder="e.g. 26.2285"
                        value={eLatitude}
                        onChange={(e) => setELatitude(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--ev-muted)] mb-1">Longitude</label>
                      <input
                        type="number"
                        step="any"
                        min={-180}
                        max={180}
                        className="ev-input text-sm"
                        placeholder="e.g. 50.5860"
                        value={eLongitude}
                        onChange={(e) => setELongitude(e.target.value)}
                      />
                    </div>
                  </div>
                  {eLatitude.trim() && eLongitude.trim() && (
                    <div className="rounded-xl overflow-hidden border border-[var(--ev-border)] h-44">
                      <iframe
                        title="Event Venue Map Preview"
                        src={`https://maps.google.com/maps?q=${encodeURIComponent(`${eLatitude.trim()},${eLongitude.trim()}`)}&z=15&output=embed`}
                        className="w-full h-full border-0"
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                      />
                    </div>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Online URL</label>
                    <input
                      type="url"
                      className="ev-input"
                      placeholder="https://..."
                      value={eOnlineUrl}
                      onChange={(e) => setEOnlineUrl(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Total capacity</label>
                    <input
                      type="number"
                      min={1}
                      className="ev-input"
                      placeholder="Unlimited"
                      value={eCapacity}
                      onChange={(e) => setECapacity(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Policies</label>
                  <textarea
                    rows={3}
                    className="ev-input"
                    value={ePolicies}
                    onChange={(e) => setEPolicies(e.target.value)}
                  />
                </div>
              </fieldset>

              {canOrganizerEditDetails && (
                <button
                  type="submit"
                  disabled={savingDetails || isEditDateInvalid}
                  className="ev-btn-primary disabled:opacity-50"
                >
                  {savingDetails ? 'Saving...' : 'Save event details'}
                </button>
              )}
            </form>
          )}

          {tab === 'tickets' && (
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-4">
                <div className="space-y-3">
                  <h2 className="font-bold">Ticket categories ({event.currency})</h2>
                  {(!event.ticketCategories || event.ticketCategories.length === 0) && (
                    <EmptyState message="No ticket categories yet. Without categories, registrations are free." />
                  )}
                  {event.ticketCategories?.map((c) => {
                    const isEditing = editingCatId === c.id;
                    const dec = currencyDecimals(event.currency);
                    return (
                      <div key={c.id} className="ev-card p-4 space-y-3">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="font-bold flex items-center gap-2 flex-wrap">
                              {c.name}
                              {c.audience && c.audience !== 'GENERAL' && (
                                <span className="px-2 py-0.5 rounded bg-[var(--ev-blue)]/10 text-[var(--ev-blue)] text-[10px] font-bold uppercase">
                                  {c.audience.replace(/_/g, ' ')}
                                </span>
                              )}
                              <span className="text-[var(--ev-blue)]">
                                {c.priceMinor > 0 ? formatMoney(c.priceMinor, event.currency) : 'Free'}
                              </span>
                            </p>
                            <p className="text-xs text-[var(--ev-muted)]">
                              {c.sold} sold / {c.capacity} capacity · Admits {c.admitCount}
                            </p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingCatId(null);
                                } else {
                                  setEditingCatId(c.id);
                                  setEditCatPrice((c.priceMinor / 10 ** dec).toFixed(dec));
                                  setEditCatCapacity(String(c.capacity));
                                  setError(null);
                                }
                              }}
                              className="text-xs text-[var(--ev-blue)] font-semibold hover:underline"
                            >
                              {isEditing ? 'Close' : 'Edit'}
                            </button>
                            {c.sold === 0 && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/orgs/${orgId}/events/${id}/categories/${c.id}`, {
                                    method: 'DELETE',
                                  }).catch((e) => setError(e.message));
                                  await load();
                                }}
                                className="text-xs text-[#C62828] font-semibold hover:underline"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              setError(null);
                              const nextCap = Number(editCatCapacity);
                              if (!Number.isInteger(nextCap) || nextCap < c.sold) {
                                setError(
                                  `Quantity cannot be less than already issued tickets (${c.sold}).`,
                                );
                                return;
                              }
                              const nextPriceMinor = Math.max(
                                0,
                                Math.round(Number(editCatPrice || 0) * 10 ** dec),
                              );
                              setSavingCat(true);
                              try {
                                await apiFetch(`/orgs/${orgId}/events/${id}/categories/${c.id}`, {
                                  method: 'PATCH',
                                  json: {
                                    priceMinor: nextPriceMinor,
                                    capacity: nextCap,
                                  },
                                });
                                setEditingCatId(null);
                                setNotice(`Updated "${c.name}" rate and quantity.`);
                                await load();
                              } catch (err) {
                                setError(
                                  err instanceof Error ? err.message : 'Unable to update category',
                                );
                              } finally {
                                setSavingCat(false);
                              }
                            }}
                            className="pt-3 border-t border-[var(--ev-border)] grid sm:grid-cols-3 gap-3 items-end"
                          >
                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--ev-muted)] mb-1">
                                Rate ({event.currency})
                              </label>
                              <input
                                type="number"
                                step="any"
                                min={0}
                                className="ev-input !min-h-[38px] text-sm"
                                value={editCatPrice}
                                onChange={(e) => setEditCatPrice(e.target.value)}
                                required
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--ev-muted)] mb-1">
                                Quantity (min {c.sold})
                              </label>
                              <input
                                type="number"
                                min={Math.max(1, c.sold)}
                                className="ev-input !min-h-[38px] text-sm"
                                value={editCatCapacity}
                                onChange={(e) => setEditCatCapacity(e.target.value)}
                                required
                              />
                            </div>
                            <button
                              type="submit"
                              disabled={savingCat}
                              className="ev-btn-primary !min-h-[38px] text-xs"
                            >
                              {savingCat ? 'Saving...' : 'Save changes'}
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={savePaymentSettings} className="ev-card p-5 space-y-3">
                  <h2 className="font-bold">Payment modes</h2>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={allowCash}
                      onChange={(e) => setAllowCash(e.target.checked)}
                    />
                    Allow Cash / Pay at venue
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={allowOnline}
                      onChange={(e) => setAllowOnline(e.target.checked)}
                    />
                    Allow Online payment (Sandbox)
                  </label>
                  <div>
                    <label className="block text-xs font-medium mb-1">Cash payment instructions</label>
                    <input
                      className="ev-input"
                      value={cashNotes}
                      onChange={(e) => setCashNotes(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="ev-btn-secondary text-sm">
                    Save payment settings
                  </button>
                </form>
              </div>

              <form onSubmit={addCategory} className="lg:col-span-5 ev-card p-5 space-y-3 h-fit">
                <h2 className="font-bold">Add ticket category</h2>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: 'Standard', name: 'Standard Pass', aud: 'GENERAL', price: '20' },
                    { label: 'VIP', name: 'VIP Pass', aud: 'VIP', price: '50' },
                    { label: 'Student Discount', name: 'Student Pass (Discount)', aud: 'STUDENT', price: '10' },
                    { label: 'Early Bird', name: 'Early Bird Pass', aud: 'EARLY_BIRD', price: '15' },
                  ].map((p) => {
                    const alreadyExists = (event.ticketCategories ?? []).some(
                      (existing) => existing.name.trim().toLowerCase() === p.name.toLowerCase(),
                    );
                    return (
                      <button
                        key={p.label}
                        type="button"
                        disabled={alreadyExists}
                        onClick={() => {
                          setCatName(p.name);
                          setCatAudience(p.aud);
                          setCatPrice(p.price);
                        }}
                        className="px-2 py-1 rounded-lg border border-[var(--ev-border)] text-[11px] font-semibold hover:border-[var(--ev-blue)] disabled:opacity-45 disabled:cursor-not-allowed"
                        title={alreadyExists ? `${p.name} is already added — edit it on the left` : `Fill ${p.name}`}
                      >
                        {alreadyExists ? `✓ ${p.label}` : `+ ${p.label}`}
                      </button>
                    );
                  })}
                </div>
                <input
                  className="ev-input"
                  placeholder="Category name (e.g. VIP Pass, Student Pass)"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  required
                />
                <select
                  className="ev-input"
                  value={catAudience}
                  onChange={(e) => setCatAudience(e.target.value)}
                >
                  <option value="GENERAL">General / Standard</option>
                  <option value="VIP">VIP</option>
                  <option value="STUDENT">Student (Special Discount)</option>
                  <option value="EARLY_BIRD">Early Bird</option>
                  <option value="GROUP">Group</option>
                  <option value="MEMBER">Member</option>
                </select>
                <div>
                  <label className="block text-xs font-medium text-[var(--ev-muted)] mb-1">
                    Rate / Price ({event.currency}) — 0 for free
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    className="ev-input"
                    placeholder={`Price in ${event.currency} (0 for free)`}
                    value={catPrice}
                    onChange={(e) => setCatPrice(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ev-muted)] mb-1">
                    Ticket Quantity / Capacity
                  </label>
                  <input
                    type="number"
                    min={1}
                    className="ev-input"
                    placeholder="Capacity"
                    value={catCap}
                    onChange={(e) => setCatCap(e.target.value)}
                    required
                  />
                </div>
                <button type="submit" className="ev-btn-primary w-full">
                  Add category
                </button>
              </form>
            </div>
          )}

          {tab === 'sessions' && (
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-3">
                {event.sessions.map((s) => (
                  <div key={s.id} className="ev-card p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-bold">{s.name}</p>
                      <p className="text-xs text-[var(--ev-muted)]">
                        {formatRange(s.startsAt, s.endsAt, event.timezone)}
                      </p>
                      <p className="text-xs text-[var(--ev-muted)]">
                        {s._count.registrations} registered
                        {s.capacity ? ` / ${s.capacity} capacity` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/orgs/${orgId}/events/${id}/sessions/${s.id}`, {
                          method: 'DELETE',
                        }).catch((e) => setError(e.message));
                        await load();
                      }}
                      className="text-xs text-[#C62828] font-semibold hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={addSession} className="lg:col-span-5 ev-card p-5 space-y-3 h-fit">
                <h2 className="font-bold">Add session</h2>
                <input
                  className="ev-input"
                  placeholder="Session name (e.g. Day 2 Workshop)"
                  value={sessName}
                  onChange={(e) => setSessName(e.target.value)}
                  required
                />
                <input
                  type="datetime-local"
                  className="ev-input"
                  value={sessStart}
                  onChange={(e) => setSessStart(e.target.value)}
                  required
                />
                <input
                  type="datetime-local"
                  className="ev-input"
                  value={sessEnd}
                  onChange={(e) => setSessEnd(e.target.value)}
                  required
                />
                <input
                  type="number"
                  min={1}
                  className="ev-input"
                  placeholder="Session capacity (optional)"
                  value={sessCap}
                  onChange={(e) => setSessCap(e.target.value)}
                />
                <button type="submit" className="ev-btn-primary w-full">
                  Add session
                </button>
              </form>
            </div>
          )}

          {tab === 'fields' && (
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-3">
                {event.customFields.length === 0 && (
                  <EmptyState message="No custom questions added yet." />
                )}
                {event.customFields.map((f) => (
                  <div key={f.id} className="ev-card p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold">
                        {f.label} {f.required ? <span className="text-[#C62828]">*</span> : null}
                      </p>
                      <p className="text-xs text-[var(--ev-muted)]">
                        {LABELS.fieldType[f.type]}
                        {f.options ? ` · Options: ${f.options.join(', ')}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/orgs/${orgId}/events/${id}/fields/${f.id}`, {
                          method: 'DELETE',
                        });
                        await load();
                      }}
                      className="text-xs text-[#C62828] font-semibold hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={addField} className="lg:col-span-5 ev-card p-5 space-y-3 h-fit">
                <h2 className="font-bold">Add registration question</h2>
                <input
                  className="ev-input"
                  placeholder="Question label (e.g. Company)"
                  value={fLabel}
                  onChange={(e) => setFLabel(e.target.value)}
                  required
                />
                <select
                  className="ev-input"
                  value={fType}
                  onChange={(e) => setFType(e.target.value as CustomFieldType)}
                >
                  {CUSTOM_FIELD_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {LABELS.fieldType[t]}
                    </option>
                  ))}
                </select>
                {['SELECT', 'MULTISELECT'].includes(fType) && (
                  <input
                    className="ev-input"
                    placeholder="Comma-separated options (e.g. Veg, Halal, None)"
                    value={fOpts}
                    onChange={(e) => setFOpts(e.target.value)}
                    required
                  />
                )}
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={fReq}
                    onChange={(e) => setFReq(e.target.checked)}
                  />
                  Required field
                </label>
                <button type="submit" className="ev-btn-primary w-full">
                  Add question
                </button>
              </form>
            </div>
          )}

          {tab === 'checkin' && (
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 ev-card p-6 space-y-4">
                <h2 className="font-bold text-lg">Live Gate Scanner (QR / Serial / Reference)</h2>
                <p className="text-xs text-[var(--ev-muted)]">
                  Scan or paste an Ed25519 QR token, ticket serial (e.g. STA-0001), or attendee
                  reference (e.g. EVR-...) to check in an attendee atomically.
                </p>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const raw = scanInput.trim();
                    if (!raw) return;
                    setError(null);
                    const payload = raw.startsWith('ev1.')
                      ? { qrToken: raw }
                      : raw.toUpperCase().startsWith('EVR-')
                        ? { reference: raw }
                        : { serial: raw };
                    try {
                      const res = await apiFetch(`/orgs/${orgId}/events/${id}/checkin/scan`, {
                        method: 'POST',
                        json: payload,
                      });
                      setScanResult(res);
                      setScanInput('');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Scan failed');
                    }
                  }}
                  className="flex gap-2"
                >
                  <input
                    className="ev-input flex-1 font-mono text-sm"
                    placeholder="Scan QR token, serial, or EVR-reference..."
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    required
                  />
                  <button type="submit" className="ev-btn-cta text-sm">
                    Check In
                  </button>
                </form>

                {scanResult && (
                  <div
                    className={`p-5 rounded-xl border text-sm space-y-1 ${
                      scanResult.result === 'ACCEPTED'
                        ? 'bg-[#12945A]/15 border-[#12945A] text-[#12945A]'
                        : scanResult.result === 'ALREADY_USED'
                          ? 'bg-[#FF9A00]/15 border-[#FF9A00] text-[#9A5B00]'
                          : 'bg-[#C62828]/15 border-[#C62828] text-[#C62828]'
                    }`}
                  >
                    <p className="text-lg font-extrabold">{scanResult.result.replace(/_/g, ' ')}</p>
                    {scanResult.reason && <p className="text-xs">{scanResult.reason}</p>}
                    {scanResult.attendee && (
                      <p className="text-xs font-semibold pt-1">
                        {scanResult.attendee.name} · {scanResult.attendee.reference}
                        {scanResult.ticket
                          ? ` · ${scanResult.ticket.categoryName} (${scanResult.ticket.serial})`
                          : ''}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 ev-card p-6 space-y-4">
                <h2 className="font-bold text-lg">Event Gates</h2>
                <div className="divide-y divide-[var(--ev-border)] text-sm">
                  {gates.length === 0 && (
                    <p className="text-xs text-[var(--ev-muted)] py-2">
                      No gates configured yet. Add gates (e.g. Main Entrance, VIP Gate) for
                      multi-gate tracking.
                    </p>
                  )}
                  {gates.map((g) => (
                    <div key={g.id} className="py-2.5 flex items-center justify-between">
                      <div>
                        <p className="font-semibold">{g.name}</p>
                        <p className="text-xs text-[var(--ev-muted)]">
                          {g._count?.checkIns ?? 0} check-ins
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/orgs/${orgId}/events/${id}/gates/${g.id}`, {
                            method: 'DELETE',
                          });
                          load();
                        }}
                        className="text-xs text-[#C62828] hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!gateName.trim()) return;
                    await apiFetch(`/orgs/${orgId}/events/${id}/gates`, {
                      method: 'POST',
                      json: { name: gateName.trim() },
                    });
                    setGateName('');
                    setNotice('Gate added.');
                    load();
                  }}
                  className="flex gap-2"
                >
                  <input
                    className="ev-input flex-1 text-sm"
                    placeholder="Gate name (e.g. VIP Entrance)"
                    value={gateName}
                    onChange={(e) => setGateName(e.target.value)}
                    required
                  />
                  <button type="submit" className="ev-btn-primary text-sm">
                    Add
                  </button>
                </form>

                {occupancy && (
                  <div className="pt-4 border-t border-[var(--ev-border)] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold uppercase text-[var(--ev-muted)]">Live Occupancy</span>
                      <span className="font-bold text-[var(--ev-blue)]">
                        {occupancy.insideCount} / {occupancy.capacity || occupancy.totalTickets} ({occupancy.occupancyPct}%)
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-[var(--ev-surface)] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#12945A]"
                        style={{ width: `${occupancy.occupancyPct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'growth' && (
            <div className="grid lg:grid-cols-2 gap-6">
              {/* Waitlist */}
              <div className="ev-card p-6 space-y-4">
                <h2 className="font-bold text-lg">Waitlist ({waitlist.length})</h2>
                {waitlist.length === 0 ? (
                  <p className="text-xs text-[var(--ev-muted)]">No waitlist signups yet.</p>
                ) : (
                  <div className="divide-y divide-[var(--ev-border)] text-xs">
                    {waitlist.map((w) => (
                      <div key={w.id} className="py-2 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold">{w.name} ({w.quantity})</p>
                          <p className="text-[var(--ev-muted)]">{w.email} · {w.status}</p>
                        </div>
                        {w.status === 'WAITING' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/orgs/${orgId}/events/${id}/waitlist/${w.id}/offer`, { method: 'POST' });
                              setNotice(`Offer email sent to ${w.email}.`);
                              await load();
                            }}
                            className="ev-btn-primary !py-1 !px-2.5 text-xs"
                          >
                            Send 24h offer
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Campaigns */}
              <div className="ev-card p-6 space-y-4">
                <h2 className="font-bold text-lg">Attendee Broadcast Campaign</h2>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const r = await apiFetch<{ queued: number }>(`/orgs/${orgId}/events/${id}/campaigns`, {
                        method: 'POST',
                        json: {
                          channel: 'email',
                          name: campName.trim(),
                          subject: `${event.title} — ${campName.trim()}`,
                          body: campBody.trim(),
                          segment: { status: 'REGISTERED' },
                        },
                      });
                      setNotice(`Campaign queued for ${r.queued} attendee(s).`);
                      setCampName('');
                      setCampBody('');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Campaign failed');
                    }
                  }}
                  className="space-y-3"
                >
                  <input
                    className="ev-input text-sm"
                    placeholder="Campaign title (e.g. Doors open at 6pm)"
                    value={campName}
                    onChange={(e) => setCampName(e.target.value)}
                    required
                  />
                  <textarea
                    className="ev-input text-sm"
                    rows={3}
                    placeholder="Hi {{name}}, reminder for {{event}}..."
                    value={campBody}
                    onChange={(e) => setCampBody(e.target.value)}
                    required
                  />
                  <button type="submit" className="ev-btn-primary text-sm w-full">
                    Send email campaign to registered attendees
                  </button>
                </form>
              </div>

              {/* Promoter Referral Links */}
              <div className="ev-card p-6 space-y-4">
                <h2 className="font-bold text-lg">Promoter &amp; Affiliate Links ({promoters.length})</h2>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch(`/orgs/${orgId}/events/${id}/promoters`, {
                        method: 'POST',
                        json: { code: promoCode.trim().toUpperCase(), commissionBps: Number(promoBps) || 500 },
                      });
                      setPromoCode('');
                      setNotice('Promoter link created.');
                      await load();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Failed to create promoter');
                    }
                  }}
                  className="flex gap-2"
                >
                  <input
                    className="ev-input flex-1 text-sm uppercase"
                    placeholder="Code (e.g. VIP2027)"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                    required
                  />
                  <input
                    type="number"
                    className="ev-input w-24 text-sm"
                    placeholder="bps"
                    value={promoBps}
                    onChange={(e) => setPromoBps(e.target.value)}
                  />
                  <button type="submit" className="ev-btn-primary text-sm">
                    Add
                  </button>
                </form>
                <div className="divide-y divide-[var(--ev-border)] text-xs">
                  {promoters.map((p) => (
                    <div key={p.id} className="py-2 flex items-center justify-between">
                      <div>
                        <span className="font-mono font-bold">{p.code}</span> ({(p.commissionBps / 100).toFixed(1)}%)
                        <p className="text-[var(--ev-muted)]">
                          {p.paidOrders} paid orders · {formatMoney(p.revenueMinor, event.currency)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/orgs/${orgId}/events/${id}/promoters/${p.id}`, { method: 'DELETE' });
                          await load();
                        }}
                        className="text-[#C62828] hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Auditable Prize Draws & Seat Map */}
              <div className="ev-card p-6 space-y-5">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-lg">Auditable Prize Draw</h2>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiFetch(`/orgs/${orgId}/events/${id}/draws`, {
                            method: 'POST',
                            json: { winnerCount: 1, checkedInOnly: false },
                          });
                          setNotice('Cryptographic prize draw completed!');
                          await load();
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Draw failed');
                        }
                      }}
                      className="ev-btn-primary text-xs"
                    >
                      Run 1-winner draw
                    </button>
                  </div>
                  {draws.slice(0, 3).map((d) => (
                    <div key={d.id} className="p-3 rounded-xl bg-[var(--ev-surface)] text-xs space-y-1">
                      <p className="font-mono text-[10px] text-[var(--ev-muted)] truncate">
                        Seed Hash: {d.seedHash}
                      </p>
                      {d.winners?.map((w: any) => (
                        <p key={w.id} className="font-semibold text-[#12945A]">
                          🏆 #{w.rank}: {w.ticket?.attendee?.name} ({w.ticket?.serial})
                        </p>
                      ))}
                    </div>
                  ))}
                </div>

                <div className="pt-4 border-t border-[var(--ev-border)] space-y-3">
                  <h2 className="font-bold text-lg">
                    Assigned Seating ({seatMap?.seats?.length ?? 0} seats)
                  </h2>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const r = await apiFetch<{ totalSeats: number }>(`/orgs/${orgId}/events/${id}/seat-map`, {
                          method: 'PUT',
                          json: {
                            name: 'Venue Floor Plan',
                            sections: [
                              {
                                name: seatSection.trim() || 'Main',
                                rows: Number(seatRows) || 5,
                                seatsPerRow: Number(seatCols) || 10,
                              },
                            ],
                          },
                        });
                        setNotice(`Seat map saved (${r.totalSeats} seats generated).`);
                        await load();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Seat map failed');
                      }
                    }}
                    className="grid grid-cols-3 gap-2"
                  >
                    <input
                      className="ev-input text-xs"
                      placeholder="Section"
                      value={seatSection}
                      onChange={(e) => setSeatSection(e.target.value)}
                    />
                    <input
                      type="number"
                      className="ev-input text-xs"
                      placeholder="Rows"
                      value={seatRows}
                      onChange={(e) => setSeatRows(e.target.value)}
                    />
                    <input
                      type="number"
                      className="ev-input text-xs"
                      placeholder="Seats/row"
                      value={seatCols}
                      onChange={(e) => setSeatCols(e.target.value)}
                    />
                    <button type="submit" className="ev-btn-secondary text-xs col-span-3">
                      Generate / update seat map
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}

          {tab === 'attendees' && (
            <div className="space-y-4">
              {attendees.length === 0 ? (
                <EmptyState message="No attendees have registered yet." />
              ) : (
                <div className="ev-card overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[var(--ev-surface)] border-b border-[var(--ev-border)] text-xs uppercase text-[var(--ev-muted)]">
                      <tr>
                        <th className="px-4 py-3">Pass / Ref</th>
                        <th className="px-4 py-3">Attendee</th>
                        <th className="px-4 py-3">Payment</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--ev-border)]">
                      {attendees.map((a) => {
                        const ticket = a.tickets?.[0];
                        const order = ticket?.orderItem?.order;
                        const payment = order?.payments?.[0];
                        const isPendingCash = payment?.status === 'PENDING_CASH';
                        return (
                          <tr key={a.id}>
                            <td className="px-4 py-3">
                              <a
                                href={`/pass/${a.reference}`}
                                target="_blank"
                                rel="noreferrer"
                                className="font-mono font-semibold text-[var(--ev-blue)] hover:underline block"
                              >
                                {ticket?.serial ?? a.reference}
                              </a>
                              <span className="text-[11px] font-mono text-[var(--ev-muted)]">
                                {a.reference}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium">{a.name}</p>
                              <p className="text-xs text-[var(--ev-muted)]">
                                {[a.email, a.mobile].filter(Boolean).join(' · ') || '—'}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-xs">
                              <p className="font-semibold">
                                {order && order.totalMinor > 0
                                  ? formatMoney(order.totalMinor, order.currency)
                                  : 'Free'}
                              </p>
                              <p className="text-[var(--ev-muted)]">
                                {payment?.provider ?? 'FREE'} · {payment?.status ?? 'PAID'}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <StatusBadge status={ticket?.status ?? a.status} />
                            </td>
                            <td className="px-4 py-3 text-right space-x-3">
                              {isPendingCash && a.status === 'REGISTERED' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiFetch(
                                      `/orgs/${orgId}/events/${id}/attendees/${a.id}/mark-paid`,
                                      { method: 'POST' },
                                    );
                                    setNotice(`Cash payment collected for ${a.name}.`);
                                    await load();
                                  }}
                                  className="text-xs text-[#12945A] font-semibold hover:underline"
                                >
                                  Mark cash paid
                                </button>
                              )}
                              {a.status === 'REGISTERED' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiFetch(`/orgs/${orgId}/events/${id}/attendees/${a.id}`, {
                                      method: 'DELETE',
                                    });
                                    await load();
                                  }}
                                  className="text-xs text-[#C62828] font-semibold hover:underline"
                                >
                                  Cancel
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </OrganizerShell>
  );
}
