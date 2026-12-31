'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from './auth-provider';
import { LanguageSwitcher } from './lang-switcher';
import { DisplayPrefsButton } from './display-prefs';

const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL ?? '').replace(/\/$/, '');

export function PublicHeader() {
  const { user, memberships, logout } = useAuth();
  const router = useRouter();
  const primaryOrg = memberships[0]?.organization ?? null;

  return (
    <header className="sticky top-0 z-30 bg-[var(--ev-card)]/95 backdrop-blur border-b border-[var(--ev-border)]">
      <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 shrink-0">
          {primaryOrg?.logoUrl ? (
            <img
              src={primaryOrg.logoUrl}
              alt={primaryOrg.name}
              className="h-9 max-w-[140px] w-auto object-contain rounded-md bg-white px-1.5 py-0.5"
            />
          ) : (
            <span className="inline-flex items-center justify-center h-9 px-3 rounded-md bg-[#0A6CF0]/15 text-[var(--ev-blue)] font-bold text-sm truncate max-w-[160px]">
              {primaryOrg?.name ?? 'Organizer Studio'}
            </span>
          )}
          <span className="px-2 py-0.5 rounded bg-[#0A6CF0] text-white text-[10px] font-bold tracking-wider uppercase">
            Organizer
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <Link href="/" className="hover:text-[var(--ev-blue)]">
            Dashboard
          </Link>
          <Link href="/events/new" className="hover:text-[var(--ev-blue)]">
            Create event
          </Link>
          <a href={`${WEB_URL}/`} className="text-[var(--ev-muted)] hover:text-[var(--ev-blue)]">
            Public storefront ↗
          </a>
        </nav>

        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          {user ? (
            <>
              <Link href="/" className="ev-btn-primary text-sm">
                Dashboard
              </Link>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  router.push('/auth/login');
                }}
                className="ev-btn-secondary text-sm hidden sm:inline-flex"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link href="/auth/login" className="ev-btn-secondary text-sm">
                Sign in
              </Link>
              <Link href="/auth/register" className="ev-btn-cta text-sm">
                Organizer sign up
              </Link>
            </>
          )}
        </div>
      </div>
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
  const { user, memberships, displayPreferences, uiControls, setDisplayPreferences, logout } =
    useAuth();
  const router = useRouter();
  const primaryOrg = memberships[0]?.organization ?? null;
  const menuStyle = displayPreferences.menuStyle ?? 'sidebar';

  const nav = [
    { href: '/', label: 'Overview', short: 'Home', icon: '◈' },
    { href: '/scanner', label: 'Scan Ticket', short: 'Scan', icon: '⊞' },
    { href: '/analytics', label: 'Analytics & Reports', short: 'Reports', icon: '◔' },
    { href: '/events/new', label: 'New event', short: 'Create', icon: '+' },
    { href: '/organization', label: 'Organization', short: 'Org', icon: '❖' },
  ];

  return (
    <div className={`min-h-screen flex flex-col ${menuStyle === 'topbar' ? '' : 'sm:flex-row'}`}>
      {/* Tablet rail / Desktop sidebar (hidden when user picks Topbar menu style) */}
      {menuStyle !== 'topbar' && (
      <aside
        className={`hidden sm:flex shrink-0 flex-col bg-[var(--ev-card)] border-r border-[var(--ev-border)] p-3 justify-between overflow-hidden ${
          menuStyle === 'compact' ? 'sm:w-24' : 'sm:w-24 lg:w-64 lg:p-5'
        }`}
      >
        <div className="space-y-6">
          <Link
            href="/"
            className={`flex items-center justify-center gap-2 ${
              menuStyle === 'compact' ? '' : 'lg:justify-start'
            }`}
            title={primaryOrg?.name ?? 'Organizer Portal'}
          >
            {primaryOrg?.logoUrl ? (
              <img
                src={primaryOrg.logoUrl}
                alt={primaryOrg.name}
                className={
                  menuStyle === 'compact'
                    ? 'max-h-9 max-w-full w-auto object-contain rounded-md bg-white px-1 py-0.5'
                    : 'h-9 lg:h-10 max-w-full lg:max-w-[140px] w-auto object-contain rounded-md bg-white px-1.5 py-0.5'
                }
              />
            ) : (
              <span
                className={`inline-flex items-center justify-center h-9 px-2 rounded-md bg-[#0A6CF0]/15 text-[var(--ev-blue)] font-bold text-xs truncate max-w-full ${
                  menuStyle === 'compact' ? '' : 'lg:text-sm lg:max-w-[140px]'
                }`}
              >
                {primaryOrg?.name
                  ? menuStyle === 'compact'
                    ? primaryOrg.name.slice(0, 6)
                    : primaryOrg.name.slice(0, 18)
                  : 'Org'}
              </span>
            )}
            {menuStyle !== 'compact' && (
              <span className="hidden lg:inline px-1.5 py-0.5 rounded bg-[#0A6CF0] text-white text-[10px] font-bold uppercase shrink-0">
                Organizer
              </span>
            )}
          </Link>
          <nav className="space-y-1.5" aria-label="Organizer navigation">
            {nav.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  className={`flex items-center justify-center min-h-[44px] rounded-xl font-medium transition ${
                    menuStyle === 'compact'
                      ? 'flex-col gap-0.5 px-1 py-2 text-[11px]'
                      : 'flex-col gap-0.5 px-1 py-2 text-[11px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-sm'
                  } ${
                    active
                      ? 'bg-[var(--ev-blue)] text-white'
                      : 'hover:bg-[var(--ev-surface)]'
                  }`}
                >
                  <span aria-hidden="true" className="text-base leading-none">
                    {item.icon}
                  </span>
                  {menuStyle === 'compact' ? (
                    <span className="truncate max-w-full">{item.short}</span>
                  ) : (
                    <>
                      <span className="lg:hidden truncate max-w-full">{item.short}</span>
                      <span className="hidden lg:inline truncate">{item.label}</span>
                    </>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {user && (
          <div className="space-y-2 border-t border-[var(--ev-border)] pt-4">
            {menuStyle !== 'compact' && (
              <p className="hidden lg:block text-xs text-[var(--ev-muted)] truncate">
                {user.email}
              </p>
            )}
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.push('/auth/login');
              }}
              className="ev-btn-secondary w-full text-xs !px-2"
            >
              {menuStyle === 'compact' ? (
                <span>Out</span>
              ) : (
                <>
                  <span className="lg:hidden">Out</span>
                  <span className="hidden lg:inline">Sign out</span>
                </>
              )}
            </button>
          </div>
        )}
      </aside>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 sm:pb-0">
        {menuStyle === 'topbar' && (
          <div className="hidden sm:flex flex-wrap items-center justify-between gap-3 px-4 lg:px-8 py-3 bg-[var(--ev-card)] border-b border-[var(--ev-border)]">
            <Link href="/" className="flex items-center gap-2 shrink-0">
              {primaryOrg?.logoUrl ? (
                <img
                  src={primaryOrg.logoUrl}
                  alt={primaryOrg.name}
                  className="h-9 max-w-[140px] w-auto object-contain rounded-md bg-white px-1.5 py-0.5"
                />
              ) : (
                <span className="inline-flex items-center justify-center h-8 px-2.5 rounded-md bg-[#0A6CF0]/15 text-[var(--ev-blue)] font-bold text-sm">
                  {primaryOrg?.name ?? 'Organizer'}
                </span>
              )}
            </Link>
            <nav className="flex flex-wrap items-center gap-1.5">
              {nav.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold ${
                      active
                        ? 'bg-[var(--ev-blue)] text-white'
                        : 'hover:bg-[var(--ev-surface)]'
                    }`}
                  >
                    {item.icon} {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        )}
        <header className="sticky top-0 z-20 bg-[var(--ev-card)]/95 backdrop-blur border-b border-[var(--ev-border)] px-3 sm:px-4 lg:px-8 py-3 sm:py-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link href="/" className="sm:hidden shrink-0">
              {primaryOrg?.logoUrl ? (
                <img
                  src={primaryOrg.logoUrl}
                  alt={primaryOrg.name}
                  className="h-8 max-w-[90px] w-auto object-contain rounded bg-white px-1 py-0.5"
                />
              ) : (
                <span className="inline-flex items-center justify-center h-8 px-2 rounded bg-[#0A6CF0]/15 text-[var(--ev-blue)] font-bold text-xs">
                  {primaryOrg?.name ? primaryOrg.name.slice(0, 8) : 'Org'}
                </span>
              )}
            </Link>
            <h1 className="text-lg sm:text-xl lg:text-2xl font-bold truncate">{title}</h1>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <LanguageSwitcher />
            {user && (
              <DisplayPrefsButton
                preferences={displayPreferences}
                uiControls={uiControls}
                isSuperAdmin={user.platformRole === 'SUPER_ADMIN'}
                onSaved={setDisplayPreferences}
              />
            )}
            {user && (
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  router.push('/auth/login');
                }}
                className="sm:hidden ev-btn-secondary !min-h-[36px] !px-2.5 text-xs"
              >
                Out
              </button>
            )}
            {actions}
          </div>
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
