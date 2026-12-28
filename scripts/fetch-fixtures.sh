#!/usr/bin/env bash
# Downloads the Devnet programs and DEX configs used by the local test validator.
set -euo pipefail
cd "$(dirname "$0")/.."
F=tests/fixtures
mkdir -p "$F"
prog() { [ -s "$F/$2" ] || solana program dump "$1" "$F/$2" --url devnet; }
acct() { [ -s "$F/$2" ] || solana account "$1" --output json -o "$F/$2" --url devnet >/dev/null; }
prog metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s mpl_token_metadata.so
prog DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb raydium_cpmm.so
prog cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG meteora_damm_v2.so
acct 5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy raydium_config.json
acct 3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy raydium_fee.json
acct 9m3uWcWo37E7eUz9MQubmx28H3PUrir7FfLyQfZzADY meteora_config.json
