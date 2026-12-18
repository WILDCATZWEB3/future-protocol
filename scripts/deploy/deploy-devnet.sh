#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT_DIR"

echo "Checking Devnet SOL balance..."
solana balance --url devnet
anchor build
anchor deploy --provider.cluster devnet
echo "Deployed to Solana Devnet. Update .env with printed program IDs."
