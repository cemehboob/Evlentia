'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

interface CameraQrScannerProps {
  onScan: (value: string) => void | Promise<void>;
  disabled?: boolean;
}

export function CameraQrScanner({ onScan, disabled }: CameraQrScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanRef = useRef<{ val: string; at: number }>({ val: '', at: 0 });
  const busyRef = useRef(false);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [cameraOn, setCameraOn] = useState(false);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [cameraNote, setCameraNote] = useState<string | null>(null);
  const [scanFlash, setScanFlash] = useState(false);
  const [starting, setStarting] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
    setStarting(false);
  }, []);

  const decodeCanvas = (ctx: CanvasRenderingContext2D, w: number, h: number): string | null => {
    const imgData = ctx.getImageData(0, 0, w, h);
    const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
    return decoded?.data?.trim() || null;
  };

  const triggerScan = useCallback(async (val: string) => {
    const now = Date.now();
    if (
      busyRef.current ||
      (val === lastScanRef.current.val && now - lastScanRef.current.at < 3500)
    ) {
      return;
    }
    lastScanRef.current = { val, at: now };
    busyRef.current = true;
    setScanFlash(true);
    window.setTimeout(() => setScanFlash(false), 600);
    try {
      await onScanRef.current(val);
    } finally {
      busyRef.current = false;
    }
  }, []);

  const startCamera = useCallback(
    async (preferredFacing: 'environment' | 'user' = 'environment') => {
      stopCamera();
      setCameraNote(null);
      setStarting(true);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStarting(false);
        setCameraNote(
          'Camera API unavailable in this browser (HTTPS required on mobile). You can still scan from a photo or enter the serial below.',
        );
        return;
      }

      // Waterfall constraints: prefer rear camera on mobile, seamlessly fall back to front/laptop webcam
      const attempts: MediaStreamConstraints[] = [
        {
          audio: false,
          video: {
            facingMode: { exact: preferredFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        },
        {
          audio: false,
          video: {
            facingMode: { ideal: preferredFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        },
        {
          audio: false,
          video: { facingMode: preferredFacing },
        },
        { audio: false, video: true },
      ];

      let stream: MediaStream | null = null;
      let lastErr: unknown = null;
      for (const constraints of attempts) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (err) {
          lastErr = err;
        }
      }

      if (!stream) {
        setStarting(false);
        const msg = lastErr instanceof Error ? lastErr.message : '';
        setCameraNote(
          msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')
            ? 'Camera permission was denied. Allow camera access in your browser settings and tap Start Camera Scan.'
            : 'Camera unavailable on this device. You can scan from a photo or enter the ticket serial below.',
        );
        return;
      }

      // Detect actual facing mode & whether device has multiple cameras (e.g. mobile front + back)
      const trackSettings = stream.getVideoTracks()[0]?.getSettings?.();
      const actualFacing: 'environment' | 'user' =
        trackSettings?.facingMode === 'user'
          ? 'user'
          : trackSettings?.facingMode === 'environment'
            ? 'environment'
            : preferredFacing;

      navigator.mediaDevices
        .enumerateDevices?.()
        .then((devices) => {
          const videoInputs = devices.filter((d) => d.kind === 'videoinput');
          setHasMultipleCameras(videoInputs.length > 1);
        })
        .catch(() => {});

      streamRef.current = stream;
      setFacing(actualFacing);
      setCameraOn(true);
      setStarting(false);

      const video = videoRef.current;
      if (video) {
        video.setAttribute('playsinline', 'true');
        video.setAttribute('webkit-playsinline', 'true');
        video.muted = true;
        video.srcObject = stream;
        try {
          await video.play();
        } catch {
          video.onloadedmetadata = () => {
            video.play().catch(() => {});
          };
        }
      }

      // Unified cross-browser QR decoding loop (handles both rear & selfie/mirrored frames automatically)
      let lastFrameAt = 0;
      const scanLoop = (ts: number) => {
        if (!streamRef.current) return;
        rafRef.current = window.requestAnimationFrame(scanLoop);
        if (ts - lastFrameAt < 160) return;
        lastFrameAt = ts;

        const v = videoRef.current;
        const canvas = canvasRef.current;
        if (!v || !canvas || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) return;

        const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
        const w = Math.max(1, Math.round(v.videoWidth * scale));
        const h = Math.max(1, Math.round(v.videoHeight * scale));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        // 1. Decode normal orientation
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(v, 0, 0, w, h);
        let found = decodeCanvas(ctx, w, h);

        // 2. Also try horizontally flipped frame so mirrored/selfie views always decode
        if (!found) {
          ctx.save();
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(v, 0, 0, w, h);
          ctx.restore();
          found = decodeCanvas(ctx, w, h);
        }

        if (found) {
          void triggerScan(found);
        }
      };

      rafRef.current = window.requestAnimationFrame(scanLoop);
    },
    [stopCamera, triggerScan],
  );

  // Auto-enable camera QR scanner immediately when the Scan Ticket page opens
  useEffect(() => {
    void startCamera('environment');
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraNote(null);

    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = async () => {
        try {
          const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, w, h);
          const found = decodeCanvas(ctx, w, h);
          if (found) {
            await triggerScan(found);
          } else {
            setCameraNote('No QR code found in that image. Try a clearer photo of the Evlentia QR pass.');
          }
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setCameraNote('Unable to read that image file.');
      };
      img.src = url;
    } catch {
      setCameraNote('Unable to decode QR from photo.');
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Hidden offscreen canvas for jsQR frame decoding */}
      <canvas ref={canvasRef} className="hidden" />

      {/* Live camera viewfinder (auto-started on page open) */}
      <div
        className={`relative rounded-xl overflow-hidden border border-[var(--ev-border)] bg-black aspect-[4/3] sm:aspect-video ${
          cameraOn ? 'block' : 'hidden'
        }`}
      >
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`w-full h-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`}
        />
        {/* Targeting viewfinder overlay */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            className={`w-48 h-48 sm:w-56 sm:h-56 rounded-2xl border-2 transition-colors ${
              scanFlash
                ? 'border-emerald-400 bg-emerald-400/20'
                : 'border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]'
            }`}
          />
        </div>
        <div className="absolute top-2.5 left-2.5 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white">
          📷 Live QR Scanner Active
        </div>
        {hasMultipleCameras && (
          <button
            type="button"
            disabled={starting}
            onClick={() => startCamera(facing === 'environment' ? 'user' : 'environment')}
            title="Flip between rear and front camera"
            className="absolute top-2.5 right-2.5 rounded-full bg-black/70 hover:bg-black/90 px-3 py-1 text-[11px] font-semibold text-white border border-white/25 transition"
          >
            🔄 Flip Camera
          </button>
        )}
      </div>

      {/* Single toggle button: Stop Camera Scan when on, Start Camera Scan when off */}
      {cameraOn ? (
        <button
          type="button"
          onClick={stopCamera}
          className="ev-btn-secondary w-full text-xs sm:text-sm"
        >
          ⏹ Stop Camera Scan
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled || starting}
          onClick={() => startCamera(facing)}
          className="ev-btn-secondary w-full text-xs sm:text-sm"
        >
          {starting ? 'Starting Camera Scanner...' : '📷 Start Camera Scan'}
        </button>
      )}

      <div className="flex items-center justify-between gap-2 text-xs">
        <label className="inline-flex items-center gap-1.5 text-[var(--ev-blue)] font-semibold cursor-pointer hover:underline">
          <span>🖼️ Or scan QR from a photo / screenshot</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePhotoUpload}
          />
        </label>
      </div>

      {cameraNote && <p className="text-xs text-amber-400">{cameraNote}</p>}
    </div>
  );
}
