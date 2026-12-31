-- AlterTable
ALTER TABLE "User" ADD COLUMN "preferredLocale" TEXT NOT NULL DEFAULT 'en';

-- AlterTable
ALTER TABLE "Event" ADD COLUMN "refundPolicy" TEXT,
ADD COLUMN "translations" JSONB;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "baseUsdMinor" INTEGER,
ADD COLUMN "exchangeRateUsed" DOUBLE PRECISION,
ADD COLUMN "cashExpiresAt" TIMESTAMP(3);

-- CreateEnum
CREATE TYPE "LicenseLedgerType" AS ENUM ('PURCHASE', 'GRANT', 'USAGE', 'REFUND_RESTORE', 'ADJUSTMENT');

-- CreateTable
CREATE TABLE "ExchangeRate" (
    "id" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "rateFromUsd" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketLicensePackage" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ticketCount" INTEGER NOT NULL,
    "priceUsdMinor" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TicketLicensePackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketRateTier" (
    "id" TEXT NOT NULL,
    "minTickets" INTEGER NOT NULL,
    "maxTickets" INTEGER,
    "pricePerTicketUsdMinor" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TicketRateTier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationLicense" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "ticketsAllocated" INTEGER NOT NULL DEFAULT 0,
    "ticketsUsed" INTEGER NOT NULL DEFAULT 0,
    "suspended" BOOLEAN NOT NULL DEFAULT false,
    "exempt" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationLicense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LicenseLedger" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" "LicenseLedgerType" NOT NULL,
    "ticketsDelta" INTEGER NOT NULL,
    "unitRateUsdMinor" INTEGER,
    "totalUsdMinor" INTEGER,
    "currency" TEXT,
    "localAmountMinor" INTEGER,
    "exchangeRateUsed" DOUBLE PRECISION,
    "paymentStatus" TEXT NOT NULL DEFAULT 'PAID',
    "paymentMethod" TEXT,
    "note" TEXT,
    "actorId" TEXT,
    "referenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LicenseLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryHold" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "sessionToken" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "releasedAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryHold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "buyerName" TEXT NOT NULL,
    "buyerEmail" TEXT,
    "currency" TEXT NOT NULL,
    "subtotalMinor" INTEGER NOT NULL,
    "discountMinor" INTEGER NOT NULL,
    "feeMinor" INTEGER NOT NULL,
    "taxMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "baseUsdMinor" INTEGER,
    "exchangeRateUsed" DOUBLE PRECISION,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "attendeeId" TEXT,
    "purpose" TEXT NOT NULL,
    "policyVersion" TEXT NOT NULL DEFAULT 'v1',
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "responseJson" JSONB NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExchangeRate_currencyCode_key" ON "ExchangeRate"("currencyCode");
CREATE INDEX "TicketLicensePackage_active_sortOrder_idx" ON "TicketLicensePackage"("active", "sortOrder");
CREATE INDEX "TicketRateTier_active_minTickets_idx" ON "TicketRateTier"("active", "minTickets");
CREATE UNIQUE INDEX "OrganizationLicense_organizationId_key" ON "OrganizationLicense"("organizationId");
CREATE INDEX "LicenseLedger_organizationId_createdAt_idx" ON "LicenseLedger"("organizationId", "createdAt");
CREATE INDEX "LicenseLedger_paymentStatus_idx" ON "LicenseLedger"("paymentStatus");
CREATE INDEX "InventoryHold_eventId_categoryId_expiresAt_idx" ON "InventoryHold"("eventId", "categoryId", "expiresAt");
CREATE INDEX "InventoryHold_expiresAt_releasedAt_consumedAt_idx" ON "InventoryHold"("expiresAt", "releasedAt", "consumedAt");
CREATE UNIQUE INDEX "Invoice_invoiceNumber_key" ON "Invoice"("invoiceNumber");
CREATE UNIQUE INDEX "Invoice_orderId_key" ON "Invoice"("orderId");
CREATE INDEX "Invoice_organizationId_issuedAt_idx" ON "Invoice"("organizationId", "issuedAt");
CREATE INDEX "Invoice_eventId_idx" ON "Invoice"("eventId");
CREATE INDEX "ConsentRecord_userId_idx" ON "ConsentRecord"("userId");
CREATE INDEX "ConsentRecord_attendeeId_idx" ON "ConsentRecord"("attendeeId");
CREATE UNIQUE INDEX "IdempotencyKey_key_key" ON "IdempotencyKey"("key");
CREATE INDEX "IdempotencyKey_expiresAt_idx" ON "IdempotencyKey"("expiresAt");
