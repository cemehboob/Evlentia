-- ============================================================================
-- Evlentia v1.4 — Safe Idempotent Upgrade & Seed Script for MySQL 8+ / MariaDB 10.6+
-- Adds Section 11C (Bank/Wallet Transfer with Payment Slip Upload, Free-Tier AI
-- Slip Scanning & Validation, Organizer Approval) & Section 11D (WhatsApp
-- SANDBOX / OpenWA / Meta Cloud API) without modifying any existing data.
-- ============================================================================

CREATE TABLE IF NOT EXISTS `OrganizerPaymentMethod` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `type` VARCHAR(191) NOT NULL,
  `displayName` VARCHAR(191) NOT NULL,
  `accountName` VARCHAR(191) NOT NULL,
  `accountIdentifier` VARCHAR(191) NOT NULL,
  `bankName` VARCHAR(191) NULL,
  `currency` VARCHAR(191) NOT NULL,
  `instructions` TEXT NULL,
  `isActive` BOOLEAN NOT NULL DEFAULT true,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `OrganizerPaymentMethod_organizationId_isActive_idx`(`organizationId`, `isActive`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PaymentProof` (
  `id` VARCHAR(191) NOT NULL,
  `organizationId` VARCHAR(191) NOT NULL,
  `purpose` VARCHAR(191) NOT NULL DEFAULT 'ORDER',
  `orderId` VARCHAR(191) NULL,
  `creditPurchaseId` VARCHAR(191) NULL,
  `paymentMethodId` VARCHAR(191) NULL,
  `enteredReference` VARCHAR(191) NOT NULL,
  `normalizedReference` VARCHAR(191) NOT NULL,
  `enteredDate` DATETIME(3) NOT NULL,
  `enteredAmountMinor` INTEGER NOT NULL,
  `expectedAmountMinor` INTEGER NOT NULL,
  `currency` VARCHAR(191) NOT NULL,
  `fileKey` LONGTEXT NOT NULL,
  `fileMime` VARCHAR(191) NOT NULL,
  `fileSha256` VARCHAR(191) NOT NULL,
  `activeReference` VARCHAR(191) NULL,
  `activeFileHash` VARCHAR(191) NULL,
  `activeTargetId` VARCHAR(191) NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'SUBMITTED',
  `matchResult` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  `reviewDueAt` DATETIME(3) NULL,
  `reviewedBy` VARCHAR(191) NULL,
  `reviewedAt` DATETIME(3) NULL,
  `reviewNote` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `PaymentProof_paymentMethodId_activeReference_key`(`paymentMethodId`, `activeReference`),
  UNIQUE INDEX `PaymentProof_organizationId_activeFileHash_key`(`organizationId`, `activeFileHash`),
  UNIQUE INDEX `PaymentProof_activeTargetId_key`(`activeTargetId`),
  INDEX `PaymentProof_organizationId_status_createdAt_idx`(`organizationId`, `status`, `createdAt`),
  INDEX `PaymentProof_orderId_idx`(`orderId`),
  INDEX `PaymentProof_creditPurchaseId_idx`(`creditPurchaseId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `PaymentProof_paymentMethodId_fkey` FOREIGN KEY (`paymentMethodId`) REFERENCES `OrganizerPaymentMethod`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AiModelConfig` (
  `id` VARCHAR(191) NOT NULL,
  `provider` VARCHAR(191) NOT NULL,
  `modelId` VARCHAR(191) NULL,
  `baseUrl` TEXT NULL,
  `apiKeyEncrypted` TEXT NULL,
  `priority` INTEGER NOT NULL DEFAULT 100,
  `isEnabled` BOOLEAN NOT NULL DEFAULT false,
  `isFreeTier` BOOLEAN NOT NULL DEFAULT true,
  `isLocal` BOOLEAN NOT NULL DEFAULT false,
  `dailyRequestLimit` INTEGER NULL,
  `timeoutMs` INTEGER NOT NULL DEFAULT 20000,
  `allowPersonalData` BOOLEAN NOT NULL DEFAULT false,
  `updatedBy` VARCHAR(191) NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `AiModelConfig_isEnabled_priority_idx`(`isEnabled`, `priority`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AiExtractionLog` (
  `id` VARCHAR(191) NOT NULL,
  `paymentProofId` VARCHAR(191) NOT NULL,
  `modelConfigId` VARCHAR(191) NOT NULL,
  `status` VARCHAR(191) NOT NULL,
  `extracted` JSON NULL,
  `confidence` JSON NULL,
  `latencyMs` INTEGER NULL,
  `errorCode` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `AiExtractionLog_paymentProofId_idx`(`paymentProofId`),
  INDEX `AiExtractionLog_modelConfigId_createdAt_idx`(`modelConfigId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `AiExtractionLog_paymentProofId_fkey` FOREIGN KEY (`paymentProofId`) REFERENCES `PaymentProof`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `AiExtractionLog_modelConfigId_fkey` FOREIGN KEY (`modelConfigId`) REFERENCES `AiModelConfig`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PaymentProofCheck` (
  `id` VARCHAR(191) NOT NULL,
  `paymentProofId` VARCHAR(191) NOT NULL,
  `field` VARCHAR(191) NOT NULL,
  `expectedValue` TEXT NULL,
  `enteredValue` TEXT NULL,
  `extractedValue` TEXT NULL,
  `result` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `PaymentProofCheck_paymentProofId_idx`(`paymentProofId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `PaymentProofCheck_paymentProofId_fkey` FOREIGN KEY (`paymentProofId`) REFERENCES `PaymentProof`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PaymentProofEvent` (
  `id` VARCHAR(191) NOT NULL,
  `paymentProofId` VARCHAR(191) NOT NULL,
  `fromStatus` VARCHAR(191) NULL,
  `toStatus` VARCHAR(191) NOT NULL,
  `actorId` VARCHAR(191) NULL,
  `note` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `PaymentProofEvent_paymentProofId_createdAt_idx`(`paymentProofId`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `PaymentProofEvent_paymentProofId_fkey` FOREIGN KEY (`paymentProofId`) REFERENCES `PaymentProof`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WhatsAppConsent` (
  `id` VARCHAR(191) NOT NULL,
  `phoneE164` VARCHAR(191) NOT NULL,
  `orderId` VARCHAR(191) NULL,
  `optedIn` BOOLEAN NOT NULL,
  `source` VARCHAR(191) NOT NULL,
  `consentAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `revokedAt` DATETIME(3) NULL,
  INDEX `WhatsAppConsent_phoneE164_idx`(`phoneE164`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WhatsAppProviderConfig` (
  `id` VARCHAR(191) NOT NULL,
  `provider` VARCHAR(191) NOT NULL,
  `environment` VARCHAR(191) NOT NULL DEFAULT 'TEST',
  `baseUrl` TEXT NULL,
  `sessionId` VARCHAR(191) NULL,
  `phoneNumberId` VARCHAR(191) NULL,
  `businessAccountId` VARCHAR(191) NULL,
  `apiKeyEncrypted` TEXT NULL,
  `webhookSecretEncrypted` TEXT NULL,
  `isActive` BOOLEAN NOT NULL DEFAULT false,
  `activeSlot` VARCHAR(191) NULL,
  `updatedBy` VARCHAR(191) NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `WhatsAppProviderConfig_activeSlot_key`(`activeSlot`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WhatsAppMessage` (
  `id` VARCHAR(191) NOT NULL,
  `providerConfigId` VARCHAR(191) NOT NULL,
  `orderId` VARCHAR(191) NULL,
  `phoneE164` VARCHAR(191) NOT NULL,
  `templateKey` VARCHAR(191) NOT NULL,
  `idempotencyKey` VARCHAR(191) NOT NULL,
  `providerMessageId` VARCHAR(191) NULL,
  `status` VARCHAR(191) NOT NULL DEFAULT 'QUEUED',
  `errorCode` VARCHAR(191) NULL,
  `sentAt` DATETIME(3) NULL,
  `deliveredAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `WhatsAppMessage_idempotencyKey_key`(`idempotencyKey`),
  INDEX `WhatsAppMessage_orderId_idx`(`orderId`),
  INDEX `WhatsAppMessage_providerMessageId_idx`(`providerMessageId`),
  INDEX `WhatsAppMessage_status_createdAt_idx`(`status`, `createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `WhatsAppMessage_providerConfigId_fkey` FOREIGN KEY (`providerConfigId`) REFERENCES `WhatsAppProviderConfig`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WhatsAppWebhookEvent` (
  `id` VARCHAR(191) NOT NULL,
  `providerConfigId` VARCHAR(191) NOT NULL,
  `deliveryKey` VARCHAR(191) NOT NULL,
  `eventType` VARCHAR(191) NOT NULL,
  `payload` JSON NOT NULL,
  `processedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `WhatsAppWebhookEvent_providerConfigId_deliveryKey_key`(`providerConfigId`, `deliveryKey`),
  PRIMARY KEY (`id`),
  CONSTRAINT `WhatsAppWebhookEvent_providerConfigId_fkey` FOREIGN KEY (`providerConfigId`) REFERENCES `WhatsAppProviderConfig`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WhatsAppTestRecipient` (
  `phoneE164` VARCHAR(191) NOT NULL,
  `label` VARCHAR(191) NULL,
  `addedBy` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`phoneE164`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT IGNORE INTO `AiModelConfig` (`id`, `provider`, `modelId`, `baseUrl`, `priority`, `isEnabled`, `isFreeTier`, `isLocal`, `dailyRequestLimit`, `timeoutMs`, `allowPersonalData`, `updatedAt`)
VALUES
  ('ai-gemini-free',     'GEMINI_FREE',     'gemini-2.5-flash',                        'https://generativelanguage.googleapis.com/v1beta', 10, false, true, false, 1500, 20000, false, NOW(3)),
  ('ai-groq-free',       'GROQ_FREE',       'meta-llama/llama-4-scout-17b-16e-instruct','https://api.groq.com/openai/v1',                   20, false, true, false, 1000, 20000, false, NOW(3)),
  ('ai-openrouter-free', 'OPENROUTER_FREE', 'google/gemini-2.0-flash-exp:free',        'https://openrouter.ai/api/v1',                     30, false, true, false, 200,  25000, false, NOW(3)),
  ('ai-ollama-local',    'OLLAMA_LOCAL',    'llama3.2-vision',                         'http://localhost:11434',                           40, false, true, true,  NULL, 30000, true,  NOW(3));

INSERT IGNORE INTO `WhatsAppProviderConfig` (`id`, `provider`, `environment`, `isActive`, `activeSlot`, `updatedAt`)
VALUES ('wa-sandbox-default', 'SANDBOX', 'TEST', true, 'ACTIVE', NOW(3));
