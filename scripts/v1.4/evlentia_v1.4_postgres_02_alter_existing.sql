-- Evlentia v1.4: add new values to EXISTING enums (PostgreSQL). Names are assumed: check schema.prisma.
-- A type that is not found is reported as SKIPPED and nothing is changed. Enum values cannot be removed easily.
DO $$ BEGIN
  IF to_regtype('"OrderStatus"') IS NOT NULL THEN ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'PENDING_VERIFICATION';
  ELSE RAISE NOTICE 'SKIPPED: type OrderStatus not found (PENDING_VERIFICATION)'; END IF;
END $$;
DO $$ BEGIN
  IF to_regtype('"MembershipRole"') IS NOT NULL THEN ALTER TYPE "MembershipRole" ADD VALUE IF NOT EXISTS 'FINANCE';
  ELSE RAISE NOTICE 'SKIPPED: type MembershipRole not found (FINANCE)'; END IF;
END $$;
DO $$ BEGIN
  IF to_regtype('"MembershipRole"') IS NOT NULL THEN ALTER TYPE "MembershipRole" ADD VALUE IF NOT EXISTS 'GATE_STAFF';
  ELSE RAISE NOTICE 'SKIPPED: type MembershipRole not found (GATE_STAFF)'; END IF;
END $$;
DO $$ BEGIN
  IF to_regtype('"SessionAudience"') IS NOT NULL THEN ALTER TYPE "SessionAudience" ADD VALUE IF NOT EXISTS 'MOBILE';
  ELSE RAISE NOTICE 'SKIPPED: type SessionAudience not found (MOBILE)'; END IF;
END $$;
DO $$ BEGIN
  IF to_regtype('"TicketStatus"') IS NOT NULL THEN ALTER TYPE "TicketStatus" ADD VALUE IF NOT EXISTS 'TRANSFERRED';
  ELSE RAISE NOTICE 'SKIPPED: type TicketStatus not found (TRANSFERRED)'; END IF;
END $$;
