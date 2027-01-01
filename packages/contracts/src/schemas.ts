import { z } from 'zod';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import {
  CUSTOM_FIELD_TYPES,
  DUPLICATE_RULES,
  EVENT_CATEGORIES,
  EVENT_STATUSES,
  EVENT_VISIBILITIES,
  MEMBERSHIP_ROLES,
  PLATFORM_ROLES,
} from './enums';
import { isValidCurrency, isValidTimeZone } from './format';
import { COUNTRY_CODES } from './countries';

// ───────────── primitives ─────────────

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'Enter a valid email address' }));

/** Accepts international numbers and normalises them to E.164. */
export const phoneSchema = z
  .string()
  .trim()
  .min(4, 'Enter a phone number with country code')
  .transform((v, ctx) => {
    const p = parsePhoneNumberFromString(v.startsWith('+') ? v : `+${v.replace(/^00/, '')}`);
    if (!p || !p.isValid()) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid phone number including the country code, for example +44 20 7946 0958' });
      return z.NEVER;
    }
    return p.number;
  });

export function normalizePhone(v: string): string | null {
  const r = phoneSchema.safeParse(v);
  return r.success ? r.data : null;
}

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((v) => /[A-Za-z]/.test(v) && /[0-9]/.test(v), 'Use letters and at least one number');

export const countrySchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => (COUNTRY_CODES as readonly string[]).includes(v), 'Choose a country');

export const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine(isValidCurrency, 'Choose a valid ISO 4217 currency');

export const timezoneSchema = z.string().trim().refine(isValidTimeZone, 'Choose a valid timezone');

export const otpSchema = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code');

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const isoDateTime = z.iso.datetime({ offset: true, message: 'Enter a valid date and time' });

// ───────────── auth ─────────────

export const registerSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(120),
  email: emailSchema,
  password: passwordSchema,
  mobile: phoneSchema.optional().nullable(),
  acceptTerms: z.literal(true, { message: 'You must accept the terms to continue' }),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(128),
  mfaCode: otpSchema.optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const verifyCodeSchema = z.object({ code: otpSchema });

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  email: emailSchema,
  code: otpSchema,
  password: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  mobile: phoneSchema.optional().nullable(),
});

export const mfaChallengeSchema = z.object({
  challengeToken: z.string().min(10),
  code: otpSchema,
});

export const mfaEnableSchema = z.object({ code: otpSchema });

// ───────────── organizations ─────────────

export const createOrgSchema = z.object({
  name: z.string().trim().min(2, 'Enter the organization name').max(120),
  country: countrySchema,
  currency: currencySchema,
  contactEmail: emailSchema.optional().nullable(),
});
export type CreateOrgInput = z.infer<typeof createOrgSchema>;

export const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  country: countrySchema.optional(),
  currency: currencySchema.optional(),
  contactEmail: emailSchema.optional().nullable(),
  contactPhone: phoneSchema.optional().nullable(),
  website: z.url({ message: 'Enter a full URL starting with https://' }).max(300).optional().nullable(),
  taxId: optionalText(60),
});

export const addMemberSchema = z.object({
  email: emailSchema,
  role: z.enum(MEMBERSHIP_ROLES).refine((r) => r !== 'OWNER', 'Ownership cannot be assigned here'),
});

export const updateMemberSchema = z.object({
  role: z.enum(MEMBERSHIP_ROLES).refine((r) => r !== 'OWNER', 'Ownership cannot be assigned here'),
});

export const verificationRequestSchema = z.object({
  legalName: z.string().trim().min(2).max(200),
  registrationNumber: z.string().trim().min(2).max(100),
  address: z.string().trim().min(5).max(500),
  contactName: z.string().trim().min(2).max(120),
  website: z.url().max(300).optional().nullable(),
  notes: optionalText(1000),
});

// ───────────── events ─────────────

export const registrationSettingsSchema = z.object({
  duplicateRule: z.enum(DUPLICATE_RULES).default('EMAIL'),
  ticketIssuanceMode: z.enum(['INDIVIDUAL', 'COLLECTIVE_PER_CATEGORY']).default('INDIVIDUAL'),
  requireEmail: z.boolean().default(true),
  requireMobile: z.boolean().default(false),
  requireAccount: z.boolean().default(false),
  maxSessionsPerAttendee: z.number().int().min(1).max(100).nullable().default(null),
});
export type RegistrationSettings = z.infer<typeof registrationSettingsSchema>;

export const paymentSettingsSchema = z.object({
  allowCash: z.boolean().default(true),
  allowOnline: z.boolean().default(true),
  allowBankTransfer: z.boolean().default(true),
  cashInstructions: z.string().trim().max(500).optional().nullable(),
});
export type PaymentSettings = z.infer<typeof paymentSettingsSchema>;

export const PAYMENT_METHODS = ['FREE', 'CASH', 'ONLINE_SANDBOX', 'BANK_TRANSFER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const TICKET_AUDIENCES = [
  'GENERAL',
  'VIP',
  'STUDENT',
  'EARLY_BIRD',
  'GROUP',
  'MEMBER',
] as const;
export type TicketAudience = (typeof TICKET_AUDIENCES)[number];

export const ticketCategorySchema = z.object({
  name: z.string().trim().min(1, 'Enter a ticket category name').max(100),
  priceMinor: z.number().int().min(0).max(100_000_000).default(0),
  capacity: z.number().int().min(1).max(1_000_000),
  admitCount: z.number().int().min(1).max(50).default(1),
  maxPerOrder: z.number().int().min(1).max(50).default(10),
  audience: z.string().trim().max(80).optional().nullable(),
});
export type TicketCategoryInput = z.infer<typeof ticketCategorySchema>;

export const MAX_EVENT_DURATION_YEARS = 50;
export const EVENT_DURATION_WARNING_YEARS = 1;

function addYearsSafe(date: Date, years: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCFullYear(copy.getUTCFullYear() + years);
  return copy;
}

export function isWithinMaxEventDuration(startsAt: string, endsAt: string): boolean {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
  if (start.getUTCFullYear() < 1900 || start.getUTCFullYear() > 9999) return false;
  if (end.getUTCFullYear() < 1900 || end.getUTCFullYear() > 9999) return false;
  return end <= addYearsSafe(start, MAX_EVENT_DURATION_YEARS);
}

export function maxEventEndLocal(startLocal: string): string {
  if (!startLocal) return '2199-12-31T23:59';
  const match = /^(\d{4})-(\d{2}-\d{2}T\d{2}:\d{2})/.exec(startLocal);
  if (!match) return '2199-12-31T23:59';
  const maxYear = Math.min(9999, Number(match[1]) + MAX_EVENT_DURATION_YEARS);
  return `${String(maxYear).padStart(4, '0')}-${match[2]}`;
}

export function validateEventDateRange(
  startLocal: string,
  endLocal: string,
): { error: string | null; warning: string | null } {
  if (!startLocal || !endLocal) return { error: null, warning: null };
  const startYearMatch = /^(\d+)-/.exec(startLocal);
  const endYearMatch = /^(\d+)-/.exec(endLocal);
  if (
    !startYearMatch ||
    startYearMatch[1].length !== 4 ||
    !endYearMatch ||
    endYearMatch[1].length !== 4
  ) {
    return {
      error: 'Please enter a valid 4-digit year for start and end dates.',
      warning: null,
    };
  }
  const start = new Date(startLocal);
  const end = new Date(endLocal);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { error: 'Please enter valid start and end dates.', warning: null };
  }
  if (end <= start) {
    return {
      error: 'End date and time must be after start date and time.',
      warning: null,
    };
  }
  if (end > addYearsSafe(start, MAX_EVENT_DURATION_YEARS)) {
    return {
      error: `Event end date cannot be more than ${MAX_EVENT_DURATION_YEARS} years after the start date.`,
      warning: null,
    };
  }
  if (end > addYearsSafe(start, EVENT_DURATION_WARNING_YEARS)) {
    return {
      error: null,
      warning: `This event lasts more than 1 year (ends ${endLocal.replace('T', ' ')}). Please double-check the end date before continuing.`,
    };
  }
  return { error: null, warning: null };
}

export const createEventSchema = z
  .object({
    title: z.string().trim().min(3, 'Use at least 3 characters').max(140),
    category: z.enum(EVENT_CATEGORIES),
    timezone: timezoneSchema,
    currency: currencySchema,
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    summary: optionalText(280),
  })
  .refine((e) => new Date(e.endsAt) > new Date(e.startsAt), {
    message: 'End date and time must be after start date and time',
    path: ['endsAt'],
  })
  .refine((e) => isWithinMaxEventDuration(e.startsAt, e.endsAt), {
    message: `Event end date cannot be more than ${MAX_EVENT_DURATION_YEARS} years after the start date`,
    path: ['endsAt'],
  });
export type CreateEventInput = z.infer<typeof createEventSchema>;

export const updateEventSchema = z
  .object({
    title: z.string().trim().min(3).max(140),
    category: z.enum(EVENT_CATEGORIES),
    summary: optionalText(280),
    description: optionalText(20000),
    timezone: timezoneSchema,
    currency: currencySchema,
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    capacity: z.number().int().min(1).max(1_000_000).nullable(),
    venueName: optionalText(200),
    addressLine: optionalText(300),
    city: optionalText(120),
    region: optionalText(120),
    postalCode: optionalText(30),
    country: countrySchema.nullable(),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    onlineUrl: z.url({ message: 'Enter a full URL starting with https://' }).max(500).nullable(),
    policies: optionalText(10000),
    seoTitle: optionalText(70),
    seoDescription: optionalText(160),
    visibility: z.enum(EVENT_VISIBILITIES),
    accessPassword: z.string().min(4, 'Use at least 4 characters').max(100).nullable(),
    registration: registrationSettingsSchema.partial(),
    payment: paymentSettingsSchema.partial(),
  })
  .partial()
  .refine((e) => !e.startsAt || !e.endsAt || new Date(e.endsAt) > new Date(e.startsAt), {
    message: 'End date and time must be after start date and time',
    path: ['endsAt'],
  })
  .refine((e) => !e.startsAt || !e.endsAt || isWithinMaxEventDuration(e.startsAt, e.endsAt), {
    message: `Event end date cannot be more than ${MAX_EVENT_DURATION_YEARS} years after the start date`,
    path: ['endsAt'],
  });
export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const sessionSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a session name').max(140),
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    capacity: z.number().int().min(1).max(1_000_000).nullable().optional(),
  })
  .refine((s) => new Date(s.endsAt) > new Date(s.startsAt), {
    message: 'The end must be after the start',
    path: ['endsAt'],
  })
  .refine((s) => isWithinMaxEventDuration(s.startsAt, s.endsAt), {
    message: `Session end date cannot be more than ${MAX_EVENT_DURATION_YEARS} years after the start date`,
    path: ['endsAt'],
  });
export type SessionInput = z.infer<typeof sessionSchema>;

export const customFieldSchema = z
  .object({
    label: z.string().trim().min(1, 'Enter a question').max(200),
    type: z.enum(CUSTOM_FIELD_TYPES),
    required: z.boolean().default(false),
    options: z.array(z.string().trim().min(1).max(100)).max(50).optional().nullable(),
  })
  .refine((f) => !['SELECT', 'MULTISELECT'].includes(f.type) || (f.options && f.options.length >= 2), {
    message: 'Add at least two options',
    path: ['options'],
  });
export type CustomFieldInput = z.infer<typeof customFieldSchema>;

export const reorderSchema = z.object({ ids: z.array(z.uuid()).min(1).max(200) });

export const changeStatusSchema = z
  .object({
    status: z.enum(EVENT_STATUSES),
    reason: optionalText(500),
    /** For POSTPONED: the shift applied to all sessions, or new start/end. */
    newStartsAt: isoDateTime.optional(),
    notify: z.boolean().default(true),
  });

export const assignManagerSchema = z.object({ email: emailSchema });

// ───────────── public & registration ─────────────

export const unlockEventSchema = z.object({ password: z.string().min(1).max(100) });

export const registrationSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(120),
  email: emailSchema.optional().nullable(),
  mobile: phoneSchema.optional().nullable(),
  sessionIds: z.array(z.uuid()).min(1, 'Choose at least one session').max(100),
  categoryId: z.uuid().optional().nullable(),
  quantity: z.number().int().min(1).max(20).default(1),
  items: z
    .array(
      z.object({
        categoryId: z.uuid(),
        quantity: z.number().int().min(1).max(20),
      }),
    )
    .min(1)
    .max(20)
    .optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  couponCode: z.string().trim().max(64).optional().nullable(),
  promoterCode: z.string().trim().max(64).optional().nullable(),
  holdId: z.uuid().optional().nullable(),
  locale: z.string().trim().max(10).optional().nullable(),
  confirmDuplicate: z.boolean().optional().default(false),
  answers: z.record(z.string(), z.unknown()).default({}),
  consent: z.literal(true, { message: 'Please agree to the event policies and privacy notice' }),
});
export type RegistrationInput = z.infer<typeof registrationSchema>;

export const reportEventSchema = z.object({
  reason: z.enum(['SPAM', 'SCAM', 'INAPPROPRIATE', 'COPYRIGHT', 'OTHER']),
  details: optionalText(2000),
  email: emailSchema.optional().nullable(),
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
});

// ───────────── admin ─────────────

export const orgDecisionSchema = z.object({
  decision: z.enum(['VERIFY', 'REJECT', 'SUSPEND', 'REACTIVATE']),
  note: optionalText(1000),
});

export const userAdminUpdateSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  platformRole: z.enum(PLATFORM_ROLES).optional(),
});

export const eventModerationSchema = z.object({
  action: z.enum(['SUSPEND', 'RESTORE']),
  note: optionalText(1000),
});

export const reportResolutionSchema = z.object({
  status: z.enum(['RESOLVED', 'DISMISSED']),
  resolution: optionalText(1000),
  suspendEvent: z.boolean().default(false),
});

export const guestPassSecurityModeSchema = z.enum([
  'SIGNED_LINK_OTP',
  'OTP_REQUIRED',
  'CONTACT_MATCH',
]);
export type GuestPassSecurityMode = z.infer<typeof guestPassSecurityModeSchema>;

export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Enter a valid hex color like #0A6CF0');

export const displayPreferencesSchema = z.object({
  themeMode: z.enum(['system', 'light', 'dark']).default('system'),
  menuStyle: z.enum(['sidebar', 'compact', 'topbar']).default('sidebar'),
  layoutDensity: z.enum(['compact', 'comfortable', 'spacious']).default('comfortable'),
  fontSize: z.enum(['sm', 'md', 'lg', 'xl']).default('md'),
  fontColor: hexColorSchema.nullable().optional(),
  backgroundColor: hexColorSchema.nullable().optional(),
  accentColor: hexColorSchema.nullable().optional(),
});
export type DisplayPreferences = z.infer<typeof displayPreferencesSchema>;

export const DEFAULT_DISPLAY_PREFERENCES: DisplayPreferences = {
  themeMode: 'system',
  menuStyle: 'sidebar',
  layoutDensity: 'comfortable',
  fontSize: 'md',
  fontColor: null,
  backgroundColor: null,
  accentColor: null,
};

export const uiControlsSchema = z.object({
  allowUserCustomization: z.boolean().default(true),
  showThemeMode: z.boolean().default(true),
  showMenuStyle: z.boolean().default(true),
  showLayoutDensity: z.boolean().default(true),
  showFontSize: z.boolean().default(true),
  showFontColor: z.boolean().default(true),
  showBackgroundColor: z.boolean().default(true),
  showAccentColor: z.boolean().default(true),
  defaults: displayPreferencesSchema.default(DEFAULT_DISPLAY_PREFERENCES),
});
export type UiControls = z.infer<typeof uiControlsSchema>;

export const DEFAULT_UI_CONTROLS: UiControls = {
  allowUserCustomization: true,
  showThemeMode: true,
  showMenuStyle: true,
  showLayoutDensity: true,
  showFontSize: true,
  showFontColor: true,
  showBackgroundColor: true,
  showAccentColor: true,
  defaults: DEFAULT_DISPLAY_PREFERENCES,
};

export const platformSettingsSchema = z.object({
  enabledCountries: z.array(countrySchema).max(300),
  blockedCountries: z.array(countrySchema).max(300),
  enabledCurrencies: z.array(currencySchema).min(1).max(200),
  channels: z.object({
    email: z.boolean(),
    sms: z.boolean(),
    whatsapp: z.boolean(),
  }),
  supportEmail: emailSchema,
  requireOrganizerVerificationToPublish: z.boolean(),
  guestPassSecurityMode: guestPassSecurityModeSchema.default('SIGNED_LINK_OTP'),
  maskGuestPiiOnPass: z.boolean().default(true),
  enforceTicketLicense: z.boolean().default(true),
  countFreeTicketsInLicense: z.boolean().default(true),
  restoreLicenseOnRefund: z.boolean().default(true),
  defaultTrialTickets: z.number().int().min(0).max(100_000).default(25),
  minCustomTicketPurchase: z.number().int().min(1).max(100_000).default(25),
  heroVideoEnabled: z.boolean().default(true),
  heroVideoUrl: z.string().trim().max(1000).default('/hero-bg.mp4'),
  uiControls: uiControlsSchema.default(DEFAULT_UI_CONTROLS),
});
export type PlatformSettings = z.infer<typeof platformSettingsSchema>;

export const exchangeRateSchema = z.object({
  currencyCode: currencySchema,
  rateFromUsd: z.number().positive('Rate must be greater than 0').max(1_000_000),
});
export type ExchangeRateInput = z.infer<typeof exchangeRateSchema>;

export const ticketRateTierSchema = z
  .object({
    minTickets: z.number().int().min(1).max(10_000_000),
    maxTickets: z.number().int().min(1).max(10_000_000).nullable().optional(),
    pricePerTicketUsdMinor: z.number().int().min(0).max(100_000),
    startDate: isoDateTime.optional(),
    endDate: isoDateTime.nullable().optional(),
    active: z.boolean().default(true),
  })
  .refine((t) => !t.maxTickets || t.maxTickets >= t.minTickets, {
    message: 'Max tickets must be greater than or equal to min tickets',
    path: ['maxTickets'],
  })
  .refine((t) => !t.endDate || !t.startDate || new Date(t.endDate) > new Date(t.startDate), {
    message: 'End date must be after start date',
    path: ['endDate'],
  });
export type TicketRateTierInput = z.infer<typeof ticketRateTierSchema>;

export const ticketLicensePackageSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    description: optionalText(300),
    ticketCount: z.number().int().min(1).max(10_000_000),
    priceUsdMinor: z.number().int().min(0).max(100_000_000),
    startDate: isoDateTime.optional(),
    endDate: isoDateTime.nullable().optional(),
    active: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(1000).default(0),
  })
  .refine((p) => !p.endDate || !p.startDate || new Date(p.endDate) > new Date(p.startDate), {
    message: 'End date must be after start date',
    path: ['endDate'],
  });
export type TicketLicensePackageInput = z.infer<typeof ticketLicensePackageSchema>;

export const purchaseLicenseSchema = z
  .object({
    packageId: z.uuid().optional(),
    ticketCount: z.number().int().min(1).max(10_000_000).optional(),
    currency: currencySchema.default('USD'),
    paymentMethod: z.enum(['ONLINE', 'CASH', 'BANK_TRANSFER']).default('ONLINE'),
    note: optionalText(300),
  })
  .refine((p) => Boolean(p.packageId) || Boolean(p.ticketCount), {
    message: 'Choose a ticket package or enter a custom number of tickets',
  });
export type PurchaseLicenseInput = z.infer<typeof purchaseLicenseSchema>;

export const adminGrantLicenseSchema = z.object({
  ticketsDelta: z.number().int().min(-1_000_000).max(10_000_000),
  note: optionalText(300),
  paymentMethod: z.enum(['ADMIN_GRANT', 'CASH', 'BANK_TRANSFER', 'ONLINE']).default('ADMIN_GRANT'),
  markPaid: z.boolean().default(true),
});
export type AdminGrantLicenseInput = z.infer<typeof adminGrantLicenseSchema>;

export const couponCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,32}$/, 'Use 3–32 letters, numbers, dashes or underscores'),
  type: z.enum(['PERCENT', 'FIXED']),
  value: z.number().int().min(1).max(100_000_000),
  maxUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
  startsAt: isoDateTime.nullable().optional(),
  endsAt: isoDateTime.nullable().optional(),
});
export type CouponCreateInput = z.infer<typeof couponCreateSchema>;

export const inventoryHoldSchema = z.object({
  categoryId: z.uuid(),
  quantity: z.number().int().min(1).max(20).default(1),
  sessionToken: z.string().trim().min(8).max(120),
});
export type InventoryHoldInput = z.infer<typeof inventoryHoldSchema>;

export const refundRequestSchema = z.object({
  reason: z.string().trim().min(3, 'Enter a short reason').max(500),
});
export type RefundRequestInput = z.infer<typeof refundRequestSchema>;

// ───────────── Phase 2: Gate Check-In, Scan Devices & Push Tokens ─────────────

export const gateCreateSchema = z.object({
  name: z.string().trim().min(1, 'Enter a gate name').max(100),
  code: z.string().trim().min(1).max(32).optional(),
});
export type GateCreateInput = z.infer<typeof gateCreateSchema>;

export const scanDeviceRegisterSchema = z.object({
  name: z.string().trim().min(1, 'Enter a device name').max(120),
});
export type ScanDeviceRegisterInput = z.infer<typeof scanDeviceRegisterSchema>;

export const checkInScanSchema = z.object({
  qrToken: z.string().trim().max(500).optional(),
  serial: z.string().trim().max(64).optional(),
  reference: z.string().trim().max(64).optional(),
  sessionId: z.uuid().optional(),
  gateId: z.uuid().optional().nullable(),
  deviceId: z.uuid().optional(),
  direction: z.enum(['IN', 'OUT']).default('IN'),
  clientScanId: z.string().trim().max(120).optional(),
  override: z.boolean().default(false),
  overrideReason: optionalText(300),
});
export type CheckInScanInput = z.infer<typeof checkInScanSchema>;

export const checkInSyncSchema = z.object({
  deviceId: z.uuid(),
  scans: z
    .array(
      z.object({
        clientScanId: z.string().trim().min(4).max(120),
        ticketId: z.uuid(),
        sessionId: z.uuid().optional(),
        gateId: z.uuid().optional().nullable(),
        direction: z.enum(['IN', 'OUT']).default('IN'),
        scannedAt: isoDateTime,
      }),
    )
    .min(1)
    .max(500),
});
export type CheckInSyncInput = z.infer<typeof checkInSyncSchema>;

export const pushTokenSchema = z.object({
  platform: z.enum(['IOS', 'ANDROID', 'WEB']),
  app: z.enum(['ATTENDEE', 'ORGANIZER', 'ADMIN']),
  token: z.string().trim().min(10).max(500),
});
export type PushTokenInput = z.infer<typeof pushTokenSchema>;

export const featureFlagSchema = z.object({
  key: z.string().trim().regex(/^[a-z0-9_.-]{2,60}$/, 'Use lowercase letters, numbers, dots, dashes or underscores'),
  description: optionalText(300),
  enabled: z.boolean(),
});

export const announcementSchema = z.object({
  title: z.string().trim().min(2).max(140),
  body: z.string().trim().min(2).max(2000),
  audience: z.enum(['all', 'organizers', 'attendees']).default('all'),
  active: z.boolean().default(true),
  startsAt: isoDateTime.optional().nullable(),
  endsAt: isoDateTime.optional().nullable(),
});

// ───────────── Phase 4: Growth (Waitlist, Transfers, Reviews, Campaigns, Promoters, Draws, Seating, API) ─────────────

export const waitlistJoinSchema = z.object({
  categoryId: z.uuid().optional().nullable(),
  name: z.string().trim().min(1, 'Enter your name').max(120),
  email: emailSchema,
  mobile: phoneSchema.optional().nullable(),
  quantity: z.number().int().min(1).max(20).default(1),
});
export type WaitlistJoinInput = z.infer<typeof waitlistJoinSchema>;

export const ticketTransferCreateSchema = z.object({
  toName: z.string().trim().min(1, 'Enter recipient name').max(120),
  toEmail: emailSchema,
  toMobile: phoneSchema.optional().nullable(),
  ticketId: z.uuid().optional(),
});
export type TicketTransferCreateInput = z.infer<typeof ticketTransferCreateSchema>;

export const ticketTransferRespondSchema = z.object({
  action: z.enum(['ACCEPT', 'DECLINE']),
});

export const reviewCreateSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: optionalText(1500),
});
export type ReviewCreateInput = z.infer<typeof reviewCreateSchema>;

export const campaignCreateSchema = z.object({
  channel: z.enum(['email', 'sms', 'whatsapp']).default('email'),
  name: z.string().trim().min(2).max(120),
  subject: z.string().trim().min(2).max(200).optional(),
  body: z.string().trim().min(5).max(8000),
  segment: z
    .object({
      status: z.enum(['ALL', 'REGISTERED', 'CHECKED_IN']).default('REGISTERED'),
      categoryId: z.uuid().optional().nullable(),
    })
    .default({ status: 'REGISTERED' }),
});
export type CampaignCreateInput = z.infer<typeof campaignCreateSchema>;

export const promoterLinkCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,32}$/, 'Use 3–32 letters, numbers, dashes or underscores'),
  commissionBps: z.number().int().min(0).max(5000).default(500), // 500 = 5%
  target: z.number().int().min(1).max(1_000_000).optional().nullable(),
  allocation: z.number().int().min(1).max(1_000_000).optional().nullable(),
});
export type PromoterLinkCreateInput = z.infer<typeof promoterLinkCreateSchema>;

export const drawCreateSchema = z.object({
  winnerCount: z.number().int().min(1).max(50).default(1),
  checkedInOnly: z.boolean().default(false),
});
export type DrawCreateInput = z.infer<typeof drawCreateSchema>;

export const seatMapUpsertSchema = z.object({
  name: z.string().trim().min(2).max(120).default('Main Hall'),
  sections: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(40),
        rows: z.number().int().min(1).max(50),
        seatsPerRow: z.number().int().min(1).max(50),
        categoryId: z.uuid().optional().nullable(),
      }),
    )
    .min(1)
    .max(20),
});
export type SeatMapUpsertInput = z.infer<typeof seatMapUpsertSchema>;

export const apiKeyCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
});
export type ApiKeyCreateInput = z.infer<typeof apiKeyCreateSchema>;

export const outboundWebhookCreateSchema = z.object({
  url: z.url({ message: 'Enter a valid https:// webhook URL' }).max(500),
  events: z
    .array(z.enum(['order.paid', 'ticket.issued', 'checkin.created', 'refund.approved', 'transfer.accepted']))
    .min(1)
    .max(10),
});
export type OutboundWebhookCreateInput = z.infer<typeof outboundWebhookCreateSchema>;

// ───────────── v1.2 Section 11A & 11B: Organizer Ticket Credits & Quotas ─────────────

export const creditPolicyUpdateSchema = z.object({
  organizationId: z.uuid().nullable().optional(),
  unitMode: z.enum(['TICKETS', 'CREDITS']).optional(),
  dailyFreeEnabled: z.boolean().optional(),
  dailyFreeQuota: z.number().int().min(0).max(100_000).optional(),
  consumptionOrder: z.enum(['FREE_FIRST', 'PAID_FIRST']).optional(),
  resetTimezone: timezoneSchema.optional(),
  lowBalanceThreshold: z.number().int().min(0).max(100_000).optional(),
  refundReturnEnabled: z.boolean().optional(),
  welcomeBonusCredits: z.number().int().min(0).max(100_000).optional(),
  welcomeBonusDays: z.number().int().min(1).max(3650).optional(),
  referralBonusCredits: z.number().int().min(0).max(100_000).optional(),
  referralMinCheckins: z.number().int().min(1).max(10_000).optional(),
  firstPurchaseBonusPct: z.number().int().min(0).max(200).optional(),
  communityDailyBonus: z.number().int().min(0).max(100_000).optional(),
  creditWeights: z
    .object({
      free: z.number().int().min(0).max(100),
      paid: z.number().int().min(1).max(100),
      vip: z.number().int().min(1).max(100),
    })
    .optional(),
  applyDailyQuotaImmediately: z.boolean().optional(),
});
export type CreditPolicyUpdateInput = z.infer<typeof creditPolicyUpdateSchema>;

export const creditPackSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: optionalText(300),
  credits: z.number().int().min(1).max(10_000_000),
  priceMinor: z.number().int().min(0).max(1_000_000_000),
  currency: currencySchema.default('BHD'),
  taxRateBps: z.number().int().min(0).max(5000).default(0),
  validityDays: z.number().int().min(1).max(3650).nullable().optional(),
  startDate: isoDateTime.optional(),
  endDate: isoDateTime.nullable().optional(),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export type CreditPackInput = z.infer<typeof creditPackSchema>;

export const creditPurchaseSchema = z.object({
  packId: z.string().trim().min(1),
  paymentMethod: z.enum(['SANDBOX_CARD', 'TAP', 'STRIPE', 'BANK_TRANSFER']).default('SANDBOX_CARD'),
});
export type CreditPurchaseInput = z.infer<typeof creditPurchaseSchema>;

export const creditAdjustSchema = z.object({
  bucket: z.enum(['PROMOTIONAL', 'PURCHASED']).default('PROMOTIONAL'),
  amount: z.number().int().refine((v) => v !== 0, 'Amount must be non-zero'),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
  reason: z.string().trim().min(3, 'A reason is required for manual credit adjustments').max(500),
});
export type CreditAdjustInput = z.infer<typeof creditAdjustSchema>;

export const creditReferralSchema = z.object({
  referralCode: z.string().trim().min(4).max(32),
});
export type CreditReferralInput = z.infer<typeof creditReferralSchema>;
