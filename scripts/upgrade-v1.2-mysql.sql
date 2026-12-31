-- ============================================================================
-- Evlentia v1.2 — Standalone Upgrade & Seed Script for MySQL 8+ / MariaDB 10.6+
-- Adds Section 11A (Organizer Ticket Credits & Quotas) & Section 11B (Growth Offers)
-- without modifying or deleting any existing data.
-- ============================================================================

-- 1. Organization v1.2 columns (referral, community programme, Powered-by toggle)
ALTER TABLE `Organization`
  ADD COLUMN `referralCode` VARCHAR(191) NULL,
  ADD COLUMN `referredByOrgId` VARCHAR(191) NULL,
  ADD COLUMN `referralRewardedAt` DATETIME(3) NULL,
  ADD COLUMN `communityVerified` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `hidePoweredBy` BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX `Organization_referralCode_key` ON `Organization`(`referralCode`);

-- 2. CreditPolicy (Global + per-organization overrides)
CREATE TABLE IF NOT EXISTS `CreditPolicy` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NULL,
  `unitMode` ENUM('TICKETS', 'CREDITS') NOT NULL DEFAULT 'TICKETS',
  `dailyFreeEnabled` BOOLEAN NOT NULL DEFAULT true,
  `dailyFreeQuota` INTEGER NOT NULL DEFAULT 20,
  `consumptionOrder` ENUM('FREE_FIRST', 'PAID_FIRST') NOT NULL DEFAULT 'FREE_FIRST',
  `resetTimezone` VARCHAR(191) NOT NULL DEFAULT 'Asia/Bahrain',
  `lowBalanceThreshold` INTEGER NOT NULL DEFAULT 10,
  `refundReturnEnabled` BOOLEAN NOT NULL DEFAULT true,
  `welcomeBonusCredits` INTEGER NOT NULL DEFAULT 300,
  `welcomeBonusDays` INTEGER NOT NULL DEFAULT 90,
  `referralBonusCredits` INTEGER NOT NULL DEFAULT 100,
  `referralMinCheckins` INTEGER NOT NULL DEFAULT 20,
  `firstPurchaseBonusPct` INTEGER NOT NULL DEFAULT 20,
  `communityDailyBonus` INTEGER NOT NULL DEFAULT 50,
  `creditWeights` JSON NULL,
  `applyDailyQuotaImmediately` BOOLEAN NOT NULL DEFAULT false,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `CreditPolicy_organizationId_key`(`organizationId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 3. CreditWallet (1 per organization, row-locked on consumption)
CREATE TABLE IF NOT EXISTS `CreditWallet` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `accountType` ENUM('FREE', 'PAID') NOT NULL DEFAULT 'FREE',
  `purchasedBalance` INTEGER NOT NULL DEFAULT 0,
  `promotionalBalance` INTEGER NOT NULL DEFAULT 0,
  `dailyFreeDate` VARCHAR(191) NULL,
  `dailyFreeGranted` INTEGER NOT NULL DEFAULT 0,
  `dailyFreeRemaining` INTEGER NOT NULL DEFAULT 0,
  `welcomeBonusClaimedAt` DATETIME(3) NULL,
  `firstPurchaseBonusClaimedAt` DATETIME(3) NULL,
  `lowBalanceNotifiedAt` DATETIME(3) NULL,
  `zeroBalanceNotifiedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `CreditWallet_organizationId_key`(`organizationId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4. CreditGrant (one row per lot, earliest-expiry-first)
CREATE TABLE IF NOT EXISTS `CreditGrant` (
  `id` VARCHAR(191) NOT NULL,
  `walletId` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `bucket` ENUM('DAILY_FREE', 'PROMOTIONAL', 'PURCHASED') NOT NULL,
  `source` ENUM('DAILY_FREE', 'WELCOME_BONUS', 'REFERRAL_BONUS', 'FIRST_PURCHASE_BONUS', 'CAMPAIGN', 'PACK_PURCHASE', 'ADMIN_GRANT', 'COMMUNITY_BONUS') NOT NULL,
  `initialAmount` INTEGER NOT NULL,
  `remainingAmount` INTEGER NOT NULL,
  `reservedAmount` INTEGER NOT NULL DEFAULT 0,
  `grantDayKey` VARCHAR(191) NULL,
  `expiresAt` DATETIME(3) NULL,
  `expiredAt` DATETIME(3) NULL,
  `purchaseId` VARCHAR(191) NULL,
  `note` VARCHAR(191) NULL,
  `createdById` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `CreditGrant_organizationId_bucket_expiresAt_idx`(`organizationId`, `bucket`, `expiresAt`),
  INDEX `CreditGrant_walletId_remainingAmount_idx`(`walletId`, `remainingAmount`),
  UNIQUE INDEX `CreditGrant_organizationId_grantDayKey_key`(`organizationId`, `grantDayKey`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CreditGrant_walletId_fkey` FOREIGN KEY (`walletId`) REFERENCES `CreditWallet`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 5. CreditTransaction (immutable ledger, separate from money LedgerEntry)
CREATE TABLE IF NOT EXISTS `CreditTransaction` (
  `id` VARCHAR(191) NOT NULL,
  `walletId` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `grantId` VARCHAR(191) NULL,
  `bucket` ENUM('DAILY_FREE', 'PROMOTIONAL', 'PURCHASED') NOT NULL,
  `type` ENUM('GRANT', 'RESERVE', 'RELEASE', 'CONSUME', 'EXPIRE', 'PURCHASE', 'REFUND', 'ADJUST') NOT NULL,
  `amount` INTEGER NOT NULL,
  `balanceAfter` INTEGER NOT NULL,
  `referenceType` VARCHAR(191) NULL,
  `referenceId` VARCHAR(191) NULL,
  `idempotencyKey` VARCHAR(191) NULL,
  `actorId` VARCHAR(191) NULL,
  `reason` VARCHAR(191) NULL,
  `metadata` JSON NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `CreditTransaction_idempotencyKey_key`(`idempotencyKey`),
  INDEX `CreditTransaction_organizationId_createdAt_idx`(`organizationId`, `createdAt`),
  INDEX `CreditTransaction_referenceType_referenceId_idx`(`referenceType`, `referenceId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `CreditTransaction_walletId_fkey` FOREIGN KEY (`walletId`) REFERENCES `CreditWallet`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 6. CreditPack (Admin-configured credit packs)
CREATE TABLE IF NOT EXISTS `CreditPack` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `description` VARCHAR(191) NULL,
  `credits` INTEGER NOT NULL,
  `priceMinor` INTEGER NOT NULL,
  `currency` VARCHAR(191) NOT NULL DEFAULT 'BHD',
  `taxRateBps` INTEGER NOT NULL DEFAULT 0,
  `validityDays` INTEGER NULL,
  `startDate` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `endDate` DATETIME(3) NULL,
  `active` BOOLEAN NOT NULL DEFAULT true,
  `sortOrder` INTEGER NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `CreditPack_active_sortOrder_idx`(`active`, `sortOrder`),
  INDEX `CreditPack_active_startDate_endDate_idx`(`active`, `startDate`, `endDate`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 7. CreditPurchase (Pack purchases, tax invoice numbers & first-purchase bonus)
CREATE TABLE IF NOT EXISTS `CreditPurchase` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `packId` VARCHAR(191) NULL,
  `credits` INTEGER NOT NULL,
  `bonusCredits` INTEGER NOT NULL DEFAULT 0,
  `subtotalMinor` INTEGER NOT NULL,
  `taxMinor` INTEGER NOT NULL DEFAULT 0,
  `totalMinor` INTEGER NOT NULL,
  `currency` VARCHAR(191) NOT NULL DEFAULT 'BHD',
  `paymentMethod` VARCHAR(191) NOT NULL DEFAULT 'SANDBOX_CARD',
  `paymentStatus` ENUM('PENDING', 'COMPLETED', 'FAILED', 'REFUNDED') NOT NULL DEFAULT 'PENDING',
  `invoiceNumber` VARCHAR(191) NULL,
  `providerRef` VARCHAR(191) NULL,
  `refundedAt` DATETIME(3) NULL,
  `createdById` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `CreditPurchase_invoiceNumber_key`(`invoiceNumber`),
  INDEX `CreditPurchase_organizationId_paymentStatus_idx`(`organizationId`, `paymentStatus`),
  INDEX `CreditPurchase_createdAt_idx`(`createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 8. Default v1.2 Seed Data (Section 11A & 11B defaults)
INSERT IGNORE INTO `CreditPolicy` (
  `id`, `organizationId`, `unitMode`, `dailyFreeEnabled`, `dailyFreeQuota`,
  `consumptionOrder`, `resetTimezone`, `lowBalanceThreshold`, `refundReturnEnabled`,
  `welcomeBonusCredits`, `welcomeBonusDays`, `referralBonusCredits`, `referralMinCheckins`,
  `firstPurchaseBonusPct`, `communityDailyBonus`, `creditWeights`,
  `applyDailyQuotaImmediately`, `createdAt`, `updatedAt`
)
VALUES (
  'global', NULL, 'TICKETS', true, 20,
  'FREE_FIRST', 'Asia/Bahrain', 10, true,
  300, 90, 100, 20,
  20, 50, JSON_OBJECT('free', 1, 'paid', 1, 'vip', 2),
  false, NOW(3), NOW(3)
);

INSERT IGNORE INTO `CreditPack` (
  `id`, `name`, `description`, `credits`, `priceMinor`, `currency`,
  `taxRateBps`, `validityDays`, `startDate`, `endDate`, `active`, `sortOrder`, `createdAt`, `updatedAt`
)
VALUES
  ('cpack-100-bhd',  'Starter 100 Credits', '100 non-expiring ticket credits', 100,  5000,  'BHD', 0, NULL, NOW(3), NULL, true, 1, NOW(3), NOW(3)),
  ('cpack-500-bhd',  'Growth 500 Credits',  '500 non-expiring ticket credits — best value for medium events', 500,  20000, 'BHD', 0, NULL, NOW(3), NULL, true, 2, NOW(3), NOW(3)),
  ('cpack-2000-bhd', 'Scale 2,000 Credits', '2,000 non-expiring ticket credits for conferences & festivals', 2000, 60000, 'BHD', 0, NULL, NOW(3), NULL, true, 3, NOW(3), NOW(3));
