import { z } from 'zod';

/**
 * Single source of truth for all Evlentia reporting KPIs (§7).
 * Money is always integer minor units per currency; never add across currencies.
 */

export function calcNetRevenueMinor(input: {
  grossMinor: number;
  discountMinor?: number;
  refundMinor?: number;
  feeMinor?: number;
}): number {
  return (
    input.grossMinor -
    (input.discountMinor ?? 0) -
    (input.refundMinor ?? 0) -
    (input.feeMinor ?? 0)
  );
}

export function calcAverageOrderValueMinor(grossMinor: number, paidOrderCount: number): number {
  if (paidOrderCount <= 0) return 0;
  return Math.round(grossMinor / paidOrderCount);
}

export function calcCheckInRate(checkedIn: number, issued: number): number {
  if (issued <= 0) return 0;
  return Math.round((checkedIn / issued) * 1000) / 10;
}

/**
 * Count no-shows ONLY after the session ends (§7).
 * Returns null if the session has not yet ended.
 */
export function calcNoShowRate(
  issued: number,
  checkedIn: number,
  sessionEnded: boolean,
): number | null {
  if (!sessionEnded) return null;
  if (issued <= 0) return 0;
  const noShows = Math.max(0, issued - checkedIn);
  return Math.round((noShows / issued) * 1000) / 10;
}

export function calcConversionRate(ticketsIssued: number, pageViews: number): number {
  if (pageViews <= 0) return 0;
  return Math.round((ticketsIssued / pageViews) * 1000) / 10;
}

export function calcDeliveryRate(delivered: number, sent: number): number {
  if (sent <= 0) return 0;
  return Math.round((delivered / sent) * 1000) / 10;
}

export function calcPercentDelta(current: number, previous: number): number | null {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

/**
 * Protects CSV and Excel cells against spreadsheet formula injection (§5).
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function maskEmail(email?: string | null): string {
  if (!email) return '—';
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const head = local.slice(0, 2);
  return `${head}***@${domain}`;
}

export function maskPhone(phone?: string | null): string {
  if (!phone) return '—';
  if (phone.length <= 4) return '****';
  return `${phone.slice(0, 4)}****${phone.slice(-2)}`;
}

// ───────────── Colour-blind-safe Evlentia Chart Palette (§2) ─────────────

export const CHART_PALETTE = [
  '#0A6CF0', // Evlentia Blue
  '#6D1FD1', // Evlentia Purple
  '#FF9A00', // Evlentia Orange
  '#12945A', // Evlentia Success Green
  '#0B2472', // Evlentia Navy
  '#C62828', // Evlentia Danger Red
] as const;

// ───────────── Reporting & Branding Zod Schemas ─────────────

export const REPORT_KEYS = [
  'overview',
  'sales',
  'payments',
  'attendance',
  'delivery',
  'promoters',
  'admin_platform',
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export const analyticsFilterSchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  preset: z.enum(['7d', '30d', '90d', '365d', 'all', 'custom']).default('30d'),
  eventId: z.string().optional(),
  sessionId: z.string().optional(),
  categoryId: z.string().optional(),
  gateId: z.string().optional(),
  promoterId: z.string().optional(),
  channel: z.string().optional(),
  status: z.string().optional(),
  currency: z.string().optional(),
  organizationId: z.string().optional(),
  compare: z.enum(['none', 'previous_period']).default('previous_period'),
});
export type AnalyticsFilter = z.infer<typeof analyticsFilterSchema>;

export const savedViewSchema = z.object({
  reportKey: z.enum(REPORT_KEYS),
  name: z.string().trim().min(2).max(80),
  filters: z.record(z.string(), z.unknown()),
  columns: z.array(z.string()).optional(),
});

export const reportScheduleSchema = z.object({
  reportKey: z.enum(REPORT_KEYS),
  name: z.string().trim().min(2).max(100),
  frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']),
  format: z.enum(['PDF', 'XLSX', 'CSV']),
  filters: z.record(z.string(), z.unknown()).default({}),
  recipients: z.array(z.email()).min(1).max(20),
  active: z.boolean().default(true),
});

export const createExportSchema = z.object({
  reportKey: z.enum(REPORT_KEYS),
  format: z.enum(['PDF', 'XLSX', 'CSV']),
  pageSize: z.enum(['A4', 'LETTER']).default('A4'),
  orientation: z.enum(['PORTRAIT', 'LANDSCAPE']).default('PORTRAIT'),
  filters: z.record(z.string(), z.unknown()).default({}),
  maskPii: z.boolean().default(true),
});

export const reportSettingSchema = z.object({
  headerPosition: z.enum(['LEFT', 'CENTER', 'RIGHT']).default('LEFT'),
  logoSize: z.enum(['SM', 'MD', 'LG']).default('MD'),
  footerText: z.string().trim().min(1).max(200),
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Use a 6-digit hex colour such as #0A6CF0'),
  confidentialityNote: z.string().trim().min(1).max(300),
  coBrandingEnabled: z.boolean().default(false),
});

export const trackAnalyticsSchema = z.object({
  eventType: z.enum(['PAGE_VIEW', 'TICKET_SELECT', 'CHECKOUT_START']),
  sessionId: z.string().max(100).optional(),
  buyerCountry: z.string().length(2).toUpperCase().optional(),
  channel: z.string().max(40).optional(),
});
