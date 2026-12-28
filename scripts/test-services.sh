#!/usr/bin/env bash
# Runs backend and indexer tests against PostgreSQL.
# Uses TEST_DATABASE_URL when set, otherwise starts a throwaway local cluster.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${TEST_DATABASE_URL:-}" ]; then
  BIN=$(dirname "$(command -v initdb || ls /usr/lib/postgresql/*/bin/initdb | tail -1)")
  WORK=$(mktemp -d /tmp/future-test-pg-XXXX)
  PORT=${TEST_PG_PORT:-55433}
  "$BIN/initdb" -D "$WORK/data" -U future --auth=trust >/dev/null
  "$BIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=127.0.0.1 -c fsync=off" -l "$WORK/log" -w start >/dev/null
  trap '"$BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
  "$BIN/createdb" -h 127.0.0.1 -p "$PORT" -U future future_test
  export TEST_DATABASE_URL="postgresql://future@127.0.0.1:$PORT/future_test"
fi

export NODE_ENV=test
DATABASE_URL="$TEST_DATABASE_URL" pnpm --silent --filter @future/backend exec prisma migrate deploy --schema prisma/schema.prisma >/dev/null
pnpm --silent db:generate >/dev/null

case "${1:-all}" in
  backend) pnpm --filter @future/backend test ;;
  indexer) pnpm --filter @future/indexer test ;;
  all) pnpm --filter @future/backend test && pnpm --filter @future/indexer test ;;
  *) echo "usage: $0 [backend|indexer|all]"; exit 2 ;;
esac
