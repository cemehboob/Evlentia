'use client';

import React, { useEffect, useRef, useState } from 'react';
import { formatDateTime, formatMoney } from '@eventora/contracts';
import { OrganizerShell } from '@/components/shell';
import { useAuth } from '@/components/auth-provider';
import { apiFetch } from '@/lib/api';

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

export default function OrganizerScannerPage() {
  const { memberships } = useAuth();
  const orgId = memberships[0]?.organization.id ?? '';

  const [code, setCode] = useState('');
  const [mode, setMode] = useState<'CHECKIN' | 'VERIFY_ONLY'>('CHECKIN');
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Live Camera QR Scanner
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraNote, setCameraNote] = useState<string | null>(null);

  const stopCamera = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOn(false);
  };

  useEffect(() => () => stopCamera(), []);

  const runScan = async (rawCode: string) => {
    if (!orgId) {
      setError('No organization found for your account.');
      return;
    }
    const clean = rawCode.trim();
    if (!clean) return;
    setScanning(true);
    setError(null);
    try {
      const res = await apiFetch<ScanResponse>(`/orgs/${orgId}/tickets/scan`, {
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

  const startCamera = async () => {
    setCameraNote(null);
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraOn(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);

      const Detector = (window as unknown as { BarcodeDetector?: any }).BarcodeDetector;
      if (!Detector) {
        setCameraNote(
          'Camera preview is active, but your browser does not support built-in QR decoding. Use Chrome/Edge or paste/scan with a handheld scanner below.',
        );
        return;
      }
      const detector = new Detector({ formats: ['qr_code'] });
      let lastScanned = '';
      let lastAt = 0;
      timerRef.current = window.setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const val = codes?.[0]?.rawValue as string | undefined;
          if (val && (val !== lastScanned || Date.now() - lastAt > 3500)) {
            lastScanned = val;
            lastAt = Date.now();
            await runScan(val);
          }
        } catch {
          // ignore transient frame errors
        }
      }, 450);
    } catch {
      setCameraNote(
        'Camera access was denied or unavailable. You can still scan using a USB/Bluetooth QR scanner or paste the QR token / ticket serial below.',
      );
    }
  };

  const bannerCls =
    result?.severity === 'success'
      ? 'border-emerald-500 bg-emerald-100 text-emerald-950 dark:bg-emerald-500/20 dark:text-emerald-100'
      : result?.severity === 'warning'
        ? 'border-amber-500 bg-amber-100 text-amber-950 dark:bg-amber-500/20 dark:text-amber-100'
        : 'border-red-500 bg-red-100 text-red-950 dark:bg-red-500/20 dark:text-red-100';

  return (
    <OrganizerShell title="Scan Ticket (Evlentia Only)">
      <div className="grid lg:grid-cols-2 gap-6 items-start">
        <div className="ev-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-lg">Evlentia Ticket Verification</h2>
              <p className="text-xs text-[var(--ev-muted)]">
                Accepts only cryptographically signed Evlentia QR tickets, serials, or pass
                references belonging to your organization.
              </p>
            </div>
            <div className="flex gap-1.5">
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
            </div>
          </div>

          <div className="space-y-2">
            {!cameraOn ? (
              <button type="button" onClick={startCamera} className="ev-btn-secondary w-full text-sm">
                📷 Open Camera QR Scanner
              </button>
            ) : (
              <div className="space-y-2">
                <div className="rounded-xl overflow-hidden border border-[var(--ev-border)] bg-black aspect-video">
                  <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
                </div>
                <button type="button" onClick={stopCamera} className="ev-btn-secondary w-full text-xs">
                  Stop Camera
                </button>
              </div>
            )}
            {cameraNote && <p className="text-xs text-[var(--ev-muted)]">{cameraNote}</p>}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runScan(code);
            }}
            className="space-y-3 pt-2 border-t border-[var(--ev-border)]"
          >
            <label className="block text-xs font-semibold">
              Scan with handheld scanner or paste QR token / Serial / Reference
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

        {/* Result & Purchaser Details */}
        <div className="ev-card p-6 space-y-4">
          <h2 className="font-bold text-lg">Scan Result &amp; Purchaser Details</h2>
          {!result ? (
            <p className="text-sm text-[var(--ev-muted)]">
              Scan an Evlentia QR code or enter a ticket serial to view status and purchaser
              details.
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
                <div className="space-y-4 text-sm">
                  <div className="rounded-xl bg-[var(--ev-surface)] border border-[var(--ev-border)] p-4 space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ev-muted)]">
                      Purchaser / Attendee Details
                    </h3>
                    <dl className="grid grid-cols-2 gap-2 text-xs">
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
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ev-muted)]">
                      Ticket &amp; Event Details
                    </h3>
                    <dl className="grid grid-cols-2 gap-2 text-xs">
                      <div className="col-span-2">
                        <dt className="text-[var(--ev-muted)]">Event</dt>
                        <dd className="font-semibold">
                          {result.event.title} ({result.event.status})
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
    </OrganizerShell>
  );
}
