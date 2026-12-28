#!/usr/bin/env bash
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
NODE_ENV=test TEST_RPC="$RPC" TEST_ADMIN="$WORK/admin.json" pnpm --filter @future/indexer test:integration
