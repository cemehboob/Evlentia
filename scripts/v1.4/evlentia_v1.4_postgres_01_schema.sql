-- Evlentia v1.4: new objects for PostgreSQL 13+
-- Back up first and run on staging. Convert into a Prisma migration for the repository.
-- Timestamps are UTC. Money is in integer minor units.
BEGIN;
SET LOCAL TIME ZONE 'UTC';

CREATE TABLE IF NOT EXISTS "OrganizerPaymentMethod" (
  "id" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "type" VARCHAR(191) NOT NULL,
  "displayName" VARCHAR(191) NOT NULL,
  "accountName" VARCHAR(191) NOT NULL,
  "accountIdentifier" VARCHAR(191) NOT NULL,
  "bankName" VARCHAR(191),
  "currency" CHAR(3) NOT NULL,
  "instructions" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "ck_OrganizerPaymentMethod_1" CHECK ("type" IN ('BANK','WALLET','BENEFITPAY','OTHER'))
);
CREATE INDEX IF NOT EXISTS "ix_OrganizerPaymentMethod_1" ON "OrganizerPaymentMethod" ("organizationId", "isActive");

CREATE TABLE IF NOT EXISTS "CreditPolicy" (
  "id" VARCHAR(191) NOT NULL,
  "scopeKey" VARCHAR(191) NOT NULL,
  "unitMode" VARCHAR(191) NOT NULL DEFAULT 'TICKETS',
  "dailyFreeQuota" INT NOT NULL DEFAULT 20,
  "consumeOrder" VARCHAR(191) NOT NULL DEFAULT 'FREE_FIRST',
  "resetTimezone" VARCHAR(191) NOT NULL DEFAULT 'Asia/Bahrain',
  "welcomeBonus" INT NOT NULL DEFAULT 300,
  "welcomeDays" INT NOT NULL DEFAULT 90,
  "lowBalanceAt" INT NOT NULL DEFAULT 5,
  "updatedBy" VARCHAR(191),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_CreditPolicy_1" UNIQUE ("scopeKey"),
  CONSTRAINT "ck_CreditPolicy_1" CHECK ("consumeOrder" IN ('FREE_FIRST','PAID_FIRST')),
  CONSTRAINT "ck_CreditPolicy_2" CHECK ("unitMode" IN ('TICKETS','CREDITS')),
  CONSTRAINT "ck_CreditPolicy_3" CHECK ("dailyFreeQuota" >= 0)
);

CREATE TABLE IF NOT EXISTS "CreditWallet" (
  "organizationId" VARCHAR(191) NOT NULL,
  "isPaidAccount" BOOLEAN NOT NULL DEFAULT FALSE,
  "version" INT NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("organizationId")
);

CREATE TABLE IF NOT EXISTS "CreditPack" (
  "id" VARCHAR(191) NOT NULL,
  "name" VARCHAR(191) NOT NULL,
  "credits" INT NOT NULL,
  "priceMinor" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "validityDays" INT,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY ("id"),
  CONSTRAINT "ck_CreditPack_1" CHECK ("credits" > 0),
  CONSTRAINT "ck_CreditPack_2" CHECK ("priceMinor" >= 0)
);

CREATE TABLE IF NOT EXISTS "CreditPurchase" (
  "id" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "packId" VARCHAR(191) NOT NULL,
  "credits" INT NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "status" VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  "paidAt" TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "fk_CreditPurchase_1" FOREIGN KEY ("packId") REFERENCES "CreditPack" ("id"),
  CONSTRAINT "ck_CreditPurchase_1" CHECK ("status" IN ('PENDING','PAID','REJECTED','REFUNDED'))
);
CREATE INDEX IF NOT EXISTS "ix_CreditPurchase_1" ON "CreditPurchase" ("organizationId", "status");

CREATE TABLE IF NOT EXISTS "CreditGrant" (
  "id" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "bucket" VARCHAR(191) NOT NULL,
  "grantDate" DATE,
  "amount" INT NOT NULL,
  "remaining" INT NOT NULL,
  "reserved" INT NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3),
  "sourceRef" VARCHAR(191) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_CreditGrant_1" UNIQUE ("organizationId", "bucket", "sourceRef"),
  CONSTRAINT "ck_CreditGrant_1" CHECK ("bucket" IN ('DAILY_FREE','PROMO','PURCHASED')),
  CONSTRAINT "ck_CreditGrant_2" CHECK ("remaining" >= 0),
  CONSTRAINT "ck_CreditGrant_3" CHECK ("reserved" >= 0),
  CONSTRAINT "ck_CreditGrant_4" CHECK ("reserved" <= "remaining")
);
CREATE INDEX IF NOT EXISTS "ix_CreditGrant_1" ON "CreditGrant" ("organizationId", "bucket", "expiresAt");

CREATE TABLE IF NOT EXISTS "CreditTransaction" (
  "id" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "grantId" VARCHAR(191) NOT NULL,
  "type" VARCHAR(191) NOT NULL,
  "amount" INT NOT NULL,
  "orderId" VARCHAR(191),
  "idempotencyKey" VARCHAR(191) NOT NULL,
  "actorId" VARCHAR(191),
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_CreditTransaction_1" UNIQUE ("idempotencyKey"),
  CONSTRAINT "fk_CreditTransaction_1" FOREIGN KEY ("grantId") REFERENCES "CreditGrant" ("id"),
  CONSTRAINT "ck_CreditTransaction_1" CHECK ("type" IN ('GRANT','PURCHASE','RESERVE','RELEASE','CONSUME','EXPIRE','REFUND','ADJUST'))
);
CREATE INDEX IF NOT EXISTS "ix_CreditTransaction_1" ON "CreditTransaction" ("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "ix_CreditTransaction_2" ON "CreditTransaction" ("orderId");

CREATE TABLE IF NOT EXISTS "PaymentProof" (
  "id" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "purpose" VARCHAR(191) NOT NULL DEFAULT 'ORDER',
  "orderId" VARCHAR(191),
  "creditPurchaseId" VARCHAR(191),
  "paymentMethodId" VARCHAR(191),
  "enteredReference" VARCHAR(191) NOT NULL,
  "normalizedReference" VARCHAR(191) NOT NULL,
  "enteredDate" DATE NOT NULL,
  "enteredAmountMinor" BIGINT NOT NULL,
  "expectedAmountMinor" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "fileKey" TEXT NOT NULL,
  "fileMime" VARCHAR(191) NOT NULL,
  "fileSha256" CHAR(64) NOT NULL,
  "activeReference" VARCHAR(191),
  "activeFileHash" CHAR(64),
  "activeTargetId" VARCHAR(191),
  "status" VARCHAR(191) NOT NULL DEFAULT 'SUBMITTED',
  "matchResult" VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  "reviewDueAt" TIMESTAMP(3),
  "reviewedBy" VARCHAR(191),
  "reviewedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_PaymentProof_1" UNIQUE ("paymentMethodId", "activeReference"),
  CONSTRAINT "uq_PaymentProof_2" UNIQUE ("organizationId", "activeFileHash"),
  CONSTRAINT "uq_PaymentProof_3" UNIQUE ("activeTargetId"),
  CONSTRAINT "fk_PaymentProof_1" FOREIGN KEY ("paymentMethodId") REFERENCES "OrganizerPaymentMethod" ("id"),
  CONSTRAINT "fk_PaymentProof_2" FOREIGN KEY ("creditPurchaseId") REFERENCES "CreditPurchase" ("id"),
  CONSTRAINT "ck_PaymentProof_1" CHECK ("purpose" IN ('ORDER','CREDIT_PACK')),
  CONSTRAINT "ck_PaymentProof_2" CHECK ("status" IN ('SUBMITTED','SCANNING','PENDING_REVIEW','NEEDS_INFO','APPROVED','REJECTED','EXPIRED','CANCELLED')),
  CONSTRAINT "ck_PaymentProof_3" CHECK ("matchResult" IN ('PENDING','MATCH','PARTIAL','MISMATCH','UNREADABLE')),
  CONSTRAINT "ck_PaymentProof_4" CHECK (("purpose"='ORDER' AND "orderId" IS NOT NULL) OR ("purpose"='CREDIT_PACK' AND "creditPurchaseId" IS NOT NULL)),
  CONSTRAINT "ck_PaymentProof_5" CHECK ("status" NOT IN ('REJECTED','EXPIRED','CANCELLED') OR ("activeReference" IS NULL AND "activeFileHash" IS NULL AND "activeTargetId" IS NULL))
);
CREATE INDEX IF NOT EXISTS "ix_PaymentProof_1" ON "PaymentProof" ("organizationId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "ix_PaymentProof_2" ON "PaymentProof" ("orderId");
CREATE INDEX IF NOT EXISTS "ix_PaymentProof_3" ON "PaymentProof" ("creditPurchaseId");

CREATE TABLE IF NOT EXISTS "AiModelConfig" (
  "id" VARCHAR(191) NOT NULL,
  "provider" VARCHAR(191) NOT NULL,
  "modelId" VARCHAR(191),
  "baseUrl" TEXT,
  "apiKeyEncrypted" TEXT,
  "priority" INT NOT NULL DEFAULT 100,
  "isEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "isFreeTier" BOOLEAN NOT NULL DEFAULT TRUE,
  "isLocal" BOOLEAN NOT NULL DEFAULT FALSE,
  "dailyRequestLimit" INT,
  "timeoutMs" INT NOT NULL DEFAULT 20000,
  "allowPersonalData" BOOLEAN NOT NULL DEFAULT FALSE,
  "updatedBy" VARCHAR(191),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_AiModelConfig_1" ON "AiModelConfig" ("isEnabled", "priority");

CREATE TABLE IF NOT EXISTS "AiExtractionLog" (
  "id" VARCHAR(191) NOT NULL,
  "paymentProofId" VARCHAR(191) NOT NULL,
  "modelConfigId" VARCHAR(191) NOT NULL,
  "status" VARCHAR(191) NOT NULL,
  "extracted" JSONB,
  "confidence" JSONB,
  "latencyMs" INT,
  "errorCode" VARCHAR(191),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "fk_AiExtractionLog_1" FOREIGN KEY ("paymentProofId") REFERENCES "PaymentProof" ("id"),
  CONSTRAINT "fk_AiExtractionLog_2" FOREIGN KEY ("modelConfigId") REFERENCES "AiModelConfig" ("id")
);
CREATE INDEX IF NOT EXISTS "ix_AiExtractionLog_1" ON "AiExtractionLog" ("paymentProofId");
CREATE INDEX IF NOT EXISTS "ix_AiExtractionLog_2" ON "AiExtractionLog" ("modelConfigId", "createdAt");

CREATE TABLE IF NOT EXISTS "PaymentProofCheck" (
  "id" VARCHAR(191) NOT NULL,
  "paymentProofId" VARCHAR(191) NOT NULL,
  "field" VARCHAR(191) NOT NULL,
  "expectedValue" TEXT,
  "enteredValue" TEXT,
  "extractedValue" TEXT,
  "result" VARCHAR(191) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "fk_PaymentProofCheck_1" FOREIGN KEY ("paymentProofId") REFERENCES "PaymentProof" ("id"),
  CONSTRAINT "ck_PaymentProofCheck_1" CHECK ("result" IN ('PASS','FAIL','NOT_FOUND'))
);
CREATE INDEX IF NOT EXISTS "ix_PaymentProofCheck_1" ON "PaymentProofCheck" ("paymentProofId");

CREATE TABLE IF NOT EXISTS "PaymentProofEvent" (
  "id" VARCHAR(191) NOT NULL,
  "paymentProofId" VARCHAR(191) NOT NULL,
  "fromStatus" VARCHAR(191),
  "toStatus" VARCHAR(191) NOT NULL,
  "actorId" VARCHAR(191),
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "fk_PaymentProofEvent_1" FOREIGN KEY ("paymentProofId") REFERENCES "PaymentProof" ("id")
);
CREATE INDEX IF NOT EXISTS "ix_PaymentProofEvent_1" ON "PaymentProofEvent" ("paymentProofId", "createdAt");

CREATE TABLE IF NOT EXISTS "WhatsAppConsent" (
  "id" VARCHAR(191) NOT NULL,
  "phoneE164" VARCHAR(191) NOT NULL,
  "orderId" VARCHAR(191),
  "optedIn" BOOLEAN NOT NULL,
  "source" VARCHAR(191) NOT NULL,
  "consentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_WhatsAppConsent_1" ON "WhatsAppConsent" ("phoneE164");

CREATE TABLE IF NOT EXISTS "OutboxJob" (
  "id" VARCHAR(191) NOT NULL,
  "type" VARCHAR(191) NOT NULL,
  "payload" JSONB NOT NULL,
  "idempotencyKey" VARCHAR(191) NOT NULL,
  "status" VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  "attempts" INT NOT NULL DEFAULT 0,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  "lockedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_OutboxJob_1" UNIQUE ("idempotencyKey"),
  CONSTRAINT "ck_OutboxJob_1" CHECK ("status" IN ('PENDING','PROCESSING','DONE','DEAD'))
);
CREATE INDEX IF NOT EXISTS "ix_OutboxJob_1" ON "OutboxJob" ("status", "availableAt");

CREATE TABLE IF NOT EXISTS "WhatsAppProviderConfig" (
  "id" VARCHAR(191) NOT NULL,
  "provider" VARCHAR(191) NOT NULL,
  "environment" VARCHAR(191) NOT NULL DEFAULT 'TEST',
  "baseUrl" TEXT,
  "sessionId" VARCHAR(191),
  "phoneNumberId" VARCHAR(191),
  "businessAccountId" VARCHAR(191),
  "apiKeyEncrypted" TEXT,
  "webhookSecretEncrypted" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT FALSE,
  "activeSlot" VARCHAR(191),
  "updatedBy" VARCHAR(191),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_WhatsAppProviderConfig_1" UNIQUE ("activeSlot"),
  CONSTRAINT "ck_WhatsAppProviderConfig_1" CHECK ("provider" IN ('SANDBOX','OPENWA','CLOUD_API')),
  CONSTRAINT "ck_WhatsAppProviderConfig_2" CHECK ("environment" IN ('TEST','PRODUCTION')),
  CONSTRAINT "ck_WhatsAppProviderConfig_3" CHECK ("provider" <> 'OPENWA' OR "environment" = 'TEST')
);

CREATE TABLE IF NOT EXISTS "WhatsAppMessage" (
  "id" VARCHAR(191) NOT NULL,
  "providerConfigId" VARCHAR(191) NOT NULL,
  "orderId" VARCHAR(191),
  "phoneE164" VARCHAR(191) NOT NULL,
  "templateKey" VARCHAR(191) NOT NULL,
  "idempotencyKey" VARCHAR(191) NOT NULL,
  "providerMessageId" VARCHAR(191),
  "status" VARCHAR(191) NOT NULL DEFAULT 'QUEUED',
  "errorCode" VARCHAR(191),
  "sentAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_WhatsAppMessage_1" UNIQUE ("idempotencyKey"),
  CONSTRAINT "fk_WhatsAppMessage_1" FOREIGN KEY ("providerConfigId") REFERENCES "WhatsAppProviderConfig" ("id"),
  CONSTRAINT "ck_WhatsAppMessage_1" CHECK ("status" IN ('QUEUED','SENT','DELIVERED','READ','FAILED','UNKNOWN'))
);
CREATE INDEX IF NOT EXISTS "ix_WhatsAppMessage_1" ON "WhatsAppMessage" ("orderId");
CREATE INDEX IF NOT EXISTS "ix_WhatsAppMessage_2" ON "WhatsAppMessage" ("providerMessageId");
CREATE INDEX IF NOT EXISTS "ix_WhatsAppMessage_3" ON "WhatsAppMessage" ("status", "createdAt");

CREATE TABLE IF NOT EXISTS "WhatsAppWebhookEvent" (
  "id" VARCHAR(191) NOT NULL,
  "providerConfigId" VARCHAR(191) NOT NULL,
  "deliveryKey" VARCHAR(191) NOT NULL,
  "eventType" VARCHAR(191) NOT NULL,
  "payload" JSONB NOT NULL,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_WhatsAppWebhookEvent_1" UNIQUE ("providerConfigId", "deliveryKey"),
  CONSTRAINT "fk_WhatsAppWebhookEvent_1" FOREIGN KEY ("providerConfigId") REFERENCES "WhatsAppProviderConfig" ("id")
);

CREATE TABLE IF NOT EXISTS "WhatsAppTestRecipient" (
  "phoneE164" VARCHAR(191) NOT NULL,
  "label" VARCHAR(191),
  "addedBy" VARCHAR(191),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("phoneE164")
);

CREATE TABLE IF NOT EXISTS "DeviceToken" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "platform" VARCHAR(191) NOT NULL,
  "token" VARCHAR(191) NOT NULL,
  "appName" VARCHAR(191) NOT NULL,
  "lastSeenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_DeviceToken_1" UNIQUE ("token")
);
CREATE INDEX IF NOT EXISTS "ix_DeviceToken_1" ON "DeviceToken" ("userId");

CREATE TABLE IF NOT EXISTS "Notification" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "type" VARCHAR(191) NOT NULL,
  "title" VARCHAR(191) NOT NULL,
  "body" TEXT,
  "data" JSONB,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_Notification_1" ON "Notification" ("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "NotificationPreference" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "topic" VARCHAR(191) NOT NULL,
  "channel" VARCHAR(191) NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_NotificationPreference_1" UNIQUE ("userId", "topic", "channel")
);

CREATE TABLE IF NOT EXISTS "InventoryHold" (
  "id" VARCHAR(191) NOT NULL,
  "orderId" VARCHAR(191) NOT NULL,
  "categoryId" VARCHAR(191) NOT NULL,
  "quantity" INT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "releasedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_InventoryHold_1" UNIQUE ("orderId", "categoryId"),
  CONSTRAINT "ck_InventoryHold_1" CHECK ("quantity" > 0)
);
CREATE INDEX IF NOT EXISTS "ix_InventoryHold_1" ON "InventoryHold" ("categoryId", "expiresAt");

CREATE TABLE IF NOT EXISTS "WaitlistEntry" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "categoryId" VARCHAR(191) NOT NULL,
  "email" VARCHAR(191) NOT NULL,
  "quantity" INT NOT NULL DEFAULT 1,
  "status" VARCHAR(191) NOT NULL DEFAULT 'WAITING',
  "offerExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_WaitlistEntry_1" UNIQUE ("categoryId", "email")
);
CREATE INDEX IF NOT EXISTS "ix_WaitlistEntry_1" ON "WaitlistEntry" ("status", "createdAt");

CREATE TABLE IF NOT EXISTS "TicketTransfer" (
  "id" VARCHAR(191) NOT NULL,
  "ticketId" VARCHAR(191) NOT NULL,
  "fromUserId" VARCHAR(191),
  "toEmail" VARCHAR(191) NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "status" VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_TicketTransfer_1" UNIQUE ("tokenHash")
);
CREATE INDEX IF NOT EXISTS "ix_TicketTransfer_1" ON "TicketTransfer" ("ticketId");

CREATE TABLE IF NOT EXISTS "Invitation" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "email" VARCHAR(191),
  "phoneE164" VARCHAR(191),
  "tokenHash" CHAR(64) NOT NULL,
  "status" VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_Invitation_1" UNIQUE ("tokenHash")
);
CREATE INDEX IF NOT EXISTS "ix_Invitation_1" ON "Invitation" ("eventId");

CREATE TABLE IF NOT EXISTS "Favorite" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_Favorite_1" UNIQUE ("userId", "eventId")
);

CREATE TABLE IF NOT EXISTS "OrganizerFollow" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_OrganizerFollow_1" UNIQUE ("userId", "organizationId")
);

CREATE TABLE IF NOT EXISTS "Review" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "rating" INT NOT NULL,
  "comment" TEXT,
  "status" VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_Review_1" UNIQUE ("eventId", "userId"),
  CONSTRAINT "ck_Review_1" CHECK ("rating" BETWEEN 1 AND 5)
);
CREATE INDEX IF NOT EXISTS "ix_Review_1" ON "Review" ("eventId", "status");

CREATE TABLE IF NOT EXISTS "Venue" (
  "id" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "name" VARCHAR(191) NOT NULL,
  "address" TEXT,
  "latitude" VARCHAR(191),
  "longitude" VARCHAR(191),
  "capacity" INT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_Venue_1" ON "Venue" ("organizationId");

CREATE TABLE IF NOT EXISTS "SeatMap" (
  "id" VARCHAR(191) NOT NULL,
  "venueId" VARCHAR(191) NOT NULL,
  "name" VARCHAR(191) NOT NULL,
  "layout" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_SeatMap_1" ON "SeatMap" ("venueId");

CREATE TABLE IF NOT EXISTS "Seat" (
  "id" VARCHAR(191) NOT NULL,
  "seatMapId" VARCHAR(191) NOT NULL,
  "section" VARCHAR(191) NOT NULL,
  "rowLabel" VARCHAR(191) NOT NULL,
  "seatNumber" VARCHAR(191) NOT NULL,
  "categoryId" VARCHAR(191),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_Seat_1" UNIQUE ("seatMapId", "section", "rowLabel", "seatNumber")
);

CREATE TABLE IF NOT EXISTS "FeePlan" (
  "id" VARCHAR(191) NOT NULL,
  "name" VARCHAR(191) NOT NULL,
  "country" VARCHAR(191),
  "currency" CHAR(3) NOT NULL,
  "percentBps" INT NOT NULL DEFAULT 0,
  "fixedMinor" BIGINT NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SubscriptionPlan" (
  "id" VARCHAR(191) NOT NULL,
  "name" VARCHAR(191) NOT NULL,
  "priceMinor" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "dailyFreeQuota" INT,
  "features" JSONB,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_SubscriptionPlan_1" UNIQUE ("name")
);

CREATE TABLE IF NOT EXISTS "OrganizationSubscription" (
  "id" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "planId" VARCHAR(191) NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3),
  "status" VARCHAR(191) NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_OrganizationSubscription_1" ON "OrganizationSubscription" ("organizationId", "status");

CREATE TABLE IF NOT EXISTS "Invoice" (
  "id" VARCHAR(191) NOT NULL,
  "invoiceNumber" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "orderId" VARCHAR(191),
  "creditPurchaseId" VARCHAR(191),
  "currency" CHAR(3) NOT NULL,
  "subtotalMinor" BIGINT NOT NULL,
  "taxMinor" BIGINT NOT NULL,
  "totalMinor" BIGINT NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_Invoice_1" UNIQUE ("organizationId", "invoiceNumber")
);
CREATE INDEX IF NOT EXISTS "ix_Invoice_1" ON "Invoice" ("orderId");

CREATE TABLE IF NOT EXISTS "SupportTicket" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191),
  "organizationId" VARCHAR(191),
  "subject" VARCHAR(191) NOT NULL,
  "status" VARCHAR(191) NOT NULL DEFAULT 'OPEN',
  "priority" VARCHAR(191) NOT NULL DEFAULT 'NORMAL',
  "assignedTo" VARCHAR(191),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_SupportTicket_1" ON "SupportTicket" ("status", "createdAt");

CREATE TABLE IF NOT EXISTS "SupportMessage" (
  "id" VARCHAR(191) NOT NULL,
  "supportTicketId" VARCHAR(191) NOT NULL,
  "authorId" VARCHAR(191),
  "body" TEXT NOT NULL,
  "isInternal" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_SupportMessage_1" ON "SupportMessage" ("supportTicketId", "createdAt");

CREATE TABLE IF NOT EXISTS "ConsentRecord" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191),
  "email" VARCHAR(191),
  "purpose" VARCHAR(191) NOT NULL,
  "granted" BOOLEAN NOT NULL,
  "policyVersion" VARCHAR(191) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_ConsentRecord_1" ON "ConsentRecord" ("userId");

CREATE TABLE IF NOT EXISTS "DataRequest" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "type" VARCHAR(191) NOT NULL,
  "status" VARCHAR(191) NOT NULL DEFAULT 'RECEIVED',
  "dueAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_DataRequest_1" ON "DataRequest" ("status");

CREATE TABLE IF NOT EXISTS "IdempotencyKey" (
  "id" VARCHAR(191) NOT NULL,
  "scope" VARCHAR(191) NOT NULL,
  "keyValue" VARCHAR(191) NOT NULL,
  "requestHash" CHAR(64) NOT NULL,
  "responseStatus" INT,
  "responseBody" JSONB,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_IdempotencyKey_1" UNIQUE ("scope", "keyValue")
);
CREATE INDEX IF NOT EXISTS "ix_IdempotencyKey_1" ON "IdempotencyKey" ("expiresAt");

CREATE TABLE IF NOT EXISTS "ApiKey" (
  "id" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "name" VARCHAR(191) NOT NULL,
  "keyHash" CHAR(64) NOT NULL,
  "scopes" JSONB,
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_ApiKey_1" UNIQUE ("keyHash")
);
CREATE INDEX IF NOT EXISTS "ix_ApiKey_1" ON "ApiKey" ("organizationId");

CREATE TABLE IF NOT EXISTS "OutboundWebhook" (
  "id" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "url" TEXT NOT NULL,
  "secretEncrypted" TEXT NOT NULL,
  "events" JSONB NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_OutboundWebhook_1" ON "OutboundWebhook" ("organizationId");

CREATE TABLE IF NOT EXISTS "EventSetting" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "salesStartAt" TIMESTAMP(3),
  "salesEndAt" TIMESTAMP(3),
  "refundPolicy" TEXT,
  "cashDueHours" INT NOT NULL DEFAULT 48,
  "reviewHours" INT NOT NULL DEFAULT 48,
  "requireApproval" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_EventSetting_1" UNIQUE ("eventId")
);

CREATE TABLE IF NOT EXISTS "EventPaymentMethod" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "paymentMethodId" VARCHAR(191) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_EventPaymentMethod_1" UNIQUE ("eventId", "paymentMethodId")
);

CREATE TABLE IF NOT EXISTS "CategoryRule" (
  "id" VARCHAR(191) NOT NULL,
  "categoryId" VARCHAR(191) NOT NULL,
  "minPerOrder" INT NOT NULL DEFAULT 1,
  "maxPerPerson" INT,
  "isHidden" BOOLEAN NOT NULL DEFAULT FALSE,
  "requiresProof" BOOLEAN NOT NULL DEFAULT FALSE,
  "creditWeight" INT NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_CategoryRule_1" UNIQUE ("categoryId")
);

CREATE TABLE IF NOT EXISTS "AddOn" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "name" VARCHAR(191) NOT NULL,
  "priceMinor" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "capacity" INT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_AddOn_1" UNIQUE ("eventId", "name")
);

CREATE TABLE IF NOT EXISTS "OrderAddOn" (
  "id" VARCHAR(191) NOT NULL,
  "orderId" VARCHAR(191) NOT NULL,
  "addOnId" VARCHAR(191) NOT NULL,
  "quantity" INT NOT NULL,
  "unitPriceMinor" BIGINT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_OrderAddOn_1" UNIQUE ("orderId", "addOnId"),
  CONSTRAINT "ck_OrderAddOn_1" CHECK ("quantity" > 0)
);

CREATE TABLE IF NOT EXISTS "Speaker" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "name" VARCHAR(191) NOT NULL,
  "bio" TEXT,
  "sessionId" VARCHAR(191),
  "photoKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_Speaker_1" ON "Speaker" ("eventId");

CREATE TABLE IF NOT EXISTS "Sponsor" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "name" VARCHAR(191) NOT NULL,
  "level" VARCHAR(191),
  "kind" VARCHAR(191) NOT NULL DEFAULT 'SPONSOR',
  "logoKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_Sponsor_1" ON "Sponsor" ("eventId");

CREATE TABLE IF NOT EXISTS "PlanningTask" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "title" VARCHAR(191) NOT NULL,
  "assigneeId" VARCHAR(191),
  "dueAt" TIMESTAMP(3),
  "status" VARCHAR(191) NOT NULL DEFAULT 'TODO',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_PlanningTask_1" ON "PlanningTask" ("eventId", "status");

CREATE TABLE IF NOT EXISTS "BudgetItem" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "vendorName" VARCHAR(191),
  "description" VARCHAR(191) NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "plannedMinor" BIGINT NOT NULL DEFAULT 0,
  "actualMinor" BIGINT NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_BudgetItem_1" ON "BudgetItem" ("eventId");

CREATE TABLE IF NOT EXISTS "Survey" (
  "id" VARCHAR(191) NOT NULL,
  "eventId" VARCHAR(191) NOT NULL,
  "title" VARCHAR(191) NOT NULL,
  "questions" JSONB NOT NULL,
  "isOpen" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_Survey_1" ON "Survey" ("eventId");

CREATE TABLE IF NOT EXISTS "SurveyResponse" (
  "id" VARCHAR(191) NOT NULL,
  "surveyId" VARCHAR(191) NOT NULL,
  "attendeeId" VARCHAR(191) NOT NULL,
  "answers" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_SurveyResponse_1" UNIQUE ("surveyId", "attendeeId")
);

CREATE TABLE IF NOT EXISTS "Certificate" (
  "id" VARCHAR(191) NOT NULL,
  "ticketId" VARCHAR(191) NOT NULL,
  "serial" VARCHAR(191) NOT NULL,
  "fileKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_Certificate_1" UNIQUE ("serial"),
  CONSTRAINT "uq_Certificate_2" UNIQUE ("ticketId")
);

CREATE TABLE IF NOT EXISTS "GateAccessRule" (
  "id" VARCHAR(191) NOT NULL,
  "gateId" VARCHAR(191) NOT NULL,
  "categoryId" VARCHAR(191) NOT NULL,
  "sessionId" VARCHAR(191),
  "allowReentry" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_GateAccessRule_1" ON "GateAccessRule" ("gateId");

CREATE TABLE IF NOT EXISTS "CheckInSync" (
  "id" VARCHAR(191) NOT NULL,
  "deviceId" VARCHAR(191) NOT NULL,
  "ticketId" VARCHAR(191) NOT NULL,
  "scannedAt" TIMESTAMP(3) NOT NULL,
  "clientScanId" VARCHAR(191) NOT NULL,
  "result" VARCHAR(191) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_CheckInSync_1" UNIQUE ("deviceId", "clientScanId")
);
CREATE INDEX IF NOT EXISTS "ix_CheckInSync_1" ON "CheckInSync" ("ticketId");

CREATE TABLE IF NOT EXISTS "VerificationDocument" (
  "id" VARCHAR(191) NOT NULL,
  "organizationId" VARCHAR(191) NOT NULL,
  "docType" VARCHAR(191) NOT NULL,
  "fileKey" TEXT NOT NULL,
  "status" VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_VerificationDocument_1" ON "VerificationDocument" ("organizationId");

CREATE TABLE IF NOT EXISTS "ApprovalRequest" (
  "id" VARCHAR(191) NOT NULL,
  "type" VARCHAR(191) NOT NULL,
  "targetId" VARCHAR(191) NOT NULL,
  "payload" JSONB,
  "requestedBy" VARCHAR(191) NOT NULL,
  "decidedBy" VARCHAR(191),
  "status" VARCHAR(191) NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_ApprovalRequest_1" ON "ApprovalRequest" ("status", "createdAt");

CREATE TABLE IF NOT EXISTS "MfaRecoveryCode" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "codeHash" CHAR(64) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_MfaRecoveryCode_1" UNIQUE ("userId", "codeHash")
);

CREATE TABLE IF NOT EXISTS "ExternalIdentity" (
  "id" VARCHAR(191) NOT NULL,
  "userId" VARCHAR(191) NOT NULL,
  "provider" VARCHAR(191) NOT NULL,
  "subject" VARCHAR(191) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_ExternalIdentity_1" UNIQUE ("provider", "subject")
);
CREATE INDEX IF NOT EXISTS "ix_ExternalIdentity_1" ON "ExternalIdentity" ("userId");

CREATE TABLE IF NOT EXISTS "ImpersonationSession" (
  "id" VARCHAR(191) NOT NULL,
  "adminId" VARCHAR(191) NOT NULL,
  "targetUserId" VARCHAR(191) NOT NULL,
  "reason" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ix_ImpersonationSession_1" ON "ImpersonationSession" ("adminId");

CREATE TABLE IF NOT EXISTS "BlocklistEntry" (
  "id" VARCHAR(191) NOT NULL,
  "kind" VARCHAR(191) NOT NULL,
  "valueHash" CHAR(64) NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_BlocklistEntry_1" UNIQUE ("kind", "valueHash")
);

CREATE TABLE IF NOT EXISTS "ContentPage" (
  "id" VARCHAR(191) NOT NULL,
  "slug" VARCHAR(191) NOT NULL,
  "locale" VARCHAR(191) NOT NULL,
  "title" VARCHAR(191) NOT NULL,
  "body" TEXT NOT NULL,
  "isPublished" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_ContentPage_1" UNIQUE ("slug", "locale")
);

CREATE TABLE IF NOT EXISTS "AppRelease" (
  "id" VARCHAR(191) NOT NULL,
  "appName" VARCHAR(191) NOT NULL,
  "platform" VARCHAR(191) NOT NULL,
  "minVersion" VARCHAR(191) NOT NULL,
  "latestVersion" VARCHAR(191) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY ("id"),
  CONSTRAINT "uq_AppRelease_1" UNIQUE ("appName", "platform")
);

-- Append-only history tables
CREATE OR REPLACE FUNCTION evlentia_block_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
DROP TRIGGER IF EXISTS "trg_PaymentProofEvent_update" ON "PaymentProofEvent";
CREATE TRIGGER "trg_PaymentProofEvent_update" BEFORE UPDATE ON "PaymentProofEvent" FOR EACH ROW EXECUTE FUNCTION evlentia_block_change();
DROP TRIGGER IF EXISTS "trg_PaymentProofEvent_delete" ON "PaymentProofEvent";
CREATE TRIGGER "trg_PaymentProofEvent_delete" BEFORE DELETE ON "PaymentProofEvent" FOR EACH ROW EXECUTE FUNCTION evlentia_block_change();
DROP TRIGGER IF EXISTS "trg_CreditTransaction_update" ON "CreditTransaction";
CREATE TRIGGER "trg_CreditTransaction_update" BEFORE UPDATE ON "CreditTransaction" FOR EACH ROW EXECUTE FUNCTION evlentia_block_change();
DROP TRIGGER IF EXISTS "trg_CreditTransaction_delete" ON "CreditTransaction";
CREATE TRIGGER "trg_CreditTransaction_delete" BEFORE DELETE ON "CreditTransaction" FOR EACH ROW EXECUTE FUNCTION evlentia_block_change();

-- Seed data: every AI option is disabled until the admin configures and enables it
INSERT INTO "CreditPolicy" ("id", "scopeKey") VALUES ('policy-global','GLOBAL') ON CONFLICT DO NOTHING;
INSERT INTO "AiModelConfig" ("id", "provider", "priority", "isLocal", "isFreeTier") VALUES
  ('ai-tesseract','TESSERACT',10,TRUE,TRUE),
  ('ai-ollama','OLLAMA',20,TRUE,TRUE),
  ('ai-gemini','GEMINI',30,FALSE,TRUE),
  ('ai-groq','GROQ',40,FALSE,TRUE),
  ('ai-openrouter','OPENROUTER',50,FALSE,TRUE) ON CONFLICT DO NOTHING;
INSERT INTO "WhatsAppProviderConfig" ("id", "provider", "environment", "baseUrl") VALUES ('wa-openwa-test','OPENWA','TEST','http://localhost:2785/api') ON CONFLICT DO NOTHING;
INSERT INTO "WhatsAppProviderConfig" ("id", "provider", "environment") VALUES ('wa-cloud','CLOUD_API','PRODUCTION') ON CONFLICT DO NOTHING;

-- OPTIONAL: links to existing tables. Check their real names and id types against the
-- Prisma schema first, then uncomment. They are not applied by default.
-- ALTER TABLE "OrganizerPaymentMethod" ADD CONSTRAINT "fk_OrganizerPaymentMethod_Organization" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id");
-- ALTER TABLE "PaymentProof" ADD CONSTRAINT "fk_PaymentProof_Organization" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id");
-- ALTER TABLE "PaymentProof" ADD CONSTRAINT "fk_PaymentProof_Order" FOREIGN KEY ("orderId") REFERENCES "Order" ("id");
-- ALTER TABLE "CreditWallet" ADD CONSTRAINT "fk_CreditWallet_Organization" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id");
-- ALTER TABLE "CreditGrant" ADD CONSTRAINT "fk_CreditGrant_Organization" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id");
-- ALTER TABLE "CreditPurchase" ADD CONSTRAINT "fk_CreditPurchase_Organization" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id");

COMMIT;
