#!/usr/bin/env bash
set -euo pipefail

# Verifies that PostgreSQL and MySQL Prisma schemas stay in exact parity
# (differing only on the datasource provider line).
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PG_SCHEMA="$ROOT_DIR/packages/db/prisma/schema.prisma"
MYSQL_SCHEMA="$ROOT_DIR/packages/db/prisma/schema.mysql.prisma"

if ! diff -u <(sed 's/provider = "postgresql"/provider = "mysql"/' "$PG_SCHEMA") "$MYSQL_SCHEMA"; then
  echo ""
  echo "❌ Schema drift detected between schema.prisma and schema.mysql.prisma!"
  echo "   Keep both schemas in sync before committing."
  exit 1
fi

echo "✓ Prisma PostgreSQL and MySQL schemas are in exact parity."
