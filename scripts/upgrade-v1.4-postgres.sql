-- ============================================================================
-- Evlentia v1.4 — Safe Idempotent Upgrade & Seed Script for PostgreSQL (15–18)
-- Ready to paste and run directly in Neon Console SQL Editor, pgAdmin, or psql.
-- Adds Section 11C (Bank/Wallet Transfer with Payment Slip Upload, Free-Tier AI
-- Slip Scanning & Validation, Organizer Approval) & Section 11D (WhatsApp
-- SANDBOX / OpenWA / Meta Cloud API) without modifying any existing data.
-- ============================================================================

-- 1. Extend existing enums safely (idempotent)
DO $$ BEGIN IF to_regtype('"MembershipRole"') IS NOT NULL THEN ALTER TYPE "MembershipRole" ADD VALUE IF NOT EXISTS 'FINANCE'; END IF; END $$;
DO $$ BEGIN IF to_regtype('"MembershipRole"') IS NOT NULL THEN ALTER TYPE "MembershipRole" ADD VALUE IF NOT EXISTS 'GATE_STAFF'; END IF; END $$;
DO $$ BEGIN IF to_regtype('"SessionAudience"') IS NOT NULL THEN ALTER TYPE "SessionAudience" ADD VALUE IF NOT EXISTS 'MOBILE'; END IF; END $$;

-- 2. OrganizerPaymentMethod (bank, IBAN, wallet, BenefitPay receiving accounts)
CREATE TABLE IF NOT EXISTS "OrganizerPaymentMethod" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "accountName" TEXT NOT NULL,
  "accountIdentifier" TEXT NOT NULL,
  "bankName" TEXT,
  "currency" TEXT NOT NULL,
  "instructions" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrganizerPaymentMethod_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "OrganizerPaymentMethod_organizationId_isActive_idx" ON "OrganizerPaymentMethod"("organizationId", "isActive");

-- 3. PaymentProof (uploaded transfer slip + duplicate protection + review status)
CREATE TABLE IF NOT EXISTS "PaymentProof" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL DEFAULT 'ORDER',
  "orderId" TEXT,
  "creditPurchaseId" TEXT,
  "paymentMethodId" TEXT,
  "enteredReference" TEXT NOT NULL,
  "normalizedReference" TEXT NOT NULL,
  "enteredDate" TIMESTAMP(3) NOT NULL,
  "enteredAmountMinor" INTEGER NOT NULL,
  "expectedAmountMinor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "fileKey" TEXT NOT NULL,
  "fileMime" TEXT NOT NULL,
  "fileSha256" TEXT NOT NULL,
  "activeReference" TEXT,
  "activeFileHash" TEXT,
  "activeTargetId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
  "matchResult" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewDueAt" TIMESTAMP(3),
  "reviewedBy" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PaymentProof_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentProof_paymentMethodId_fkey" FOREIGN KEY ("paymentMethodId") REFERENCES "OrganizerPaymentMethod"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentProof_paymentMethodId_activeReference_key" ON "PaymentProof"("paymentMethodId", "activeReference");
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentProof_organizationId_activeFileHash_key" ON "PaymentProof"("organizationId", "activeFileHash");
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentProof_activeTargetId_key" ON "PaymentProof"("activeTargetId");
CREATE INDEX IF NOT EXISTS "PaymentProof_organizationId_status_createdAt_idx" ON "PaymentProof"("organizationId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "PaymentProof_orderId_idx" ON "PaymentProof"("orderId");
CREATE INDEX IF NOT EXISTS "PaymentProof_creditPurchaseId_idx" ON "PaymentProof"("creditPurchaseId");

-- 4. AiModelConfig (Free-tier & self-hosted AI models for slip scanning)
CREATE TABLE IF NOT EXISTS "AiModelConfig" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "modelId" TEXT,
  "baseUrl" TEXT,
  "apiKeyEncrypted" TEXT,
  "priority" INTEGER NOT NULL DEFAULT 100,
  "isEnabled" BOOLEAN NOT NULL DEFAULT false,
  "isFreeTier" BOOLEAN NOT NULL DEFAULT true,
  "isLocal" BOOLEAN NOT NULL DEFAULT false,
  "dailyRequestLimit" INTEGER,
  "timeoutMs" INTEGER NOT NULL DEFAULT 20000,
  "allowPersonalData" BOOLEAN NOT NULL DEFAULT false,
  "updatedBy" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AiModelConfig_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AiModelConfig_isEnabled_priority_idx" ON "AiModelConfig"("isEnabled", "priority");

-- 5. AiExtractionLog
CREATE TABLE IF NOT EXISTS "AiExtractionLog" (
  "id" TEXT NOT NULL,
  "paymentProofId" TEXT NOT NULL,
  "modelConfigId" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "extracted" JSONB,
  "confidence" JSONB,
  "latencyMs" INTEGER,
  "errorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiExtractionLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiExtractionLog_paymentProofId_fkey" FOREIGN KEY ("paymentProofId") REFERENCES "PaymentProof"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AiExtractionLog_modelConfigId_fkey" FOREIGN KEY ("modelConfigId") REFERENCES "AiModelConfig"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AiExtractionLog_paymentProofId_idx" ON "AiExtractionLog"("paymentProofId");
CREATE INDEX IF NOT EXISTS "AiExtractionLog_modelConfigId_createdAt_idx" ON "AiExtractionLog"("modelConfigId", "createdAt");

-- 6. PaymentProofCheck (side-by-side field validation results)
CREATE TABLE IF NOT EXISTS "PaymentProofCheck" (
  "id" TEXT NOT NULL,
  "paymentProofId" TEXT NOT NULL,
  "field" TEXT NOT NULL,
  "expectedValue" TEXT,
  "enteredValue" TEXT,
  "extractedValue" TEXT,
  "result" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentProofCheck_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentProofCheck_paymentProofId_fkey" FOREIGN KEY ("paymentProofId") REFERENCES "PaymentProof"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "PaymentProofCheck_paymentProofId_idx" ON "PaymentProofCheck"("paymentProofId");

-- 7. PaymentProofEvent (immutable timeline)
CREATE TABLE IF NOT EXISTS "PaymentProofEvent" (
  "id" TEXT NOT NULL,
  "paymentProofId" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "actorId" TEXT,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentProofEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentProofEvent_paymentProofId_fkey" FOREIGN KEY ("paymentProofId") REFERENCES "PaymentProof"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "PaymentProofEvent_paymentProofId_createdAt_idx" ON "PaymentProofEvent"("paymentProofId", "createdAt");

-- 8. WhatsApp Integration Tables (Section 11D)
CREATE TABLE IF NOT EXISTS "WhatsAppConsent" (
  "id" TEXT NOT NULL,
  "phoneE164" TEXT NOT NULL,
  "orderId" TEXT,
  "optedIn" BOOLEAN NOT NULL,
  "source" TEXT NOT NULL,
  "consentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "WhatsAppConsent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "WhatsAppConsent_phoneE164_idx" ON "WhatsAppConsent"("phoneE164");

CREATE TABLE IF NOT EXISTS "WhatsAppProviderConfig" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "environment" TEXT NOT NULL DEFAULT 'TEST',
  "baseUrl" TEXT,
  "sessionId" TEXT,
  "phoneNumberId" TEXT,
  "businessAccountId" TEXT,
  "apiKeyEncrypted" TEXT,
  "webhookSecretEncrypted" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "activeSlot" TEXT,
  "updatedBy" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppProviderConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppProviderConfig_activeSlot_key" ON "WhatsAppProviderConfig"("activeSlot");

CREATE TABLE IF NOT EXISTS "WhatsAppMessage" (
  "id" TEXT NOT NULL,
  "providerConfigId" TEXT NOT NULL,
  "orderId" TEXT,
  "phoneE164" TEXT NOT NULL,
  "templateKey" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "providerMessageId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "errorCode" TEXT,
  "sentAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WhatsAppMessage_providerConfigId_fkey" FOREIGN KEY ("providerConfigId") REFERENCES "WhatsAppProviderConfig"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppMessage_idempotencyKey_key" ON "WhatsAppMessage"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "WhatsAppMessage_orderId_idx" ON "WhatsAppMessage"("orderId");
CREATE INDEX IF NOT EXISTS "WhatsAppMessage_providerMessageId_idx" ON "WhatsAppMessage"("providerMessageId");
CREATE INDEX IF NOT EXISTS "WhatsAppMessage_status_createdAt_idx" ON "WhatsAppMessage"("status", "createdAt");

CREATE TABLE IF NOT EXISTS "WhatsAppWebhookEvent" (
  "id" TEXT NOT NULL,
  "providerConfigId" TEXT NOT NULL,
  "deliveryKey" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppWebhookEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WhatsAppWebhookEvent_providerConfigId_fkey" FOREIGN KEY ("providerConfigId") REFERENCES "WhatsAppProviderConfig"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppWebhookEvent_providerConfigId_deliveryKey_key" ON "WhatsAppWebhookEvent"("providerConfigId", "deliveryKey");

CREATE TABLE IF NOT EXISTS "WhatsAppTestRecipient" (
  "phoneE164" TEXT NOT NULL,
  "label" TEXT,
  "addedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppTestRecipient_pkey" PRIMARY KEY ("phoneE164")
);

-- 9. Default Seed Rows (Free-Tier AI Model Presets + Default SANDBOX WhatsApp Provider)
INSERT INTO "AiModelConfig" ("id", "provider", "modelId", "baseUrl", "priority", "isEnabled", "isFreeTier", "isLocal", "dailyRequestLimit", "timeoutMs", "allowPersonalData", "updatedAt")
VALUES
  ('ai-gemini-free',     'GEMINI_FREE',     'gemini-2.5-flash',                        'https://generativelanguage.googleapis.com/v1beta', 10, false, true, false, 1500, 20000, false, NOW()),
  ('ai-groq-free',       'GROQ_FREE',       'meta-llama/llama-4-scout-17b-16e-instruct','https://api.groq.com/openai/v1',                   20, false, true, false, 1000, 20000, false, NOW()),
  ('ai-openrouter-free', 'OPENROUTER_FREE', 'google/gemini-2.0-flash-exp:free',        'https://openrouter.ai/api/v1',                     30, false, true, false, 200,  25000, false, NOW()),
  ('ai-ollama-local',    'OLLAMA_LOCAL',    'llama3.2-vision',                         'http://localhost:11434',                           40, false, true, true,  NULL, 30000, true,  NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "WhatsAppProviderConfig" ("id", "provider", "environment", "isActive", "activeSlot", "updatedAt")
VALUES ('wa-sandbox-default', 'SANDBOX', 'TEST', true, 'ACTIVE', NOW())
ON CONFLICT ("id") DO NOTHING;
