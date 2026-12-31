-- ============================================================================
-- Evlentia — Standalone Idempotent Seed Data for PostgreSQL (15–18)
-- Safe to run repeatedly in pgAdmin, Neon, Supabase, RDS, or psql.
-- Note: For creating the Super Admin user with Argon2id password hash,
--       run `./scripts/seed-postgres.sh` (or `pnpm db:seed`).
-- ============================================================================

-- 1. Platform Settings (with Guest Pass Security, License Policy & Admin UI Controls)
INSERT INTO "PlatformSetting" ("key", "value", "updatedAt")
VALUES (
  'platform',
  '{
    "enabledCountries": [],
    "blockedCountries": [],
    "enabledCurrencies": ["USD","EUR","GBP","AED","SAR","BHD","KWD","QAR","OMR","PKR","INR","SGD","AUD","CAD","JPY","ZAR"],
    "channels": { "email": true, "sms": true, "whatsapp": false },
    "supportEmail": "support@evlentia.com",
    "requireOrganizerVerificationToPublish": false,
    "guestPassSecurityMode": "SIGNED_LINK_OTP",
    "maskGuestPiiOnPass": true,
    "enforceTicketLicense": true,
    "countFreeTicketsInLicense": true,
    "restoreLicenseOnRefund": true,
    "defaultTrialTickets": 25,
    "minCustomTicketPurchase": 25,
    "uiControls": {
      "allowUserCustomization": true,
      "showThemeMode": true,
      "showMenuStyle": true,
      "showLayoutDensity": true,
      "showFontSize": true,
      "showFontColor": true,
      "showBackgroundColor": true,
      "showAccentColor": true
    }
  }'::jsonb,
  NOW()
)
ON CONFLICT ("key") DO NOTHING;

-- 2. Feature Flags
INSERT INTO "FeatureFlag" ("key", "description", "enabled", "updatedAt") VALUES
  ('organizer.signup', 'Allow new organizations to be created', true, NOW()),
  ('public.explore', 'Show the public explore page', true, NOW()),
  ('registration.enabled', 'Allow attendees to register for events', true, NOW())
ON CONFLICT ("key") DO NOTHING;

-- 3. Default USD -> Local Currency Exchange Rates
INSERT INTO "ExchangeRate" ("id", "currencyCode", "rateFromUsd", "source", "createdAt", "updatedAt") VALUES
  ('fx-usd', 'USD', 1.0,    'MANUAL', NOW(), NOW()),
  ('fx-bhd', 'BHD', 0.376,  'MANUAL', NOW(), NOW()),
  ('fx-aed', 'AED', 3.6725, 'MANUAL', NOW(), NOW()),
  ('fx-sar', 'SAR', 3.75,   'MANUAL', NOW(), NOW()),
  ('fx-kwd', 'KWD', 0.307,  'MANUAL', NOW(), NOW()),
  ('fx-qar', 'QAR', 3.64,   'MANUAL', NOW(), NOW()),
  ('fx-omr', 'OMR', 0.3845, 'MANUAL', NOW(), NOW()),
  ('fx-eur', 'EUR', 0.92,   'MANUAL', NOW(), NOW()),
  ('fx-gbp', 'GBP', 0.79,   'MANUAL', NOW(), NOW()),
  ('fx-pkr', 'PKR', 278.5,  'MANUAL', NOW(), NOW()),
  ('fx-inr', 'INR', 83.5,   'MANUAL', NOW(), NOW()),
  ('fx-cad', 'CAD', 1.36,   'MANUAL', NOW(), NOW()),
  ('fx-aud', 'AUD', 1.52,   'MANUAL', NOW(), NOW()),
  ('fx-sgd', 'SGD', 1.34,   'MANUAL', NOW(), NOW()),
  ('fx-jpy', 'JPY', 155.0,  'MANUAL', NOW(), NOW()),
  ('fx-zar', 'ZAR', 18.2,   'MANUAL', NOW(), NOW())
ON CONFLICT ("currencyCode") DO NOTHING;

-- 4. Effective-Dated Number-Based Ticket Rate Tiers (USD cents per ticket, NULL endDate = active)
INSERT INTO "TicketRateTier" ("id", "minTickets", "maxTickets", "pricePerTicketUsdMinor", "startDate", "endDate", "active", "createdAt", "updatedAt") VALUES
  ('tier-1-499',      1,     499,  30, NOW(), NULL, true, NOW(), NOW()),
  ('tier-500-1999',   500,   1999, 20, NOW(), NULL, true, NOW(), NOW()),
  ('tier-2000-9999',  2000,  9999, 15, NOW(), NULL, true, NOW(), NOW()),
  ('tier-10000-plus', 10000, NULL, 10, NOW(), NULL, true, NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;

-- 5. Effective-Dated Preset Ticket License Packages (USD cents, NULL endDate = active)
INSERT INTO "TicketLicensePackage" ("id", "name", "description", "ticketCount", "priceUsdMinor", "startDate", "endDate", "active", "sortOrder", "createdAt", "updatedAt") VALUES
  ('pkg-starter-100',      'Starter 100',      'Up to 100 tickets for small gatherings',           100,   2900,  NOW(), NULL, true, 1, NOW(), NOW()),
  ('pkg-growth-500',       'Growth 500',       '500 ticket credits — most popular for conferences',500,   9900,  NOW(), NULL, true, 2, NOW(), NOW()),
  ('pkg-pro-2000',         'Pro 2,000',        '2,000 ticket credits for large-scale events',      2000,  29900, NOW(), NULL, true, 3, NOW(), NOW()),
  ('pkg-enterprise-10000', 'Enterprise 10,000','10,000 ticket credits for festivals & venues',     10000, 99900, NOW(), NULL, true, 4, NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;


-- 6. v1.2 Global Ticket Credits Policy (Section 11A & 11B)
INSERT INTO "CreditPolicy" (
  "id", "organizationId", "unitMode", "dailyFreeEnabled", "dailyFreeQuota",
  "consumptionOrder", "resetTimezone", "lowBalanceThreshold", "refundReturnEnabled",
  "welcomeBonusCredits", "welcomeBonusDays", "referralBonusCredits", "referralMinCheckins",
  "firstPurchaseBonusPct", "communityDailyBonus", "creditWeights",
  "applyDailyQuotaImmediately", "createdAt", "updatedAt"
)
VALUES (
  'global', NULL, 'TICKETS', true, 20,
  'FREE_FIRST', 'Asia/Bahrain', 10, true,
  300, 90, 100, 20,
  20, 50, '{"free": 1, "paid": 1, "vip": 2}'::jsonb,
  false, NOW(), NOW()
)
ON CONFLICT ("id") DO NOTHING;

-- 7. v1.2 Default Credit Packs (Section 11B)
INSERT INTO "CreditPack" (
  "id", "name", "description", "credits", "priceMinor", "currency",
  "taxRateBps", "validityDays", "startDate", "endDate", "active", "sortOrder", "createdAt", "updatedAt"
)
VALUES
  ('cpack-100-bhd',  'Starter 100 Credits', '100 non-expiring ticket credits', 100,  5000,  'BHD', 0, NULL, NOW(), NULL, true, 1, NOW(), NOW()),
  ('cpack-500-bhd',  'Growth 500 Credits',  '500 non-expiring ticket credits — best value for medium events', 500,  20000, 'BHD', 0, NULL, NOW(), NULL, true, 2, NOW(), NOW()),
  ('cpack-2000-bhd', 'Scale 2,000 Credits', '2,000 non-expiring ticket credits for conferences & festivals', 2000, 60000, 'BHD', 0, NULL, NOW(), NULL, true, 3, NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;
