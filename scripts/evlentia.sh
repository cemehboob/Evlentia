#!/usr/bin/env bash
set -euo pipefail

# Evlentia Local Runner — supports DB_MODE=(local|remote) and DB_PROVIDER=(postgresql|mysql)
EVLENTIA_DIR="${EVLENTIA_DIR:-/Users/ejazmehboob/projects/Evlentia}"
export PATH="/Users/ejazmehboob/.nvm/versions/node/v24.19.0/bin:/Applications/Postgres.app/Contents/Versions/latest/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"

# Load .env to inspect DB_PROVIDER and DB_MODE
if [[ -f "$EVLENTIA_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$EVLENTIA_DIR/.env"
  set +a
fi

DB_PROVIDER="${DB_PROVIDER:-postgresql}"
DB_MODE="${DB_MODE:-local}"

PID_DIR="$EVLENTIA_DIR/.data/pids"
LOG_DIR="$EVLENTIA_DIR/.data/logs"
PG_DATA="$EVLENTIA_DIR/.data/postgres"
mkdir -p "$PID_DIR" "$LOG_DIR"

is_running() {
  local pidfile="$PID_DIR/$1.pid"
  if [[ -f "$pidfile" ]]; then
    local pid
    pid=$(cat "$pidfile" 2>/dev/null || true)
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

check_database() {
  if [[ "$DB_MODE" == "remote" ]]; then
    echo "✓ Remote database mode ($DB_PROVIDER) — skipping local database startup"
    return 0
  fi

  if [[ "$DB_PROVIDER" == "mysql" ]]; then
    if lsof -ti :3306 >/dev/null 2>&1; then
      echo "✓ Local MySQL already running (port 3306)"
    else
      echo "⚠ Local MySQL is not listening on port 3306. Start MySQL first (e.g. brew services start mysql)."
    fi
    return 0
  fi

  # Local PostgreSQL: prefer running Postgres.app / system Postgres on port 5432
  if pg_isready -h localhost -p 5432 >/dev/null 2>&1; then
    echo "✓ Local PostgreSQL running (port 5432)"
  elif [[ -d "$PG_DATA" ]]; then
    if pg_ctl -D "$PG_DATA" status >/dev/null 2>&1; then
      echo "✓ Fallback PostgreSQL already running (port 5433)"
    else
      echo "→ Starting fallback PostgreSQL (port 5433)..."
      pg_ctl -D "$PG_DATA" -l "$EVLENTIA_DIR/.data/postgres.log" -o "-p 5433 -k /tmp" start >/dev/null
      echo "✓ Fallback PostgreSQL started"
    fi
  else
    echo "⚠ PostgreSQL is not running on port 5432. Start Postgres.app and try again."
  fi
}

start_service() {
  local name="$1"
  local workdir="$2"
  local port="$3"
  shift 3

  if is_running "$name"; then
    echo "✓ $name already running (PID $(cat "$PID_DIR/$name.pid"))"
    return 0
  fi

  if [[ "$port" != "0" ]] && lsof -ti :"$port" >/dev/null 2>&1; then
    echo "✓ $name already listening on port $port"
    return 0
  fi

  echo "→ Starting $name..."
  (
    cd "$workdir"
    nohup "$@" >"$LOG_DIR/$name.log" 2>&1 &
    echo $! >"$PID_DIR/$name.pid"
  )
}

wait_for_url() {
  local label="$1"
  local url="$2"
  for _ in $(seq 1 30); do
    if curl -sS -o /dev/null -m 1 "$url" 2>/dev/null; then
      echo "✓ $label ready ($url)"
      return 0
    fi
    sleep 0.5
  done
  echo "⚠ $label did not respond yet — check $LOG_DIR"
}

cmd_start() {
  echo "========================================="
  echo "  Evlentia — Starting Application"
  echo "  Database: $DB_PROVIDER ($DB_MODE)"
  echo "========================================="
  check_database

  # Build once if dist/.next folders are missing
  if [[ ! -f "$EVLENTIA_DIR/apps/api/dist/main.js" ]]; then
    echo "→ Building API..."
    (cd "$EVLENTIA_DIR/apps/api" && npx tsc -p tsconfig.build.json)
  fi
  if [[ ! -f "$EVLENTIA_DIR/apps/worker/dist/main.js" ]]; then
    echo "→ Building Worker..."
    (cd "$EVLENTIA_DIR/apps/worker" && npx tsc -p tsconfig.json)
  fi
  if [[ ! -d "$EVLENTIA_DIR/apps/web/.next" ]]; then
    echo "→ Building Web app..."
    (cd "$EVLENTIA_DIR/apps/web" && npx next build)
  fi
  if [[ ! -d "$EVLENTIA_DIR/apps/admin/.next" ]]; then
    echo "→ Building Admin portal..."
    (cd "$EVLENTIA_DIR/apps/admin" && npx next build)
  fi
  if [[ ! -d "$EVLENTIA_DIR/apps/organizer/.next" ]]; then
    echo "→ Building Organizer portal..."
    (cd "$EVLENTIA_DIR/apps/organizer" && npx next build)
  fi

  local PUBLIC_PORT="${PORT:-3000}"
  start_service "api" "$EVLENTIA_DIR/apps/api" 4000 node --enable-source-maps dist/main.js
  start_service "worker" "$EVLENTIA_DIR/apps/worker" 0 node --enable-source-maps dist/main.js
  start_service "admin" "$EVLENTIA_DIR/apps/admin" 3001 npx next start --hostname 127.0.0.1 --port 3001
  start_service "organizer" "$EVLENTIA_DIR/apps/organizer" 3002 npx next start --hostname 127.0.0.1 --port 3002
  start_service "web" "$EVLENTIA_DIR/apps/web" "$PUBLIC_PORT" npx next start --port "$PUBLIC_PORT"

  wait_for_url "API" "http://127.0.0.1:4000/api/v1/health"
  wait_for_url "Admin Portal" "http://127.0.0.1:3001/admin"
  wait_for_url "Organizer Portal" "http://127.0.0.1:3002/organizer"
  wait_for_url "Evlentia Unified Gateway" "http://localhost:${PUBLIC_PORT}"

  echo ""
  echo "All Evlentia services are running on ONE unified URL ($DB_PROVIDER / $DB_MODE):"
  echo "  • End-User Portal:   http://localhost:${PUBLIC_PORT}"
  echo "  • Organizer Portal:  http://localhost:${PUBLIC_PORT}/organizer"
  echo "  • Admin Portal:      http://localhost:${PUBLIC_PORT}/admin"
  echo "  • Sandbox Mailbox:   http://localhost:${PUBLIC_PORT}/dev/mailbox"
  echo "  • API Swagger Docs:  http://localhost:${PUBLIC_PORT}/api/docs"
  echo ""
  echo "Logs: $LOG_DIR"
}

stop_service() {
  local name="$1"
  local port="$2"
  local pidfile="$PID_DIR/$name.pid"
  if [[ -f "$pidfile" ]]; then
    local pid
    pid=$(cat "$pidfile" 2>/dev/null || true)
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      echo "✓ Stopped $name (PID $pid)"
    fi
    rm -f "$pidfile"
  fi
  if [[ "$port" != "0" ]]; then
    local pids
    pids=$(lsof -ti :"$port" 2>/dev/null || true)
    if [[ -n "$pids" ]]; then
      echo "$pids" | xargs kill 2>/dev/null || true
      echo "✓ Freed port $port ($name)"
    fi
  fi
}

cmd_stop() {
  echo "Stopping Evlentia services..."
  stop_service "web" 3000
  stop_service "admin" 3001
  stop_service "organizer" 3002
  stop_service "api" 4000
  stop_service "worker" 0
  # Only stop the private fallback cluster if running; never stop Postgres.app (5432)
  if [[ -d "$PG_DATA" ]] && pg_ctl -D "$PG_DATA" status >/dev/null 2>&1; then
    pg_ctl -D "$PG_DATA" stop -m fast >/dev/null
    echo "✓ Stopped fallback PostgreSQL (5433)"
  fi
  echo "Evlentia stopped."
}

cmd_status() {
  echo "Evlentia Status (DB_PROVIDER=$DB_PROVIDER, DB_MODE=$DB_MODE):"
  if [[ "$DB_MODE" == "remote" ]]; then
    echo "  • Database:          REMOTE ($DB_PROVIDER)"
  elif [[ "$DB_PROVIDER" == "mysql" ]]; then
    if lsof -ti :3306 >/dev/null 2>&1; then
      echo "  • MySQL (3306):      RUNNING"
    else
      echo "  • MySQL (3306):      STOPPED"
    fi
  else
    if pg_isready -h localhost -p 5432 >/dev/null 2>&1; then
      echo "  • PostgreSQL (5432): RUNNING"
    else
      echo "  • PostgreSQL (5432): STOPPED"
    fi
  fi
  for pair in "API:4000" "End-User:3000" "Admin:3001" "Organizer:3002"; do
    local label="${pair%%:*}"
    local port="${pair##*:}"
    if lsof -ti :"$port" >/dev/null 2>&1; then
      echo "  • $label ($port):      RUNNING"
    else
      echo "  • $label ($port):      STOPPED"
    fi
  done
  if is_running "worker"; then
    echo "  • Worker (Outbox):   RUNNING"
  else
    echo "  • Worker (Outbox):   STOPPED (or managed externally)"
  fi
}

case "${1:-start}" in
  start) cmd_start ;;
  stop) cmd_stop ;;
  restart) cmd_stop; sleep 1; cmd_start ;;
  status) cmd_status ;;
  logs) tail -f "$LOG_DIR"/*.log ;;
  *) echo "Usage: $0 {start|stop|restart|status|logs}"; exit 1 ;;
esac
