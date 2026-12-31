#!/usr/bin/env bash
# ==============================================================================
# Evlentia — MySQL 8+ / MariaDB 10.6+ Hosting Migration & Seed Script
# Usage:
#   ./scripts/seed-mysql.sh                 # Uses DB_MODE from .env (default: remote)
#   ./scripts/seed-mysql.sh remote          # Force remote hosting MySQL
#   ./scripts/seed-mysql.sh local           # Force local MySQL
#
# Required in .env (for remote):
#   DATABASE_URL_REMOTE_MYSQL=mysql://USER:PASS@HOST:3306/evlentia
#   SEED_ADMIN_EMAIL=admin@yourdomain.com
#   SEED_ADMIN_PASSWORD=YourStrongPassword123!
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

export DB_PROVIDER="mysql"
export DB_MODE="${1:-${DB_MODE:-remote}}"
export DB_SSL="${DB_SSL:-auto}"

echo "=================================================="
echo "  Evlentia — MySQL Deploy & Seed"
echo "  Mode: $DB_MODE (SSL: $DB_SSL)"
echo "=================================================="

echo "→ 1/4 Verifying PostgreSQL / MySQL schema parity..."
./scripts/check-schema-parity.sh

echo "→ 2/4 Generating MySQL Prisma Client..."
pnpm --filter @eventora/db exec prisma generate --schema=prisma/schema.mysql.prisma

echo "→ 3/4 Syncing MySQL schema to target database..."
pnpm --filter @eventora/db exec prisma db push --schema=prisma/schema.mysql.prisma

echo "→ 4/4 Running idempotent seed (Super Admin, FX rates, license tiers/packages, settings)..."
pnpm --filter @eventora/db seed

echo ""
echo "✓ MySQL deployment and seed completed successfully!"
