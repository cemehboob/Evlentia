import path from 'node:path';
import type { NextConfig } from 'next';

const API_INTERNAL_URL = (process.env.API_INTERNAL_URL ?? '').trim().replace(/\/$/, '');

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname, '../..'),
  transpilePackages: ['@eventora/contracts', '@eventora/i18n'],
  serverExternalPackages: [
    '@eventora/api',
    '@eventora/db',
    '@eventora/adapters',
    '@nestjs/common',
    '@nestjs/core',
    '@nestjs/platform-express',
    '@nestjs/swagger',
    '@nestjs/throttler',
    '@prisma/client',
    '@prisma/adapter-pg',
    '@prisma/adapter-mariadb',
    'argon2',
    'sharp',
    'pdfkit',
    'exceljs',
    'qrcode',
    'nodemailer',
    'pg',
    'mysql2',
    'mariadb',
    'helmet',
    'cookie-parser',
    'reflect-metadata',
  ],
  images: { unoptimized: true },
  outputFileTracingIncludes: {
    '/api/**/*': [
      '../api/dist/**/*',
      '../api/package.json',
      '../api/node_modules/**/*',
      '../../packages/db/dist/**/*',
      '../../packages/db/package.json',
      '../../packages/db/src/generated/**/*',
      '../../packages/db/node_modules/**/*',
      '../../packages/adapters/dist/**/*',
      '../../packages/adapters/package.json',
      '../../packages/adapters/node_modules/**/*',
      '../../packages/contracts/dist/**/*',
      '../../packages/contracts/package.json',
      '../../packages/contracts/node_modules/**/*',
    ],
  },
  experimental: {
    turbopackPluginRuntimeStrategy: 'workerThreads',
  },
  async rewrites() {
    // Only proxy /api/* externally if API_INTERNAL_URL is explicitly configured;
    // otherwise /api/* is served directly by the embedded NestJS serverless handler!
    if (!API_INTERNAL_URL) return [];
    return [
      {
        source: '/api/:path*',
        destination: `${API_INTERNAL_URL}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
