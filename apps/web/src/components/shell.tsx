'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from './auth-provider';
import { LanguageSwitcher } from './lang-switcher';
import { DisplayPrefsButton } from './display-prefs';

export function PublicHeader() {
  const { user, displayPreferences, uiControls, setDisplayPreferences, logout } = useAuth();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 bg-[var(--ev-card)]/95 backdrop-blur border-b border-[var(--ev-border)]">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-2 sm:gap-4">
        <Link href="/" className="flex items-center gap-2 shrink-0">
          <img
            src="/EvlentiaLogo.png"
            alt="Evlentia"
            className="h-8 sm:h-9 w-auto rounded-md bg-white px-1.5 py-0.5"
          />
        </Link>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <Link href="/explore" className="hover:text-[var(--ev-blue)]">
            Explore events
          </Link>
          <Link href="/pass/find" className="hover:text-[var(--ev-blue)]">
            Find my ticket
          </Link>
          <a href="/organizer" className="hover:text-[var(--ev-blue)]">
            Organizer Portal
          </a>
          <a href="/admin" className="text-[var(--ev-muted)] hover:text-[var(--ev-blue)]">
            Admin
          </a>
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <LanguageSwitcher />
          {user && (
            <DisplayPrefsButton
              preferences={displayPreferences}
              uiControls={uiControls}
              isSuperAdmin={user.platformRole === 'SUPER_ADMIN'}
              onSaved={setDisplayPreferences}
            />
          )}
          {user ? (
            <>
              <Link href="/account/registrations" className="ev-btn-primary text-xs sm:text-sm hidden sm:inline-flex">
                My passes
              </Link>
              <Link href="/account/profile" className="ev-btn-secondary text-sm hidden md:inline-flex">
                Profile
              </Link>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  router.push('/');
                }}
                className="ev-btn-secondary text-sm hidden md:inline-flex"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link href="/auth/login" className="ev-btn-secondary text-xs sm:text-sm hidden sm:inline-flex">
                Sign in
              </Link>
              <Link href="/auth/register" className="ev-btn-cta text-xs sm:text-sm hidden sm:inline-flex">
                Create account
              </Link>
            </>
          )}
          <button
            type="button"
            aria-label="Toggle menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
            className="md:hidden ev-btn-secondary !min-h-[38px] !px-2.5 text-base font-bold"
          >
            {mobileOpen ? '✕' : '☰'}
          </button>
        </div>
      </div>

      {/* Mobile & small tablet navigation drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-[var(--ev-border)] bg-[var(--ev-card)] px-4 py-3 space-y-2">
          <Link
            href="/explore"
            onClick={() => setMobileOpen(false)}
            className="block py-2.5 px-3 rounded-lg text-sm font-medium hover:bg-[var(--ev-surface)]"
          >
            Explore events
          </Link>
          <Link
            href="/pass/find"
            onClick={() => setMobileOpen(false)}
            className="block py-2.5 px-3 rounded-lg text-sm font-medium hover:bg-[var(--ev-surface)]"
          >
            Find my ticket
          </Link>
          <a
            href="/organizer"
            className="block py-2.5 px-3 rounded-lg text-sm font-medium hover:bg-[var(--ev-surface)]"
          >
            Organizer Portal
          </a>
          <a
            href="/admin"
            className="block py-2.5 px-3 rounded-lg text-sm font-medium text-[var(--ev-muted)] hover:bg-[var(--ev-surface)]"
          >
            Admin Portal
          </a>
          <div className="pt-2 border-t border-[var(--ev-border)] flex flex-col gap-2">
            {user ? (
              <>
                <Link
                  href="/account/registrations"
                  onClick={() => setMobileOpen(false)}
                  className="ev-btn-primary text-sm w-full"
                >
                  My passes
                </Link>
                <Link
                  href="/account/profile"
                  onClick={() => setMobileOpen(false)}
                  className="ev-btn-secondary text-sm w-full"
                >
                  Profile
                </Link>
                <button
                  type="button"
                  onClick={async () => {
                    setMobileOpen(false);
                    await logout();
                    router.push('/');
                  }}
                  className="ev-btn-secondary text-sm w-full"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/auth/login"
                  onClick={() => setMobileOpen(false)}
                  className="ev-btn-secondary text-sm w-full"
                >
                  Sign in
                </Link>
                <Link
                  href="/auth/register"
                  onClick={() => setMobileOpen(false)}
                  className="ev-btn-cta text-sm w-full"
                >
                  Create account
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

/**
 * Adaptive workspace shell (see UI/UX Design §1):
 * - Under 600px (mobile): bottom navigation bar
 * - 600px to 1023px (tablet): compact side rail
 * - 1024px+ (desktop): full sidebar
 */
export function OrganizerShell({
  children,
  title,
  actions,
}: {
  children: React.ReactNode;
  title: string;
  actions?: React.ReactNode;
}) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const router = useRouter();

  const nav = [
    { href: '/organizer', label: 'Overview', short: 'Home', icon: '◈' },
    { href: '/organizer/analytics', label: 'Analytics & Reports', short: 'Reports', icon: '◔' },
    { href: '/organizer/events/new', label: 'New event', short: 'Create', icon: '+' },
    { href: '/organizer/organization', label: 'Organization', short: 'Org', icon: '❖' },
    { href: '/account/registrations', label: 'My passes', short: 'Passes', icon: '▣' },
  ];

  return (
    <div className="min-h-screen flex flex-col sm:flex-row">
      {/* Tablet rail (600–1023px) & Desktop sidebar (1024px+) */}
      <aside className="hidden sm:flex sm:w-20 lg:w-64 shrink-0 flex-col bg-[var(--ev-card)] border-r border-[var(--ev-border)] p-3 lg:p-5 justify-between">
        <div className="space-y-6">
          <Link href="/" className="flex items-center justify-center lg:justify-start">
            <img
              src="/EvlentiaLogo.png"
              alt="Evlentia"
              className="h-9 w-auto rounded-md bg-white px-1.5 py-0.5"
            />
          </Link>
          <nav className="space-y-1" aria-label="Organizer navigation">
            {nav.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-center lg:justify-start gap-3 min-h-[44px] px-3 rounded-xl text-sm font-medium transition ${
                    active
                      ? 'bg-[var(--ev-blue)] text-white'
                      : 'hover:bg-[var(--ev-surface)]'
                  }`}
                >
                  <span aria-hidden="true" className="text-base">
                    {item.icon}
                  </span>
                  <span className="hidden lg:inline">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {user && (
          <div className="space-y-2 border-t border-[var(--ev-border)] pt-4">
            <p className="hidden lg:block text-xs text-[var(--ev-muted)] truncate">
              {user.email}
            </p>
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.push('/');
              }}
              className="ev-btn-secondary w-full text-xs"
            >
              <span className="lg:hidden">Out</span>
              <span className="hidden lg:inline">Sign out</span>
            </button>
          </div>
        )}
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 sm:pb-0">
        <header className="sticky top-0 z-20 bg-[var(--ev-card)]/95 backdrop-blur border-b border-[var(--ev-border)] px-4 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl lg:text-2xl font-bold">{title}</h1>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
        <main className="flex-1 p-4 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
          {children}
        </main>
      </div>

      {/* Mobile bottom navigation (< 600px) */}
      <nav
        aria-label="Mobile navigation"
        className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--ev-card)] border-t border-[var(--ev-border)] grid grid-cols-5"
      >
        {nav.map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center min-h-[56px] text-[11px] font-medium ${
                active ? 'text-[var(--ev-blue)] font-semibold' : 'text-[var(--ev-muted)]'
              }`}
            >
              <span aria-hidden="true" className="text-base leading-none mb-1">
                {item.icon}
              </span>
              {item.short}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
