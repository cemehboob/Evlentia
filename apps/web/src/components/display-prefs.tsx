'use client';

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DEFAULT_DISPLAY_PREFERENCES,
  DEFAULT_UI_CONTROLS,
  type DisplayPreferences,
  type UiControls,
} from '@eventora/contracts';
import { apiFetch } from '@/lib/api';

const FONT_SIZE_MAP: Record<DisplayPreferences['fontSize'], string> = {
  sm: '14px',
  md: '16px',
  lg: '18px',
  xl: '20px',
};

function hexToRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 1;
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hex1: string, hex2: string): number {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function applyDisplayPreferences(
  prefs?: Partial<DisplayPreferences> | null,
  uiControls?: UiControls | null,
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const base = uiControls?.defaults ?? DEFAULT_DISPLAY_PREFERENCES;
  const effective: DisplayPreferences = {
    themeMode: prefs?.themeMode ?? base.themeMode ?? 'system',
    menuStyle: prefs?.menuStyle ?? base.menuStyle ?? 'sidebar',
    layoutDensity: prefs?.layoutDensity ?? base.layoutDensity ?? 'comfortable',
    fontSize: prefs?.fontSize ?? base.fontSize ?? 'md',
    fontColor: prefs?.fontColor !== undefined ? prefs.fontColor : (base.fontColor ?? null),
    backgroundColor:
      prefs?.backgroundColor !== undefined ? prefs.backgroundColor : (base.backgroundColor ?? null),
    accentColor: prefs?.accentColor !== undefined ? prefs.accentColor : (base.accentColor ?? null),
  };

  // Resolve effective light/dark theme from preference + custom background luminance
  let resolvedTheme: 'light' | 'dark' =
    effective.themeMode === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : effective.themeMode;

  if (effective.backgroundColor) {
    resolvedTheme = relativeLuminance(effective.backgroundColor) < 0.35 ? 'dark' : 'light';
  }

  root.dataset.theme = resolvedTheme;
  root.dataset.density = effective.layoutDensity;
  root.dataset.menuStyle = effective.menuStyle;
  root.style.fontSize = FONT_SIZE_MAP[effective.fontSize] ?? '16px';

  const effectiveBg =
    effective.backgroundColor ?? (resolvedTheme === 'dark' ? '#0B1224' : '#F5F7FC');
  const effectiveCardBg = resolvedTheme === 'dark' ? '#121C36' : '#FFFFFF';

  if (effective.backgroundColor) {
    root.style.setProperty('--ev-surface', effective.backgroundColor);
  } else {
    root.style.removeProperty('--ev-surface');
  }

  // Ensure WCAG AA readable text color (>= 4.5:1) against both surface and card backgrounds
  if (effective.fontColor) {
    const surfaceRatio = contrastRatio(effective.fontColor, effectiveBg);
    const cardRatio = contrastRatio(effective.fontColor, effectiveCardBg);
    if (Math.min(surfaceRatio, cardRatio) >= 4.5) {
      root.style.setProperty('--ev-ink', effective.fontColor);
    } else {
      root.style.setProperty('--ev-ink', resolvedTheme === 'dark' ? '#F8FAFC' : '#111827');
    }
  } else {
    root.style.removeProperty('--ev-ink');
  }

  if (effective.accentColor) root.style.setProperty('--ev-blue', effective.accentColor);
  else root.style.removeProperty('--ev-blue');
}

export function DisplayPrefsButton({
  preferences,
  uiControls,
  isSuperAdmin = false,
  onSaved,
}: {
  preferences: DisplayPreferences;
  uiControls: UiControls;
  isSuperAdmin?: boolean;
  onSaved?: (prefs: DisplayPreferences) => void;
}) {
  const controls = uiControls ?? DEFAULT_UI_CONTROLS;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DisplayPreferences>(preferences);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (!isSuperAdmin && !controls.allowUserCustomization) {
    return null;
  }

  const show = {
    themeMode: isSuperAdmin || controls.showThemeMode,
    menuStyle: isSuperAdmin || controls.showMenuStyle,
    layoutDensity: isSuperAdmin || controls.showLayoutDensity,
    fontSize: isSuperAdmin || controls.showFontSize,
    fontColor: isSuperAdmin || controls.showFontColor,
    backgroundColor: isSuperAdmin || controls.showBackgroundColor,
    accentColor: isSuperAdmin || controls.showAccentColor,
  };

  const update = (patch: Partial<DisplayPreferences>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    applyDisplayPreferences(next, controls);
  };

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await apiFetch<{ preferences: DisplayPreferences }>('/auth/preferences', {
        method: 'PATCH',
        json: draft,
      });
      applyDisplayPreferences(res.preferences, controls);
      onSaved?.(res.preferences);
      setMsg('Display preferences saved.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Unable to save preferences');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setDraft(preferences);
          setMsg(null);
          setOpen(true);
        }}
        title="Display & Theme Preferences"
        className="ev-btn-secondary !min-h-[36px] !px-2.5 text-xs font-bold"
      >
        Aa
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                applyDisplayPreferences(preferences, controls);
                setOpen(false);
              }
            }}
          >
            <div className="ev-card max-w-md w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto shadow-2xl my-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg">Display Preferences</h2>
              <button
                type="button"
                onClick={() => {
                  applyDisplayPreferences(preferences, controls);
                  setOpen(false);
                }}
                className="text-xs text-[var(--ev-muted)] hover:underline"
              >
                Close
              </button>
            </div>

            {show.themeMode && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Theme Mode</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['system', 'light', 'dark'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => update({ themeMode: m })}
                      className={`py-2 rounded-lg text-xs font-semibold border capitalize ${
                        draft.themeMode === m
                          ? 'bg-[var(--ev-blue)] text-white border-[var(--ev-blue)]'
                          : 'border-[var(--ev-border)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {show.menuStyle && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Menu Style</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['sidebar', 'compact', 'topbar'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => update({ menuStyle: m })}
                      className={`py-2 rounded-lg text-xs font-semibold border capitalize ${
                        draft.menuStyle === m
                          ? 'bg-[var(--ev-blue)] text-white border-[var(--ev-blue)]'
                          : 'border-[var(--ev-border)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {show.layoutDensity && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Page Layout Density</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['compact', 'comfortable', 'spacious'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => update({ layoutDensity: d })}
                      className={`py-2 rounded-lg text-xs font-semibold border capitalize ${
                        draft.layoutDensity === d
                          ? 'bg-[var(--ev-blue)] text-white border-[var(--ev-blue)]'
                          : 'border-[var(--ev-border)]'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {show.fontSize && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Font Size</label>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      ['sm', 'Small'],
                      ['md', 'Medium'],
                      ['lg', 'Large'],
                      ['xl', 'X-Large'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => update({ fontSize: k })}
                      className={`py-2 rounded-lg text-xs font-semibold border ${
                        draft.fontSize === k
                          ? 'bg-[var(--ev-blue)] text-white border-[var(--ev-blue)]'
                          : 'border-[var(--ev-border)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(show.fontColor || show.backgroundColor || show.accentColor) && (
              <div className="grid grid-cols-3 gap-3 pt-1">
                {show.fontColor && (
                  <label className="text-xs space-y-1">
                    <span className="font-semibold block">Font Color</span>
                    <input
                      type="color"
                      className="w-full h-10 rounded cursor-pointer border border-[var(--ev-border)]"
                      value={draft.fontColor ?? '#0B2472'}
                      onChange={(e) => update({ fontColor: e.target.value })}
                    />
                  </label>
                )}
                {show.backgroundColor && (
                  <label className="text-xs space-y-1">
                    <span className="font-semibold block">Background</span>
                    <input
                      type="color"
                      className="w-full h-10 rounded cursor-pointer border border-[var(--ev-border)]"
                      value={draft.backgroundColor ?? '#F5F7FC'}
                      onChange={(e) => update({ backgroundColor: e.target.value })}
                    />
                  </label>
                )}
                {show.accentColor && (
                  <label className="text-xs space-y-1">
                    <span className="font-semibold block">Accent</span>
                    <input
                      type="color"
                      className="w-full h-10 rounded cursor-pointer border border-[var(--ev-border)]"
                      value={draft.accentColor ?? '#0A6CF0'}
                      onChange={(e) => update({ accentColor: e.target.value })}
                    />
                  </label>
                )}
              </div>
            )}

            {msg && <p className="text-xs text-[#12945A] font-medium">{msg}</p>}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--ev-border)]">
              <button
                type="button"
                onClick={() => update({ ...DEFAULT_DISPLAY_PREFERENCES })}
                className="text-xs text-[var(--ev-muted)] hover:underline"
              >
                Reset to defaults
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={save}
                className="ev-btn-primary text-xs"
              >
                {saving ? 'Saving...' : 'Save preferences'}
              </button>
            </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
