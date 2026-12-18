# FUTURE Protocol

**Own What Comes Next.**

FUTURE is programmable future-asset infrastructure on Solana built around the **FSA-1 (Future State Asset Standard)**. It enables developers, protocols, and users to create, hold, transfer, and settle digital claims whose execution depends on verifiable future conditions and branching outcomes.

## Workspace Layout

- `programs/future_core` — Core FSA-1 lifecycle, branching condition engine, claims, settlement receipts
- `programs/future_vault` — Program-controlled SPL Token / Token-2022 collateral vaults and conservation invariants
- `programs/future_registry` — Onchain standard registry, condition adapters, settlement types, two-step governance
- `crates/future_types` — Shared enums, bounds, and checked integer basis-point math
- `crates/future_conditions` — Deterministic condition node & combinator evaluation engine
- `sdk/typescript` — Standalone `@future-protocol/sdk` package
- `backend/api` — Fastify + TypeScript REST API, Prisma + PostgreSQL (18 models), OpenAPI docs, Solana RPC indexer
- `app/web` — Next.js App Router frontend with Phantom & Solflare Wallet Standard integration
- `tests/` — 24-case onchain integration & security invariant test suite
- `docs/` — FSA-1 standard + JSON Schema, architecture, security threat model, deployment guides

## Quickstart (Local Development)

```bash
# 1. Check installed tools
pnpm check:tools

# 2. Configure environment
cp .env.example .env

# 3. Build Solana programs (Anchor + Rust)
pnpm build:programs
pnpm test:rust

# 4. Install Node workspace dependencies & build SDK
pnpm install
pnpm build:sdk
pnpm test:sdk

# 5. Initialize PostgreSQL schema & build/test API
pnpm db:generate
pnpm --filter @future-protocol/api db:push
pnpm build:api
pnpm test:api

# 6. Build frontend
pnpm build:web

# 7. Run full 24-case local validator integration suite
pnpm deploy:local
```

## Program IDs (Localnet Generated)

- `future_core`: `3r5AajVLvu82sjEMCbqa96ZFZS2p7EZPuk33PrTTMFgR`
- `future_vault`: `Efg3mSuzrYvzNwVtFK82pNi4K69XuHSVMERT2T1EYVrb`
- `future_registry`: `82hGPm8XhBur7nYKAGkw4aNeUayKsutAKLGEz4k3xoC9`

See `docs/DEPLOYMENT.md` for Devnet deployment instructions and `docs/THREAT_MODEL.md` for security review items prior to any Mainnet deployment.
