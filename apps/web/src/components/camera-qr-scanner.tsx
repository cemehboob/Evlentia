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

  useEffect(() => () => stopCamera(), [stopCamera]);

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

  const startCameraWithFacing = useCallback(
    async (targetFacing: 'environment' | 'user') => {
      stopCamera();
      setCameraNote(null);
      setStarting(true);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStarting(false);
        setCameraNote(
          'Camera API unavailable in this browser (HTTPS required on mobile). You can still upload a QR photo or enter the serial below.',
        );
        return;
      }

      // Waterfall constraints for maximum iOS Safari / Android Chrome / Desktop compatibility
      const attempts: MediaStreamConstraints[] = [
        {
          audio: false,
          video: {
            facingMode: { exact: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        },
        {
          audio: false,
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        },
        {
          audio: false,
          video: { facingMode: targetFacing },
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
            ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
            : `Unable to open ${targetFacing === 'environment' ? 'back' : 'selfie'} camera. Try switching cameras or scanning from a photo.`,
        );
        return;
      }

      streamRef.current = stream;
      setFacing(targetFacing);
      setCameraOn(true);
      setStarting(false);

      // Attach stream directly to the mounted <video> element
      const video = videoRef.current;
      if (video) {
        video.setAttribute('playsinline', 'true');
        video.setAttribute('webkit-playsinline', 'true');
        video.muted = true;
        video.srcObject = stream;
        try {
          await video.play();
        } catch {
          // Safari may resolve on loadedmetadata
          video.onloadedmetadata = () => {
            video.play().catch(() => {});
          };
        }
      }

      // Continuous cross-browser QR decoding loop (works on iOS Safari, Android Chrome, Firefox, Desktop)
      let lastFrameAt = 0;
      const scanLoop = (ts: number) => {
        if (!streamRef.current) return;
        rafRef.current = window.requestAnimationFrame(scanLoop);
        if (ts - lastFrameAt < 160) return;
        lastFrameAt = ts;

        const v = videoRef.current;
        const canvas = canvasRef.current;
        if (!v || !canvas || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) return;

        // Scale down large frames for fast, crisp mobile decoding (~720px max edge)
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

        // 2. If front/selfie camera and not found, also try horizontally un-mirrored frame
        if (!found && targetFacing === 'user') {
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

      {/* Keep <video> always mounted so iOS Safari attaches srcObject inside the click gesture */}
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
          {facing === 'environment' ? '📷 Back Camera' : '🤳 Selfie Camera'} · Live QR Scan
        </div>
      </div>

      {!cameraOn ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            disabled={disabled || starting}
            onClick={() => startCameraWithFacing('environment')}
            className="ev-btn-secondary w-full text-xs sm:text-sm"
          >
            {starting && facing === 'environment' ? 'Opening...' : '📷 Back Camera QR Scan'}
          </button>
          <button
            type="button"
            disabled={disabled || starting}
            onClick={() => startCameraWithFacing('user')}
            className="ev-btn-secondary w-full text-xs sm:text-sm"
          >
            {starting && facing === 'user' ? 'Opening...' : '🤳 Selfie Camera QR Scan'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={starting}
            onClick={() => startCameraWithFacing(facing === 'environment' ? 'user' : 'environment')}
            className="ev-btn-secondary w-full text-xs"
          >
            🔄 Switch to {facing === 'environment' ? 'Selfie' : 'Back'} Camera
          </button>
          <button type="button" onClick={stopCamera} className="ev-btn-secondary w-full text-xs">
            ✕ Stop Camera
          </button>
        </div>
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
