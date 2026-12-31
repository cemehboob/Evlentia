-- ============================================================================
-- Evlentia v1.2 — Safe Idempotent Upgrade & Seed Script for PostgreSQL (15–18)
-- Ready to paste and run directly in Neon Console SQL Editor, pgAdmin, or psql.
-- Adds Section 11A (Organizer Ticket Credits & Quotas) & Section 11B (Growth Offers)
-- without modifying or deleting any existing data.
-- ============================================================================

-- 1. Enums (idempotent)
DO $$ BEGIN CREATE TYPE "CreditUnitMode" AS ENUM ('TICKETS', 'CREDITS'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "CreditConsumptionOrder" AS ENUM ('FREE_FIRST', 'PAID_FIRST'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "CreditAccountType" AS ENUM ('FREE', 'PAID'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "CreditBucket" AS ENUM ('DAILY_FREE', 'PROMOTIONAL', 'PURCHASED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "CreditGrantSource" AS ENUM ('DAILY_FREE', 'WELCOME_BONUS', 'REFERRAL_BONUS', 'FIRST_PURCHASE_BONUS', 'CAMPAIGN', 'PACK_PURCHASE', 'ADMIN_GRANT', 'COMMUNITY_BONUS'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "CreditTxType" AS ENUM ('GRANT', 'RESERVE', 'RELEASE', 'CONSUME', 'EXPIRE', 'PURCHASE', 'REFUND', 'ADJUST'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "CreditPurchaseStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'REFUNDED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Organization v1.2 columns (referral, community programme, Powered-by toggle)
ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "referralCode" TEXT,
  ADD COLUMN IF NOT EXISTS "referredByOrgId" TEXT,
  ADD COLUMN IF NOT EXISTS "referralRewardedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "communityVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "hidePoweredBy" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS "Organization_referralCode_key" ON "Organization"("referralCode");

-- 3. CreditPolicy (Global + per-organization overrides)
CREATE TABLE IF NOT EXISTS "CreditPolicy" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT,
  "unitMode" "CreditUnitMode" NOT NULL DEFAULT 'TICKETS',
  "dailyFreeEnabled" BOOLEAN NOT NULL DEFAULT true,
  "dailyFreeQuota" INTEGER NOT NULL DEFAULT 20,
  "consumptionOrder" "CreditConsumptionOrder" NOT NULL DEFAULT 'FREE_FIRST',
  "resetTimezone" TEXT NOT NULL DEFAULT 'Asia/Bahrain',
  "lowBalanceThreshold" INTEGER NOT NULL DEFAULT 10,
  "refundReturnEnabled" BOOLEAN NOT NULL DEFAULT true,
  "welcomeBonusCredits" INTEGER NOT NULL DEFAULT 300,
  "welcomeBonusDays" INTEGER NOT NULL DEFAULT 90,
  "referralBonusCredits" INTEGER NOT NULL DEFAULT 100,
  "referralMinCheckins" INTEGER NOT NULL DEFAULT 20,
  "firstPurchaseBonusPct" INTEGER NOT NULL DEFAULT 20,
  "communityDailyBonus" INTEGER NOT NULL DEFAULT 50,
  "creditWeights" JSONB,
  "applyDailyQuotaImmediately" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreditPolicy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CreditPolicy_organizationId_key" ON "CreditPolicy"("organizationId");

-- 4. CreditWallet (1 per organization, row-locked on consumption)
CREATE TABLE IF NOT EXISTS "CreditWallet" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "accountType" "CreditAccountType" NOT NULL DEFAULT 'FREE',
  "purchasedBalance" INTEGER NOT NULL DEFAULT 0,
  "promotionalBalance" INTEGER NOT NULL DEFAULT 0,
  "dailyFreeDate" TEXT,
  "dailyFreeGranted" INTEGER NOT NULL DEFAULT 0,
  "dailyFreeRemaining" INTEGER NOT NULL DEFAULT 0,
  "welcomeBonusClaimedAt" TIMESTAMP(3),
  "firstPurchaseBonusClaimedAt" TIMESTAMP(3),
  "lowBalanceNotifiedAt" TIMESTAMP(3),
  "zeroBalanceNotifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreditWallet_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CreditWallet_organizationId_key" ON "CreditWallet"("organizationId");

-- 5. CreditGrant (one row per lot, earliest-expiry-first)
CREATE TABLE IF NOT EXISTS "CreditGrant" (
  "id" TEXT NOT NULL,
  "walletId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "bucket" "CreditBucket" NOT NULL,
  "source" "CreditGrantSource" NOT NULL,
  "initialAmount" INTEGER NOT NULL,
  "remainingAmount" INTEGER NOT NULL,
  "reservedAmount" INTEGER NOT NULL DEFAULT 0,
  "grantDayKey" TEXT,
  "expiresAt" TIMESTAMP(3),
  "expiredAt" TIMESTAMP(3),
  "purchaseId" TEXT,
  "note" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreditGrant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CreditGrant_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "CreditWallet"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "CreditGrant_organizationId_grantDayKey_key" ON "CreditGrant"("organizationId", "grantDayKey");
CREATE INDEX IF NOT EXISTS "CreditGrant_organizationId_bucket_expiresAt_idx" ON "CreditGrant"("organizationId", "bucket", "expiresAt");
CREATE INDEX IF NOT EXISTS "CreditGrant_walletId_remainingAmount_idx" ON "CreditGrant"("walletId", "remainingAmount");

-- 6. CreditTransaction (immutable ledger, separate from money LedgerEntry)
CREATE TABLE IF NOT EXISTS "CreditTransaction" (
  "id" TEXT NOT NULL,
  "walletId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "grantId" TEXT,
  "bucket" "CreditBucket" NOT NULL,
  "type" "CreditTxType" NOT NULL,
  "amount" INTEGER NOT NULL,
  "balanceAfter" INTEGER NOT NULL,
  "referenceType" TEXT,
  "referenceId" TEXT,
  "idempotencyKey" TEXT,
  "actorId" TEXT,
  "reason" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreditTransaction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CreditTransaction_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "CreditWallet"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "CreditTransaction_idempotencyKey_key" ON "CreditTransaction"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "CreditTransaction_organizationId_createdAt_idx" ON "CreditTransaction"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CreditTransaction_referenceType_referenceId_idx" ON "CreditTransaction"("referenceType", "referenceId");

-- 7. CreditPack (Admin-configured credit packs)
CREATE TABLE IF NOT EXISTS "CreditPack" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "credits" INTEGER NOT NULL,
  "priceMinor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'BHD',
  "taxRateBps" INTEGER NOT NULL DEFAULT 0,
  "validityDays" INTEGER,
  "startDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endDate" TIMESTAMP(3),
  "active" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreditPack_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CreditPack_active_sortOrder_idx" ON "CreditPack"("active", "sortOrder");
CREATE INDEX IF NOT EXISTS "CreditPack_active_startDate_endDate_idx" ON "CreditPack"("active", "startDate", "endDate");

-- 8. CreditPurchase (Pack purchases, tax invoice numbers & first-purchase bonus)
CREATE TABLE IF NOT EXISTS "CreditPurchase" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "packId" TEXT,
  "credits" INTEGER NOT NULL,
  "bonusCredits" INTEGER NOT NULL DEFAULT 0,
  "subtotalMinor" INTEGER NOT NULL,
  "taxMinor" INTEGER NOT NULL DEFAULT 0,
  "totalMinor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'BHD',
  "paymentMethod" TEXT NOT NULL DEFAULT 'SANDBOX_CARD',
  "paymentStatus" "CreditPurchaseStatus" NOT NULL DEFAULT 'PENDING',
  "invoiceNumber" TEXT,
  "providerRef" TEXT,
  "refundedAt" TIMESTAMP(3),
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreditPurchase_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CreditPurchase_invoiceNumber_key" ON "CreditPurchase"("invoiceNumber");
CREATE INDEX IF NOT EXISTS "CreditPurchase_organizationId_paymentStatus_idx" ON "CreditPurchase"("organizationId", "paymentStatus");
CREATE INDEX IF NOT EXISTS "CreditPurchase_createdAt_idx" ON "CreditPurchase"("createdAt");

-- 9. Default v1.2 Seed Data (Section 11A & 11B defaults)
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

INSERT INTO "CreditPack" (
  "id", "name", "description", "credits", "priceMinor", "currency",
  "taxRateBps", "validityDays", "startDate", "endDate", "active", "sortOrder", "createdAt", "updatedAt"
)
VALUES
  ('cpack-100-bhd',  'Starter 100 Credits', '100 non-expiring ticket credits', 100,  5000,  'BHD', 0, NULL, NOW(), NULL, true, 1, NOW(), NOW()),
  ('cpack-500-bhd',  'Growth 500 Credits',  '500 non-expiring ticket credits — best value for medium events', 500,  20000, 'BHD', 0, NULL, NOW(), NULL, true, 2, NOW(), NOW()),
  ('cpack-2000-bhd', 'Scale 2,000 Credits', '2,000 non-expiring ticket credits for conferences & festivals', 2000, 60000, 'BHD', 0, NULL, NOW(), NULL, true, 3, NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;
