#!/usr/bin/env bash
# ==============================================================================
# Evlentia — PostgreSQL Hosting Migration & Seed Script
# Usage:
#   ./scripts/seed-postgres.sh              # Uses DB_MODE from .env (default: remote)
#   ./scripts/seed-postgres.sh remote       # Force remote hosting PostgreSQL
#   ./scripts/seed-postgres.sh local        # Force local PostgreSQL
#
# Required in .env (for remote):
#   DATABASE_URL_REMOTE_POSTGRES=postgresql://USER:PASS@HOST:5432/evlentia?sslmode=require
#   SEED_ADMIN_EMAIL=admin@yourdomain.com
#   SEED_ADMIN_PASSWORD=YourStrongPassword123!
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

export DB_PROVIDER="postgresql"
export DB_MODE="${1:-${DB_MODE:-remote}}"
export DB_SSL="${DB_SSL:-auto}"

echo "=================================================="
echo "  Evlentia — PostgreSQL Deploy & Seed"
echo "  Mode: $DB_MODE (SSL: $DB_SSL)"
echo "=================================================="

echo "→ 1/3 Generating PostgreSQL Prisma Client..."
pnpm --filter @eventora/db exec prisma generate

echo "→ 2/3 Applying forward PostgreSQL migrations..."
pnpm --filter @eventora/db exec prisma migrate deploy

echo "→ 3/3 Running idempotent seed (Super Admin, FX rates, license tiers/packages, settings)..."
pnpm --filter @eventora/db seed

echo ""
echo "✓ PostgreSQL deployment and seed completed successfully!"
