# FUTURE architecture

FUTURE is a Solana token launchpad. Creators launch tokens on a bonding curve; when the curve fills, liquidity moves to a Meteora or Raydium pool chosen at launch. Every ticker ends in `TURE`.

## Repository layout

| Path | Role |
| --- | --- |
| `programs/future_launchpad` | Anchor program: config, launches, trading, graduation |
| `packages/shared` | TypeScript mirror of ticker rules and curve math |
| `tests` | Integration tests and Devnet smoke test |
| `packages/core` | Shared chain client, database access, indexing engine and analytics |
| `backend` | Fastify API and Prisma schema |
| `indexer` | Event indexer and graduation worker |
| `frontend` | Next.js web app |
| `scripts` | Simulation, local testing, Devnet deployment |
| `docs` | Documentation |

The chain is the source of truth. The database is an index that can be rebuilt from chain events.

## On-chain accounts

| Account | Seeds | Purpose |
| --- | --- | --- |
| GlobalConfig | `config` | Admin, fee recipient, fees, graduation threshold, pause, DEX configs |
| TickerRegistry | `ticker`, final ticker bytes | One per final ticker; guarantees uniqueness |
| LaunchCurve | `curve`, mint | Per-token curve state and status |
| Curve token vault | `curve_vault`, mint | Holds unsold and migration tokens |
| SOL vault | `sol_vault`, mint | System-owned PDA holding curve SOL and accrued creator fees |
| Fee vault | `fee_vault` | System-owned PDA holding platform fees |
| Migration authority | `migration`, mint | System-owned PDA that creates the DEX pool |

## TURE ticker rule

`create_launch` accepts only a base ticker of 1 to 6 characters from `A-Z` and `0-9`. The program appends `TURE`, registers the result in TickerRegistry and writes it as the symbol of an immutable Metaplex metadata account. There is no other launch path, and the metadata cannot be edited afterwards.

## Instructions

- `initialize_config`: only the program's upgrade authority.
- `update_config`: admin only. Changes fees, threshold, pause, fee recipient, DEX configs or admin. It cannot move reserves.
- `create_launch`: creates the mint, metadata, registry entry, curve and vaults, mints the full supply to the curve vault and revokes mint authority. No freeze authority is set.
- `buy(sol_in, min_tokens_out)` and `sell(tokens_in, min_sol_out)`.
- `begin_graduation`, `complete_graduation`, `mark_migration_failed`, `retry_graduation`.
- `claim_platform_fees`, `claim_creator_fees`: anyone may trigger them, but funds only go to the configured recipient or the launch creator.

## Bonding curve

Constant product over virtual reserves: `k = virtual_sol * virtual_token`.

Defaults: 1,000,000,000 tokens, 6 decimals, 80% sold on the curve, 20% reserved for the pool, graduation at 75 SOL.

Virtual reserves are derived from the chosen allocation so that the curve allocation is sold exactly when real SOL reaches the threshold, and the remaining tokens pair with that SOL at the final curve price:

```
M  = S - C
V0 = floor(M * G / (C - M))
T0 = floor(C * (V0 + G) / G)
```

With the defaults, V0 = 25 SOL and T0 ≈ 1,066,666,667 tokens. Initial market cap is about 23.4 SOL and graduation market cap about 375 SOL (16x).

Allowed ranges: decimals 6–9; supply 10^12 to 10^18 base units; curve allocation 70–85% of supply; threshold 0.1 to 10,000 SOL. Creator token allocations are not offered, so no insider supply can be sold into the curve.

### Trading math

- Buy: `tokens_out = floor(virtual_token * net_sol / (virtual_sol + net_sol))`
- Sell: `gross_sol = floor(virtual_sol * tokens_in / (virtual_token + tokens_in))`
- Fees: `ceil(amount * bps / 10_000)` for platform and creator separately.
- If a buy would pass the threshold, it is filled only up to the threshold and fees are charged on the filled amount.
- Outputs round down and fees round up, so `k` never decreases and a round trip cannot profit.
- All arithmetic uses checked u128 intermediates.

### Fees

Default platform fee 0.50% and creator fee 0.25%. On-chain caps are 2% and 1%. Fees are copied onto each launch at creation, so later config changes do not affect existing launches. A creator may waive their own fee. Fees accrue in vaults and are claimed separately, which keeps trades from failing when a recipient account is empty.

## Graduation

```
Active --(threshold reached)--> MigrationPending --begin--> Graduating --complete--> Graduated
                                                              |   ^
                                                     mark_failed  retry
                                                              v   |
                                                          MigrationFailed
```

Trading is only possible in `Active`. `complete_graduation` is atomic: it wraps the curve SOL, creates the pool through a CPI, verifies the new pool, locks the liquidity and records the pool address. If any step fails, nothing moves. The operator advances rent for DEX accounts and gets the unused part back.

- **Raydium CPMM**: the pool address is a PDA of this program, so it cannot be front-run. LP tokens are burned.
- **Meteora DAMM v2**: a compounding (constant-product) customizable pool with a 0.25% fee. The position is permanently locked. If that pool address was taken, the admin-approved fallback config can be used instead.

Tokens not needed by the pool are burned. The program targets Devnet DEX addresses by default; build with `--features mainnet` for mainnet.

## Security

- PDA, signer and owner checks on every account.
- No instruction lets the admin withdraw curve SOL or tokens.
- Pausing stops launches and buys but leaves sells open.
- The contract has not been independently audited.

## Off-chain services

- The indexer decodes program instructions and events, deduplicates by signature and event index, and reconciles missed signatures. `pnpm indexer:rebuild` replays history and keeps off-chain data such as profiles, reports and admin logs.
- The graduation worker moves `MigrationPending` curves into their chosen DEX pool and retries failures.
- The backend serves the endpoints in `docs/api.md`. Launch transactions are verified on chain before a token is shown.
- The frontend uses Solana Wallet Adapter (Phantom, Solflare, Backpack). It builds trade instructions from the IDL, quotes through the API's on-chain quote endpoint, checks server-built transactions before signing, and reads live updates from `/api/stream`.
