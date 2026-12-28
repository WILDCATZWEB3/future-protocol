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

TEST_RPC="$RPC" TEST_ADMIN="$WORK/admin.json" pnpm --filter @future/tests test
