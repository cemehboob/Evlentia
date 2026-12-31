'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  COUNTRY_CODES,
  countryName,
  DEFAULT_CURRENCIES,
  DEFAULT_DISPLAY_PREFERENCES,
  DEFAULT_UI_CONTROLS,
  EVENT_CATEGORIES,
  EVENT_VISIBILITIES,
  formatMoney,
  maxEventEndLocal,
  validateEventDateRange,
  zonedTimeToUtc,
  type DisplayPreferences,
  type UiControls,
} from '@eventora/contracts';
import { AdminDisplayPrefsButton, applyDisplayPreferences } from '@/components/admin/display-prefs';
import { AdminTicketScanner } from '@/components/admin/ticket-scanner';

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
import { adminFetch, API_BASE } from '@/lib/admin-api';
import { AdminChart } from '@/components/admin/echart';
import { AdminCreditsPanel } from '@/components/admin/credits-panel';

type Section =
  | 'overview'
  | 'scanner'
  | 'analytics'
  | 'credits'
  | 'licenses'
  | 'branding'
  | 'organizers'
  | 'users'
  | 'events'
  | 'settings'
  | 'audit'
  | 'health';

export default function AdminPortalPage() {
  const [authed, setAuthed] = useState(false);
  const [checking, setChecking] = useState(true);
  const [section, setSection] = useState<Section>('overview');

  // Login / MFA state
  const [email, setEmail] = useState('cemehboob1@gmail.com');
  const [password, setPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [mfaQr, setMfaQr] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [authStep, setAuthStep] = useState<'login' | 'forgot' | 'reset'>('login');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Data state
  const [overview, setOverview] = useState<any>(null);
  const [platformAnalytics, setPlatformAnalytics] = useState<any>(null);
  const [adminExports, setAdminExports] = useState<any[]>([]);
  const [branding, setBranding] = useState<{ settings: any; assets: any[] } | null>(null);
  const [logoVariant, setLogoVariant] = useState<'LIGHT' | 'DARK' | 'SQUARE'>('LIGHT');
  const [organizers, setOrganizers] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>(null);
  const [flags, setFlags] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [health, setHealth] = useState<any>(null);
  const [fxRates, setFxRates] = useState<any[]>([]);
  const [rateTiers, setRateTiers] = useState<any[]>([]);
  const [licensePackages, setLicensePackages] = useState<any[]>([]);
  const [orgLicenses, setOrgLicenses] = useState<{ organizations: any[]; pendingPurchases: any[] }>({
    organizations: [],
    pendingPurchases: [],
  });
  const [fxCode, setFxCode] = useState('BHD');
  const [fxVal, setFxVal] = useState('0.376');
  const [tierMin, setTierMin] = useState('1');
  const [tierMax, setTierMax] = useState('499');
  const [tierUsdCents, setTierUsdCents] = useState('30');
  const [tierStartDate, setTierStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [tierEndDate, setTierEndDate] = useState('');
  const [pkgName, setPkgName] = useState('');
  const [pkgCount, setPkgCount] = useState('500');
  const [pkgUsd, setPkgUsd] = useState('99');
  const [pkgStartDate, setPkgStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [pkgEndDate, setPkgEndDate] = useState('');
  const [reviewingOrg, setReviewingOrg] = useState<any | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [adminPrefs, setAdminPrefs] = useState<DisplayPreferences>(DEFAULT_DISPLAY_PREFERENCES);
  const [adminUser, setAdminUser] = useState<{ name: string; email: string; platformRole: string } | null>(null);
  const [uiControls, setUiControls] = useState<UiControls>(DEFAULT_UI_CONTROLS);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [adminCurPw, setAdminCurPw] = useState('');
  const [adminNewPw, setAdminNewPw] = useState('');
  const [adminConfPw, setAdminConfPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  // Admin event edit form
  const [editingEvent, setEditingEvent] = useState<any | null>(null);
  const [evForm, setEvForm] = useState({
    title: '',
    category: 'CORPORATE',
    summary: '',
    description: '',
    timezone: 'UTC',
    currency: 'USD',
    startLocal: '',
    endLocal: '',
    venueName: '',
    addressLine: '',
    city: '',
    country: '',
    onlineUrl: '',
    capacity: '',
    policies: '',
    visibility: 'PUBLIC',
  });
  const [savingEvent, setSavingEvent] = useState(false);

  const toLocalDateInput = (iso: string, tz: string) => {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(new Date(iso));
      const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
      const hh = get('hour') === '24' ? '00' : get('hour');
      return `${get('year')}-${get('month')}-${get('day')}T${hh}:${get('minute')}`;
    } catch {
      return iso.slice(0, 16);
    }
  };

  const openEditEvent = (ev: any) => {
    setEditingEvent(ev);
    setEvForm({
      title: ev.title ?? '',
      category: ev.category ?? 'CORPORATE',
      summary: ev.summary ?? '',
      description: ev.description ?? '',
      timezone: ev.timezone ?? 'UTC',
      currency: ev.currency ?? 'USD',
      startLocal: toLocalDateInput(ev.startsAt, ev.timezone ?? 'UTC'),
      endLocal: toLocalDateInput(ev.endsAt, ev.timezone ?? 'UTC'),
      venueName: ev.venueName ?? '',
      addressLine: ev.addressLine ?? '',
      city: ev.city ?? '',
      country: ev.country ?? '',
      onlineUrl: ev.onlineUrl ?? '',
      capacity: ev.capacity ? String(ev.capacity) : '',
      policies: ev.policies ?? '',
      visibility: ev.visibility ?? 'PUBLIC',
    });
    setError(null);
    setNotice(null);
  };

  const adminEvDateCheck = validateEventDateRange(evForm.startLocal, evForm.endLocal);
  const isAdminEvDateInvalid = Boolean(adminEvDateCheck.error);

  const saveAdminEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent) return;
    if (!evForm.startLocal || !evForm.endLocal || adminEvDateCheck.error) {
      setError(adminEvDateCheck.error ?? 'End date and time must be after start date and time.');
      return;
    }
    if (adminEvDateCheck.warning) {
      const ok = window.confirm(
        `${adminEvDateCheck.warning}\n\nAre you sure you want to save this end date?`,
      );
      if (!ok) return;
    }
    setSavingEvent(true);
    setError(null);
    try {
      await adminFetch(`/admin/events/${editingEvent.id}`, {
        method: 'PATCH',
        json: {
          title: evForm.title.trim(),
          category: evForm.category,
          summary: evForm.summary.trim() || null,
          description: evForm.description.trim() || null,
          timezone: evForm.timezone,
          currency: evForm.currency,
          startsAt: zonedTimeToUtc(evForm.startLocal, evForm.timezone).toISOString(),
          endsAt: zonedTimeToUtc(evForm.endLocal, evForm.timezone).toISOString(),
          venueName: evForm.venueName.trim() || null,
          addressLine: evForm.addressLine.trim() || null,
          city: evForm.city.trim() || null,
          country: evForm.country || null,
          onlineUrl: evForm.onlineUrl.trim() || null,
          capacity: evForm.capacity ? Number(evForm.capacity) : null,
          policies: evForm.policies.trim() || null,
          visibility: evForm.visibility,
        },
      });
      setNotice(`Updated event "${evForm.title.trim()}".`);
      setEditingEvent(null);
      await loadSection('events');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update event');
    } finally {
      setSavingEvent(false);
    }
  };

  const loadSection = useCallback(async (sec: Section) => {
    setError(null);
    try {
      if (sec === 'overview') {
        setOverview(await adminFetch('/admin/overview'));
      } else if (sec === 'analytics') {
        const [pa, ex] = await Promise.all([
          adminFetch('/admin/analytics/platform?preset=30d'),
          adminFetch<any[]>('/admin/analytics/exports'),
        ]);
        setPlatformAnalytics(pa);
        setAdminExports(ex);
      } else if (sec === 'licenses') {
        const [fx, tiers, pkgs, orgs] = await Promise.all([
          adminFetch<any[]>('/admin/fx-rates'),
          adminFetch<any[]>('/admin/licenses/rate-tiers'),
          adminFetch<any[]>('/admin/licenses/packages'),
          adminFetch<{ organizations: any[]; pendingPurchases: any[] }>('/admin/licenses/orgs'),
        ]);
        setFxRates(fx);
        setRateTiers(tiers);
        setLicensePackages(pkgs);
        setOrgLicenses(orgs);
      } else if (sec === 'branding') {
        setBranding(await adminFetch('/admin/branding'));
      } else if (sec === 'organizers') {
        const res = await adminFetch<{ items: any[] }>('/admin/organizers?page=1&pageSize=50');
        setOrganizers(res.items);
      } else if (sec === 'users') {
        const res = await adminFetch<{ items: any[] }>('/admin/users?page=1&pageSize=50');
        setUsers(res.items);
      } else if (sec === 'events') {
        const [ev, rep] = await Promise.all([
          adminFetch<{ items: any[] }>('/admin/events?page=1&pageSize=50'),
          adminFetch<{ items: any[] }>('/admin/reports?page=1&pageSize=50'),
        ]);
        setEvents(ev.items);
        setReports(rep.items);
      } else if (sec === 'settings') {
        const [s, f, a] = await Promise.all([
          adminFetch('/admin/settings'),
          adminFetch<any[]>('/admin/flags'),
          adminFetch<any[]>('/admin/announcements'),
        ]);
        setSettings(s);
        setFlags(f);
        setAnnouncements(a);
      } else if (sec === 'audit') {
        const res = await adminFetch<{ items: any[] }>('/admin/audit?page=1&pageSize=50');
        setAudit(res.items);
      } else if (sec === 'health') {
        setHealth(await adminFetch('/admin/health'));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load admin data');
    }
  }, []);

  useEffect(() => {
    adminFetch('/admin/overview')
      .then((ov) => {
        setOverview(ov);
        setAuthed(true);
      })
      .catch(() => setAuthed(false))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (authed) {
      loadSection(section);
      adminFetch<{ user?: { name: string; email: string; platformRole: string } }>('/auth/me')
        .then((me) => {
          if (me?.user) setAdminUser(me.user);
        })
        .catch(() => {});
      adminFetch<{ preferences: DisplayPreferences; uiControls: UiControls }>('/auth/preferences')
        .then((res) => {
          setAdminPrefs(res.preferences);
          setUiControls(res.uiControls);
          applyDisplayPreferences(res.preferences, res.uiControls);
        })
        .catch(() => {});
    }
  }, [authed, section, loadSection]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      if (challengeToken) {
        await adminFetch('/auth/mfa/verify', {
          method: 'POST',
          json: { challengeToken, code: mfaCode },
        });
        setAuthed(true);
        setChallengeToken(null);
        setMfaQr(null);
        setMfaCode('');
        return;
      }

      const res = await adminFetch<{
        mfaSetupRequired?: boolean;
        mfaRequired?: boolean;
        challengeToken?: string;
      }>('/auth/login?audience=admin', {
        method: 'POST',
        json: { email, password },
      });

      if (res.mfaSetupRequired && res.challengeToken) {
        setChallengeToken(res.challengeToken);
        const qr = await adminFetch<{ secret: string; qrDataUrl: string }>(
          '/auth/mfa/setup-challenge',
          { method: 'POST', json: { challengeToken: res.challengeToken } },
        );
        setMfaQr(qr);
        return;
      }
      if (res.mfaRequired && res.challengeToken) {
        setChallengeToken(res.challengeToken);
        return;
      }
      setAuthed(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Administrator sign-in failed');
    }
  };

  if (checking) {
    return <div className="min-h-screen flex items-center justify-center text-sm">Loading...</div>;
  }

  if (!authed) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-[#0B2472]">
        <div className="ev-card p-8 w-full max-w-md space-y-6">
          <div className="flex items-center gap-3">
            <img src="/EvlentiaLogo.png" alt="Evlentia" className="h-9 w-auto" />
            <span className="px-2 py-0.5 rounded bg-[#0B2472] text-white text-xs font-bold">
              ADMIN PORTAL
            </span>
          </div>
          <div>
            <h1 className="text-xl font-bold">
              {mfaQr
                ? 'Enrol administrator MFA'
                : challengeToken
                  ? 'Enter MFA code'
                  : authStep === 'forgot'
                    ? 'Reset administrator password'
                    : authStep === 'reset'
                      ? 'Set up a new password'
                      : 'Administrator sign in'}
            </h1>
            <p className="text-xs text-[var(--ev-muted)] mt-1">
              {authStep === 'forgot'
                ? 'Enter your admin email to receive a 6-digit password reset code.'
                : authStep === 'reset'
                  ? 'Enter the 6-digit code sent to your email and choose your new password.'
                  : 'Multi-factor authentication is mandatory for all platform administrators.'}
            </p>
          </div>

          {authError && (
            <div className="rounded-lg bg-[#C62828]/10 border border-[#C62828]/30 p-3 text-xs text-[#C62828] font-medium">
              {authError}
            </div>
          )}
          {authNotice && (
            <div className="rounded-lg bg-emerald-100 border border-emerald-500/40 p-3 text-xs text-emerald-950 font-medium">
              ✓ {authNotice}
            </div>
          )}

          {authStep === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              {!challengeToken ? (
                <>
                  <input
                    type="email"
                    className="ev-input"
                    placeholder="Admin email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                  <div className="space-y-1">
                    <input
                      type="password"
                      className="ev-input"
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                    <div className="text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthError(null);
                          setAuthNotice(null);
                          setAuthStep('forgot');
                        }}
                        className="text-xs text-[var(--ev-blue)] hover:underline font-medium"
                      >
                        Forgot / Reset password?
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {mfaQr && (
                    <div className="space-y-2 text-center">
                      <img
                        src={mfaQr.qrDataUrl}
                        alt="TOTP QR code"
                        className="w-44 h-44 mx-auto border rounded-lg p-2 bg-white"
                      />
                      <p className="text-[11px] font-mono break-all text-[var(--ev-muted)]">
                        Secret: {mfaQr.secret}
                      </p>
                    </div>
                  )}
                  <input
                    className="ev-input font-mono text-center text-lg tracking-widest"
                    placeholder="6-digit code"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    required
                  />
                </>
              )}
              <button type="submit" className="ev-btn-primary w-full">
                {challengeToken ? 'Verify & enter' : 'Continue'}
              </button>
            </form>
          )}

          {authStep === 'forgot' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAuthError(null);
                setAuthNotice(null);
                try {
                  await adminFetch('/auth/forgot-password', {
                    method: 'POST',
                    json: { email },
                  });
                  setAuthNotice(
                    `If an admin account exists for ${email}, a 6-digit reset code has been sent by email.`,
                  );
                  setAuthStep('reset');
                } catch (err) {
                  setAuthError(err instanceof Error ? err.message : 'Unable to send reset code');
                }
              }}
              className="space-y-4"
            >
              <input
                type="email"
                className="ev-input"
                placeholder="Admin email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <button type="submit" className="ev-btn-primary w-full">
                Send reset code to email
              </button>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setAuthStep('login');
                  }}
                  className="text-[var(--ev-muted)] hover:underline"
                >
                  ← Back to sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setAuthStep('reset');
                  }}
                  className="text-[var(--ev-blue)] hover:underline font-medium"
                >
                  Already have a code?
                </button>
              </div>
            </form>
          )}

          {authStep === 'reset' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAuthError(null);
                setAuthNotice(null);
                if (newPassword !== confirmPassword) {
                  setAuthError('New password and confirmation do not match.');
                  return;
                }
                try {
                  await adminFetch('/auth/reset-password', {
                    method: 'POST',
                    json: { email, code: resetCode.trim(), password: newPassword },
                  });
                  setPassword('');
                  setResetCode('');
                  setNewPassword('');
                  setConfirmPassword('');
                  setAuthNotice('Password updated! Sign in with your new password.');
                  setAuthStep('login');
                } catch (err) {
                  setAuthError(err instanceof Error ? err.message : 'Password reset failed');
                }
              }}
              className="space-y-3"
            >
              <input
                type="email"
                className="ev-input"
                placeholder="Admin email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <input
                inputMode="numeric"
                maxLength={6}
                className="ev-input font-mono text-center text-lg tracking-widest"
                placeholder="6-digit email code"
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                required
              />
              <input
                type="password"
                minLength={10}
                className="ev-input"
                placeholder="New password (min 10 chars, letter + number)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <input
                type="password"
                minLength={10}
                className="ev-input"
                placeholder="Confirm new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
              <button type="submit" className="ev-btn-primary w-full">
                Save new password
              </button>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setAuthStep('forgot');
                  }}
                  className="text-[var(--ev-blue)] hover:underline"
                >
                  Resend code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthError(null);
                    setAuthStep('login');
                  }}
                  className="text-[var(--ev-muted)] hover:underline"
                >
                  ← Back to sign in
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    );
  }

  const navItems: [Section, string][] = [
    ['overview', 'Overview'],
    ['scanner', 'Scan Ticket'],
    ['analytics', 'Platform Analytics'],
    ['credits', 'Ticket Credits & Quotas'],
    ['licenses', 'Licenses & FX Rates'],
    ['branding', 'Settings → Branding'],
    ['organizers', 'Organizers'],
    ['users', 'Users & Roles'],
    ['events', 'Events & Moderation'],
    ['settings', 'Settings & Flags'],
    ['audit', 'Audit Log'],
    ['health', 'System Health'],
  ];

  const adminMenuStyle = adminPrefs.menuStyle ?? 'sidebar';
  const adminRoleLabel =
    adminUser?.platformRole === 'SUPER_ADMIN'
      ? 'Super Admin'
      : adminUser?.platformRole === 'SUPPORT'
        ? 'Support'
        : 'Admin';
  const adminIdentityLabel = adminUser?.name
    ? `${adminUser.name} (${adminRoleLabel})`
    : adminRoleLabel;

  return (
    <div className={`min-h-screen flex flex-col ${adminMenuStyle === 'topbar' ? '' : 'md:flex-row'}`}>
      {/* Mobile / small-tablet top bar (< md) */}
      <div className="md:hidden sticky top-0 z-30 bg-[#0B2472] text-white px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <img src="/EvlentiaLogo.png" alt="Evlentia" className="h-7 w-auto bg-white rounded px-1.5 py-0.5 shrink-0" />
          <span className="text-xs font-bold text-[#FF9A00] truncate" title={adminIdentityLabel}>
            {adminIdentityLabel}
          </span>
        </div>
        <button
          type="button"
          aria-label="Toggle admin navigation"
          onClick={() => setMobileNavOpen((v) => !v)}
          className="px-3 py-1.5 rounded-lg border border-white/25 text-xs font-semibold"
        >
          {mobileNavOpen ? '✕ Close' : '☰ Menu'}
        </button>
      </div>

      {mobileNavOpen && (
        <div className="md:hidden bg-[#0B2472] text-white px-4 pb-4 space-y-1 border-b border-white/15">
          {navItems.map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setSection(k);
                setMobileNavOpen(false);
              }}
              className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium min-h-[44px] ${
                section === k ? 'bg-[#0A6CF0] text-white' : 'text-white/85 hover:bg-white/10'
              }`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={async () => {
              setMobileNavOpen(false);
              await adminFetch('/auth/logout', { method: 'POST' }).catch(() => {});
              setAuthed(false);
            }}
            className="w-full mt-2 px-3 py-2 rounded-lg border border-white/25 text-xs font-semibold hover:bg-white/10 min-h-[44px]"
          >
            Sign out
          </button>
        </div>
      )}

      {adminMenuStyle !== 'topbar' && (
      <aside
        className={`hidden md:flex shrink-0 bg-[#0B2472] text-white p-5 flex-col justify-between gap-6 ${
          adminMenuStyle === 'compact' ? 'md:w-44' : 'md:w-64'
        }`}
      >
        <div className="space-y-6">
          <div className="flex items-center gap-2 min-w-0">
            <img src="/EvlentiaLogo.png" alt="Evlentia" className="h-8 w-auto bg-white rounded px-1.5 py-0.5 shrink-0" />
            <span className="text-xs font-bold text-[#FF9A00] leading-tight break-words" title={adminIdentityLabel}>
              {adminIdentityLabel}
            </span>
          </div>
          <nav className="space-y-1">
            {navItems.map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSection(k)}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium min-h-[44px] ${
                  section === k ? 'bg-[#0A6CF0] text-white' : 'text-white/80 hover:bg-white/10'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        <button
          type="button"
          onClick={async () => {
            await adminFetch('/auth/logout', { method: 'POST' }).catch(() => {});
            setAuthed(false);
          }}
          className="px-3 py-2 rounded-lg border border-white/25 text-xs font-semibold hover:bg-white/10 min-h-[44px]"
        >
          Sign out
        </button>
      </aside>
      )}

      <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-6xl w-full min-w-0 space-y-6">
        {adminMenuStyle === 'topbar' && (
          <div className="hidden md:flex bg-[#0B2472] text-white rounded-xl p-3 flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <img src="/EvlentiaLogo.png" alt="Evlentia" className="h-7 w-auto bg-white rounded px-1.5 py-0.5 shrink-0" />
              <span className="text-xs font-bold text-[#FF9A00] truncate" title={adminIdentityLabel}>
                {adminIdentityLabel}
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {navItems.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSection(k)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${
                    section === k ? 'bg-[#0A6CF0] text-white' : 'text-white/80 hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-bold capitalize">{section.replace('-', ' ')}</h1>
          <div className="flex items-center gap-2">
            <AdminDisplayPrefsButton
              preferences={adminPrefs}
              uiControls={uiControls}
              onSaved={(p) => setAdminPrefs(p)}
            />
            <button
              type="button"
              onClick={() => loadSection(section)}
              className="ev-btn-secondary text-xs"
            >
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-[#C62828]/40 bg-[#C62828]/10 p-3 text-sm text-[#C62828]">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-[#12945A]/40 bg-[#12945A]/10 p-3 text-sm text-[#12945A]">
            ✓ {notice}
          </div>
        )}

        {section === 'scanner' && <AdminTicketScanner />}

        {section === 'overview' && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                ['Organizations', overview.counts.orgsTotal],
                ['Pending verification', overview.counts.orgsPending],
                ['Users', overview.counts.usersTotal],
                ['Events (live)', `${overview.counts.eventsTotal} (${overview.counts.eventsLive})`],
                ['Registrations', overview.counts.attendeesTotal],
                ['Open reports', overview.counts.openReports],
                ['Suspended events', overview.counts.eventsSuspended],
                ['Job queue', overview.queue.running ? 'Running' : 'Inline'],
              ].map(([label, val]) => (
                <div key={String(label)} className="ev-card p-5">
                  <p className="text-xs uppercase text-[var(--ev-muted)] font-semibold">{label}</p>
                  <p className="text-2xl font-bold mt-1">{val}</p>
                </div>
              ))}
            </div>

            <div className="ev-card p-5 space-y-3">
              <h2 className="font-bold">Recent audit activity</h2>
              <div className="divide-y divide-[var(--ev-border)] text-sm">
                {overview.recentAudit.map((a: any) => (
                  <div key={a.id} className="py-2 flex flex-wrap justify-between gap-2">
                    <span>
                      <code className="font-mono text-xs bg-[var(--ev-surface)] px-1.5 py-0.5 rounded mr-2">
                        {a.action}
                      </code>
                      {a.entity} ({a.actor?.email ?? 'system'})
                    </span>
                    <span className="text-xs text-[var(--ev-muted)]">
                      {new Date(a.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {section === 'analytics' && platformAnalytics && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                ['Organizers', platformAnalytics.counts.organizersTotal],
                ['Verified Orgs', platformAnalytics.counts.organizersVerified],
                ['Live Events', platformAnalytics.counts.liveEvents],
                ['Verification Queue', platformAnalytics.counts.verificationQueue],
              ].map(([label, val]) => (
                <div key={String(label)} className="ev-card p-5">
                  <p className="text-xs uppercase text-[var(--ev-muted)] font-semibold">{label}</p>
                  <p className="text-2xl font-bold mt-1">{val}</p>
                </div>
              ))}
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <AdminChart
                title="Daily Platform Orders (30d)"
                option={
                  platformAnalytics.dailyOrders.length
                    ? {
                        tooltip: { trigger: 'axis' },
                        xAxis: {
                          type: 'category',
                          data: platformAnalytics.dailyOrders.map((d: any) => d.date),
                        },
                        yAxis: { type: 'value' },
                        series: [
                          {
                            type: 'line',
                            smooth: true,
                            areaStyle: { opacity: 0.2 },
                            data: platformAnalytics.dailyOrders.map((d: any) => d.count),
                          },
                        ],
                      }
                    : null
                }
              />

              <AdminChart
                title="Top Events by Registrations"
                option={
                  platformAnalytics.topEvents.length
                    ? {
                        tooltip: { trigger: 'axis' },
                        grid: { left: 130, right: 20, top: 10, bottom: 24 },
                        xAxis: { type: 'value' },
                        yAxis: {
                          type: 'category',
                          data: platformAnalytics.topEvents.map((e: any) => e.title.slice(0, 22)),
                        },
                        series: [
                          {
                            type: 'bar',
                            data: platformAnalytics.topEvents.map((e: any) => e.attendees),
                          },
                        ],
                      }
                    : null
                }
              />
            </div>

            <div className="ev-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-bold">Volume &amp; Fees by Currency (Never Mixed)</h2>
                <div className="flex gap-2">
                  {(['PDF', 'XLSX', 'CSV'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={async () => {
                        await adminFetch('/admin/analytics/exports', {
                          method: 'POST',
                          json: { reportKey: 'admin_platform', format: fmt, filters: { preset: '30d' } },
                        });
                        setNotice(`Platform ${fmt} report generated.`);
                        loadSection('analytics');
                      }}
                      className="ev-btn-secondary text-xs !min-h-[36px]"
                    >
                      Export {fmt}
                    </button>
                  ))}
                </div>
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-[var(--ev-surface)] border-b uppercase text-[var(--ev-muted)]">
                  <tr>
                    <th className="px-3 py-2">Currency</th>
                    <th className="px-3 py-2">Orders</th>
                    <th className="px-3 py-2">Paid Volume</th>
                    <th className="px-3 py-2">Platform Fees</th>
                    <th className="px-3 py-2">Cash Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ev-border)]">
                  {platformAnalytics.volumeByCurrency.map((v: any) => (
                    <tr key={v.currency}>
                      <td className="px-3 py-2 font-bold">{v.currency}</td>
                      <td className="px-3 py-2">{v.orders}</td>
                      <td className="px-3 py-2">{formatMoney(v.grossMinor, v.currency)}</td>
                      <td className="px-3 py-2">{formatMoney(v.feeMinor, v.currency)}</td>
                      <td className="px-3 py-2">{formatMoney(v.pendingCashMinor, v.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {adminExports.length > 0 && (
                <div className="pt-3 border-t space-y-1 text-xs">
                  <p className="font-semibold">Recent platform exports:</p>
                  {adminExports.slice(0, 5).map((ex) => (
                    <div key={ex.id} className="flex justify-between">
                      <span>{ex.filename} ({ex.format})</span>
                      <a
                        href={`${API_BASE}/admin/analytics/exports/${ex.id}/download`}
                        className="text-[var(--ev-blue)] font-semibold hover:underline"
                      >
                        Download
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {section === 'credits' && <AdminCreditsPanel />}

        {section === 'licenses' && (
          <div className="space-y-6">
            {/* 1. USD Exchange Rates */}
            <div className="ev-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold">USD → Local Currency Exchange Rates</h2>
                  <p className="text-xs text-[var(--ev-muted)]">
                    Used to convert USD ticket license prices and calculate local-currency FX
                    snapshots across all international transactions.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await adminFetch('/admin/fx-rates/sync', { method: 'POST' });
                      setNotice('Synced live USD exchange rates.');
                      loadSection('licenses');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'FX sync failed');
                    }
                  }}
                  className="ev-btn-primary text-xs"
                >
                  Sync Live USD Rates
                </button>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await adminFetch('/admin/fx-rates', {
                    method: 'PUT',
                    json: { currencyCode: fxCode.toUpperCase(), rateFromUsd: Number(fxVal) },
                  });
                  setNotice(`Updated 1 USD = ${fxVal} ${fxCode.toUpperCase()}`);
                  loadSection('licenses');
                }}
                className="flex flex-wrap gap-2 items-end"
              >
                <div>
                  <label className="block text-xs font-semibold mb-1">Currency</label>
                  <input
                    className="ev-input !w-28"
                    value={fxCode}
                    onChange={(e) => setFxCode(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">1 USD =</label>
                  <input
                    type="number"
                    step="any"
                    className="ev-input !w-36"
                    value={fxVal}
                    onChange={(e) => setFxVal(e.target.value)}
                    required
                  />
                </div>
                <button type="submit" className="ev-btn-secondary text-xs">
                  Save rate
                </button>
              </form>
              <div className="flex flex-wrap gap-2 text-xs">
                {fxRates.map((r) => (
                  <span
                    key={r.currencyCode}
                    className="px-2.5 py-1 rounded-lg bg-[var(--ev-surface)] border border-[var(--ev-border)] font-mono"
                  >
                    1 USD = <strong>{r.rateFromUsd}</strong> {r.currencyCode}
                  </span>
                ))}
              </div>
            </div>

            {/* 2. Number-Based Ticket Rate Tiers & Preset Packages */}
            <div className="grid lg:grid-cols-2 gap-6">
              <div className="ev-card p-5 space-y-4">
                <h2 className="font-bold">Number-Based Ticket Rate Tiers (USD)</h2>
                <p className="text-xs text-[var(--ev-muted)]">
                  Effective-dated brackets for custom ticket purchases. Blank end date = currently
                  active. Ending an old rate keeps past sales intact while new sales use the new rate.
                </p>
                <div className="divide-y divide-[var(--ev-border)] text-xs">
                  {rateTiers.map((t) => {
                    const eff = t.effectiveStatus ?? (t.endDate ? 'ENDED' : 'ACTIVE');
                    const badgeCls =
                      eff === 'ACTIVE'
                        ? 'bg-[#12945A]/15 text-[#12945A]'
                        : eff === 'SCHEDULED'
                          ? 'bg-[#0A6CF0]/15 text-[#0A6CF0]'
                          : 'bg-gray-200 text-gray-600';
                    return (
                      <div key={t.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <strong>
                              {t.minTickets.toLocaleString()} –{' '}
                              {t.maxTickets ? t.maxTickets.toLocaleString() : '∞'} tickets
                            </strong>
                            <span>→ {formatMoney(t.pricePerTicketUsdMinor, 'USD')} / ticket</span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${badgeCls}`}>
                              {eff}
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--ev-muted)]">
                            Start: {t.startDate ? new Date(t.startDate).toLocaleDateString() : '—'} ·
                            End:{' '}
                            {t.endDate
                              ? new Date(t.endDate).toLocaleDateString()
                              : 'Active (no end date)'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {!t.endDate && (
                            <button
                              type="button"
                              onClick={async () => {
                                await adminFetch(`/admin/licenses/rate-tiers/${t.id}/end`, {
                                  method: 'POST',
                                  json: {},
                                });
                                setNotice('Rate tier ended. Historical sales preserved.');
                                loadSection('licenses');
                              }}
                              className="text-[var(--ev-blue)] hover:underline font-medium"
                            >
                              End now
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await adminFetch(`/admin/licenses/rate-tiers/${t.id}`, {
                                method: 'DELETE',
                              });
                              loadSection('licenses');
                            }}
                            className="text-[#C62828] hover:underline"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setError(null);
                    try {
                      await adminFetch('/admin/licenses/rate-tiers', {
                        method: 'POST',
                        json: {
                          minTickets: Number(tierMin),
                          maxTickets: tierMax ? Number(tierMax) : null,
                          pricePerTicketUsdMinor: Number(tierUsdCents),
                          startDate: tierStartDate
                            ? new Date(`${tierStartDate}T00:00:00Z`).toISOString()
                            : undefined,
                          endDate: tierEndDate
                            ? new Date(`${tierEndDate}T23:59:59Z`).toISOString()
                            : null,
                        },
                      });
                      setTierEndDate('');
                      setNotice('Added effective-dated rate tier.');
                      loadSection('licenses');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to add rate tier');
                    }
                  }}
                  className="grid grid-cols-3 gap-2 pt-2 border-t"
                >
                  <input
                    type="number"
                    className="ev-input text-xs"
                    placeholder="Min tickets"
                    value={tierMin}
                    onChange={(e) => setTierMin(e.target.value)}
                    required
                  />
                  <input
                    type="number"
                    className="ev-input text-xs"
                    placeholder="Max (blank=∞)"
                    value={tierMax}
                    onChange={(e) => setTierMax(e.target.value)}
                  />
                  <input
                    type="number"
                    className="ev-input text-xs"
                    placeholder="USD cents/tkt"
                    value={tierUsdCents}
                    onChange={(e) => setTierUsdCents(e.target.value)}
                    required
                  />
                  <label className="text-[11px] text-[var(--ev-muted)] space-y-1">
                    <span>Start date</span>
                    <input
                      type="date"
                      className="ev-input text-xs"
                      value={tierStartDate}
                      onChange={(e) => setTierStartDate(e.target.value)}
                      required
                    />
                  </label>
                  <label className="text-[11px] text-[var(--ev-muted)] space-y-1 col-span-2">
                    <span>End date (leave blank = active)</span>
                    <input
                      type="date"
                      className="ev-input text-xs"
                      value={tierEndDate}
                      onChange={(e) => setTierEndDate(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="ev-btn-primary text-xs col-span-3">
                    Add rate tier
                  </button>
                </form>
              </div>

              <div className="ev-card p-5 space-y-4">
                <h2 className="font-bold">Preset Ticket License Packages</h2>
                <p className="text-xs text-[var(--ev-muted)]">
                  Effective-dated packages. Leave End Date blank to keep a package active for new
                  sales; set an end date when replacing it with a new package.
                </p>
                <div className="divide-y divide-[var(--ev-border)] text-xs">
                  {licensePackages.map((p) => {
                    const eff = p.effectiveStatus ?? (p.endDate ? 'ENDED' : 'ACTIVE');
                    const badgeCls =
                      eff === 'ACTIVE'
                        ? 'bg-[#12945A]/15 text-[#12945A]'
                        : eff === 'SCHEDULED'
                          ? 'bg-[#0A6CF0]/15 text-[#0A6CF0]'
                          : 'bg-gray-200 text-gray-600';
                    return (
                      <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <strong>{p.name}</strong>
                            <span>
                              · {p.ticketCount.toLocaleString()} tickets ·{' '}
                              {formatMoney(p.priceUsdMinor, 'USD')}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${badgeCls}`}>
                              {eff}
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--ev-muted)]">
                            Start: {p.startDate ? new Date(p.startDate).toLocaleDateString() : '—'} ·
                            End:{' '}
                            {p.endDate
                              ? new Date(p.endDate).toLocaleDateString()
                              : 'Active (no end date)'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {!p.endDate && (
                            <button
                              type="button"
                              onClick={async () => {
                                await adminFetch(`/admin/licenses/packages/${p.id}/end`, {
                                  method: 'POST',
                                  json: {},
                                });
                                setNotice(`Package "${p.name}" ended. Historical sales preserved.`);
                                loadSection('licenses');
                              }}
                              className="text-[var(--ev-blue)] hover:underline font-medium"
                            >
                              End now
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await adminFetch(`/admin/licenses/packages/${p.id}`, {
                                method: 'DELETE',
                              });
                              loadSection('licenses');
                            }}
                            className="text-[#C62828] hover:underline"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setError(null);
                    try {
                      await adminFetch('/admin/licenses/packages', {
                        method: 'POST',
                        json: {
                          name: pkgName,
                          ticketCount: Number(pkgCount),
                          priceUsdMinor: Math.round(Number(pkgUsd) * 100),
                          startDate: pkgStartDate
                            ? new Date(`${pkgStartDate}T00:00:00Z`).toISOString()
                            : undefined,
                          endDate: pkgEndDate
                            ? new Date(`${pkgEndDate}T23:59:59Z`).toISOString()
                            : null,
                        },
                      });
                      setPkgName('');
                      setPkgEndDate('');
                      setNotice('Created effective-dated ticket license package.');
                      loadSection('licenses');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to add package');
                    }
                  }}
                  className="grid grid-cols-3 gap-2 pt-2 border-t"
                >
                  <input
                    className="ev-input text-xs"
                    placeholder="Package name"
                    value={pkgName}
                    onChange={(e) => setPkgName(e.target.value)}
                    required
                  />
                  <input
                    type="number"
                    className="ev-input text-xs"
                    placeholder="Tickets"
                    value={pkgCount}
                    onChange={(e) => setPkgCount(e.target.value)}
                    required
                  />
                  <input
                    type="number"
                    step="any"
                    className="ev-input text-xs"
                    placeholder="Price USD"
                    value={pkgUsd}
                    onChange={(e) => setPkgUsd(e.target.value)}
                    required
                  />
                  <label className="text-[11px] text-[var(--ev-muted)] space-y-1">
                    <span>Start date</span>
                    <input
                      type="date"
                      className="ev-input text-xs"
                      value={pkgStartDate}
                      onChange={(e) => setPkgStartDate(e.target.value)}
                      required
                    />
                  </label>
                  <label className="text-[11px] text-[var(--ev-muted)] space-y-1 col-span-2">
                    <span>End date (leave blank = active)</span>
                    <input
                      type="date"
                      className="ev-input text-xs"
                      value={pkgEndDate}
                      onChange={(e) => setPkgEndDate(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="ev-btn-primary text-xs col-span-3">
                    Add preset package
                  </button>
                </form>
              </div>
            </div>

            {/* 3. Pending Cash / Bank Transfer License Approvals */}
            {orgLicenses.pendingPurchases.length > 0 && (
              <div className="ev-card p-5 space-y-3">
                <h2 className="font-bold text-sm text-[#FF9A00]">
                  Pending License Purchases ({orgLicenses.pendingPurchases.length})
                </h2>
                <div className="divide-y divide-[var(--ev-border)] text-xs">
                  {orgLicenses.pendingPurchases.map((lp) => (
                    <div key={lp.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold">
                          +{lp.ticketsDelta.toLocaleString()} tickets ({lp.paymentMethod}) ·{' '}
                          {lp.localAmountMinor && lp.currency
                            ? formatMoney(lp.localAmountMinor, lp.currency)
                            : lp.totalUsdMinor
                              ? formatMoney(lp.totalUsdMinor, 'USD')
                              : ''}
                        </p>
                        <p className="text-[var(--ev-muted)]">{lp.note}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminFetch(`/admin/licenses/ledger/${lp.id}/mark-paid`, {
                            method: 'POST',
                          });
                          setNotice('Approved payment & credited tickets.');
                          loadSection('licenses');
                        }}
                        className="ev-btn-primary text-xs"
                      >
                        Approve &amp; credit
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 4. Organizer License Wallets */}
            <div className="ev-card overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[var(--ev-surface)] border-b text-xs uppercase text-[var(--ev-muted)]">
                  <tr>
                    <th className="px-4 py-3">Organizer</th>
                    <th className="px-4 py-3">Allocated</th>
                    <th className="px-4 py-3">Used</th>
                    <th className="px-4 py-3">Remaining</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ev-border)] text-xs">
                  {orgLicenses.organizations.map((o) => (
                    <tr key={o.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{o.name}</p>
                        <p className="text-[var(--ev-muted)]">
                          {o.country} · {o.currency} {o.suspended ? '· SUSPENDED' : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono">{o.ticketsAllocated.toLocaleString()}</td>
                      <td className="px-4 py-3 font-mono">{o.ticketsUsed.toLocaleString()}</td>
                      <td className="px-4 py-3 font-mono font-bold text-[#0A6CF0]">
                        {o.ticketsRemaining.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch(`/admin/licenses/orgs/${o.id}/grant`, {
                              method: 'POST',
                              json: { ticketsDelta: 500, note: 'Admin +500 ticket grant' },
                            });
                            setNotice(`Granted +500 tickets to ${o.name}`);
                            loadSection('licenses');
                          }}
                          className="text-[#12945A] font-semibold hover:underline"
                        >
                          +500
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch(`/admin/licenses/orgs/${o.id}/toggle-suspend`, {
                              method: 'POST',
                              json: { suspended: !o.suspended },
                            });
                            loadSection('licenses');
                          }}
                          className="text-[#C62828] font-semibold hover:underline"
                        >
                          {o.suspended ? 'Unsuspend' : 'Suspend'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'branding' && branding && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="ev-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-lg">Logo Assets (PNG or SVG, max 2 MB)</h2>
                <a
                  href={`${API_BASE}/admin/branding/preview-pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="ev-btn-secondary text-xs !min-h-[36px]"
                >
                  Live PDF Preview ↗
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <select
                  className="ev-input !w-auto"
                  value={logoVariant}
                  onChange={(e) => setLogoVariant(e.target.value as 'LIGHT' | 'DARK' | 'SQUARE')}
                >
                  <option value="LIGHT">Light background logo</option>
                  <option value="DARK">Dark background logo</option>
                  <option value="SQUARE">Square icon</option>
                </select>
                <input
                  type="file"
                  accept="image/png,image/svg+xml"
                  className="text-xs"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const fd = new FormData();
                    fd.append('file', f);
                    try {
                      await adminFetch(`/admin/branding/assets?variant=${logoVariant}`, {
                        method: 'POST',
                        body: fd,
                      });
                      setNotice(`Uploaded and activated ${logoVariant} logo.`);
                      loadSection('branding');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Upload failed');
                    }
                  }}
                />
              </div>

              <div className="divide-y divide-[var(--ev-border)]">
                {branding.assets.length === 0 && (
                  <p className="text-xs text-[var(--ev-muted)] py-3">
                    Using default Evlentia logo. Upload a PNG or SVG above to replace it.
                  </p>
                )}
                {branding.assets.map((a) => (
                  <div key={a.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3">
                      <img
                        src={a.url}
                        alt={a.filename}
                        className="h-10 w-16 object-contain rounded border bg-white p-1"
                      />
                      <div>
                        <p className="font-semibold">
                          {a.variant} v{a.version} · {a.status}
                        </p>
                        <p className="text-[var(--ev-muted)]">
                          {a.filename} · Used in {a.inUseCount} report(s)
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {a.status !== 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch(`/admin/branding/assets/${a.id}/activate`, {
                              method: 'POST',
                            });
                            loadSection('branding');
                          }}
                          className="text-[#12945A] font-semibold hover:underline"
                        >
                          Activate
                        </button>
                      )}
                      {a.status === 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch(`/admin/branding/assets/${a.id}/archive`, {
                              method: 'POST',
                            });
                            loadSection('branding');
                          }}
                          className="text-[var(--ev-muted)] hover:underline"
                        >
                          Archive
                        </button>
                      )}
                      {a.status !== 'ACTIVE' && a.inUseCount === 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch(`/admin/branding/assets/${a.id}`, {
                              method: 'DELETE',
                            });
                            loadSection('branding');
                          }}
                          className="text-[#C62828] font-semibold hover:underline"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await adminFetch('/admin/branding/settings', {
                  method: 'PUT',
                  json: {
                    headerPosition: branding.settings.headerPosition,
                    logoSize: branding.settings.logoSize,
                    footerText: branding.settings.footerText,
                    accentColor: branding.settings.accentColor,
                    confidentialityNote: branding.settings.confidentialityNote,
                    coBrandingEnabled: branding.settings.coBrandingEnabled,
                  },
                });
                setNotice('Branding settings saved.');
                loadSection('branding');
              }}
              className="ev-card p-6 space-y-4"
            >
              <h2 className="font-bold text-lg">Report Header, Footer &amp; Co-Branding</h2>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Header position</label>
                  <select
                    className="ev-input"
                    value={branding.settings.headerPosition}
                    onChange={(e) =>
                      setBranding({
                        ...branding,
                        settings: { ...branding.settings, headerPosition: e.target.value },
                      })
                    }
                  >
                    <option value="LEFT">Left</option>
                    <option value="CENTER">Center</option>
                    <option value="RIGHT">Right</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Logo size</label>
                  <select
                    className="ev-input"
                    value={branding.settings.logoSize}
                    onChange={(e) =>
                      setBranding({
                        ...branding,
                        settings: { ...branding.settings, logoSize: e.target.value },
                      })
                    }
                  >
                    <option value="SM">Small</option>
                    <option value="MD">Medium</option>
                    <option value="LG">Large</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Accent colour</label>
                <input
                  type="color"
                  className="h-11 w-24 rounded-lg border border-[var(--ev-border)] p-1"
                  value={branding.settings.accentColor}
                  onChange={(e) =>
                    setBranding({
                      ...branding,
                      settings: { ...branding.settings, accentColor: e.target.value },
                    })
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Footer text</label>
                <input
                  className="ev-input"
                  value={branding.settings.footerText}
                  onChange={(e) =>
                    setBranding({
                      ...branding,
                      settings: { ...branding.settings, footerText: e.target.value },
                    })
                  }
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Confidentiality note</label>
                <input
                  className="ev-input"
                  value={branding.settings.confidentialityNote}
                  onChange={(e) =>
                    setBranding({
                      ...branding,
                      settings: { ...branding.settings, confidentialityNote: e.target.value },
                    })
                  }
                  required
                />
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={branding.settings.coBrandingEnabled}
                  onChange={(e) =>
                    setBranding({
                      ...branding,
                      settings: { ...branding.settings, coBrandingEnabled: e.target.checked },
                    })
                  }
                />
                Allow optional organizer co-branding (off by default, requires admin approval)
              </label>
              <button type="submit" className="ev-btn-primary w-full">
                Save branding settings
              </button>
            </form>
          </div>
        )}

        {section === 'organizers' && (
          <div className="space-y-4">
            {reviewingOrg && (
              <div className="ev-card p-6 space-y-4 border-2 border-[#0A6CF0]">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-bold text-base">
                      Review &amp; Guidance: {reviewingOrg.name}
                    </h2>
                    <p className="text-xs text-[var(--ev-muted)]">
                      Status: {reviewingOrg.verificationStatus} · Contact:{' '}
                      {reviewingOrg.contactEmail ?? '—'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReviewingOrg(null);
                      setReviewNote('');
                    }}
                    className="ev-btn-secondary text-xs"
                  >
                    Close
                  </button>
                </div>

                {reviewingOrg.verificationData && (
                  <pre className="p-3 rounded-lg bg-[var(--ev-surface)] text-xs overflow-x-auto">
                    {JSON.stringify(reviewingOrg.verificationData, null, 2)}
                  </pre>
                )}

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Admin Guidance / Reviewer Feedback (emailed to organizer)
                  </label>
                  <textarea
                    rows={3}
                    className="ev-input text-xs"
                    placeholder="Write guidance, missing document notes, or approval confirmation..."
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await adminFetch(`/admin/organizers/${reviewingOrg.id}/decision`, {
                        method: 'POST',
                        json: { decision: 'VERIFY', note: reviewNote.trim() || null },
                      });
                      setNotice(`Verified ${reviewingOrg.name} and emailed guidance.`);
                      setReviewingOrg(null);
                      setReviewNote('');
                      loadSection('organizers');
                    }}
                    className="ev-btn-primary text-xs"
                  >
                    Approve &amp; Verify
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await adminFetch(`/admin/organizers/${reviewingOrg.id}/decision`, {
                        method: 'POST',
                        json: { decision: 'REJECT', note: reviewNote.trim() || null },
                      });
                      setNotice(`Sent guidance / rejection note to ${reviewingOrg.name}.`);
                      setReviewingOrg(null);
                      setReviewNote('');
                      loadSection('organizers');
                    }}
                    className="ev-btn-secondary text-xs text-[#C62828]"
                  >
                    Reject &amp; Send Guidance
                  </button>
                </div>
              </div>
            )}

            <div className="ev-card overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[var(--ev-surface)] border-b text-xs uppercase text-[var(--ev-muted)]">
                <tr>
                  <th className="px-4 py-3">Organization</th>
                  <th className="px-4 py-3">Country / Currency</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ev-border)]">
                {organizers.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{o.name}</p>
                      <p className="text-xs text-[var(--ev-muted)]">
                        {o._count.events} events · {o._count.memberships} members
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {o.country} · {o.currency}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold">{o.verificationStatus}</td>
                    <td className="px-4 py-3 text-xs font-semibold">{o.status}</td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReviewingOrg(o);
                          setReviewNote(o.verificationNote ?? '');
                        }}
                        className="text-xs text-[#0A6CF0] font-semibold hover:underline"
                      >
                        Review / Guide
                      </button>
                      {o.verificationStatus !== 'VERIFIED' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch(`/admin/organizers/${o.id}/decision`, {
                              method: 'POST',
                              json: { decision: 'VERIFY' },
                            });
                            setNotice(`Verified ${o.name}`);
                            loadSection('organizers');
                          }}
                          className="text-xs text-[#12945A] font-semibold hover:underline"
                        >
                          Verify
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await adminFetch(`/admin/organizers/${o.id}/decision`, {
                            method: 'POST',
                            json: { decision: o.status === 'ACTIVE' ? 'SUSPEND' : 'REACTIVATE' },
                          });
                          loadSection('organizers');
                        }}
                        className="text-xs text-[#C62828] font-semibold hover:underline"
                      >
                        {o.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}

        {section === 'users' && (
          <div className="ev-card overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[var(--ev-surface)] border-b text-xs uppercase text-[var(--ev-muted)]">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">MFA</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ev-border)]">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{u.name}</p>
                      <p className="text-xs text-[var(--ev-muted)]">{u.email}</p>
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold">{u.platformRole}</td>
                    <td className="px-4 py-3 text-xs">{u.mfaEnabled ? 'Enabled' : 'Off'}</td>
                    <td className="px-4 py-3 text-xs font-semibold">{u.status}</td>
                    <td className="px-4 py-3 text-right space-x-3">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminFetch(`/admin/users/${u.id}/force-logout`, { method: 'POST' });
                          setNotice(`Revoked all active sessions for ${u.email}.`);
                        }}
                        className="text-xs text-[#0A6CF0] font-semibold hover:underline"
                      >
                        Force sign-out
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminFetch(`/admin/users/${u.id}`, {
                            method: 'PATCH',
                            json: { status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' },
                          });
                          loadSection('users');
                        }}
                        className="text-xs text-[#C62828] font-semibold hover:underline"
                      >
                        {u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {section === 'events' && (
          <div className="space-y-6">
            {editingEvent && (
              <form onSubmit={saveAdminEvent} className="ev-card p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-base">
                      Edit Event Details (Admin): {editingEvent.title}
                    </h2>
                    <p className="text-xs text-[var(--ev-muted)]">
                      Administrators can edit any upcoming or active event, but not after it has
                      passed or finished.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingEvent(null)}
                    className="ev-btn-secondary text-xs"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold mb-1">Title *</label>
                    <input
                      className="ev-input"
                      value={evForm.title}
                      onChange={(e) => setEvForm((f) => ({ ...f, title: e.target.value }))}
                      minLength={3}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Category</label>
                    <select
                      className="ev-input"
                      value={evForm.category}
                      onChange={(e) => setEvForm((f) => ({ ...f, category: e.target.value }))}
                    >
                      {EVENT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Visibility</label>
                    <select
                      className="ev-input"
                      value={evForm.visibility}
                      onChange={(e) => setEvForm((f) => ({ ...f, visibility: e.target.value }))}
                    >
                      {EVENT_VISIBILITIES.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Timezone</label>
                    <select
                      className="ev-input"
                      value={evForm.timezone}
                      onChange={(e) => setEvForm((f) => ({ ...f, timezone: e.target.value }))}
                    >
                      {COMMON_TIMEZONES.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Currency</label>
                    <select
                      className="ev-input"
                      value={evForm.currency}
                      onChange={(e) => setEvForm((f) => ({ ...f, currency: e.target.value }))}
                    >
                      {DEFAULT_CURRENCIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Starts</label>
                    <input
                      type="datetime-local"
                      className="ev-input"
                      value={evForm.startLocal}
                      onChange={(e) => setEvForm((f) => ({ ...f, startLocal: e.target.value }))}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Ends</label>
                    <input
                      type="datetime-local"
                      min={evForm.startLocal || undefined}
                      max={maxEventEndLocal(evForm.startLocal)}
                      className={`ev-input ${isAdminEvDateInvalid ? 'border-[#C62828] ring-1 ring-[#C62828]' : ''}`}
                      value={evForm.endLocal}
                      onChange={(e) => setEvForm((f) => ({ ...f, endLocal: e.target.value }))}
                      required
                    />
                    {adminEvDateCheck.error && (
                      <p className="text-xs text-[#C62828] mt-1">{adminEvDateCheck.error}</p>
                    )}
                    {!adminEvDateCheck.error && adminEvDateCheck.warning && (
                      <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
                        ⚠ {adminEvDateCheck.warning}
                      </p>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold mb-1">Summary</label>
                    <input
                      className="ev-input"
                      maxLength={280}
                      value={evForm.summary}
                      onChange={(e) => setEvForm((f) => ({ ...f, summary: e.target.value }))}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold mb-1">Description</label>
                    <textarea
                      rows={3}
                      className="ev-input"
                      value={evForm.description}
                      onChange={(e) => setEvForm((f) => ({ ...f, description: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Venue name</label>
                    <input
                      className="ev-input"
                      value={evForm.venueName}
                      onChange={(e) => setEvForm((f) => ({ ...f, venueName: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">City</label>
                    <input
                      className="ev-input"
                      value={evForm.city}
                      onChange={(e) => setEvForm((f) => ({ ...f, city: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Country</label>
                    <select
                      className="ev-input"
                      value={evForm.country}
                      onChange={(e) => setEvForm((f) => ({ ...f, country: e.target.value }))}
                    >
                      <option value="">Select country</option>
                      {COUNTRY_CODES.map((code) => (
                        <option key={code} value={code}>
                          {countryName(code)} ({code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Capacity</label>
                    <input
                      type="number"
                      min={1}
                      className="ev-input"
                      placeholder="Unlimited"
                      value={evForm.capacity}
                      onChange={(e) => setEvForm((f) => ({ ...f, capacity: e.target.value }))}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold mb-1">Online URL</label>
                    <input
                      type="url"
                      className="ev-input"
                      placeholder="https://..."
                      value={evForm.onlineUrl}
                      onChange={(e) => setEvForm((f) => ({ ...f, onlineUrl: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={savingEvent || isAdminEvDateInvalid}
                    className="ev-btn-primary text-sm disabled:opacity-50"
                  >
                    {savingEvent ? 'Saving...' : 'Save changes'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingEvent(null)}
                    className="ev-btn-secondary text-sm"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <div className="ev-card overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[var(--ev-surface)] border-b text-xs uppercase text-[var(--ev-muted)]">
                  <tr>
                    <th className="px-4 py-3">Event</th>
                    <th className="px-4 py-3">Organizer</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Moderation</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ev-border)]">
                  {events.map((ev) => {
                    const passedOrFinished =
                      ev.status === 'COMPLETED' || new Date(ev.endsAt) <= new Date();
                    return (
                      <tr key={ev.id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold">{ev.title}</p>
                          <p className="text-xs text-[var(--ev-muted)]">/{ev.slug}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">{ev.organization.name}</td>
                        <td className="px-4 py-3 text-xs">{ev.status}</td>
                        <td className="px-4 py-3 text-xs font-semibold">{ev.moderationStatus}</td>
                        <td className="px-4 py-3 text-right space-x-3">
                          {passedOrFinished ? (
                            <span className="text-xs text-[var(--ev-muted)]">Finished / Passed</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditEvent(ev)}
                              className="text-xs text-[#0A6CF0] font-semibold hover:underline"
                            >
                              Edit details
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await adminFetch(`/admin/events/${ev.id}/moderation`, {
                                method: 'POST',
                                json: {
                                  action: ev.moderationStatus === 'OK' ? 'SUSPEND' : 'RESTORE',
                                },
                              });
                              loadSection('events');
                            }}
                            className="text-xs text-[#C62828] font-semibold hover:underline"
                          >
                            {ev.moderationStatus === 'OK' ? 'Suspend' : 'Restore'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {reports.length > 0 && (
              <div className="ev-card p-5 space-y-3">
                <h2 className="font-bold">Moderation reports</h2>
                {reports.map((r) => (
                  <div key={r.id} className="border-t pt-3 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-semibold">
                        {r.event.title} — {r.reason} ({r.status})
                      </p>
                      {r.details && <p className="text-xs text-[var(--ev-muted)]">{r.details}</p>}
                    </div>
                    {r.status === 'OPEN' && (
                      <div className="space-x-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch(`/admin/reports/${r.id}/resolve`, {
                              method: 'POST',
                              json: { status: 'RESOLVED', suspendEvent: true },
                            });
                            loadSection('events');
                          }}
                          className="text-xs text-[#C62828] font-semibold hover:underline"
                        >
                          Suspend event
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch(`/admin/reports/${r.id}/resolve`, {
                              method: 'POST',
                              json: { status: 'DISMISSED', suspendEvent: false },
                            });
                            loadSection('events');
                          }}
                          className="text-xs text-[var(--ev-muted)] hover:underline"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'settings' && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="ev-card p-5 space-y-4">
              <h2 className="font-bold">Feature flags</h2>
              {flags.map((f) => (
                <label key={f.key} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    <code className="font-mono font-semibold block">{f.key}</code>
                    <span className="text-xs text-[var(--ev-muted)]">{f.description}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={f.enabled}
                    onChange={async (e) => {
                      await adminFetch('/admin/flags', {
                        method: 'PUT',
                        json: { key: f.key, description: f.description, enabled: e.target.checked },
                      });
                      loadSection('settings');
                    }}
                    className="h-5 w-5"
                  />
                </label>
              ))}
            </div>

            <div className="ev-card p-5 space-y-4">
              <h2 className="font-bold">Platform announcements</h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await adminFetch('/admin/announcements', {
                    method: 'POST',
                    json: { title: annTitle, body: annBody, audience: 'all', active: true },
                  });
                  setAnnTitle('');
                  setAnnBody('');
                  loadSection('settings');
                }}
                className="space-y-2"
              >
                <input
                  className="ev-input"
                  placeholder="Announcement title"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  required
                />
                <input
                  className="ev-input"
                  placeholder="Message body"
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  required
                />
                <button type="submit" className="ev-btn-primary text-sm">
                  Publish announcement
                </button>
              </form>
              <div className="divide-y text-sm">
                {announcements.map((a) => (
                  <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">{a.title}</p>
                      <p className="text-xs text-[var(--ev-muted)]">{a.body}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminFetch(`/admin/announcements/${a.id}`, { method: 'DELETE' });
                        loadSection('settings');
                      }}
                      className="text-xs text-[#C62828] hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {settings && (
              <>
                <div className="ev-card p-5 space-y-4 lg:col-span-2">
                  <div>
                    <h2 className="font-bold">Guest Pass Security</h2>
                    <p className="text-xs text-[var(--ev-muted)] mt-0.5">
                      Control how guest ticket buyers authenticate when opening or rechecking their
                      digital pass so one guest can never view another guest&apos;s ticket.
                    </p>
                  </div>

                  <div className="grid md:grid-cols-3 gap-3">
                    {(
                      [
                        {
                          value: 'SIGNED_LINK_OTP',
                          title: 'Signed Secret Link + OTP (Recommended)',
                          desc: 'Emailed/SMS pass links include a cryptographic token for 1-click access; bare links require 6-digit OTP verification.',
                        },
                        {
                          value: 'OTP_REQUIRED',
                          title: 'Mandatory 6-Digit OTP',
                          desc: 'Strictest: every unauthenticated guest must verify via a 6-digit email/SMS code on each browser before viewing their pass.',
                        },
                        {
                          value: 'CONTACT_MATCH',
                          title: 'Reference + Email / Mobile Match (Free Public Only)',
                          desc: 'Lightweight: guests confirm email/mobile (per-pass lockout after 5 fails). Automatically upgraded to OTP for paid, private, or invitation events.',
                        },
                      ] as const
                    ).map((opt) => {
                      const active =
                        (settings.guestPassSecurityMode ?? 'SIGNED_LINK_OTP') === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={async () => {
                            await adminFetch('/admin/settings', {
                              method: 'PUT',
                              json: {
                                ...settings,
                                guestPassSecurityMode: opt.value,
                                maskGuestPiiOnPass: settings.maskGuestPiiOnPass !== false,
                              },
                            });
                            setNotice(`Guest pass security set to ${opt.title}.`);
                            loadSection('settings');
                          }}
                          className={`text-left p-4 rounded-xl border transition space-y-1 ${
                            active
                              ? 'border-[#0A6CF0] bg-[#0A6CF0]/5 ring-1 ring-[#0A6CF0]'
                              : 'border-[var(--ev-border)] hover:border-[#0A6CF0]/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-sm">{opt.title}</span>
                            {active && (
                              <span className="px-2 py-0.5 rounded-full bg-[#0A6CF0] text-white text-[10px] font-bold">
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--ev-muted)]">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  <label className="flex items-center gap-2 text-sm pt-1">
                    <input
                      type="checkbox"
                      checked={settings.maskGuestPiiOnPass !== false}
                      onChange={async (e) => {
                        await adminFetch('/admin/settings', {
                          method: 'PUT',
                          json: {
                            ...settings,
                            guestPassSecurityMode:
                              settings.guestPassSecurityMode ?? 'SIGNED_LINK_OTP',
                            maskGuestPiiOnPass: e.target.checked,
                          },
                        });
                        setNotice('Updated guest pass privacy masking setting.');
                        loadSection('settings');
                      }}
                    />
                    Mask guest email &amp; mobile number on pass view (Recommended)
                  </label>
                </div>

                <div className="ev-card p-5 space-y-3 lg:col-span-2">
                  <h2 className="font-bold">International &amp; channel settings</h2>
                  <p className="text-xs text-[var(--ev-muted)]">
                    Enabled currencies: {settings.enabledCurrencies?.join(', ')}
                  </p>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.requireOrganizerVerificationToPublish)}
                      onChange={async (e) => {
                        await adminFetch('/admin/settings', {
                          method: 'PUT',
                          json: {
                            ...settings,
                            guestPassSecurityMode:
                              settings.guestPassSecurityMode ?? 'SIGNED_LINK_OTP',
                            maskGuestPiiOnPass: settings.maskGuestPiiOnPass !== false,
                            requireOrganizerVerificationToPublish: e.target.checked,
                          },
                        });
                        loadSection('settings');
                      }}
                    />
                    Require organizer verification before publishing events
                  </label>
                </div>

                {/* Admin-Controlled User Display & Interface Visibility */}
                <div className="ev-card p-5 space-y-4 lg:col-span-2">
                  <div>
                    <h2 className="font-bold">User Interface &amp; Display Preference Controls</h2>
                    <p className="text-xs text-[var(--ev-muted)] mt-0.5">
                      Control which display customization options are visible to End Users and
                      Organizers. Each user&apos;s personal preference is stored and applied
                      automatically upon login.
                    </p>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    {(
                      [
                        ['allowUserCustomization', 'Enable User Display Preferences'],
                        ['showThemeMode', 'Show Theme Mode (Light/Dark)'],
                        ['showMenuStyle', 'Show Menu Style (Sidebar/Compact/Top)'],
                        ['showLayoutDensity', 'Show Page Layout Density'],
                        ['showFontSize', 'Show Font Size (SM–XL)'],
                        ['showFontColor', 'Show Custom Font Color'],
                        ['showBackgroundColor', 'Show Custom Background Color'],
                        ['showAccentColor', 'Show Custom Accent Color'],
                      ] as const
                    ).map(([key, label]) => {
                      const currentUi = settings.uiControls ?? DEFAULT_UI_CONTROLS;
                      return (
                        <label
                          key={key}
                          className="flex items-center gap-2 p-2.5 rounded-lg border border-[var(--ev-border)] bg-[var(--ev-surface)] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(currentUi[key])}
                            onChange={async (e) => {
                              const nextUi = { ...currentUi, [key]: e.target.checked };
                              await adminFetch('/admin/settings', {
                                method: 'PUT',
                                json: {
                                  ...settings,
                                  guestPassSecurityMode:
                                    settings.guestPassSecurityMode ?? 'SIGNED_LINK_OTP',
                                  maskGuestPiiOnPass: settings.maskGuestPiiOnPass !== false,
                                  uiControls: nextUi,
                                },
                              });
                              setUiControls(nextUi);
                              setNotice('Updated user display interface controls.');
                              loadSection('settings');
                            }}
                          />
                          <span className="font-medium">{label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Administrator Security — Change Password */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setError(null);
                    setNotice(null);
                    if (adminNewPw !== adminConfPw) {
                      setError('New password and confirmation do not match.');
                      return;
                    }
                    try {
                      await adminFetch('/auth/change-password', {
                        method: 'POST',
                        json: { currentPassword: adminCurPw, newPassword: adminNewPw },
                      });
                      setAdminCurPw('');
                      setAdminNewPw('');
                      setAdminConfPw('');
                      setNotice('Administrator password updated. Other active sessions were signed out.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to change password');
                    }
                  }}
                  className="ev-card p-5 space-y-4 lg:col-span-2"
                >
                  <div>
                    <h2 className="font-bold">Administrator Security — Change Password</h2>
                    <p className="text-xs text-[var(--ev-muted)] mt-0.5">
                      Update your Super Admin password. All other active sessions will be signed out.
                    </p>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <input
                      type="password"
                      className="ev-input text-xs"
                      placeholder="Current password"
                      value={adminCurPw}
                      onChange={(e) => setAdminCurPw(e.target.value)}
                      required
                    />
                    <input
                      type="password"
                      minLength={10}
                      className="ev-input text-xs"
                      placeholder="New password (min 10 chars)"
                      value={adminNewPw}
                      onChange={(e) => setAdminNewPw(e.target.value)}
                      required
                    />
                    <input
                      type="password"
                      minLength={10}
                      className="ev-input text-xs"
                      placeholder="Confirm new password"
                      value={adminConfPw}
                      onChange={(e) => setAdminConfPw(e.target.value)}
                      required
                    />
                  </div>
                  <button type="submit" className="ev-btn-primary text-xs">
                    Change password
                  </button>
                </form>
              </>
            )}
          </div>
        )}

        {section === 'audit' && (
          <div className="space-y-3">
            <div className="flex justify-end">
              <a
                href={`${API_BASE}/admin/audit/export`}
                target="_blank"
                rel="noreferrer"
                className="ev-btn-secondary text-xs"
              >
                Export Audit Log CSV
              </a>
            </div>
            <div className="ev-card overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--ev-surface)] border-b uppercase text-[var(--ev-muted)]">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ev-border)]">
                {audit.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {new Date(row.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold">{row.action}</td>
                    <td className="px-4 py-2.5">
                      {row.entity} · <span className="font-mono">{row.entityId.slice(0, 8)}</span>
                    </td>
                    <td className="px-4 py-2.5">{row.actor?.email ?? 'anonymous'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}

        {section === 'health' && health && (
          <div className="space-y-6">
            <div className="ev-card p-6 space-y-3 text-sm">
              <p>
                Status: <strong className="text-[#12945A]">{health.status.toUpperCase()}</strong>
              </p>
              <p>Database ping: {health.dbLatencyMs} ms</p>
              <p>Uptime: {health.uptimeSeconds} s</p>
              <p>
                Adapters: Email={health.adapters.email}, SMS={health.adapters.sms}, Storage=
                {health.adapters.storage}, Maps={health.adapters.maps}
              </p>
              <p>
                Outbox queue ({health.queue.engine ?? 'outbox'}):{' '}
                <strong>{health.queue.running ? 'Active' : 'Inline fallback'}</strong>
                {health.queue.counts && (
                  <span className="ml-2 text-xs text-[var(--ev-muted)]">
                    Pending: {health.queue.counts.PENDING ?? 0} · Processing:{' '}
                    {health.queue.counts.PROCESSING ?? 0} · Completed:{' '}
                    {health.queue.counts.COMPLETED ?? 0} · Dead-Letter:{' '}
                    <strong className="text-[#C62828]">
                      {health.queue.counts.DEAD_LETTER ?? 0}
                    </strong>
                  </span>
                )}
              </p>
            </div>

            {health.queue.deadLetters && health.queue.deadLetters.length > 0 && (
              <div className="ev-card p-5 space-y-3">
                <h2 className="font-bold text-sm text-[#C62828]">
                  Dead-Letter Queue ({health.queue.deadLetters.length})
                </h2>
                <div className="divide-y divide-[var(--ev-border)] text-xs">
                  {health.queue.deadLetters.map((j: any) => (
                    <div key={j.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-mono font-semibold">
                          {j.topic} · {j.attempts}/{j.maxAttempts} attempts
                        </p>
                        <p className="text-[var(--ev-muted)]">{j.lastError}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminFetch(`/admin/outbox/${j.id}/retry`, { method: 'POST' });
                          setNotice('Re-queued dead-letter job.');
                          loadSection('health');
                        }}
                        className="ev-btn-secondary text-xs"
                      >
                        Retry
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
