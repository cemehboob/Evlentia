import path from 'node:path';
import { config } from 'dotenv';
import { resolveDatabaseConfig } from '@eventora/db';

config({ path: path.resolve(__dirname, '../../../../.env') });

const db = resolveDatabaseConfig();

const appUrl = (process.env.APP_URL ?? process.env.WEB_URL ?? 'http://localhost:3000').replace(
  /\/$/,
  '',
);

export const env = {
  port: Number(process.env.API_PORT ?? 4000),
  appUrl,
  apiUrl: (process.env.API_URL ?? appUrl).replace(/\/$/, ''),
  webUrl: (process.env.WEB_URL ?? appUrl).replace(/\/$/, ''),
  organizerUrl: (process.env.ORGANIZER_URL ?? `${appUrl}/organizer`).replace(/\/$/, ''),
  adminUrl: (process.env.ADMIN_URL ?? `${appUrl}/admin`).replace(/\/$/, ''),
  databaseUrl: db.url,
  dbProvider: db.provider,
  dbMode: db.mode,
  dbSsl: db.ssl,
  authTokenSecret:
    process.env.AUTH_TOKEN_SECRET ?? 'dev-only-fallback-secret-change-in-production-32ch',
  mfaEncryptionKey:
    process.env.MFA_ENCRYPTION_KEY ?? 'dev-only-mfa-encryption-key-32-chars!!',
  cookieSecure: process.env.COOKIE_SECURE === 'true' || process.env.VERCEL === '1',
  storageLocalDir:
    process.env.VERCEL === '1'
      ? '/tmp/evlentia-uploads'
      : path.resolve(__dirname, '../../../..', process.env.STORAGE_LOCAL_DIR ?? '.data/uploads'),
  emailProvider: (process.env.EMAIL_PROVIDER ?? 'sandbox').trim().toLowerCase(),
  emailFrom: process.env.EMAIL_FROM ?? 'Evlentia <no-reply@evlentia.local>',
  smtpHost: (process.env.SMTP_HOST ?? '').trim(),
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpSecure:
    process.env.SMTP_SECURE === 'true'
      ? true
      : process.env.SMTP_SECURE === 'false'
        ? false
        : undefined,
  smtpUser: (process.env.SMTP_USER ?? '').trim(),
  smtpPass: process.env.SMTP_PASS ?? '',
  smsProvider: (process.env.SMS_PROVIDER ?? 'sandbox').trim().toLowerCase(),
  twilioAccountSid: (process.env.TWILIO_ACCOUNT_SID ?? '').trim(),
  twilioAuthToken: (process.env.TWILIO_AUTH_TOKEN ?? '').trim(),
  twilioFrom: (process.env.TWILIO_FROM ?? '').trim(),
  paymentProvider: (process.env.PAYMENT_PROVIDER ?? 'sandbox').trim().toLowerCase(),
  tapSecretKey: (process.env.TAP_SECRET_KEY ?? '').trim(),
  stripeSecretKey: (process.env.STRIPE_SECRET_KEY ?? '').trim(),
  stripeWebhookSecret: (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim(),
  isTest: process.env.NODE_ENV === 'test',
};
