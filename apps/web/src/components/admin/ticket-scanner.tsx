'use client';

import React, { useState } from 'react';
import { formatDateTime, formatMoney } from '@eventora/contracts';
import { adminFetch } from '@/lib/admin-api';
import { CameraQrScanner } from '@/components/camera-qr-scanner';

interface ScanResponse {
  valid: boolean;
  code: string;
  severity: 'success' | 'warning' | 'error';
  message: string;
  purchaser: {
    name: string;
    buyerName: string;
    email: string | null;
    mobile: string | null;
    reference: string;
    attendeeStatus: string;
    registeredAt: string;
  } | null;
  ticket: {
    id: string;
    serial: string;
    status: string;
    categoryName: string;
    admitCount: number;
    seatLabel: string | null;
    paymentStatus: string;
    paymentProvider: string;
    totalMinor: number;
    currency: string;
    checkInCount: number;
    firstCheckedInAt: string | null;
    qrVerified: boolean;
  } | null;
  event: {
    id: string;
    title: string;
    slug: string;
    startsAt: string;
    endsAt: string;
    timezone: string;
    venueName: string | null;
    status: string;
    organizationName: string;
  } | null;
}

export function AdminTicketScanner() {
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<'VERIFY_ONLY' | 'CHECKIN'>('VERIFY_ONLY');
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runScan = async (rawCode: string) => {
    const clean = rawCode.trim();
    if (!clean) return;
    setScanning(true);
    setError(null);
    try {
      const res = await adminFetch<ScanResponse>('/admin/tickets/scan', {
        method: 'POST',
        json: { code: clean, mode },
      });
      setResult(res);
      setCode('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to scan ticket');
    } finally {
      setScanning(false);
    }
  };

  const bannerCls =
    result?.severity === 'success'
      ? 'border-emerald-500 bg-emerald-100 text-emerald-950 dark:bg-emerald-500/20 dark:text-emerald-100'
      : result?.severity === 'warning'
        ? 'border-amber-500 bg-amber-100 text-amber-950 dark:bg-amber-500/20 dark:text-amber-100'
        : 'border-red-500 bg-red-100 text-red-950 dark:bg-red-500/20 dark:text-red-100';

  return (
    <div className="grid lg:grid-cols-2 gap-6 items-start">
      <div className="ev-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-lg">Platform-Wide Evlentia Ticket Scanner</h2>
            <p className="text-xs text-[var(--ev-muted)]">
              Verifies only Evlentia-issued tickets across all organizers and events. External or
              tampered QR codes are automatically rejected.
            </p>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setMode('VERIFY_ONLY')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                mode === 'VERIFY_ONLY'
                  ? 'bg-[var(--ev-blue)] text-white border-[var(--ev-blue)]'
                  : 'border-[var(--ev-border)]'
              }`}
            >
              Verify Only
            </button>
            <button
              type="button"
              onClick={() => setMode('CHECKIN')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                mode === 'CHECKIN'
                  ? 'bg-[var(--ev-blue)] text-white border-[var(--ev-blue)]'
                  : 'border-[var(--ev-border)]'
              }`}
            >
              Verify &amp; Check-In
            </button>
          </div>
        </div>

        <CameraQrScanner onScan={runScan} disabled={scanning} />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runScan(code);
          }}
          className="space-y-3 pt-2 border-t border-[var(--ev-border)]"
        >
          <label className="block text-xs font-semibold">
            Scan QR code or enter Ticket Serial / Pass Reference
          </label>
          <input
            className="ev-input font-mono text-sm"
            placeholder="ev1.eyJ... or STA-0001 or EVR-XXXXXXXX"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoFocus
          />
          <button type="submit" disabled={scanning || !code.trim()} className="ev-btn-primary w-full">
            {scanning
              ? 'Verifying...'
              : mode === 'CHECKIN'
                ? 'Verify & Check In Ticket'
                : 'Verify Ticket Status'}
          </button>
        </form>

        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-500">
            {error}
          </div>
        )}
      </div>

      <div className="ev-card p-6 space-y-4">
        <h2 className="font-bold text-lg">Verification Result &amp; Purchaser Details</h2>
        {!result ? (
          <p className="text-sm text-[var(--ev-muted)]">
            Scan any Evlentia ticket to check validity, expiry, cancellation, payment status, and
            purchaser details.
          </p>
        ) : (
          <div className="space-y-4">
            <div className={`rounded-xl border-2 p-4 space-y-1 ${bannerCls}`}>
              <p className="text-xs font-bold uppercase tracking-wider">
                {result.valid ? '✓ VALID EVLENTIA TICKET' : `✕ ${result.code.replace(/_/g, ' ')}`}
              </p>
              <p className="text-sm font-semibold">{result.message}</p>
            </div>

            {result.purchaser && result.ticket && result.event && (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl bg-[var(--ev-surface)] border border-[var(--ev-border)] p-4 space-y-2">
                  <h3 className="font-bold uppercase tracking-wider text-[var(--ev-muted)]">
                    Purchaser / Attendee Details
                  </h3>
                  <dl className="grid grid-cols-2 gap-2">
                    <div>
                      <dt className="text-[var(--ev-muted)]">Attendee Name</dt>
                      <dd className="font-semibold">{result.purchaser.name}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ev-muted)]">Pass Reference</dt>
                      <dd className="font-mono font-semibold">{result.purchaser.reference}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ev-muted)]">Email</dt>
                      <dd className="font-medium break-all">{result.purchaser.email ?? '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ev-muted)]">Mobile</dt>
                      <dd className="font-medium">{result.purchaser.mobile ?? '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ev-muted)]">Purchased / Registered</dt>
                      <dd className="font-medium">
                        {new Date(result.purchaser.registeredAt).toLocaleString()}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ev-muted)]">Pass Status</dt>
                      <dd className="font-semibold">{result.purchaser.attendeeStatus}</dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-xl bg-[var(--ev-surface)] border border-[var(--ev-border)] p-4 space-y-2">
                  <h3 className="font-bold uppercase tracking-wider text-[var(--ev-muted)]">
                    Ticket &amp; Event Details
                  </h3>
                  <dl className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <dt className="text-[var(--ev-muted)]">Event &amp; Organizer</dt>
                      <dd className="font-semibold">
                        {result.event.title} · {result.event.organizationName} ({result.event.status})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ev-muted)]">Serial</dt>
                      <dd className="font-mono font-semibold">{result.ticket.serial}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ev-muted)]">Tier / Admits</dt>
                      <dd className="font-semibold">
                        {result.ticket.categoryName} (×{result.ticket.admitCount})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ev-muted)]">Ticket Status</dt>
                      <dd className="font-semibold">{result.ticket.status}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ev-muted)]">Payment</dt>
                      <dd className="font-semibold">
                        {result.ticket.totalMinor > 0
                          ? `${formatMoney(result.ticket.totalMinor, result.ticket.currency)} · ${result.ticket.paymentStatus}`
                          : 'Free'}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-[var(--ev-muted)]">Event Ends</dt>
                      <dd className="font-medium">
                        {formatDateTime(result.event.endsAt, result.event.timezone)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
