#!/usr/bin/env bash
# Deploys future_launchpad to Solana Devnet using the gitignored deployer keypair.
set -euo pipefail
cd "$(dirname "$0")/.."
KEYS=.devnet-keys
mkdir -p "$KEYS" target/deploy
[ -f "$KEYS/deployer.json" ] || solana-keygen new --no-bip39-passphrase --silent -o "$KEYS/deployer.json"
[ -f "$KEYS/program.json" ] || { echo "Missing $KEYS/program.json for program 7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC"; exit 1; }
cp "$KEYS/program.json" target/deploy/future_launchpad-keypair.json
anchor build --provider.cluster devnet
DEPLOYER=$(solana-keygen pubkey "$KEYS/deployer.json")
echo "Deployer $DEPLOYER balance: $(solana balance "$DEPLOYER" --url devnet)"
solana program deploy target/deploy/future_launchpad.so \
  --program-id "$KEYS/program.json" --keypair "$KEYS/deployer.json" \
  --upgrade-authority "$KEYS/deployer.json" --url devnet
