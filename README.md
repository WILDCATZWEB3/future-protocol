# FUTURE

Solana token launchpad with bonding curves, Meteora or Raydium graduation, and a mandatory `TURE` ticker suffix.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [CHECKLIST.md](CHECKLIST.md).

## Requirements

- Node.js 22+ and pnpm 10
- Rust 1.85
- Solana CLI 2.x or newer
- Anchor CLI 0.31.1
- PostgreSQL 15+

## Commands

```bash
pnpm install
cp .env.example .env
docker compose up -d postgres   # or point DATABASE_URL at your own PostgreSQL
pnpm db:migrate      # apply database migrations

pnpm build:program   # compile the Anchor program and generate the IDL
pnpm idl             # regenerate the IDL and TypeScript types
pnpm test:rust       # Rust unit tests
pnpm test:shared     # shared package tests
pnpm simulate        # bonding curve simulation
pnpm test:program    # integration tests on a local validator
pnpm test:services   # backend and indexer tests
pnpm test:integration # indexer, API and graduation on a local validator
pnpm test            # all tests except the integration run

pnpm dev:backend     # API on http://localhost:4000
pnpm dev:indexer     # indexer and graduation worker
pnpm indexer:reconcile
pnpm indexer:rebuild
pnpm build:services  # production build of backend and indexer
pnpm start:backend
pnpm start:indexer

pnpm deploy:devnet   # deploy to Devnet with .devnet-keys/deployer.json
pnpm smoke:devnet    # Devnet smoke test: config, launch, buy, sell
```

Program ID: `7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC`

The contract has not been audited.
