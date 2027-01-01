'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from './auth-provider';
import { LanguageSwitcher } from './lang-switcher';
import { DisplayPrefsButton } from './display-prefs';

export function PublicHeader() {
  const { user, memberships, displayPreferences, uiControls, setDisplayPreferences, logout } =
    useAuth();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isAdmin = user?.platformRole === 'SUPER_ADMIN' || user?.platformRole === 'SUPPORT';
  const isOrganizer = !isAdmin && memberships.length > 0;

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
          {!isAdmin && (
            <Link href="/organizer" className="hover:text-[var(--ev-blue)]">
              {isOrganizer ? 'Organizer Studio' : 'Host an event'}
            </Link>
          )}
          {isAdmin && (
            <Link
              href="/admin"
              className="px-2.5 py-1 rounded-md bg-[#0B2472] text-white text-xs font-bold hover:opacity-90"
            >
              Admin Portal
            </Link>
          )}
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
              <Link
                href="/account/registrations"
                className="ev-btn-primary text-xs sm:text-sm hidden sm:inline-flex"
              >
                My passes
              </Link>
              <Link
                href="/account/profile"
                className="ev-btn-secondary text-sm hidden md:inline-flex"
              >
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
              <Link
                href="/auth/login"
                className="ev-btn-secondary text-xs sm:text-sm hidden sm:inline-flex"
              >
                Sign in
              </Link>
              <Link
                href="/auth/register"
                className="ev-btn-cta text-xs sm:text-sm hidden sm:inline-flex"
              >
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
          {!isAdmin && (
            <Link
              href="/organizer"
              onClick={() => setMobileOpen(false)}
              className="block py-2.5 px-3 rounded-lg text-sm font-medium hover:bg-[var(--ev-surface)]"
            >
              {isOrganizer ? 'Organizer Studio' : 'Host an event'}
            </Link>
          )}
          {isAdmin && (
            <Link
              href="/admin"
              onClick={() => setMobileOpen(false)}
              className="block py-2.5 px-3 rounded-lg text-sm font-bold text-[var(--ev-blue)] hover:bg-[var(--ev-surface)]"
            >
              Admin Portal
            </Link>
          )}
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
 * Adaptive Organizer workspace shell inside the unified single web app:
 * - Organizer's own logo displayed at top-left (Evlentia logo stays at bottom middle of all pages)
 * - Supports user display preference menuStyle (sidebar | compact | topbar)
 * - Mobile (< 640px): 5-tab bottom navigation bar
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
  const orgRoleRaw = memberships[0]?.role;
  const orgRoleLabel =
    orgRoleRaw === 'OWNER' || !orgRoleRaw
      ? 'Organizer'
      : orgRoleRaw.charAt(0) + orgRoleRaw.slice(1).toLowerCase();
  const organizerIdentityLabel = user?.name
    ? `${user.name} (${orgRoleLabel})`
    : orgRoleLabel;
  const menuStyle = displayPreferences.menuStyle ?? 'sidebar';
  const isAdmin = user?.platformRole === 'SUPER_ADMIN' || user?.platformRole === 'SUPPORT';

  React.useEffect(() => {
    if (isAdmin) {
      router.replace('/admin');
    }
  }, [isAdmin, router]);

  if (isAdmin) {
    return null;
  }

  const nav = [
    { href: '/organizer', label: 'Overview', short: 'Home', icon: '◈' },
    { href: '/organizer/scanner', label: 'Scan Ticket', short: 'Scan', icon: '⊞' },
    { href: '/organizer/analytics', label: 'Analytics & Reports', short: 'Reports', icon: '◔' },
    { href: '/organizer/events/new', label: 'New event', short: 'Create', icon: '+' },
    { href: '/organizer/organization', label: 'Organization', short: 'Org', icon: '❖' },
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
              href="/organizer"
              className={`flex flex-col gap-2 ${
                menuStyle === 'compact' ? 'items-center' : 'items-center lg:items-start'
              }`}
              title={primaryOrg?.name ?? 'Organizer Portal'}
            >
              {primaryOrg?.logoUrl ? (
                <img
                  src={primaryOrg.logoUrl}
                  alt={primaryOrg.name}
                  className={
                    menuStyle === 'compact'
                      ? 'max-h-9 max-w-full w-auto object-contain rounded-lg bg-white border-2 border-white ring-1 ring-white/40 px-1.5 py-0.5 shadow-sm'
                      : 'h-11 max-w-full w-auto object-contain rounded-lg bg-white border-2 border-white ring-1 ring-white/40 px-2 py-1 shadow-sm'
                  }
                />
              ) : (
                <span
                  className={`inline-flex items-center rounded-md bg-[#0A6CF0]/15 text-[var(--ev-blue)] font-bold leading-snug ${
                    menuStyle === 'compact'
                      ? 'justify-center h-9 px-1.5 text-[11px] truncate max-w-full'
                      : 'w-full px-2.5 py-2 text-xs lg:text-sm break-words'
                  }`}
                >
                  {primaryOrg?.name
                    ? menuStyle === 'compact'
                      ? primaryOrg.name.slice(0, 6)
                      : primaryOrg.name
                    : 'Organization'}
                </span>
              )}
              {menuStyle !== 'compact' && (
                <span
                  className="hidden lg:block w-full px-2.5 py-1 rounded bg-[#0A6CF0] text-white text-xs font-semibold leading-snug break-words"
                  title={organizerIdentityLabel}
                >
                  {organizerIdentityLabel}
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
              <Link
                href="/"
                title="Public Storefront"
                className={`flex items-center justify-center min-h-[40px] rounded-xl font-medium text-[var(--ev-muted)] hover:bg-[var(--ev-surface)] ${
                  menuStyle === 'compact'
                    ? 'flex-col gap-0.5 px-1 py-1.5 text-[10px]'
                    : 'flex-col gap-0.5 px-1 py-1.5 text-[10px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-xs'
                }`}
              >
                <span aria-hidden="true">↗</span>
                {menuStyle === 'compact' ? (
                  <span>Store</span>
                ) : (
                  <>
                    <span className="lg:hidden">Store</span>
                    <span className="hidden lg:inline">Public storefront</span>
                  </>
                )}
              </Link>
              {isAdmin && (
                <Link
                  href="/admin"
                  title="Admin Portal"
                  className={`flex items-center justify-center min-h-[40px] rounded-xl font-bold text-[var(--ev-blue)] hover:bg-[var(--ev-surface)] ${
                    menuStyle === 'compact'
                      ? 'flex-col gap-0.5 px-1 py-1.5 text-[10px]'
                      : 'flex-col gap-0.5 px-1 py-1.5 text-[10px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-xs'
                  }`}
                >
                  <span aria-hidden="true">★</span>
                  {menuStyle === 'compact' ? (
                    <span>Admin</span>
                  ) : (
                    <>
                      <span className="lg:hidden">Admin</span>
                      <span className="hidden lg:inline">Admin Portal</span>
                    </>
                  )}
                </Link>
              )}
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
            <Link href="/organizer" className="flex items-center gap-2 shrink-0">
              {primaryOrg?.logoUrl ? (
                <img
                  src={primaryOrg.logoUrl}
                  alt={primaryOrg.name}
                  className="h-9 max-w-[140px] w-auto object-contain rounded-md bg-white px-1.5 py-0.5"
                />
              ) : (
                <span className="inline-flex items-center justify-center h-8 px-2.5 rounded-md bg-[#0A6CF0]/15 text-[var(--ev-blue)] font-bold text-sm">
                  {primaryOrg?.name ?? 'Org'}
                </span>
              )}
              <span
                className="px-2 py-0.5 rounded bg-[#0A6CF0] text-white text-xs font-semibold truncate max-w-[180px]"
                title={organizerIdentityLabel}
              >
                {organizerIdentityLabel}
              </span>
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
              <Link href="/" className="px-3 py-2 rounded-lg text-xs font-medium text-[var(--ev-muted)] hover:bg-[var(--ev-surface)]">
                Storefront ↗
              </Link>
              {isAdmin && (
                <Link href="/admin" className="px-3 py-2 rounded-lg text-xs font-bold text-[var(--ev-blue)] hover:bg-[var(--ev-surface)]">
                  Admin ★
                </Link>
              )}
            </nav>
          </div>
        )}
        <header className="sticky top-0 z-20 bg-[var(--ev-card)]/95 backdrop-blur border-b border-[var(--ev-border)] px-3 sm:px-4 lg:px-8 py-3 sm:py-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link href="/organizer" className="sm:hidden shrink-0">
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
            {user && menuStyle === 'topbar' && (
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  router.push('/auth/login');
                }}
                className="ev-btn-secondary !min-h-[36px] !px-2.5 text-xs"
              >
                Sign out
              </button>
            )}
            {actions}
          </div>
        </header>
        <main className="flex-1 p-4 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
          {children}
        </main>
      </div>

      {/* Mobile bottom navigation (< 640px) */}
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
