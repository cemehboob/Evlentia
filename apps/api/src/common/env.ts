import path from 'node:path';
import { config } from 'dotenv';
import { resolveDatabaseConfig } from '@eventora/db';

config({ path: path.resolve(__dirname, '../../../../.env') });

const db = resolveDatabaseConfig();

function cleanEnv(value: string | undefined, fallback = ''): string {
  const raw = (value ?? fallback).trim();
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

const appUrl = cleanEnv(process.env.APP_URL ?? process.env.WEB_URL, 'http://localhost:3000').replace(
  /\/$/,
  '',
);

export const env = {
  port: Number(process.env.API_PORT ?? 4000),
  appUrl,
  apiUrl: cleanEnv(process.env.API_URL, appUrl).replace(/\/$/, ''),
  webUrl: cleanEnv(process.env.WEB_URL, appUrl).replace(/\/$/, ''),
  organizerUrl: cleanEnv(process.env.ORGANIZER_URL, `${appUrl}/organizer`).replace(/\/$/, ''),
  adminUrl: cleanEnv(process.env.ADMIN_URL, `${appUrl}/admin`).replace(/\/$/, ''),
  databaseUrl: db.url,
  dbProvider: db.provider,
  dbMode: db.mode,
  dbSsl: db.ssl,
  authTokenSecret: cleanEnv(
    process.env.AUTH_TOKEN_SECRET,
    'dev-only-fallback-secret-change-in-production-32ch',
  ),
  mfaEncryptionKey: cleanEnv(
    process.env.MFA_ENCRYPTION_KEY,
    'dev-only-mfa-encryption-key-32-chars!!',
  ),
  cookieSecure: process.env.COOKIE_SECURE === 'true' || process.env.VERCEL === '1',
  storageLocalDir:
    process.env.VERCEL === '1'
      ? '/tmp/evlentia-uploads'
      : path.resolve(__dirname, '../../../..', process.env.STORAGE_LOCAL_DIR ?? '.data/uploads'),
  emailProvider: cleanEnv(process.env.EMAIL_PROVIDER, 'sandbox').toLowerCase(),
  emailFrom: cleanEnv(process.env.EMAIL_FROM, 'Evlentia <no-reply@evlentia.local>'),
  smtpHost: cleanEnv(process.env.SMTP_HOST),
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpSecure:
    process.env.SMTP_SECURE === 'true'
      ? true
      : process.env.SMTP_SECURE === 'false'
        ? false
        : undefined,
  smtpUser: cleanEnv(process.env.SMTP_USER),
  smtpPass: cleanEnv(process.env.SMTP_PASS),
  smsProvider: cleanEnv(process.env.SMS_PROVIDER, 'sandbox').toLowerCase(),
  twilioAccountSid: cleanEnv(process.env.TWILIO_ACCOUNT_SID),
  twilioAuthToken: cleanEnv(process.env.TWILIO_AUTH_TOKEN),
  twilioFrom: cleanEnv(process.env.TWILIO_FROM),
  paymentProvider: cleanEnv(process.env.PAYMENT_PROVIDER, 'sandbox').toLowerCase(),
  tapSecretKey: cleanEnv(process.env.TAP_SECRET_KEY),
  stripeSecretKey: cleanEnv(process.env.STRIPE_SECRET_KEY),
  stripeWebhookSecret: cleanEnv(process.env.STRIPE_WEBHOOK_SECRET),
  isTest: process.env.NODE_ENV === 'test',
};
