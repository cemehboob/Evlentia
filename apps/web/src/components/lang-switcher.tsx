'use client';

import React, { useEffect, useState } from 'react';
import { getDirection, LOCALE_OPTIONS, normalizeLocale, type Locale } from '@eventora/i18n';

export function LanguageSwitcher() {
  const [locale, setLocale] = useState<Locale>('en');

  useEffect(() => {
    const saved = normalizeLocale(
      typeof window !== 'undefined' ? window.localStorage.getItem('ev_locale') : 'en',
    );
    setLocale(saved);
    document.documentElement.lang = saved;
    document.documentElement.dir = getDirection(saved);
  }, []);

  const changeLocale = (next: Locale) => {
    setLocale(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ev_locale', next);
    }
    document.documentElement.lang = next;
    document.documentElement.dir = getDirection(next);
  };

  return (
    <select
      aria-label="Language"
      value={locale}
      onChange={(e) => changeLocale(normalizeLocale(e.target.value))}
      className="text-xs rounded-lg border border-[var(--ev-border)] bg-[var(--ev-card)] px-2 py-1.5 font-medium"
    >
      {LOCALE_OPTIONS.map((opt) => (
        <option key={opt.code} value={opt.code}>
          {opt.nativeName}
        </option>
      ))}
    </select>
  );
}
