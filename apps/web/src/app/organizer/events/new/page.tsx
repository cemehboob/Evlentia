'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  COUNTRY_CODES,
  countryName,
  currencyDecimals,
  DEFAULT_CURRENCIES,
  DUPLICATE_RULES,
  EVENT_CATEGORIES,
  EVENT_VISIBILITIES,
  LABELS,
  maxEventEndLocal,
  validateEventDateRange,
  zonedTimeToUtc,
  type DuplicateRule,
  type EventCategory,
  type EventVisibility,
} from '@eventora/contracts';
import { OrganizerShell } from '@/components/shell';
import { EmptyState, ErrorBanner } from '@/components/states';
import { useAuth } from '@/components/auth-provider';
import { apiFetch } from '@/lib/api';

const COMMON_TIMEZONES = [
  'UTC',
  'Asia/Bahrain',
  'Asia/Dubai',
  'Asia/Riyadh',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Australia/Sydney',
];

function WizardContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, memberships, loading } = useAuth();
  const orgId = params?.get('orgId') ?? memberships[0]?.organization.id ?? '';

  const [step, setStep] = useState(1);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<EventCategory>('CORPORATE');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');

  const [timezone, setTimezone] = useState('UTC');
  const [currency, setCurrency] = useState('USD');
  const [startLocal, setStartLocal] = useState('2027-06-15T09:00');
  const [endLocal, setEndLocal] = useState('2027-06-15T17:00');

  const [venueName, setVenueName] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('US');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [coordsPaste, setCoordsPaste] = useState('');
  const [onlineUrl, setOnlineUrl] = useState('');

  const parseCoordsInput = (raw: string) => {
    setCoordsPaste(raw);
    const match = /(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/.exec(raw);
    if (match) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        setLatitude(String(lat));
        setLongitude(String(lng));
      }
    }
  };

  const [capacity, setCapacity] = useState('');
  const [duplicateRule, setDuplicateRule] = useState<DuplicateRule>('EMAIL');
  const [ticketIssuanceMode, setTicketIssuanceMode] = useState<
    'INDIVIDUAL' | 'COLLECTIVE_PER_CATEGORY'
  >('INDIVIDUAL');
  const [visibility, setVisibility] = useState<EventVisibility>('PUBLIC');
  const [accessPassword, setAccessPassword] = useState('');
  const [policies, setPolicies] = useState('');
  const [publishNow, setPublishNow] = useState(true);

  // Ticket tiers with pricing & special audience discounts (Standard, VIP, Student, etc.)
  const [ticketTiers, setTicketTiers] = useState<
    { name: string; audience: string; price: string; capacity: string; maxPerOrder: string }[]
  >([
    { name: 'Standard Pass', audience: 'GENERAL', price: '0', capacity: '100', maxPerOrder: '5' },
  ]);
  const [allowCash, setAllowCash] = useState(true);
  const [allowOnline, setAllowOnline] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const org = memberships.find((m) => m.organization.id === orgId)?.organization;
    if (org) {
      setCurrency(org.currency);
      setCountry(org.country);
    }
  }, [memberships, orgId]);

  const dateCheck = validateEventDateRange(startLocal, endLocal);
  const isDateRangeInvalid = Boolean(dateCheck.error);
  const [longDurationConfirmed, setLongDurationConfirmed] = useState(false);

  const validateStep = (targetStep: number): boolean => {
    if (step === 1 && targetStep > 1 && title.trim().length < 3) {
      setError('Enter an event title (at least 3 characters) before continuing.');
      return false;
    }
    if (targetStep > 2) {
      if (!startLocal || !endLocal) {
        setError('Please select both a start and end date and time.');
        return false;
      }
      if (dateCheck.error) {
        setError(dateCheck.error);
        return false;
      }
      if (dateCheck.warning && !longDurationConfirmed) {
        const ok = window.confirm(
          `${dateCheck.warning}\n\nAre you sure you want to continue with this end date?`,
        );
        if (!ok) return false;
        setLongDurationConfirmed(true);
      }
    }
    setError(null);
    return true;
  };

  const goToStep = (targetStep: number) => {
    if (targetStep <= step || validateStep(targetStep)) {
      setStep(targetStep);
    }
  };

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    if (!startLocal || !endLocal || dateCheck.error) {
      setStep(2);
      setError(dateCheck.error ?? 'Please select valid start and end dates.');
      return;
    }
    if (dateCheck.warning && !longDurationConfirmed) {
      const ok = window.confirm(
        `${dateCheck.warning}\n\nAre you sure you want to create this event with this end date?`,
      );
      if (!ok) {
        setStep(2);
        return;
      }
      setLongDurationConfirmed(true);
    }
    setSubmitting(true);
    setError(null);
    try {
      const startsAt = zonedTimeToUtc(startLocal, timezone).toISOString();
      const endsAt = zonedTimeToUtc(endLocal, timezone).toISOString();

      // 1. Create draft
      const created = await apiFetch<{ id: string }>(`/orgs/${orgId}/events`, {
        method: 'POST',
        json: { title, category, summary: summary || null, timezone, currency, startsAt, endsAt },
      });

      // 2. Save full details
      await apiFetch(`/orgs/${orgId}/events/${created.id}`, {
        method: 'PATCH',
        json: {
          description: description || null,
          venueName: venueName || null,
          addressLine: addressLine || null,
          city: city || null,
          country: country || null,
          latitude: latitude.trim() ? Number(latitude) : null,
          longitude: longitude.trim() ? Number(longitude) : null,
          onlineUrl: onlineUrl || null,
          capacity: capacity ? Number(capacity) : null,
          policies: policies || null,
          visibility,
          accessPassword: visibility === 'PASSWORD' ? accessPassword : null,
          registration: { duplicateRule, ticketIssuanceMode },
          payment: { allowCash, allowOnline },
        },
      });

      // 2b. Create ticket categories (Standard, VIP, Student Discount, etc.)
      const dec = currencyDecimals(currency);
      for (const tier of ticketTiers) {
        if (!tier.name.trim()) continue;
        const priceMinor = Math.max(0, Math.round(Number(tier.price || 0) * 10 ** dec));
        await apiFetch(`/orgs/${orgId}/events/${created.id}/categories`, {
          method: 'POST',
          json: {
            name: tier.name.trim(),
            priceMinor,
            capacity: Math.max(1, Number(tier.capacity || 100)),
            admitCount: 1,
            maxPerOrder: Math.max(1, Math.min(50, Number(tier.maxPerOrder || 5))),
            audience: tier.audience || 'GENERAL',
          },
        });
      }

      // 3. Optionally publish immediately
      if (publishNow) {
        await apiFetch(`/orgs/${orgId}/events/${created.id}/status`, {
          method: 'POST',
          json: { status: 'SALES_OPEN', notify: false },
        });
      }

      router.push(`/organizer/events/${created.id}?orgId=${orgId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create event');
    } finally {
      setSubmitting(false);
    }
  };

  if (!loading && (!user || !orgId)) {
    return (
      <EmptyState
        message="Create or select an organization before creating an event."
        actionLabel="Go to organizer dashboard"
        actionHref="/organizer"
      />
    );
  }

  return (
    <form onSubmit={handleFinish} className="ev-card p-6 lg:p-8 max-w-3xl space-y-6">
      {/* Step indicator */}
      <ol className="grid grid-cols-4 gap-2 text-xs font-semibold">
        {['1. Details', '2. Date & Venue', '3. Registration', '4. Publish'].map((label, idx) => {
          const active = step === idx + 1;
          const done = step > idx + 1;
          return (
            <li key={label}>
              <button
                type="button"
                onClick={() => goToStep(idx + 1)}
                className={`w-full py-2 px-2 rounded-lg text-center border ${
                  active
                    ? 'bg-[var(--ev-blue)] text-white border-[var(--ev-blue)]'
                    : done
                      ? 'bg-[#12945A]/15 text-[#12945A] border-[#12945A]/30'
                      : 'border-[var(--ev-border)] text-[var(--ev-muted)]'
                }`}
              >
                {label}
              </button>
            </li>
          );
        })}
      </ol>

      {error && <ErrorBanner message={error} />}

      {step === 1 && (
        <div className="space-y-4">
          <div>
            <label htmlFor="w-title" className="block text-sm font-medium mb-1">
              Event title *
            </label>
            <input
              id="w-title"
              className="ev-input"
              placeholder="e.g. Global Product Summit 2027"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="w-cat" className="block text-sm font-medium mb-1">
                Category
              </label>
              <select
                id="w-cat"
                className="ev-input"
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
              >
                {EVENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {LABELS.category[c]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="w-curr" className="block text-sm font-medium mb-1">
                Currency
              </label>
              <select
                id="w-curr"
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
          <div>
            <label htmlFor="w-summary" className="block text-sm font-medium mb-1">
              Short summary
            </label>
            <input
              id="w-summary"
              className="ev-input"
              maxLength={280}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="w-desc" className="block text-sm font-medium mb-1">
              Full description
            </label>
            <textarea
              id="w-desc"
              rows={4}
              className="ev-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div>
            <label htmlFor="w-tz" className="block text-sm font-medium mb-1">
              Event timezone
            </label>
            <select
              id="w-tz"
              className="ev-input"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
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
              <label htmlFor="w-start" className="block text-sm font-medium mb-1">
                Starts (in event timezone)
              </label>
              <input
                id="w-start"
                type="datetime-local"
                max="2199-12-31T23:59"
                className="ev-input"
                value={startLocal}
                onChange={(e) => {
                  setStartLocal(e.target.value);
                  setLongDurationConfirmed(false);
                  if (error) setError(null);
                }}
                required
              />
            </div>
            <div>
              <label htmlFor="w-end" className="block text-sm font-medium mb-1">
                Ends (in event timezone)
              </label>
              <input
                id="w-end"
                type="datetime-local"
                min={startLocal || undefined}
                max={maxEventEndLocal(startLocal)}
                className={`ev-input ${isDateRangeInvalid ? 'border-[#C62828] ring-1 ring-[#C62828]' : ''}`}
                value={endLocal}
                onChange={(e) => {
                  setEndLocal(e.target.value);
                  setLongDurationConfirmed(false);
                  if (error) setError(null);
                }}
                required
              />
              {dateCheck.error && (
                <p className="text-xs text-[#C62828] mt-1">{dateCheck.error}</p>
              )}
              {!dateCheck.error && dateCheck.warning && (
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
                  ⚠ {dateCheck.warning}
                </p>
              )}
            </div>
          </div>

          <div className="border-t border-[var(--ev-border)] pt-4 space-y-4">
            <h2 className="font-bold text-sm">Venue or online link</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <input
                className="ev-input"
                placeholder="Venue name"
                value={venueName}
                onChange={(e) => setVenueName(e.target.value)}
              />
              <input
                className="ev-input"
                placeholder="Street address"
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
              />
              <input
                className="ev-input"
                placeholder="City"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
              <select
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
            <input
              type="url"
              className="ev-input"
              placeholder="Online meeting URL (optional, https://...)"
              value={onlineUrl}
              onChange={(e) => setOnlineUrl(e.target.value)}
            />

            {/* Google Map Coordinates (Free Embed) */}
            <div className="rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)] p-4 space-y-3">
              <div>
                <p className="text-xs font-bold">Venue Coordinates (Google Map Pin)</p>
                <p className="text-[11px] text-[var(--ev-muted)]">
                  Paste a Google Maps link or coordinates (e.g. <code>26.2285, 50.5860</code>) or
                  enter Latitude &amp; Longitude below so attendees see the exact map pin.
                </p>
              </div>
              <input
                className="ev-input text-xs"
                placeholder="Paste Google Maps link or '26.2285, 50.5860' to auto-fill..."
                value={coordsPaste}
                onChange={(e) => parseCoordsInput(e.target.value)}
              />
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  className="ev-input text-sm"
                  placeholder="Latitude (e.g. 26.2285)"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                />
                <input
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  className="ev-input text-sm"
                  placeholder="Longitude (e.g. 50.5860)"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                />
              </div>
              {latitude.trim() && longitude.trim() && (
                <div className="rounded-xl overflow-hidden border border-[var(--ev-border)] h-48">
                  <iframe
                    title="Venue Map Preview"
                    src={`https://maps.google.com/maps?q=${encodeURIComponent(`${latitude.trim()},${longitude.trim()}`)}&z=15&output=embed`}
                    className="w-full h-full border-0"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-6">
          {/* Ticket Categories & Pricing */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm">Ticket categories &amp; pricing ({currency})</h2>
                <p className="text-xs text-[var(--ev-muted)]">
                  Set prices for each ticket type (e.g. Standard, VIP, Student Discount, Early Bird,
                  or Free).
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: '+ Standard', name: 'Standard Pass', audience: 'GENERAL', price: '20', capacity: '100' },
                  { label: '+ VIP', name: 'VIP Pass', audience: 'VIP', price: '50', capacity: '30' },
                  { label: '+ Student Discount', name: 'Student Pass (Discount)', audience: 'STUDENT', price: '10', capacity: '50' },
                  { label: '+ Early Bird', name: 'Early Bird Pass', audience: 'EARLY_BIRD', price: '15', capacity: '40' },
                  { label: '+ Free', name: 'Free Admission', audience: 'GENERAL', price: '0', capacity: '100' },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setTicketTiers((prev) => [
                        ...prev,
                        {
                          name: preset.name,
                          audience: preset.audience,
                          price: preset.price,
                          capacity: preset.capacity,
                          maxPerOrder: '5',
                        },
                      ])
                    }
                    className="px-2.5 py-1 rounded-lg border border-[var(--ev-border)] text-xs font-semibold hover:border-[var(--ev-blue)] hover:text-[var(--ev-blue)]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              {ticketTiers.map((tier, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl border border-[var(--ev-border)] bg-[var(--ev-surface)]/40 grid sm:grid-cols-12 gap-2.5 items-end"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-semibold text-[var(--ev-muted)] mb-1">
                      Ticket name
                    </label>
                    <input
                      className="ev-input !min-h-[38px] text-sm"
                      placeholder="e.g. VIP Pass, Student Pass"
                      value={tier.name}
                      onChange={(e) =>
                        setTicketTiers((prev) =>
                          prev.map((t, i) => (i === idx ? { ...t, name: e.target.value } : t)),
                        )
                      }
                      required
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-[var(--ev-muted)] mb-1">
                      Category / Tier
                    </label>
                    <select
                      className="ev-input !min-h-[38px] text-sm"
                      value={tier.audience}
                      onChange={(e) =>
                        setTicketTiers((prev) =>
                          prev.map((t, i) => (i === idx ? { ...t, audience: e.target.value } : t)),
                        )
                      }
                    >
                      <option value="GENERAL">General / Standard</option>
                      <option value="VIP">VIP</option>
                      <option value="STUDENT">Student (Special Discount)</option>
                      <option value="EARLY_BIRD">Early Bird</option>
                      <option value="GROUP">Group</option>
                      <option value="MEMBER">Member</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-[var(--ev-muted)] mb-1">
                      Price ({currency})
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      className="ev-input !min-h-[38px] text-sm"
                      value={tier.price}
                      onChange={(e) =>
                        setTicketTiers((prev) =>
                          prev.map((t, i) => (i === idx ? { ...t, price: e.target.value } : t)),
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-[var(--ev-muted)] mb-1">
                      Qty / Seats
                    </label>
                    <input
                      type="number"
                      min={1}
                      className="ev-input !min-h-[38px] text-sm"
                      value={tier.capacity}
                      onChange={(e) =>
                        setTicketTiers((prev) =>
                          prev.map((t, i) => (i === idx ? { ...t, capacity: e.target.value } : t)),
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    {ticketTiers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setTicketTiers((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-xs text-[#C62828] font-semibold py-2 hover:underline"
                        title="Remove tier"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allowCash}
                  onChange={(e) => setAllowCash(e.target.checked)}
                />
                Allow Cash / Pay at venue
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allowOnline}
                  onChange={(e) => setAllowOnline(e.target.checked)}
                />
                Allow Online payment
              </label>
            </div>

            <div className="pt-2 space-y-1.5">
              <label htmlFor="w-issuance" className="block text-sm font-medium">
                Ticket Issuance Mode
              </label>
              <select
                id="w-issuance"
                className="ev-input text-sm"
                value={ticketIssuanceMode}
                onChange={(e) =>
                  setTicketIssuanceMode(
                    e.target.value as 'INDIVIDUAL' | 'COLLECTIVE_PER_CATEGORY',
                  )
                }
              >
                <option value="INDIVIDUAL">
                  Individual ticket per attendee (separate QR for every ticket — recommended)
                </option>
                <option value="COLLECTIVE_PER_CATEGORY">
                  Collective ticket per category (group QR per tier; Standard &amp; VIP always separate)
                </option>
              </select>
              <p className="text-xs text-[var(--ev-muted)]">
                Different pass categories (e.g. Standard Pass vs VIP Pass) are always issued as
                separate QR tickets.
              </p>
            </div>
          </div>

          <div className="border-t border-[var(--ev-border)] pt-4 space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="w-cap" className="block text-sm font-medium mb-1">
                Total capacity (leave blank for unlimited)
              </label>
              <input
                id="w-cap"
                type="number"
                min={1}
                className="ev-input"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="w-dup" className="block text-sm font-medium mb-1">
                Duplicate registration rule
              </label>
              <select
                id="w-dup"
                className="ev-input"
                value={duplicateRule}
                onChange={(e) => setDuplicateRule(e.target.value as DuplicateRule)}
              >
                {DUPLICATE_RULES.map((r) => (
                  <option key={r} value={r}>
                    {LABELS.duplicateRule[r]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="w-pol" className="block text-sm font-medium mb-1">
              Event policies &amp; terms
            </label>
            <textarea
              id="w-pol"
              rows={3}
              className="ev-input"
              placeholder="Cancellation policy, age restrictions, code of conduct..."
              value={policies}
              onChange={(e) => setPolicies(e.target.value)}
            />
          </div>
          <p className="text-xs text-[var(--ev-muted)]">
            You can add multiple sessions, upload a poster image, and add custom registration
            questions right after creating the event.
          </p>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4">
          <div>
            <label htmlFor="w-vis" className="block text-sm font-medium mb-1">
              Visibility
            </label>
            <select
              id="w-vis"
              className="ev-input"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as EventVisibility)}
            >
              {EVENT_VISIBILITIES.map((v) => (
                <option key={v} value={v}>
                  {LABELS.visibility[v]}
                </option>
              ))}
            </select>
          </div>

          {visibility === 'PASSWORD' && (
            <div>
              <label htmlFor="w-pw" className="block text-sm font-medium mb-1">
                Access password *
              </label>
              <input
                id="w-pw"
                type="password"
                minLength={4}
                className="ev-input"
                value={accessPassword}
                onChange={(e) => setAccessPassword(e.target.value)}
                required
              />
            </div>
          )}

          <label className="flex items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={publishNow}
              onChange={(e) => setPublishNow(e.target.checked)}
              className="h-4 w-4"
            />
            <span>Publish and open registration immediately</span>
          </label>
        </div>
      )}

      <div className="flex items-center justify-between pt-4 border-t border-[var(--ev-border)]">
        <button
          type="button"
          disabled={step === 1}
          onClick={() => setStep((s) => Math.max(1, s - 1))}
          className="ev-btn-secondary"
        >
          Back
        </button>

        {step < 4 ? (
          <button
            type="button"
            onClick={() => goToStep(step + 1)}
            disabled={step === 2 && isDateRangeInvalid}
            className="ev-btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Continue
          </button>
        ) : (
          <button type="submit" disabled={submitting} className="ev-btn-cta">
            {submitting ? 'Saving...' : publishNow ? 'Create & publish event' : 'Save draft'}
          </button>
        )}
      </div>
    </form>
  );
}

export default function NewEventPage() {
  return (
    <OrganizerShell title="Create an event">
      <Suspense fallback={null}>
        <WizardContent />
      </Suspense>
    </OrganizerShell>
  );
}
