#!/usr/bin/env bash
# Runs the program integration tests against the mainnet build, using the
# current mainnet Meteora, Raydium and Metaplex binaries on a local validator.
set -euo pipefail
cd "$(dirname "$0")/.."
RPC_MAIN=${MAINNET_RPC_URL:-https://api.mainnet-beta.solana.com}
F=tests/fixtures/mainnet
mkdir -p "$F"
prog() { [ -s "$F/$2" ] || solana program dump "$1" "$F/$2" --url "$RPC_MAIN"; }
acct() { [ -s "$F/$2" ] || solana account "$1" --output json -o "$F/$2" --url "$RPC_MAIN" >/dev/null; }
prog metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s mpl_token_metadata.so
prog CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C raydium_cpmm.so
prog cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG meteora_damm_v2.so
acct D4FPEruKEHrG5TenZ2mpDGEfu1iUvTiqBxvpU8HLBvC2 raydium_config.json
acct DNXgeM9EiiaAbaWvwjHj9fQQLAX5ZsfHyvmYUNRAdNC8 raydium_fee.json
acct 9m3uWcWo37E7eUz9MQubmx28H3PUrir7FfLyQfZzADY meteora_config.json

SO=${MAINNET_SO:-target/mainnet/future_launchpad.so}
[ -f "$SO" ] || bash scripts/build-mainnet.sh
[ -f target/idl/future_launchpad.json ] || anchor idl build -o target/idl/future_launchpad.json

WORK=$(mktemp -d /tmp/future-mainnet-XXXX)
RPC=http://127.0.0.1:18899
solana-keygen new --no-bip39-passphrase --silent -o "$WORK/admin.json" >/dev/null
ADMIN=$(solana-keygen pubkey "$WORK/admin.json")
PROGRAM_ID=$(node -p "require('./target/idl/future_launchpad.json').address")

solana-test-validator --ledger "$WORK/ledger" --reset --quiet --rpc-port 18899 --faucet-port 19900 \
  --mint "$ADMIN" \
  --upgradeable-program "$PROGRAM_ID" "$SO" "$ADMIN" \
  --bpf-program metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s $F/mpl_token_metadata.so \
  --bpf-program CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C $F/raydium_cpmm.so \
  --bpf-program cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG $F/meteora_damm_v2.so \
  --account D4FPEruKEHrG5TenZ2mpDGEfu1iUvTiqBxvpU8HLBvC2 $F/raydium_config.json \
  --account DNXgeM9EiiaAbaWvwjHj9fQQLAX5ZsfHyvmYUNRAdNC8 $F/raydium_fee.json \
  --account 9m3uWcWo37E7eUz9MQubmx28H3PUrir7FfLyQfZzADY $F/meteora_config.json \
  > "$WORK/validator.log" 2>&1 &
VPID=$!
trap 'kill $VPID 2>/dev/null || true; wait $VPID 2>/dev/null || true; rm -rf "$WORK"' EXIT

for _ in $(seq 1 60); do
  if solana -u "$RPC" slot >/dev/null 2>&1; then break; fi
  kill -0 $VPID 2>/dev/null || { cat "$WORK/validator.log"; exit 1; }
  sleep 1
done

TEST_CLUSTER=mainnet TEST_RPC="$RPC" TEST_ADMIN="$WORK/admin.json" pnpm --filter @future/tests test
