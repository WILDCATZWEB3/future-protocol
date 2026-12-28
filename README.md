# FUTURE

Solana token launchpad with bonding curves, Meteora or Raydium graduation, and a mandatory `TURE` ticker suffix.

See [ARCHITECTURE.md](ARCHITECTURE.md), [CHECKLIST.md](CHECKLIST.md), [docs/api.md](docs/api.md), [docs/mainnet-deployment.md](docs/mainnet-deployment.md) and [docs/security-checklist.md](docs/security-checklist.md).

| Path | Contents |
| --- | --- |
| `programs/future_launchpad` | Anchor program |
| `packages/shared` | Ticker rules, curve math and IDL |
| `packages/core` | Chain client, database access, indexing and analytics |
| `backend` | Fastify API and Prisma schema |
| `indexer` | Event indexer and graduation worker |
| `frontend` | Next.js web app |
| `tests` | Program integration tests and Devnet smoke test |
| `scripts` | Build, test and deploy helpers |

Program ID: `7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC`

The smart contracts have not had an independent third-party audit.

## Setup

### Node.js and packages

Node.js 22 or newer and pnpm 10.

```bash
nvm install 22 && nvm use 22
corepack enable
corepack prepare pnpm@10.34.10 --activate
pnpm install
cp .env.example .env
```

### Rust

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup toolchain install 1.85.1
```

### Solana CLI

```bash
sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)"
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"
solana config set --url devnet
```

### Anchor

```bash
cargo install --git https://github.com/coral-xyz/anchor avm --locked --force
avm install 0.31.1
avm use 0.31.1
```

### Database and migrations

PostgreSQL 15 or newer.

```bash
docker compose up -d postgres   # or set DATABASE_URL in .env to your own instance
pnpm db:generate                # generate the Prisma client
pnpm db:migrate                 # apply migrations
pnpm db:migrate:dev             # create a new migration after editing backend/prisma/schema.prisma
```

## Smart contract

```bash
pnpm build:program   # compile the program and sync the IDL into packages/shared/idl
pnpm idl             # regenerate the IDL and TypeScript types
pnpm idl:sync        # copy an existing IDL into packages/shared/idl
```

The program uses Devnet DEX addresses by default. For mainnet, build with the `mainnet` feature:

```bash
anchor build -- --features mainnet
```

### Devnet deployment

`deploy:devnet` uses `.devnet-keys/deployer.json` and `.devnet-keys/program.json`. Fund the deployer with Devnet SOL first.

```bash
pnpm deploy:devnet
pnpm smoke:devnet    # config, launch, buy and sell; writes docs/devnet-smoke.json
```

The latest Devnet run is recorded in [docs/devnet-smoke.json](docs/devnet-smoke.json).

## Development

Run each service in its own terminal:

```bash
pnpm dev:backend     # API on http://localhost:4000
pnpm dev:indexer     # indexer and graduation worker, health on :4100
pnpm dev:frontend    # web app on http://localhost:3000
```

The frontend reads `NEXT_PUBLIC_*` values from the root `.env`.

Indexer maintenance:

```bash
pnpm indexer:reconcile   # fetch any missed program transactions
pnpm indexer:rebuild     # replay chain history into the database
```

## Tests

```bash
pnpm test:rust          # Rust unit tests
pnpm test:shared        # shared ticker and curve tests
pnpm simulate           # bonding curve simulation
pnpm test:program       # program tests on a local validator
pnpm test:backend       # API tests
pnpm test:indexer       # indexer tests
pnpm test:services      # API and indexer tests
pnpm test:integration   # indexer, API and graduation on a local validator
pnpm test:frontend      # frontend unit and component tests
pnpm test:flow          # browser flow on a local validator: launch, trade, graduate, profile, admin
pnpm test:e2e           # responsive checks against a running frontend and API
pnpm typecheck          # TypeScript across the workspace
pnpm test               # Rust, shared, simulation, services, frontend and program tests
```

`test:e2e` expects the frontend on `E2E_BASE_URL` (default `http://localhost:3000`) and the API on `E2E_API_URL` (default `http://localhost:4000`). Browser tests use Chrome or Chromium; set `CHROME_PATH` if it isn't found. `test:flow` rebuilds the frontend for a local validator, so run `pnpm build:frontend` again afterwards.

## Production build

```bash
pnpm build              # program, services and frontend
pnpm build:services     # services and frontend only
pnpm build:frontend     # frontend only

pnpm start:backend
pnpm start:indexer
pnpm start:frontend
```

`NEXT_PUBLIC_*` values are inlined at build time, so set them before building the frontend.

## Production deployment

[render.yaml](render.yaml) configures the live services on Render. The API service also runs the indexer and graduation worker, so no separate background worker is needed.

| Service | Build command | Start command | Health check |
| --- | --- | --- | --- |
| Frontend (web) | `npm install -g pnpm@10.34.10 && pnpm install --frozen-lockfile --prod=false && pnpm build:frontend` | `node scripts/start-frontend.mjs` | `/` |
| API and indexer (web) | `npm install -g pnpm@10.34.10 && pnpm install --frozen-lockfile --prod=false && pnpm db:generate && pnpm --filter @future/backend build && pnpm --filter @future/indexer build` | `node scripts/start-api.mjs` | `/api/health` |

`scripts/start-api.mjs` applies migrations to the schema named by `DATABASE_SCHEMA`, starts the API on `PORT` and restarts the indexer if it exits. The indexer reconciles chain history when it starts. `DATABASE_SCHEMA` is required there and can't be `public`, which keeps FUTURE's tables apart from anything else in the same database.

Set `NODE_ENV=production`, `TRUST_PROXY=true` on the API, a random `SESSION_SECRET` of at least 32 characters, and matching `BACKEND_URL`, `FRONTEND_URL`, `CORS_ORIGINS` and `NEXT_PUBLIC_BACKEND_URL`. Set `GRADUATION_CRANK_SECRET` for a funded operator wallet. `FUTURE_PROGRAM_ID` and `NEXT_PUBLIC_PROGRAM_ID` are accepted as aliases for the program ID variables. All variables are listed in [.env.example](.env.example).

To run the indexer as its own worker instead, start the API with `pnpm db:migrate && pnpm start:backend` and the worker with `pnpm start:indexer`.

The previous FUTURE Protocol source is archived; see [docs/legacy-backup.md](docs/legacy-backup.md).
