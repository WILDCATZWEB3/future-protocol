# Deployment Guide

## Localnet
Run `bash scripts/deploy/deploy-local.sh` to start `solana-test-validator` with all three compiled SBF programs and execute the full 24-case integration suite.

## Solana Devnet
1. Ensure `~/.config/solana/id.json` has >= 6 SOL on Devnet (`solana airdrop 2 --url devnet`).
2. Run `bash scripts/deploy/deploy-devnet.sh`.
3. Update `NEXT_PUBLIC_FUTURE_*_PROGRAM_ID` and `FUTURE_*_PROGRAM_ID` in `.env` and your hosting environment with the deployed Devnet addresses.
4. Run `bash scripts/initialize/init-protocol.sh`.

## Mainnet-Beta
Do NOT deploy to Mainnet-Beta without an independent smart contract audit, hardware/multisig upgrade authority, and production key management.
