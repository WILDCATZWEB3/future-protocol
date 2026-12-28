#!/usr/bin/env bash
# Builds future_launchpad with the mainnet DEX addresses into target/mainnet,
# leaving the Devnet binary in target/deploy untouched.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=target/mainnet
mkdir -p "$OUT"
cargo-build-sbf --manifest-path programs/future_launchpad/Cargo.toml --features mainnet --sbf-out-dir "$OUT"
# The program keypair for a real deploy is supplied separately.
rm -f "$OUT/future_launchpad-keypair.json"
echo "Built $OUT/future_launchpad.so ($(wc -c < "$OUT/future_launchpad.so" | tr -d ' ') bytes)"
sha256sum "$OUT/future_launchpad.so"
