# FUTURE mainnet deployment runbook

This runbook takes FUTURE from the current Devnet deployment to Solana mainnet. Work through [security-checklist.md](security-checklist.md) alongside it. Nothing in this document has been deployed to mainnet yet.

## Current state

| Item | Value |
| --- | --- |
| Cluster | Devnet |
| Program ID | `7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC` |
| Upgrade authority and on-chain admin | `FVpaCTvbdUUsW9dW8zwaJKNYS78G8mnBG8voPSFVGnuw` |
| Graduation crank | `331sb43KHHayyWGMHAfSFTsBVcyNNeKzfxmWMC6FjubR` (the original Devnet deployer) |
| Frontend | Render `future-protocol-web`, free plan, https://futurelaunch.live |
| API, indexer and crank | Render `future-protocol-api`, free plan, https://api.futurelaunch.live |
| Database | Render `future-protocol-db`, free Postgres 17, schema `future_launchpad`, expires 17 January 2027 at 17:04 UTC |

## Mainnet DEX addresses

These were read from mainnet on 28 December 2026.

| Account | Address | Notes |
| --- | --- | --- |
| Meteora DAMM v2 | `cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG` | Same ID as Devnet |
| Meteora pool authority | `HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC` | PDA of `pool_authority` |
| Meteora fallback config | `9m3uWcWo37E7eUz9MQubmx28H3PUrir7FfLyQfZzADY` | Compounding, flat 0.25%. Byte-identical to the Devnet config used in tests |
| Raydium CPMM | `CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C` | Only used when the program is built with `--features mainnet` |
| Raydium create-pool fee | `DNXgeM9EiiaAbaWvwjHj9fQQLAX5ZsfHyvmYUNRAdNC8` | WSOL token account |
| Raydium AmmConfig (index 0) | `D4FPEruKEHrG5TenZ2mpDGEfu1iUvTiqBxvpU8HLBvC2` | 0.25% trade fee, 0.15 SOL pool creation fee |
| Metaplex Token Metadata | `metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s` | Charges a 0.01 SOL fee per metadata account |
| Squads v4 | `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf` | Multisig program |

The mainnet binaries for Meteora, Raydium and Metaplex differ from the Devnet ones. `pnpm test:program:mainnet` runs the full program suite against the mainnet build and the mainnet binaries on a local validator. All 15 tests passed on 28 December 2026. Delete `tests/fixtures/mainnet` and rerun it right before launch so it picks up any DEX upgrades.

## SOL budget

The mainnet build (`pnpm build:program:mainnet`, cargo-build-sbf 4.5.0, platform-tools v1.57) produces a **496,968-byte** `.so`. Rent below comes from `getMinimumBalanceForRentExemption` on mainnet on 28 December 2026. A verifiable build made with a different toolchain can come out at a slightly different size, so recheck with `solana rent <bytes + 45> -u mainnet-beta` before funding.

| Item | Bytes | Lamports | SOL |
| --- | --- | --- | --- |
| ProgramData account (program + 45) | 497,013 | 1,280,138,075 | 1.280138075 |
| Program account | 36 | 422,300 | 0.000422300 |
| **Program rent, locked** | | **1,280,560,375** | **1.280560375** |
| Temporary deploy buffer (program + 37), refunded on success | 497,005 | 1,280,117,475 | 1.280117475 |
| GlobalConfig | 159 | 739,025 | 0.000739025 |
| Fee vault rent | 0 | 329,600 | 0.000329600 |
| **Rent locked after deploy and init** | | **1,281,629,000** | **1.281629000** |

The deploy buffer is funded first and its lamports move into the ProgramData account when the deploy completes, so you don't need both amounts at once. If a deploy is interrupted, reclaim the buffer with `solana program close <buffer>`.

Other costs:

| Item | SOL | Basis |
| --- | --- | --- |
| Deploy transaction fees | about 0.0025 plus priority fees | Roughly 500 write transactions at 5,000 lamports each |
| One launch | 0.015672425 | Measured on the Devnet smoke launch: account rent, the 0.01 SOL Metaplex fee and two signatures |
| Raydium graduation, paid by the crank | about 0.19 | 0.15 SOL Raydium creation fee plus account rent. 0.192 SOL on a local validator with the mainnet binary |
| Meteora graduation, paid by the crank | about 0.02 | 0.0226 SOL on a local validator with the mainnet binary |
| Crank working balance | at least 0.55 | `GRADUATION_RENT_BUDGET_LAMPORTS` defaults to 0.5 SOL, which the crank must hold up front, plus lookup table rent |
| Squads v4 multisig | check in the Squads app | Squads shows its creation cost when you set it up |

Recommended funding:

- **Deployer wallet: 1.5 SOL.** Covers program rent, config rent and deploy fees with room for priority fees.
- **Crank wallet: 1 SOL to start.** Top it up whenever it drops below 0.6 SOL.
- **Smoke test wallet: 0.5 SOL.** Covers two launches and two graduations at the 0.1 SOL minimum threshold. Most of the graduation SOL stays locked in the pools.
- **Total: about 3 SOL**, not counting the Squads multisig.

If you want headroom for larger future upgrades, deploy with `--max-len`. Doubling the space to 993,936 bytes raises the program rent to 2.560252975 SOL.

## 1. Freeze the release

1. Finish the Critical and High items in [security-checklist.md](security-checklist.md).
2. Run the full suite: `pnpm test`, `pnpm test:integration`, `pnpm test:flow`, `pnpm build:program:mainnet` and `pnpm test:program:mainnet`.
3. Run at least one Raydium and one Meteora graduation on Devnet through the live crank before going further. That hasn't been done yet.
4. Tag the release commit.

## 2. Create the mainnet keys

Create these on a trusted machine. Don't reuse any key from `.devnet-keys`.

```bash
mkdir -p ~/future-mainnet && chmod 700 ~/future-mainnet
solana-keygen new -o ~/future-mainnet/deployer.json
solana-keygen new -o ~/future-mainnet/program.json
solana-keygen new -o ~/future-mainnet/crank.json
export PROGRAM_ID=$(solana-keygen pubkey ~/future-mainnet/program.json)
export RPC=<your dedicated mainnet RPC URL>
```

Back up `program.json` offline. It's only needed for the first deploy.

## 3. Point the code at the new program ID

The program ID is compiled into the program and checked against the bundled IDL by the backend, so a new ID has to be changed in source:

1. `programs/future_launchpad/src/lib.rs`: `declare_id!("<PROGRAM_ID>")`.
2. `Anchor.toml`: set `future_launchpad` under `[programs.localnet]` and add `[programs.mainnet]`.
3. `packages/shared/src/index.ts`: `FUTURE_LAUNCHPAD_PROGRAM_ID`.
4. `scripts/test-local.sh`, `scripts/test-integration.sh`, `scripts/test-frontend-flow.sh`, `frontend/test/lib.test.ts`, `backend/test/unit.test.ts`, `.env.example` and `render.yaml`.
5. Regenerate the IDL: `pnpm idl`.
6. Confirm nothing else still references the old ID: `git grep 7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC`. Only the Devnet records should remain.

Do this on a release branch. Once it lands on `main`, the Devnet deployment can no longer be built from `main`, so keep the last Devnet commit tagged.

## 4. Verifiable build

`pnpm build:program` and `anchor build` produce the **Devnet** binary. Deploying that to mainnet would leave Raydium graduation pointing at a program that doesn't exist there.

```bash
cargo install solana-verify --locked
# Pin the toolchain in the root Cargo.toml:
# [workspace.metadata.cli]
# solana = "<agave version with a published solana-verifiable-build image>"
solana-verify build --library-name future_launchpad -- --features mainnet
solana-verify get-executable-hash target/deploy/future_launchpad.so
```

Test that exact binary before deploying it:

```bash
MAINNET_SO=target/deploy/future_launchpad.so pnpm test:program:mainnet
```

## 5. Deploy the program

```bash
solana program deploy target/deploy/future_launchpad.so \
  --program-id ~/future-mainnet/program.json \
  --keypair ~/future-mainnet/deployer.json \
  --upgrade-authority ~/future-mainnet/deployer.json \
  --url "$RPC" --use-rpc --with-compute-unit-price 50000

solana program show "$PROGRAM_ID" --url "$RPC"
solana-verify get-program-hash -u "$RPC" "$PROGRAM_ID"
```

The on-chain hash must match the hash from step 4.

## 6. Initialize config

`initialize_config` only accepts the program's upgrade authority, so run it before handing authority to the multisig. `pnpm onchain:config` is a dry run unless you add `--execute`.

```bash
K=~/future-mainnet/deployer.json
pnpm onchain:config init --rpc "$RPC" --keypair $K \
  --fee-recipient <treasury address> --platform-fee-bps 50 --creator-fee-bps 25 \
  --threshold-sol 75 --paused true
# Review the output, then repeat with --execute.

pnpm onchain:config update --rpc "$RPC" --keypair $K \
  --raydium D4FPEruKEHrG5TenZ2mpDGEfu1iUvTiqBxvpU8HLBvC2 \
  --meteora 9m3uWcWo37E7eUz9MQubmx28H3PUrir7FfLyQfZzADY --execute

pnpm onchain:config show --rpc "$RPC"
```

`init` defaults to paused. Both DEX configs must be set before unpausing: the program itself lets creators pick Raydium even when no Raydium config is stored, and those launches couldn't graduate.

## 7. Create the Squads v4 multisig

1. Create a multisig in the Squads app with at least three members on separate hardware wallets and a 2-of-3 threshold.
2. Set a time lock if the team wants one. A long lock also delays an emergency pause, so decide that trade-off deliberately.
3. Note the **vault** address (vault index 0). Don't use the multisig account address for the transfers below.
4. Send a small test transfer into the vault and back out to prove the members can sign.

## 8. Set up RPC

Use a paid mainnet RPC provider with both HTTP and WebSocket endpoints. It needs to support:

- `getProgramAccounts` on the FUTURE program and on the SPL Token program, which the indexer uses for holder lists.
- `logsSubscribe` and `programSubscribe` over WebSocket.
- `getTransaction` with `maxSupportedTransactionVersion: 1` and enough history to rebuild the index.

Use two keys. Keep the server key in `SOLANA_RPC_URL` and `SOLANA_WS_URL`. Put a separate key, restricted to the `futurelaunch.live` origins, in `NEXT_PUBLIC_SOLANA_RPC_URL`, because that value is visible in the browser. The public `api.mainnet-beta.solana.com` endpoint rejects browser traffic and the frontend build refuses it.

## 9. Fund the graduation crank

1. Send 1 SOL to the `crank` address.
2. Store its secret only as `GRADUATION_CRANK_SECRET` on the API service.
3. Keep it separate from the admin, the fee recipient and every Squads member. On mainnet the indexer refuses to start if the crank matches an `ADMIN_WALLETS` entry, the on-chain admin or the fee recipient.

The crank has no special on-chain powers. `complete_graduation` is permissionless and only moves liquidity into the verified pool. A stolen crank key loses whatever SOL is in that wallet, so keep the balance small.

## 10. Upgrade Render

1. Upgrade `future-protocol-db` to a paid Postgres plan before 17 January 2027. Turn on disk autoscaling and confirm backups are available.
2. Restrict the database IP allow list. It's currently open to `0.0.0.0/0`. The API uses the internal connection string and doesn't need public access.
3. Upgrade `future-protocol-api` and `future-protocol-web` to paid plans. Free web services sleep after 15 minutes without traffic, which stops the indexer and the crank.
4. Keep the API at one instance. The indexer and crank run inside it.
5. Remove the leftover variables from the old protocol: `CORS_ORIGIN`, `FUTURE_CORE_PROGRAM_ID`, `FUTURE_REGISTRY_PROGRAM_ID`, `FUTURE_VAULT_PROGRAM_ID` on the API, and `NEXT_PUBLIC_API_URL` and the `NEXT_PUBLIC_FUTURE_*_PROGRAM_ID` legacy entries on the frontend.
6. Update `render.yaml` to match, so a later Blueprint sync doesn't put the Devnet values back.

### API service (`future-protocol-api`)

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `SOLANA_NETWORK` | `mainnet-beta` |
| `SOLANA_RPC_URL` | dedicated mainnet HTTP RPC |
| `SOLANA_WS_URL` | dedicated mainnet WebSocket RPC |
| `FUTURE_LAUNCHPAD_PROGRAM_ID` | `<PROGRAM_ID>` |
| `FUTURE_PROGRAM_ID` | `<PROGRAM_ID>`, or remove it |
| `DATABASE_URL` | internal Postgres connection string |
| `DATABASE_SCHEMA` | `future_launchpad_mainnet` |
| `SESSION_SECRET` | a new random value of 32 or more characters |
| `ADMIN_WALLETS` | `FVpaCTvbdUUsW9dW8zwaJKNYS78G8mnBG8voPSFVGnuw` |
| `MODERATOR_WALLETS` | moderator wallets, if any |
| `TRUST_PROXY` | `true` |
| `FRONTEND_URL` | `https://futurelaunch.live` |
| `BACKEND_URL` | `https://api.futurelaunch.live` |
| `CORS_ORIGINS` | `https://futurelaunch.live,https://www.futurelaunch.live` |
| `STORAGE_PROVIDER` | `pinata` |
| `PINATA_JWT` | Pinata token |
| `GRADUATION_WORKER_ENABLED` | `true` |
| `GRADUATION_CRANK_SECRET` | the new crank secret |
| `GRADUATION_RENT_BUDGET_LAMPORTS` | `500000000` |
| `GRADUATION_PRIORITY_FEE_MICROLAMPORTS` | a nonzero value, for example `50000` |
| `GRADUATION_TAKEOVER_MS` | `120000` |

Leave `RAYDIUM_CPMM_PROGRAM_ID`, `RAYDIUM_CREATE_POOL_FEE` and `METEORA_DAMM_V2_PROGRAM_ID` unset. The services pick the mainnet addresses from `SOLANA_NETWORK` and refuse to start if an override doesn't match. They also check the RPC's genesis hash at startup.

Use a fresh schema for mainnet. Reusing `future_launchpad` would mix Devnet tokens into the mainnet site.

### Frontend service (`future-protocol-web`)

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `NEXT_PUBLIC_SOLANA_NETWORK` | `mainnet-beta` |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | origin-restricted mainnet RPC |
| `NEXT_PUBLIC_FUTURE_LAUNCHPAD_PROGRAM_ID` | `<PROGRAM_ID>` |
| `NEXT_PUBLIC_PROGRAM_ID` | `<PROGRAM_ID>`, or remove it |
| `NEXT_PUBLIC_BACKEND_URL` | `https://api.futurelaunch.live` |
| `NEXT_PUBLIC_SITE_URL` | `https://futurelaunch.live` |

`NEXT_PUBLIC_*` values are baked in at build time, so rebuild the frontend after changing them. The build fails if the network name is misspelled, if the two program ID variables disagree, or if mainnet is configured with a missing or test-cluster RPC.

## 11. Smoke test

Do this before announcing anything. Graduation at the production threshold of 75 SOL is expensive to test, so run the smoke test at the 0.1 SOL minimum and raise the threshold afterwards.

1. Check `https://api.futurelaunch.live/api/health`: `status` is `ok`, `network` is `mainnet-beta`, `programId` is the new ID and `indexer.alive` is true.
2. Check the API logs for `graduation worker enabled` with the new crank address.
3. Open the site. The network indicator should read Mainnet and explorer links shouldn't carry `?cluster=devnet`.
4. Lower the threshold and unpause:
   `pnpm onchain:config update --rpc "$RPC" --keypair $K --threshold-sol 0.1 --paused false --execute`
5. From the site, launch one Raydium token and one Meteora token. Buy, sell part of the position and claim creator fees.
6. Buy each curve up to its threshold. Wait for the crank to graduate both and confirm each pool shows as verified on the token page.
7. Pause again, restore the threshold and confirm no smoke-test curve is left active:
   `pnpm onchain:config update --rpc "$RPC" --keypair $K --threshold-sol 75 --paused true --execute`
8. Hide the smoke-test tokens from the admin dashboard.

Anyone can launch while the threshold is low. Keep that window short, and remember that every launch keeps the threshold it was created with.

## 12. Hand control to the multisig

1. Transfer the on-chain admin to the Squads vault:
   `pnpm onchain:config update --rpc "$RPC" --keypair $K --new-admin <vault> --execute`
   This is a single step with no confirmation from the new admin, so check the address twice.
2. Transfer the upgrade authority:
   ```bash
   solana program set-upgrade-authority "$PROGRAM_ID" \
     --new-upgrade-authority <vault> \
     --upgrade-authority $K --keypair $K --url "$RPC" \
     --skip-new-upgrade-authority-signer-check
   solana program show "$PROGRAM_ID" --url "$RPC"
   ```
3. Add the program in the Squads Developers section.
4. Publish the verification record through Squads with `solana-verify export-pda-tx`, passing `-- --features mainnet`, then run `solana-verify remote submit-job -u "$RPC" --program-id "$PROGRAM_ID" --uploader <vault>`.
5. Unpause with an `update_config` proposal from Squads. After this point the admin dashboard can't sign fee changes, because the on-chain admin is the vault. Keep `ADMIN_WALLETS` for moderation and monitoring.
6. Sweep the deployer wallet and retire its key.

## 13. Monitoring

| Signal | Where | Alert when |
| --- | --- | --- |
| API health | `/api/health` | `status` isn't `ok` or `indexer.alive` is false |
| Indexer errors | `/api/admin/health` → `indexer.lastError` | any value persists for more than a few minutes |
| Launch drift | `/api/admin/health` → `protocol.launchDrift` | nonzero for more than a few minutes |
| Stuck migrations | `/api/admin/health` → `stuckMigrations`, `/api/admin/migrations` | above zero |
| Crank balance | crank address on an explorer | below 0.6 SOL |
| Crank failures | API logs, `graduation failed` | any occurrence |
| Program changes | program account | unexpected upgrade or authority change |
| DEX upgrades | Meteora and Raydium program accounts | either program is upgraded; rerun `pnpm test:program:mainnet` with fresh fixtures |
| Database size | Render Postgres metrics | approaching the plan limit |

A migration that has used up its attempts can be requeued from the admin dashboard or with `POST /api/admin/migrations/:mint/retry`.

## 14. Rollback and incident response

- **Pause first.** Set `paused` through Squads. Launches and buys stop, and holders can still sell on active curves. Graduation isn't covered by the pause, so also set `GRADUATION_WORKER_ENABLED=false` if the problem is in migration.
- **Bad frontend or API release.** Roll back to the previous deploy in Render. If environment variables changed, restore those too. Don't roll back across the Devnet-to-mainnet switch.
- **Bad program upgrade.** Write the previous verified binary to a buffer with `solana program write-buffer`, hand the buffer to the vault with `solana program set-buffer-authority`, and upgrade through Squads. Keep every released `.so` and its hash.
- **Index corruption.** Stop the API service and run `pnpm indexer:rebuild` with the production `DATABASE_URL` and `DATABASE_SCHEMA`. Profiles, reports and admin logs are kept.
- **Compromised crank.** Generate a new crank, replace `GRADUATION_CRANK_SECRET`, fund the new wallet and redeploy the API.
- **Compromised admin key.** If the admin is still a single wallet, transfer it immediately with `--new-admin`. The admin can't withdraw curve reserves, but it can change the fee recipient and the pause flag.
- **Database loss.** Restore from a Render backup, then let the indexer reconcile.
