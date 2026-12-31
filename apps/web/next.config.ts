import type { NextConfig } from 'next';

const API_INTERNAL_URL = (process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000').replace(
  /\/$/,
  '',
);
const ADMIN_INTERNAL_URL = (process.env.ADMIN_INTERNAL_URL ?? 'http://127.0.0.1:3001').replace(
  /\/$/,
  '',
);
const ORGANIZER_INTERNAL_URL = (
  process.env.ORGANIZER_INTERNAL_URL ?? 'http://127.0.0.1:3002'
).replace(/\/$/, '');

const nextConfig: NextConfig = {
  transpilePackages: ['@eventora/contracts', '@eventora/i18n'],
  images: { unoptimized: true },
  experimental: {
    turbopackPluginRuntimeStrategy: 'workerThreads',
  },
  async rewrites() {
    return [
      // Unified single-URL routing for API, Admin Portal, and Organizer Portal
      {
        source: '/api/:path*',
        destination: `${API_INTERNAL_URL}/api/:path*`,
      },
      {
        source: '/admin',
        destination: `${ADMIN_INTERNAL_URL}/admin`,
      },
      {
        source: '/admin/:path*',
        destination: `${ADMIN_INTERNAL_URL}/admin/:path*`,
      },
      {
        source: '/organizer',
        destination: `${ORGANIZER_INTERNAL_URL}/organizer`,
      },
      {
        source: '/organizer/:path*',
        destination: `${ORGANIZER_INTERNAL_URL}/organizer/:path*`,
      },
    ];
  },
};

export default nextConfig;
