# FUTURE

Solana token launchpad with bonding curves, Meteora or Raydium graduation, and a mandatory `TURE` ticker suffix.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [CHECKLIST.md](CHECKLIST.md).

## Requirements

- Node.js 22+ and pnpm 10
- Rust 1.85
- Solana CLI 2.x or newer
- Anchor CLI 0.31.1

## Commands

```bash
pnpm install
cp .env.example .env

pnpm build:program   # compile the Anchor program and generate the IDL
pnpm idl             # regenerate the IDL and TypeScript types
pnpm test:rust       # Rust unit tests
pnpm test:shared     # shared package tests
pnpm simulate        # bonding curve simulation
pnpm test:program    # integration tests on a local validator
pnpm test            # all of the above tests

pnpm deploy:devnet   # deploy to Devnet with .devnet-keys/deployer.json
pnpm smoke:devnet    # Devnet smoke test: config, launch, buy, sell
```

Program ID: `7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC`

The contract has not been audited.
