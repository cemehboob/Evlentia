-- Add effective start/end dates to TicketLicensePackage and TicketRateTier
-- NULL endDate means the rate/package is currently active (open-ended).

ALTER TABLE "TicketLicensePackage"
  ADD COLUMN "startDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "endDate" TIMESTAMP(3);

CREATE INDEX "TicketLicensePackage_active_startDate_endDate_idx"
  ON "TicketLicensePackage"("active", "startDate", "endDate");

ALTER TABLE "TicketRateTier"
  ADD COLUMN "startDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "endDate" TIMESTAMP(3);

CREATE INDEX "TicketRateTier_active_startDate_endDate_idx"
  ON "TicketRateTier"("active", "startDate", "endDate");
