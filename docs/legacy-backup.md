# Legacy FUTURE Protocol backup

The previous FUTURE Protocol source is preserved on the branch `archive/legacy-future-protocol` at commit `afd44f375ccc23619b402545fdac5b2057ab8eb7`.

## Hosting snapshot (read-only, 2026-12-28)

No hosting, DNS or domain settings were changed.

| Resource | Type | Plan / region | Branch | Notes |
| --- | --- | --- | --- | --- |
| future-protocol-web | Node web service | free / oregon | main (auto-deploy on commit) | Serves futurelaunch.live and www.futurelaunch.live. Live commit afd44f3. |
| future-protocol-api | Node web service | free / oregon | main (auto-deploy on commit) | Serves api.futurelaunch.live. Health check /api/v1/health. Live commit 2259033. |
| future-protocol-db | PostgreSQL 17 | free / oregon | n/a | Free instance expires 2027-01-17. |

### Build and start commands

- web build: `npm install -g pnpm@10 && pnpm install --no-frozen-lockfile && pnpm build:sdk && pnpm build:web`
- web start: `node app/web/start.mjs`
- api build: `npm install -g pnpm@10 && pnpm install --no-frozen-lockfile && pnpm build:sdk && pnpm db:generate && pnpm build:api`
- api start: `./backend/api/node_modules/.bin/prisma db push --schema=backend/api/prisma/schema.prisma --skip-generate && node backend/api/dist/server.js`

### Environment variable names (values omitted)

- web: NEXT_PUBLIC_API_URL, NEXT_PUBLIC_FUTURE_CORE_PROGRAM_ID, NEXT_PUBLIC_FUTURE_REGISTRY_PROGRAM_ID, NEXT_PUBLIC_FUTURE_VAULT_PROGRAM_ID, NEXT_PUBLIC_SOLANA_NETWORK, NEXT_PUBLIC_SOLANA_RPC_URL, NODE_ENV, NODE_VERSION
- api: CORS_ORIGIN, DATABASE_URL, FUTURE_CORE_PROGRAM_ID, FUTURE_REGISTRY_PROGRAM_ID, FUTURE_VAULT_PROGRAM_ID, NODE_ENV, NODE_VERSION, SESSION_SECRET, SOLANA_RPC_URL

## Cutover notes

Both services auto-deploy from `main`. The new build and start commands live in `render.yaml`, which the existing Render Blueprint applies. FUTURE's tables go in the `future_launchpad` schema, so the legacy tables in `public` are left as they were.
