# FUTURE mainnet security checklist

This is an internal review of the code as of 28 December 2026. It isn't a substitute for an independent audit. Deployment steps are in [mainnet-deployment.md](mainnet-deployment.md).

## Verified in code

### Anchor program

| Check | Where |
| --- | --- |
| Only the program's upgrade authority can call `initialize_config`, and the config PDA can be created once | `programs/future_launchpad/src/instructions/config.rs`, `InitializeConfig` |
| `update_config` requires the current admin's signature | `config.rs`, `UpdateConfig` with `has_one = admin` |
| Platform fee is capped at 2%, creator fee at 1%, and the graduation threshold at 0.1 to 10,000 SOL | `constants.rs`, `config.rs` `validate` |
| Fees and threshold are copied onto each launch, so later config changes don't affect existing launches | `launch.rs`, `create_launch` |
| No instruction lets the admin withdraw curve SOL or tokens | all of `instructions/` |
| Base tickers must be 1 to 6 characters of `A-Z0-9`, and the program appends `TURE` | `ticker.rs`, `final_ticker` |
| Each final ticker has one `TickerRegistry` PDA at `["ticker", final_ticker]`, and an existing entry is rejected | `launch.rs`, `create_launch` |
| Pre-funding a PDA doesn't block its creation | `utils.rs`, `create_pda_account` |
| The full supply is minted to the curve vault, mint authority is revoked, no freeze authority is set, and metadata is immutable | `launch.rs` |
| Only the classic SPL Token program is accepted | `Program<'info, Token>` in every instruction |
| Curve, vaults and fee vault are checked against their seeds and stored bumps | `trade.rs` `Trade`, `graduation.rs` `CompleteGraduation` |
| The trader's token account is the trader's associated token account | `trade.rs`, `associated_token::mint` and `associated_token::authority` |
| Buys and sells enforce the caller's minimum output | `trade.rs`, `SlippageExceeded` |
| The SOL vault must cover curve reserves plus accrued creator fees before and after every trade | `trade.rs`, `check_backing` |
| Arithmetic uses checked operations and u128 intermediates, and release builds keep overflow checks | `curve.rs`, `Cargo.toml` `overflow-checks = true` |
| Outputs round down and fees round up, so a round trip can't profit | `curve.rs`, `round_trip_never_profits` |
| A buy that would pass the threshold is filled only up to it | `curve.rs`, `quote_buy` |
| Pause blocks launches and buys and leaves sells open | `launch.rs`, `trade.rs` |
| Fee claims are permissionless but pay only the configured recipient or the launch creator | `config.rs` `claim_platform_fees`, `trade.rs` `claim_creator_fees` |
| Graduation only proceeds from the expected status and only once the threshold is reached | `graduation.rs` |
| `complete_graduation` is atomic and checks the DEX program for the chosen destination | `graduation.rs`, `InvalidDexProgram` |
| Every DEX account passed to the CPI is checked against its expected address | `migration.rs`, `expect` |
| The new pool's owner, mints, vaults and creator are verified after creation | `migration.rs`, `PoolVerificationFailed` |
| Raydium pools use a PDA of this program, so they can't be front-run, and the LP tokens are burned | `migration.rs`, `migrate_raydium` |
| Meteora positions are permanently locked and the lock is checked afterwards | `migration.rs`, `migrate_meteora` |
| Tokens left over after migration are burned, and unused operator rent is refunded | `graduation.rs` |
| DEX configs are validated when set and again at migration, including a 1 SOL cap on the Raydium creation fee | `migration.rs`, `validate_raydium_config`, `validate_meteora_config` |
| Mainnet Raydium addresses are selected at build time with `--features mainnet` | `constants.rs`, `programs/future_launchpad/Cargo.toml` |
| The mainnet build passes the full program suite against the current mainnet Meteora, Raydium and Metaplex binaries | `scripts/test-mainnet-local.sh`, 15 of 15 passed |

### Backend and indexer

| Check | Where |
| --- | --- |
| Sign-in uses a single-use nonce bound to the domain, wallet and cluster, verified with ed25519 | `backend/src/auth.ts` |
| Session tokens are random and stored only as HMAC-SHA256 hashes | `backend/src/auth.ts` |
| Production refuses to start without a `SESSION_SECRET` of at least 32 characters | `backend/src/auth.ts` |
| Roles come from `ADMIN_WALLETS` and `MODERATOR_WALLETS` and are rechecked on every request | `backend/src/auth.ts`, `require` |
| Every admin route checks the role, and admin actions are written to an audit log | `backend/src/routes/admin.ts` |
| On-chain fee changes can only be built for the on-chain admin wallet | `backend/src/routes/admin.ts`, `/api/admin/fees/transaction` |
| Request bodies and queries are validated with zod, and text and URLs are cleaned | `backend/src/http.ts`, `packages/core/src/sanitize.ts` |
| CORS is limited to `CORS_ORIGINS`, security headers come from helmet, and rate limits apply globally and more tightly to auth and launch routes | `backend/src/app.ts` |
| Uploaded images are checked by their file signature and size, and served with a sandboxing CSP | `backend/src/storage.ts`, `backend/src/routes/platform.ts` |
| Remote metadata is fetched only over HTTPS, without redirects, with a 64 KB limit and private addresses blocked | `packages/core/src/metadata.ts` |
| Launches are confirmed from the chain transaction before they're shown | `backend/src/routes/launch.ts`, `/api/launch/verify` |
| Quotes are computed from the on-chain curve account | `backend/src/routes/tokens.ts` |
| The database rejects tickers that don't end in `TURE` | `backend/prisma/migrations/20261228100801_init/migration.sql` |
| The indexer deduplicates by signature and reconciles missed transactions | `packages/core/src/indexer.ts` |
| The graduation worker locks each record, retries with backoff and verifies the resulting pool | `indexer/src/graduation.ts` |
| The API process doesn't receive `GRADUATION_CRANK_SECRET`, and the indexer doesn't receive `SESSION_SECRET` | `scripts/start-api.mjs` |
| Migrations run only in a dedicated, non-`public` schema, and connection pools are capped at 8 and 6 | `scripts/start-api.mjs` |
| Secrets and auth headers are redacted from logs | `packages/core/src/log.ts` |

### Frontend

| Check | Where |
| --- | --- |
| Cluster, RPC, explorer links, DEX links and the network label all follow `NEXT_PUBLIC_SOLANA_NETWORK` | `frontend/src/lib/config.ts`, `frontend/src/components/Navbar.tsx` |
| Solflare's network is set from the same value | `frontend/src/components/WalletProvider.tsx` |
| Signing is blocked when the RPC, the API or the program ID doesn't match the app | `frontend/src/components/WalletProvider.tsx`, `networkMismatch` |
| Server-built transactions are inspected before signing | `frontend/src/lib/chain.ts`, `inspectPrepared` |
| The mint keypair is generated in the browser and only held in memory | `frontend/src/views/LaunchView.tsx` |
| Sessions live in `sessionStorage` | `frontend/src/lib/session.ts` |
| Framing is denied and content sniffing is off | `frontend/next.config.ts` |

## Hardened in this pass

None of these changes touch the on-chain program, and the Devnet deployment keeps working as before.

1. **v1 transactions.** The indexer now fetches transactions with `maxSupportedTransactionVersion: 1` (`packages/core/src/chain.ts`). Mainnet carries v1 transactions, and the old setting would have failed on the first one that touched FUTURE and stalled the indexer cursor.
2. **Abandoned graduations.** Anyone can call `begin_graduation`. The worker used to skip any attempt started by someone else, so one cheap transaction could stall a migration indefinitely. It now waits `GRADUATION_TAKEOVER_MS` (two minutes by default) and then completes the migration itself (`indexer/src/graduation.ts`).
3. **Mainnet environment checks.** With `SOLANA_NETWORK=mainnet-beta`, the services require an explicit RPC URL, reject test-cluster URLs and non-mainnet DEX overrides, and check the RPC's genesis hash at startup (`packages/core/src/env.ts`, `packages/core/src/chain.ts`). Conflicting program ID variables are rejected on every cluster.
4. **Crank key handling.** A malformed crank secret no longer risks echoing part of the key in an error. On mainnet the crank can't be an admin wallet, the on-chain admin or the fee recipient (`indexer/src/service.ts`, `indexer/src/main.ts`).
5. **Prepared transaction checks.** The frontend now decodes and compares the arguments of a prepared launch and a prepared config update, rejects a hidden admin or DEX config change, and caps the priority fee at 0.01 SOL (`frontend/src/lib/chain.ts`, `LaunchView.tsx`, `AdminView.tsx`).
6. **Slippage check.** The trading terminal refuses a quote whose minimum output doesn't follow from the chosen slippage (`frontend/src/lib/trade.ts`, `TradeTerminal.tsx`).
7. **Frontend build checks.** The build fails on an unknown network, conflicting network or program ID variables, or a mainnet setup with a missing, test-cluster or public RPC (`frontend/src/lib/env-check.ts`, `frontend/next.config.ts`). `NEXT_PUBLIC_SOLANA_CLUSTER` is accepted as an alias.
8. **Launch cost estimate.** Both estimates now include the 0.01 SOL Metaplex fee and use the real 607-byte metadata size. The result matches the measured Devnet launch cost of 0.015672425 SOL.
9. **Stuck migration count.** `/api/admin/health` measures stuck migrations from when the curve became ready. It previously used `updatedAt`, which the worker refreshed on every pass.
10. **Mainnet tooling.** Added `pnpm build:program:mainnet`, `pnpm test:program:mainnet` and `pnpm onchain:config`.

## Must complete before mainnet launch

### Critical

1. **Get an independent audit of the program.** The contract holds user SOL and hasn't been reviewed by anyone outside the project. Commission an audit of `programs/future_launchpad`, fix the findings and freeze the audited commit.
2. **Deploy the mainnet build under a new program ID.** The default build targets Devnet Raydium addresses, and the current program keypair lives in `.devnet-keys`. Generate a new keypair, update the ID in source, build with `--features mainnet` and test that exact binary. See steps 2 to 5 of the runbook.
3. **Move upgrade authority and admin to a multisig.** Both are held by one wallet today, and the upgrade authority can replace the program. Transfer both to a Squads v4 vault with at least a 2-of-3 threshold.
4. **Run real graduations on Devnet.** Graduation has passed on local validators but hasn't been run on Devnet through the live crank. Graduate one Raydium and one Meteora token there, then repeat on mainnet during the smoke test.
5. **Use a dedicated crank wallet.** The current crank is the original Devnet deployer key. Create a new crank for mainnet and fund it with only what it needs.
6. **Set both DEX configs before unpausing.** `create_launch` accepts Raydium even when `raydium_amm_config` is empty. Only the API checks this. Set the Raydium and Meteora configs during initialization. For a lasting fix, reject Raydium launches on chain while the config is unset.

### High

1. **Close the Meteora front-running gap.** Anyone holding the token can create the Meteora `cpool` for that mint and WSOL before graduation. The fallback config's pool can be taken the same way, and then the migration has nowhere to go. Add a recovery path on chain, such as letting the admin switch a stuck Meteora launch to Raydium or to another approved config.
2. **Upgrade the database and services.** `future-protocol-db` is on the free plan and expires on 17 January 2027. Both web services are free and sleep when idle, which stops the indexer and crank. Move all three to paid plans and turn on backups.
3. **Restrict database access.** The Postgres IP allow list is `0.0.0.0/0`. Remove it or limit it to known addresses.
4. **Use a dedicated mainnet RPC.** The indexer relies on `getProgramAccounts` and WebSocket subscriptions. Use a paid provider, with a separate origin-restricted key for the browser.
5. **Store metadata somewhere durable.** Metadata URIs are written on chain permanently. With `STORAGE_PROVIDER=database` they point at the API, so losing the database loses every token's metadata. Switch to IPFS through Pinata. Note that `backend/src/storage.ts` also keeps a copy of every upload in Postgres, so watch database growth.
6. **Limit anonymous uploads.** `/api/uploads/image` and `/api/launch/prepare` don't require sign-in and store up to 2 MB per request. Require a signed session or add per-wallet quotas, and clean up assets from drafts that were never launched.
7. **Check how client IPs are read.** `TRUST_PROXY=true` trusts the whole `X-Forwarded-For` chain, which can let a client spoof its address and get around rate limits. Confirm the header Render sets and trust only that hop.
8. **Plan for DEX upgrades.** Migration encodes Meteora and Raydium instructions and account offsets by hand. An upgrade to either DEX can break graduation. Watch both programs and keep a tested upgrade path ready.
9. **Review dependency advisories.** `pnpm audit --prod` reported 19 advisories on 28 December 2026, 12 of them high. Most are transitive through Anchor, web3.js, Prisma and Next.js. The one in a direct dependency is zod 3, which needs zod 4 to fix. Triage them and upgrade where you can.

### Medium

1. **Make admin transfer two-step.** `update_config` hands admin to `new_admin` immediately, so a typo locks the config for good. Add a pending-admin and accept flow.
2. **Decide whether pause should cover graduation.** Graduation keeps running while paused. If an incident is in migration, the only off switch is stopping the crank, and anyone else can still call `complete_graduation`.
3. **Add priority fees to user transactions.** Trades and launches are built without a priority fee. Wallets often add one, but on a busy mainnet some transactions may expire. Add a modest, capped priority fee in `buildTransaction` and `launchInstructions`.
4. **Restrict the Meteora fallback.** `migrate_meteora` accepts the fallback config even when the primary pool is free. Only allow it when the primary pool is taken.
5. **Harden metadata fetching against DNS rebinding.** The address is checked and then resolved again by `fetch`. Connect to the checked address directly.
6. **Cap live streams and heavy queries.** Each `/api/stream` connection queries Postgres every two seconds, and the leaderboard loads every trade for its candidates. Share one poller across streams and cache the leaderboard.
7. **Reduce RPC load from holder syncing.** Every indexed trade triggers a `getProgramAccounts` call on the Token program. Debounce it per token.
8. **Reclaim lookup table rent across restarts.** Deactivated lookup tables are only tracked in memory, so a restart strands their rent. Persist them or reuse one shared table.
9. **Add a Content Security Policy to the frontend.** `frontend/next.config.ts` sets several headers but no CSP.
10. **Give the indexer a heartbeat that reflects progress.** The heartbeat updates even when reconciliation keeps failing. Alert on `indexer.lastError` as well.
11. **Separate the indexer from the API when traffic grows.** Both share one instance today. Move the indexer to its own background worker and keep a single crank.
12. **Clean up legacy environment variables** on both Render services.
13. **Use a fresh database schema for mainnet** so Devnet data doesn't carry over.
