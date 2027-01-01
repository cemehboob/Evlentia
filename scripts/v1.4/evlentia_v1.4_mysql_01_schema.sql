-- Evlentia v1.4: new objects for MySQL 8.0.16+ / MariaDB 10.6+
-- Back up first and run on staging. Convert into a Prisma migration for the repository.
-- Timestamps are UTC. Money is in integer minor units.
SET time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS `OrganizerPaymentMethod` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `type` VARCHAR(191) NOT NULL,
  `displayName` VARCHAR(191) NOT NULL,
  `accountName` VARCHAR(191) NOT NULL,
  `accountIdentifier` VARCHAR(191) NOT NULL,
  `bankName` VARCHAR(191),
  `currency` CHAR(3) NOT NULL,
  `instructions` TEXT,
  `isActive` BOOLEAN NOT NULL DEFAULT TRUE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `ck_OrganizerPaymentMethod_1` CHECK (`type` IN ('BANK','WALLET','BENEFITPAY','OTHER')),
  KEY `ix_OrganizerPaymentMethod_1` (`organizationId`, `isActive`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `CreditPolicy` (
  `id` VARCHAR(191) NOT NULL,
  `scopeKey` VARCHAR(191) NOT NULL,
  `unitMode` VARCHAR(191) NOT NULL DEFAULT 'TICKETS',
  `dailyFreeQuota` INT NOT NULL DEFAULT 20,
  `consumeOrder` VARCHAR(191) NOT NULL DEFAULT 'FREE_FIRST',
  `resetTimezone` VARCHAR(191) NOT NULL DEFAULT 'Asia/Bahrain',
  `welcomeBonus` INT NOT NULL DEFAULT 300,
  `welcomeDays` INT NOT NULL DEFAULT 90,
  `lowBalanceAt` INT NOT NULL DEFAULT 5,
  `updatedBy` VARCHAR(191),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_CreditPolicy_1` UNIQUE (`scopeKey`),
  CONSTRAINT `ck_CreditPolicy_1` CHECK (`consumeOrder` IN ('FREE_FIRST','PAID_FIRST')),
  CONSTRAINT `ck_CreditPolicy_2` CHECK (`unitMode` IN ('TICKETS','CREDITS')),
  CONSTRAINT `ck_CreditPolicy_3` CHECK (`dailyFreeQuota` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `CreditWallet` (
  `organizationId` VARCHAR(191) NOT NULL,
  `isPaidAccount` BOOLEAN NOT NULL DEFAULT FALSE,
  `version` INT NOT NULL DEFAULT 0,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`organizationId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `CreditPack` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `credits` INT NOT NULL,
  `priceMinor` BIGINT NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `validityDays` INT,
  `isActive` BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (`id`),
  CONSTRAINT `ck_CreditPack_1` CHECK (`credits` > 0),
  CONSTRAINT `ck_CreditPack_2` CHECK (`priceMinor` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `CreditPurchase` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `packId` VARCHAR(191) NOT NULL,
  `credits` INT NOT NULL,
  `amountMinor` BIGINT NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `paidAt` DATETIME(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_CreditPurchase_1` FOREIGN KEY (`packId`) REFERENCES `CreditPack` (`id`),
  CONSTRAINT `ck_CreditPurchase_1` CHECK (`status` IN ('PENDING','PAID','REJECTED','REFUNDED')),
  KEY `ix_CreditPurchase_1` (`organizationId`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `CreditGrant` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `bucket` VARCHAR(191) NOT NULL,
  `grantDate` DATE,
  `amount` INT NOT NULL,
  `remaining` INT NOT NULL,
  `reserved` INT NOT NULL DEFAULT 0,
  `expiresAt` DATETIME(3),
  `sourceRef` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_CreditGrant_1` UNIQUE (`organizationId`, `bucket`, `sourceRef`),
  CONSTRAINT `ck_CreditGrant_1` CHECK (`bucket` IN ('DAILY_FREE','PROMO','PURCHASED')),
  CONSTRAINT `ck_CreditGrant_2` CHECK (`remaining` >= 0),
  CONSTRAINT `ck_CreditGrant_3` CHECK (`reserved` >= 0),
  CONSTRAINT `ck_CreditGrant_4` CHECK (`reserved` <= `remaining`),
  KEY `ix_CreditGrant_1` (`organizationId`, `bucket`, `expiresAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `CreditTransaction` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `grantId` VARCHAR(191) NOT NULL,
  `type` VARCHAR(191) NOT NULL,
  `amount` INT NOT NULL,
  `orderId` VARCHAR(191),
  `idempotencyKey` VARCHAR(191) NOT NULL,
  `actorId` VARCHAR(191),
  `reason` TEXT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_CreditTransaction_1` UNIQUE (`idempotencyKey`),
  CONSTRAINT `fk_CreditTransaction_1` FOREIGN KEY (`grantId`) REFERENCES `CreditGrant` (`id`),
  CONSTRAINT `ck_CreditTransaction_1` CHECK (`type` IN ('GRANT','PURCHASE','RESERVE','RELEASE','CONSUME','EXPIRE','REFUND','ADJUST')),
  KEY `ix_CreditTransaction_1` (`organizationId`, `createdAt`),
  KEY `ix_CreditTransaction_2` (`orderId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PaymentProof` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `purpose` VARCHAR(191) NOT NULL DEFAULT 'ORDER',
  `orderId` VARCHAR(191),
  `creditPurchaseId` VARCHAR(191),
  `paymentMethodId` VARCHAR(191),
  `enteredReference` VARCHAR(191) NOT NULL,
  `normalizedReference` VARCHAR(191) NOT NULL,
  `enteredDate` DATE NOT NULL,
  `enteredAmountMinor` BIGINT NOT NULL,
  `expectedAmountMinor` BIGINT NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `fileKey` TEXT NOT NULL,
  `fileMime` VARCHAR(191) NOT NULL,
  `fileSha256` CHAR(64) NOT NULL,
  `activeReference` VARCHAR(191),
  `activeFileHash` CHAR(64),
  `activeTargetId` VARCHAR(191),
  `status` VARCHAR(191) NOT NULL DEFAULT 'SUBMITTED',
  `matchResult` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  `reviewDueAt` DATETIME(3),
  `reviewedBy` VARCHAR(191),
  `reviewedAt` DATETIME(3),
  `reviewNote` TEXT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_PaymentProof_1` UNIQUE (`paymentMethodId`, `activeReference`),
  CONSTRAINT `uq_PaymentProof_2` UNIQUE (`organizationId`, `activeFileHash`),
  CONSTRAINT `uq_PaymentProof_3` UNIQUE (`activeTargetId`),
  CONSTRAINT `fk_PaymentProof_1` FOREIGN KEY (`paymentMethodId`) REFERENCES `OrganizerPaymentMethod` (`id`),
  CONSTRAINT `fk_PaymentProof_2` FOREIGN KEY (`creditPurchaseId`) REFERENCES `CreditPurchase` (`id`),
  CONSTRAINT `ck_PaymentProof_1` CHECK (`purpose` IN ('ORDER','CREDIT_PACK')),
  CONSTRAINT `ck_PaymentProof_2` CHECK (`status` IN ('SUBMITTED','SCANNING','PENDING_REVIEW','NEEDS_INFO','APPROVED','REJECTED','EXPIRED','CANCELLED')),
  CONSTRAINT `ck_PaymentProof_3` CHECK (`matchResult` IN ('PENDING','MATCH','PARTIAL','MISMATCH','UNREADABLE')),
  CONSTRAINT `ck_PaymentProof_4` CHECK ((`purpose`='ORDER' AND `orderId` IS NOT NULL) OR (`purpose`='CREDIT_PACK' AND `creditPurchaseId` IS NOT NULL)),
  CONSTRAINT `ck_PaymentProof_5` CHECK (`status` NOT IN ('REJECTED','EXPIRED','CANCELLED') OR (`activeReference` IS NULL AND `activeFileHash` IS NULL AND `activeTargetId` IS NULL)),
  KEY `ix_PaymentProof_1` (`organizationId`, `status`, `createdAt`),
  KEY `ix_PaymentProof_2` (`orderId`),
  KEY `ix_PaymentProof_3` (`creditPurchaseId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AiModelConfig` (
  `id` VARCHAR(191) NOT NULL,
  `provider` VARCHAR(191) NOT NULL,
  `modelId` VARCHAR(191),
  `baseUrl` TEXT,
  `apiKeyEncrypted` TEXT,
  `priority` INT NOT NULL DEFAULT 100,
  `isEnabled` BOOLEAN NOT NULL DEFAULT FALSE,
  `isFreeTier` BOOLEAN NOT NULL DEFAULT TRUE,
  `isLocal` BOOLEAN NOT NULL DEFAULT FALSE,
  `dailyRequestLimit` INT,
  `timeoutMs` INT NOT NULL DEFAULT 20000,
  `allowPersonalData` BOOLEAN NOT NULL DEFAULT FALSE,
  `updatedBy` VARCHAR(191),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_AiModelConfig_1` (`isEnabled`, `priority`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AiExtractionLog` (
  `id` VARCHAR(191) NOT NULL,
  `paymentProofId` VARCHAR(191) NOT NULL,
  `modelConfigId` VARCHAR(191) NOT NULL,
  `status` VARCHAR(191) NOT NULL,
  `extracted` JSON,
  `confidence` JSON,
  `latencyMs` INT,
  `errorCode` VARCHAR(191),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_AiExtractionLog_1` FOREIGN KEY (`paymentProofId`) REFERENCES `PaymentProof` (`id`),
  CONSTRAINT `fk_AiExtractionLog_2` FOREIGN KEY (`modelConfigId`) REFERENCES `AiModelConfig` (`id`),
  KEY `ix_AiExtractionLog_1` (`paymentProofId`),
  KEY `ix_AiExtractionLog_2` (`modelConfigId`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PaymentProofCheck` (
  `id` VARCHAR(191) NOT NULL,
  `paymentProofId` VARCHAR(191) NOT NULL,
  `field` VARCHAR(191) NOT NULL,
  `expectedValue` TEXT,
  `enteredValue` TEXT,
  `extractedValue` TEXT,
  `result` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_PaymentProofCheck_1` FOREIGN KEY (`paymentProofId`) REFERENCES `PaymentProof` (`id`),
  CONSTRAINT `ck_PaymentProofCheck_1` CHECK (`result` IN ('PASS','FAIL','NOT_FOUND')),
  KEY `ix_PaymentProofCheck_1` (`paymentProofId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PaymentProofEvent` (
  `id` VARCHAR(191) NOT NULL,
  `paymentProofId` VARCHAR(191) NOT NULL,
  `fromStatus` VARCHAR(191),
  `toStatus` VARCHAR(191) NOT NULL,
  `actorId` VARCHAR(191),
  `note` TEXT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_PaymentProofEvent_1` FOREIGN KEY (`paymentProofId`) REFERENCES `PaymentProof` (`id`),
  KEY `ix_PaymentProofEvent_1` (`paymentProofId`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WhatsAppConsent` (
  `id` VARCHAR(191) NOT NULL,
  `phoneE164` VARCHAR(191) NOT NULL,
  `orderId` VARCHAR(191),
  `optedIn` BOOLEAN NOT NULL,
  `source` VARCHAR(191) NOT NULL,
  `consentAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `revokedAt` DATETIME(3),
  PRIMARY KEY (`id`),
  KEY `ix_WhatsAppConsent_1` (`phoneE164`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `OutboxJob` (
  `id` VARCHAR(191) NOT NULL,
  `type` VARCHAR(191) NOT NULL,
  `payload` JSON NOT NULL,
  `idempotencyKey` VARCHAR(191) NOT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  `attempts` INT NOT NULL DEFAULT 0,
  `availableAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `lockedAt` DATETIME(3),
  `lastError` TEXT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_OutboxJob_1` UNIQUE (`idempotencyKey`),
  CONSTRAINT `ck_OutboxJob_1` CHECK (`status` IN ('PENDING','PROCESSING','DONE','DEAD')),
  KEY `ix_OutboxJob_1` (`status`, `availableAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WhatsAppProviderConfig` (
  `id` VARCHAR(191) NOT NULL,
  `provider` VARCHAR(191) NOT NULL,
  `environment` VARCHAR(191) NOT NULL DEFAULT 'TEST',
  `baseUrl` TEXT,
  `sessionId` VARCHAR(191),
  `phoneNumberId` VARCHAR(191),
  `businessAccountId` VARCHAR(191),
  `apiKeyEncrypted` TEXT,
  `webhookSecretEncrypted` TEXT,
  `isActive` BOOLEAN NOT NULL DEFAULT FALSE,
  `activeSlot` VARCHAR(191),
  `updatedBy` VARCHAR(191),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_WhatsAppProviderConfig_1` UNIQUE (`activeSlot`),
  CONSTRAINT `ck_WhatsAppProviderConfig_1` CHECK (`provider` IN ('SANDBOX','OPENWA','CLOUD_API')),
  CONSTRAINT `ck_WhatsAppProviderConfig_2` CHECK (`environment` IN ('TEST','PRODUCTION')),
  CONSTRAINT `ck_WhatsAppProviderConfig_3` CHECK (`provider` <> 'OPENWA' OR `environment` = 'TEST')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WhatsAppMessage` (
  `id` VARCHAR(191) NOT NULL,
  `providerConfigId` VARCHAR(191) NOT NULL,
  `orderId` VARCHAR(191),
  `phoneE164` VARCHAR(191) NOT NULL,
  `templateKey` VARCHAR(191) NOT NULL,
  `idempotencyKey` VARCHAR(191) NOT NULL,
  `providerMessageId` VARCHAR(191),
  `status` VARCHAR(191) NOT NULL DEFAULT 'QUEUED',
  `errorCode` VARCHAR(191),
  `sentAt` DATETIME(3),
  `deliveredAt` DATETIME(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_WhatsAppMessage_1` UNIQUE (`idempotencyKey`),
  CONSTRAINT `fk_WhatsAppMessage_1` FOREIGN KEY (`providerConfigId`) REFERENCES `WhatsAppProviderConfig` (`id`),
  CONSTRAINT `ck_WhatsAppMessage_1` CHECK (`status` IN ('QUEUED','SENT','DELIVERED','READ','FAILED','UNKNOWN')),
  KEY `ix_WhatsAppMessage_1` (`orderId`),
  KEY `ix_WhatsAppMessage_2` (`providerMessageId`),
  KEY `ix_WhatsAppMessage_3` (`status`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WhatsAppWebhookEvent` (
  `id` VARCHAR(191) NOT NULL,
  `providerConfigId` VARCHAR(191) NOT NULL,
  `deliveryKey` VARCHAR(191) NOT NULL,
  `eventType` VARCHAR(191) NOT NULL,
  `payload` JSON NOT NULL,
  `processedAt` DATETIME(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_WhatsAppWebhookEvent_1` UNIQUE (`providerConfigId`, `deliveryKey`),
  CONSTRAINT `fk_WhatsAppWebhookEvent_1` FOREIGN KEY (`providerConfigId`) REFERENCES `WhatsAppProviderConfig` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WhatsAppTestRecipient` (
  `phoneE164` VARCHAR(191) NOT NULL,
  `label` VARCHAR(191),
  `addedBy` VARCHAR(191),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`phoneE164`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `DeviceToken` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `platform` VARCHAR(191) NOT NULL,
  `token` VARCHAR(191) NOT NULL,
  `appName` VARCHAR(191) NOT NULL,
  `lastSeenAt` DATETIME(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_DeviceToken_1` UNIQUE (`token`),
  KEY `ix_DeviceToken_1` (`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Notification` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `type` VARCHAR(191) NOT NULL,
  `title` VARCHAR(191) NOT NULL,
  `body` TEXT,
  `data` JSON,
  `readAt` DATETIME(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_Notification_1` (`userId`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `NotificationPreference` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `topic` VARCHAR(191) NOT NULL,
  `channel` VARCHAR(191) NOT NULL,
  `enabled` BOOLEAN NOT NULL DEFAULT TRUE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_NotificationPreference_1` UNIQUE (`userId`, `topic`, `channel`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `InventoryHold` (
  `id` VARCHAR(191) NOT NULL,
  `orderId` VARCHAR(191) NOT NULL,
  `categoryId` VARCHAR(191) NOT NULL,
  `quantity` INT NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `releasedAt` DATETIME(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_InventoryHold_1` UNIQUE (`orderId`, `categoryId`),
  CONSTRAINT `ck_InventoryHold_1` CHECK (`quantity` > 0),
  KEY `ix_InventoryHold_1` (`categoryId`, `expiresAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WaitlistEntry` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `categoryId` VARCHAR(191) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `quantity` INT NOT NULL DEFAULT 1,
  `status` VARCHAR(191) NOT NULL DEFAULT 'WAITING',
  `offerExpiresAt` DATETIME(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_WaitlistEntry_1` UNIQUE (`categoryId`, `email`),
  KEY `ix_WaitlistEntry_1` (`status`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `TicketTransfer` (
  `id` VARCHAR(191) NOT NULL,
  `ticketId` VARCHAR(191) NOT NULL,
  `fromUserId` VARCHAR(191),
  `toEmail` VARCHAR(191) NOT NULL,
  `tokenHash` CHAR(64) NOT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  `expiresAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_TicketTransfer_1` UNIQUE (`tokenHash`),
  KEY `ix_TicketTransfer_1` (`ticketId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Invitation` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `email` VARCHAR(191),
  `phoneE164` VARCHAR(191),
  `tokenHash` CHAR(64) NOT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_Invitation_1` UNIQUE (`tokenHash`),
  KEY `ix_Invitation_1` (`eventId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Favorite` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_Favorite_1` UNIQUE (`userId`, `eventId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `OrganizerFollow` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_OrganizerFollow_1` UNIQUE (`userId`, `organizationId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Review` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `rating` INT NOT NULL,
  `comment` TEXT,
  `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_Review_1` UNIQUE (`eventId`, `userId`),
  CONSTRAINT `ck_Review_1` CHECK (`rating` BETWEEN 1 AND 5),
  KEY `ix_Review_1` (`eventId`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Venue` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `address` TEXT,
  `latitude` VARCHAR(191),
  `longitude` VARCHAR(191),
  `capacity` INT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_Venue_1` (`organizationId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `SeatMap` (
  `id` VARCHAR(191) NOT NULL,
  `venueId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `layout` JSON NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_SeatMap_1` (`venueId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Seat` (
  `id` VARCHAR(191) NOT NULL,
  `seatMapId` VARCHAR(191) NOT NULL,
  `section` VARCHAR(191) NOT NULL,
  `rowLabel` VARCHAR(191) NOT NULL,
  `seatNumber` VARCHAR(191) NOT NULL,
  `categoryId` VARCHAR(191),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_Seat_1` UNIQUE (`seatMapId`, `section`, `rowLabel`, `seatNumber`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `FeePlan` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `country` VARCHAR(191),
  `currency` CHAR(3) NOT NULL,
  `percentBps` INT NOT NULL DEFAULT 0,
  `fixedMinor` BIGINT NOT NULL DEFAULT 0,
  `isActive` BOOLEAN NOT NULL DEFAULT TRUE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `SubscriptionPlan` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `priceMinor` BIGINT NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `dailyFreeQuota` INT,
  `features` JSON,
  `isActive` BOOLEAN NOT NULL DEFAULT TRUE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_SubscriptionPlan_1` UNIQUE (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `OrganizationSubscription` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `planId` VARCHAR(191) NOT NULL,
  `startsAt` DATETIME(3) NOT NULL,
  `endsAt` DATETIME(3),
  `status` VARCHAR(191) NOT NULL DEFAULT 'ACTIVE',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_OrganizationSubscription_1` (`organizationId`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Invoice` (
  `id` VARCHAR(191) NOT NULL,
  `invoiceNumber` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `orderId` VARCHAR(191),
  `creditPurchaseId` VARCHAR(191),
  `currency` CHAR(3) NOT NULL,
  `subtotalMinor` BIGINT NOT NULL,
  `taxMinor` BIGINT NOT NULL,
  `totalMinor` BIGINT NOT NULL,
  `issuedAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_Invoice_1` UNIQUE (`organizationId`, `invoiceNumber`),
  KEY `ix_Invoice_1` (`orderId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `SupportTicket` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191),
  `organizationId` VARCHAR(191),
  `subject` VARCHAR(191) NOT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'OPEN',
  `priority` VARCHAR(191) NOT NULL DEFAULT 'NORMAL',
  `assignedTo` VARCHAR(191),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_SupportTicket_1` (`status`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `SupportMessage` (
  `id` VARCHAR(191) NOT NULL,
  `supportTicketId` VARCHAR(191) NOT NULL,
  `authorId` VARCHAR(191),
  `body` TEXT NOT NULL,
  `isInternal` BOOLEAN NOT NULL DEFAULT FALSE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_SupportMessage_1` (`supportTicketId`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ConsentRecord` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191),
  `email` VARCHAR(191),
  `purpose` VARCHAR(191) NOT NULL,
  `granted` BOOLEAN NOT NULL,
  `policyVersion` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_ConsentRecord_1` (`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `DataRequest` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `type` VARCHAR(191) NOT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'RECEIVED',
  `dueAt` DATETIME(3),
  `completedAt` DATETIME(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_DataRequest_1` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `IdempotencyKey` (
  `id` VARCHAR(191) NOT NULL,
  `scope` VARCHAR(191) NOT NULL,
  `keyValue` VARCHAR(191) NOT NULL,
  `requestHash` CHAR(64) NOT NULL,
  `responseStatus` INT,
  `responseBody` JSON,
  `expiresAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_IdempotencyKey_1` UNIQUE (`scope`, `keyValue`),
  KEY `ix_IdempotencyKey_1` (`expiresAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ApiKey` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `keyHash` CHAR(64) NOT NULL,
  `scopes` JSON,
  `expiresAt` DATETIME(3),
  `revokedAt` DATETIME(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_ApiKey_1` UNIQUE (`keyHash`),
  KEY `ix_ApiKey_1` (`organizationId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `OutboundWebhook` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `url` TEXT NOT NULL,
  `secretEncrypted` TEXT NOT NULL,
  `events` JSON NOT NULL,
  `isActive` BOOLEAN NOT NULL DEFAULT TRUE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_OutboundWebhook_1` (`organizationId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `EventSetting` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `salesStartAt` DATETIME(3),
  `salesEndAt` DATETIME(3),
  `refundPolicy` TEXT,
  `cashDueHours` INT NOT NULL DEFAULT 48,
  `reviewHours` INT NOT NULL DEFAULT 48,
  `requireApproval` BOOLEAN NOT NULL DEFAULT FALSE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_EventSetting_1` UNIQUE (`eventId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `EventPaymentMethod` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `paymentMethodId` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_EventPaymentMethod_1` UNIQUE (`eventId`, `paymentMethodId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `CategoryRule` (
  `id` VARCHAR(191) NOT NULL,
  `categoryId` VARCHAR(191) NOT NULL,
  `minPerOrder` INT NOT NULL DEFAULT 1,
  `maxPerPerson` INT,
  `isHidden` BOOLEAN NOT NULL DEFAULT FALSE,
  `requiresProof` BOOLEAN NOT NULL DEFAULT FALSE,
  `creditWeight` INT NOT NULL DEFAULT 1,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_CategoryRule_1` UNIQUE (`categoryId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AddOn` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `priceMinor` BIGINT NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `capacity` INT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_AddOn_1` UNIQUE (`eventId`, `name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `OrderAddOn` (
  `id` VARCHAR(191) NOT NULL,
  `orderId` VARCHAR(191) NOT NULL,
  `addOnId` VARCHAR(191) NOT NULL,
  `quantity` INT NOT NULL,
  `unitPriceMinor` BIGINT NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_OrderAddOn_1` UNIQUE (`orderId`, `addOnId`),
  CONSTRAINT `ck_OrderAddOn_1` CHECK (`quantity` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Speaker` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `bio` TEXT,
  `sessionId` VARCHAR(191),
  `photoKey` TEXT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_Speaker_1` (`eventId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Sponsor` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `level` VARCHAR(191),
  `kind` VARCHAR(191) NOT NULL DEFAULT 'SPONSOR',
  `logoKey` TEXT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_Sponsor_1` (`eventId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PlanningTask` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `title` VARCHAR(191) NOT NULL,
  `assigneeId` VARCHAR(191),
  `dueAt` DATETIME(3),
  `status` VARCHAR(191) NOT NULL DEFAULT 'TODO',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_PlanningTask_1` (`eventId`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `BudgetItem` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `vendorName` VARCHAR(191),
  `description` VARCHAR(191) NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `plannedMinor` BIGINT NOT NULL DEFAULT 0,
  `actualMinor` BIGINT NOT NULL DEFAULT 0,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_BudgetItem_1` (`eventId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Survey` (
  `id` VARCHAR(191) NOT NULL,
  `eventId` VARCHAR(191) NOT NULL,
  `title` VARCHAR(191) NOT NULL,
  `questions` JSON NOT NULL,
  `isOpen` BOOLEAN NOT NULL DEFAULT FALSE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_Survey_1` (`eventId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `SurveyResponse` (
  `id` VARCHAR(191) NOT NULL,
  `surveyId` VARCHAR(191) NOT NULL,
  `attendeeId` VARCHAR(191) NOT NULL,
  `answers` JSON NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_SurveyResponse_1` UNIQUE (`surveyId`, `attendeeId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Certificate` (
  `id` VARCHAR(191) NOT NULL,
  `ticketId` VARCHAR(191) NOT NULL,
  `serial` VARCHAR(191) NOT NULL,
  `fileKey` TEXT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_Certificate_1` UNIQUE (`serial`),
  CONSTRAINT `uq_Certificate_2` UNIQUE (`ticketId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `GateAccessRule` (
  `id` VARCHAR(191) NOT NULL,
  `gateId` VARCHAR(191) NOT NULL,
  `categoryId` VARCHAR(191) NOT NULL,
  `sessionId` VARCHAR(191),
  `allowReentry` BOOLEAN NOT NULL DEFAULT FALSE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_GateAccessRule_1` (`gateId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `CheckInSync` (
  `id` VARCHAR(191) NOT NULL,
  `deviceId` VARCHAR(191) NOT NULL,
  `ticketId` VARCHAR(191) NOT NULL,
  `scannedAt` DATETIME(3) NOT NULL,
  `clientScanId` VARCHAR(191) NOT NULL,
  `result` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_CheckInSync_1` UNIQUE (`deviceId`, `clientScanId`),
  KEY `ix_CheckInSync_1` (`ticketId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `VerificationDocument` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `docType` VARCHAR(191) NOT NULL,
  `fileKey` TEXT NOT NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  `reviewNote` TEXT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_VerificationDocument_1` (`organizationId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ApprovalRequest` (
  `id` VARCHAR(191) NOT NULL,
  `type` VARCHAR(191) NOT NULL,
  `targetId` VARCHAR(191) NOT NULL,
  `payload` JSON,
  `requestedBy` VARCHAR(191) NOT NULL,
  `decidedBy` VARCHAR(191),
  `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_ApprovalRequest_1` (`status`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `MfaRecoveryCode` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `codeHash` CHAR(64) NOT NULL,
  `usedAt` DATETIME(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_MfaRecoveryCode_1` UNIQUE (`userId`, `codeHash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ExternalIdentity` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `provider` VARCHAR(191) NOT NULL,
  `subject` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_ExternalIdentity_1` UNIQUE (`provider`, `subject`),
  KEY `ix_ExternalIdentity_1` (`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ImpersonationSession` (
  `id` VARCHAR(191) NOT NULL,
  `adminId` VARCHAR(191) NOT NULL,
  `targetUserId` VARCHAR(191) NOT NULL,
  `reason` TEXT NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ix_ImpersonationSession_1` (`adminId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `BlocklistEntry` (
  `id` VARCHAR(191) NOT NULL,
  `kind` VARCHAR(191) NOT NULL,
  `valueHash` CHAR(64) NOT NULL,
  `reason` TEXT,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_BlocklistEntry_1` UNIQUE (`kind`, `valueHash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ContentPage` (
  `id` VARCHAR(191) NOT NULL,
  `slug` VARCHAR(191) NOT NULL,
  `locale` VARCHAR(191) NOT NULL,
  `title` VARCHAR(191) NOT NULL,
  `body` TEXT NOT NULL,
  `isPublished` BOOLEAN NOT NULL DEFAULT FALSE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_ContentPage_1` UNIQUE (`slug`, `locale`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AppRelease` (
  `id` VARCHAR(191) NOT NULL,
  `appName` VARCHAR(191) NOT NULL,
  `platform` VARCHAR(191) NOT NULL,
  `minVersion` VARCHAR(191) NOT NULL,
  `latestVersion` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  CONSTRAINT `uq_AppRelease_1` UNIQUE (`appName`, `platform`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Append-only history tables
DROP TRIGGER IF EXISTS `trg_PaymentProofEvent_update`;
CREATE TRIGGER `trg_PaymentProofEvent_update` BEFORE UPDATE ON `PaymentProofEvent` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'PaymentProofEvent is append-only';
DROP TRIGGER IF EXISTS `trg_PaymentProofEvent_delete`;
CREATE TRIGGER `trg_PaymentProofEvent_delete` BEFORE DELETE ON `PaymentProofEvent` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'PaymentProofEvent is append-only';
DROP TRIGGER IF EXISTS `trg_CreditTransaction_update`;
CREATE TRIGGER `trg_CreditTransaction_update` BEFORE UPDATE ON `CreditTransaction` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'CreditTransaction is append-only';
DROP TRIGGER IF EXISTS `trg_CreditTransaction_delete`;
CREATE TRIGGER `trg_CreditTransaction_delete` BEFORE DELETE ON `CreditTransaction` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'CreditTransaction is append-only';

-- Seed data: every AI option is disabled until the admin configures and enables it
INSERT IGNORE INTO `CreditPolicy` (`id`, `scopeKey`) VALUES ('policy-global','GLOBAL');
INSERT IGNORE INTO `AiModelConfig` (`id`, `provider`, `priority`, `isLocal`, `isFreeTier`) VALUES
  ('ai-tesseract','TESSERACT',10,TRUE,TRUE),
  ('ai-ollama','OLLAMA',20,TRUE,TRUE),
  ('ai-gemini','GEMINI',30,FALSE,TRUE),
  ('ai-groq','GROQ',40,FALSE,TRUE),
  ('ai-openrouter','OPENROUTER',50,FALSE,TRUE);
INSERT IGNORE INTO `WhatsAppProviderConfig` (`id`, `provider`, `environment`, `baseUrl`) VALUES ('wa-openwa-test','OPENWA','TEST','http://localhost:2785/api');
INSERT IGNORE INTO `WhatsAppProviderConfig` (`id`, `provider`, `environment`) VALUES ('wa-cloud','CLOUD_API','PRODUCTION');

-- OPTIONAL: links to existing tables. Check their real names and id types against the
-- Prisma schema first, then uncomment. They are not applied by default.
-- ALTER TABLE `OrganizerPaymentMethod` ADD CONSTRAINT `fk_OrganizerPaymentMethod_Organization` FOREIGN KEY (`organizationId`) REFERENCES `Organization` (`id`);
-- ALTER TABLE `PaymentProof` ADD CONSTRAINT `fk_PaymentProof_Organization` FOREIGN KEY (`organizationId`) REFERENCES `Organization` (`id`);
-- ALTER TABLE `PaymentProof` ADD CONSTRAINT `fk_PaymentProof_Order` FOREIGN KEY (`orderId`) REFERENCES `Order` (`id`);
-- ALTER TABLE `CreditWallet` ADD CONSTRAINT `fk_CreditWallet_Organization` FOREIGN KEY (`organizationId`) REFERENCES `Organization` (`id`);
-- ALTER TABLE `CreditGrant` ADD CONSTRAINT `fk_CreditGrant_Organization` FOREIGN KEY (`organizationId`) REFERENCES `Organization` (`id`);
-- ALTER TABLE `CreditPurchase` ADD CONSTRAINT `fk_CreditPurchase_Organization` FOREIGN KEY (`organizationId`) REFERENCES `Organization` (`id`);
