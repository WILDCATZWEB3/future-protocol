#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT_DIR"

pkill -f solana-test-validator || true
rm -rf /tmp/future-test-ledger

solana-test-validator \
  --ledger /tmp/future-test-ledger \
  --bpf-program 3r5AajVLvu82sjEMCbqa96ZFZS2p7EZPuk33PrTTMFgR target/deploy/future_core.so \
  --bpf-program Efg3mSuzrYvzNwVtFK82pNi4K69XuHSVMERT2T1EYVrb target/deploy/future_vault.so \
  --bpf-program 82hGPm8XhBur7nYKAGkw4aNeUayKsutAKLGEz4k3xoC9 target/deploy/future_registry.so \
  --reset --quiet > /tmp/future-validator.log 2>&1 &
VAL_PID=$!
trap "kill $VAL_PID 2>/dev/null || true" EXIT

for i in $(seq 1 30); do
  if solana -u http://127.0.0.1:8899 slot >/dev/null 2>&1; then
    echo "Local validator ready at slot $(solana -u http://127.0.0.1:8899 slot)"
    break
  fi
  sleep 1
done

pnpm test:integration
