-- CreateEnum
CREATE TYPE "CreditUnitMode" AS ENUM ('TICKETS', 'CREDITS');

-- CreateEnum
CREATE TYPE "CreditConsumptionOrder" AS ENUM ('FREE_FIRST', 'PAID_FIRST');

-- CreateEnum
CREATE TYPE "CreditAccountType" AS ENUM ('FREE', 'PAID');

-- CreateEnum
CREATE TYPE "CreditBucket" AS ENUM ('DAILY_FREE', 'PROMOTIONAL', 'PURCHASED');

-- CreateEnum
CREATE TYPE "CreditGrantSource" AS ENUM ('DAILY_FREE', 'WELCOME_BONUS', 'REFERRAL_BONUS', 'FIRST_PURCHASE_BONUS', 'CAMPAIGN', 'PACK_PURCHASE', 'ADMIN_GRANT', 'COMMUNITY_BONUS');

-- CreateEnum
CREATE TYPE "CreditTxType" AS ENUM ('GRANT', 'RESERVE', 'RELEASE', 'CONSUME', 'EXPIRE', 'PURCHASE', 'REFUND', 'ADJUST');

-- CreateEnum
CREATE TYPE "CreditPurchaseStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'REFUNDED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "communityVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "hidePoweredBy" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "referralCode" TEXT,
ADD COLUMN     "referralRewardedAt" TIMESTAMP(3),
ADD COLUMN     "referredByOrgId" TEXT;

-- CreateTable
CREATE TABLE "CreditPolicy" (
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

-- CreateTable
CREATE TABLE "CreditWallet" (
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

-- CreateTable
CREATE TABLE "CreditGrant" (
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

    CONSTRAINT "CreditGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditTransaction" (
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

    CONSTRAINT "CreditTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditPack" (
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

-- CreateTable
CREATE TABLE "CreditPurchase" (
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

-- CreateIndex
CREATE UNIQUE INDEX "CreditPolicy_organizationId_key" ON "CreditPolicy"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditWallet_organizationId_key" ON "CreditWallet"("organizationId");

-- CreateIndex
CREATE INDEX "CreditGrant_organizationId_bucket_expiresAt_idx" ON "CreditGrant"("organizationId", "bucket", "expiresAt");

-- CreateIndex
CREATE INDEX "CreditGrant_walletId_remainingAmount_idx" ON "CreditGrant"("walletId", "remainingAmount");

-- CreateIndex
CREATE UNIQUE INDEX "CreditGrant_organizationId_grantDayKey_key" ON "CreditGrant"("organizationId", "grantDayKey");

-- CreateIndex
CREATE UNIQUE INDEX "CreditTransaction_idempotencyKey_key" ON "CreditTransaction"("idempotencyKey");

-- CreateIndex
CREATE INDEX "CreditTransaction_organizationId_createdAt_idx" ON "CreditTransaction"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "CreditTransaction_referenceType_referenceId_idx" ON "CreditTransaction"("referenceType", "referenceId");

-- CreateIndex
CREATE INDEX "CreditPack_active_sortOrder_idx" ON "CreditPack"("active", "sortOrder");

-- CreateIndex
CREATE INDEX "CreditPack_active_startDate_endDate_idx" ON "CreditPack"("active", "startDate", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "CreditPurchase_invoiceNumber_key" ON "CreditPurchase"("invoiceNumber");

-- CreateIndex
CREATE INDEX "CreditPurchase_organizationId_paymentStatus_idx" ON "CreditPurchase"("organizationId", "paymentStatus");

-- CreateIndex
CREATE INDEX "CreditPurchase_createdAt_idx" ON "CreditPurchase"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_referralCode_key" ON "Organization"("referralCode");

-- AddForeignKey
ALTER TABLE "CreditGrant" ADD CONSTRAINT "CreditGrant_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "CreditWallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "CreditWallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

