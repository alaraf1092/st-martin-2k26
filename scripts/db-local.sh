#!/usr/bin/env bash
# Starts a throwaway PostgreSQL 16 cluster and applies the Supabase stub + all migrations.
# Usage: scripts/db-local.sh [port]   (default 54329). Prints the connection string.
set -euo pipefail
PORT="${1:-54329}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
DATA="${TMPDIR:-/tmp}/stm-pg-$PORT"
if [ -f "$DATA/postmaster.pid" ]; then runuser -u "$(stat -c %U "$DATA")" -- "$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; fi
rm -rf "$DATA"
RUN=()
if [ "$(id -u)" = "0" ]; then  # postgres refuses to run as root (e.g. in CI containers)
  PGOS_USER="$(id -un postgres 2>/dev/null || echo nobody)"
  mkdir -p "$DATA" && chown "$PGOS_USER" "$DATA"
  RUN=(runuser -u "$PGOS_USER" --)
fi
"${RUN[@]}" "$PGBIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"${RUN[@]}" "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $DATA -c listen_addresses=localhost" -l "$DATA/log" -w start >/dev/null
export PGHOST=localhost PGPORT="$PORT" PGUSER=postgres
createdb stm
psql -q -v ON_ERROR_STOP=1 -d stm -f "$ROOT/tests/db/supabase_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 -d stm -f "$f" >/dev/null || { echo "FAILED: $f"; exit 1; }
done
echo "postgres://postgres@localhost:$PORT/stm"
