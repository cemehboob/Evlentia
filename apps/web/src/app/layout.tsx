import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AuthProvider } from '@/components/auth-provider';

export const metadata: Metadata = {
  title: {
    default: 'Evlentia — One Platform. Every Event.',
    template: '%s · Evlentia',
  },
  description:
    'Create, publish, and manage events, multi-day schedules, and attendee registrations on one international platform.',
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  themeColor: '#0B2472',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Poppins:wght@600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="antialiased min-h-screen flex flex-col">
        <AuthProvider>
          <div className="flex-1 flex flex-col">{children}</div>
          <footer className="w-full py-4 px-4 border-t border-[var(--ev-border)] bg-[var(--ev-card)]/80 flex items-center justify-center gap-2 text-xs text-[var(--ev-muted)]">
            <span>Powered by</span>
            <img
              src="/EvlentiaLogo.png"
              alt="Evlentia"
              className="h-7 w-auto rounded bg-white px-1.5 py-0.5"
            />
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}
