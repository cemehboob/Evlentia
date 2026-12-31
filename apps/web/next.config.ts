import type { NextConfig } from 'next';

const API_INTERNAL_URL = (process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000').replace(
  /\/$/,
  '',
);

const nextConfig: NextConfig = {
  transpilePackages: ['@eventora/contracts', '@eventora/i18n'],
  images: { unoptimized: true },
  experimental: {
    turbopackPluginRuntimeStrategy: 'workerThreads',
  },
  async rewrites() {
    return [
      // Proxy backend API through the single unified Next.js web app
      {
        source: '/api/:path*',
        destination: `${API_INTERNAL_URL}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
