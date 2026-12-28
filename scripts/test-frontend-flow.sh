#!/usr/bin/env bash
# Browser flow test: local validator, API, indexer and the built frontend.
set -euo pipefail
cd "$(dirname "$0")/.."
bash scripts/fetch-fixtures.sh
[ -f target/deploy/future_launchpad.so ] || anchor build --provider.cluster devnet

WORK=$(mktemp -d /tmp/future-launchpad-XXXX)
RPC=http://127.0.0.1:18899
F=tests/fixtures
solana-keygen new --no-bip39-passphrase --silent -o "$WORK/admin.json" >/dev/null
ADMIN=$(solana-keygen pubkey "$WORK/admin.json")
PROGRAM_ID=7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC

solana-test-validator --ledger "$WORK/ledger" --reset --quiet --rpc-port 18899 --faucet-port 19900 \
  --mint "$ADMIN" \
  --upgradeable-program "$PROGRAM_ID" target/deploy/future_launchpad.so "$ADMIN" \
  --bpf-program metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s $F/mpl_token_metadata.so \
  --bpf-program DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb $F/raydium_cpmm.so \
  --bpf-program cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG $F/meteora_damm_v2.so \
  --account 5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy $F/raydium_config.json \
  --account 3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy $F/raydium_fee.json \
  --account 9m3uWcWo37E7eUz9MQubmx28H3PUrir7FfLyQfZzADY $F/meteora_config.json \
  > "$WORK/validator.log" 2>&1 &
VPID=$!
trap 'kill $VPID 2>/dev/null || true; wait $VPID 2>/dev/null || true; rm -rf "$WORK"' EXIT

for _ in $(seq 1 60); do
  if solana -u "$RPC" slot >/dev/null 2>&1; then break; fi
  kill -0 $VPID 2>/dev/null || { cat "$WORK/validator.log"; exit 1; }
  sleep 1
done

BIN=$(dirname "$(command -v initdb || ls /usr/lib/postgresql/*/bin/initdb | tail -1)")
PGPORT_T=${TEST_PG_PORT:-55434}
"$BIN/initdb" -D "$WORK/pg" -U future --auth=trust >/dev/null
"$BIN/pg_ctl" -D "$WORK/pg" -o "-p $PGPORT_T -k $WORK -c listen_addresses=127.0.0.1 -c fsync=off" -l "$WORK/pg.log" -w start >/dev/null
trap '"$BIN/pg_ctl" -D "$WORK/pg" -m immediate stop >/dev/null 2>&1 || true; kill $VPID 2>/dev/null || true; wait $VPID 2>/dev/null || true; rm -rf "$WORK"' EXIT
"$BIN/createdb" -h 127.0.0.1 -p "$PGPORT_T" -U future future_test
export TEST_DATABASE_URL="postgresql://future@127.0.0.1:$PGPORT_T/future_test"
DATABASE_URL="$TEST_DATABASE_URL" pnpm --silent --filter @future/backend exec prisma migrate deploy --schema prisma/schema.prisma >/dev/null
pnpm --silent db:generate >/dev/null
export TEST_RPC="$RPC" TEST_ADMIN="$WORK/admin.json" TEST_USER="$WORK/user.json"
pnpm --silent --filter @future/tests exec tsx local-setup.ts

export DATABASE_URL="$TEST_DATABASE_URL" SOLANA_NETWORK=localnet SOLANA_RPC_URL="$RPC" SOLANA_WS_URL=ws://127.0.0.1:18900
export BACKEND_PORT=4010 BACKEND_URL=http://localhost:4010 FRONTEND_URL=http://localhost:3010 CORS_ORIGINS=http://localhost:3010
export ADMIN_WALLETS="$ADMIN" RATE_LIMIT_MAX=5000 LAUNCH_RATE_LIMIT_MAX=100 AUTH_RATE_LIMIT_MAX=100 LOG_LEVEL=warn
export GRADUATION_WORKER_ENABLED=true GRADUATION_CRANK_KEYPAIR_PATH="$WORK/admin.json" GRADUATION_INTERVAL_MS=2000 INDEXER_HEALTH_PORT=4110 INDEXER_RECONCILE_INTERVAL_MS=5000
export NEXT_PUBLIC_SOLANA_NETWORK=localnet NEXT_PUBLIC_SOLANA_RPC_URL="$RPC" NEXT_PUBLIC_BACKEND_URL=http://localhost:4010 NEXT_TELEMETRY_DISABLED=1

pnpm --silent build:services >/dev/null
(cd backend && exec node dist/main.mjs) > "$WORK/backend.log" 2>&1 & BPID=$!
(cd indexer && exec node dist/main.mjs) > "$WORK/indexer.log" 2>&1 & IPID=$!
(cd frontend && PORT=3010 exec node node_modules/next/dist/bin/next start) > "$WORK/frontend.log" 2>&1 & FPID=$!
trap 'kill $BPID $IPID $FPID 2>/dev/null || true; "$BIN/pg_ctl" -D "$WORK/pg" -m immediate stop >/dev/null 2>&1 || true; kill $VPID 2>/dev/null || true; wait $VPID 2>/dev/null || true; rm -rf "$WORK"' EXIT
for _ in $(seq 1 60); do
  curl -sf http://localhost:4010/api/health >/dev/null && curl -sf -o /dev/null http://localhost:3010/ && break
  sleep 1
done
E2E_BASE_URL=http://localhost:3010 E2E_API_URL=http://localhost:4010 node frontend/e2e/flow.mjs || { tail -n 20 "$WORK/backend.log" "$WORK/indexer.log"; exit 1; }
if [ -n "${E2E_RESPONSIVE:-}" ]; then E2E_BASE_URL=http://localhost:3010 E2E_API_URL=http://localhost:4010 node frontend/e2e/responsive.mjs; fi
