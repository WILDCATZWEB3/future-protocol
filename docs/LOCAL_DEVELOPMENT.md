# Local Development Guide

## Prerequisites
- Rust 1.85+ (`rustup`), Solana Agave CLI 2.1+, Anchor CLI 0.31.1
- Node.js 22+, pnpm 10+, PostgreSQL 17+

## Step-by-Step (macOS / Linux)
1. `cp .env.example .env`
2. `pnpm install`
3. `pnpm build:programs && pnpm test:rust`
4. `pnpm build:sdk && pnpm test:sdk`
5. `pnpm db:generate && pnpm --filter @future-protocol/api db:push`
6. `pnpm build:api && pnpm test:api`
7. `pnpm build:web`
8. Start local validator & run 24-case suite: `pnpm deploy:local`
9. Start services: `pnpm dev:api`, `pnpm dev:indexer`, `pnpm dev:web`

## Windows PowerShell Notes
Use WSL2 (Ubuntu) for `solana-test-validator` and `anchor build`, then run Node/pnpm commands inside the same WSL2 shell.
