# FUTURE API

Base URL: `BACKEND_URL` (default `http://localhost:4000`). An OpenAPI index is served at `GET /api/openapi.json`.

## Conventions

- SOL amounts are lamports and token amounts are base units, both sent as decimal strings.
- `price` is SOL per whole token, as a decimal string. `marketCap`, `liquidity` and `volume` are lamports.
- Timestamps are ISO 8601. Chart `time` values are Unix seconds.
- Lists accept `page` (from 1) and `limit` (1-100, default 20) and return `{ items, pagination: { page, limit, total, pages, hasMore } }`.
- Errors look like `{ "error": { "code": "invalid_ticker", "message": "...", "details": ... } }`.
- Requests are rate limited per IP. Auth and launch routes have tighter limits. A 429 returns `rate_limited`.

## Authentication

1. `POST /api/auth/nonce` with `{ "wallet": "<address>" }` returns `{ nonce, message, expiresAt }`.
2. Sign the UTF-8 bytes of `message` with the wallet's `signMessage`.
3. `POST /api/auth/verify` with `{ wallet, nonce, signature }` (base58) returns `{ token, expiresAt, wallet, role }`.
4. Send `Authorization: Bearer <token>` on protected routes.

`GET /api/auth/me` returns the current wallet and role. `POST /api/auth/logout` ends the session. Nonces are single use and expire after `AUTH_NONCE_TTL_SECONDS`.

## Tokens

| Route | Description |
| --- | --- |
| `GET /api/tokens` | `filter`: `new` (default), `trending`, `most_bought`, `most_sold`, `highest_volume`, `highest_mcap`, `almost_graduating` (active, at least 75%), `graduated`, `recently_active`. `q` or `search` matches name, ticker or mint. Optional `destination`. |
| `GET /api/tokens/trending` | Trending tokens over the last 24h, with the scoring weights. |
| `GET /api/tokens/new` | Newest launches. |
| `GET /api/tokens/graduated` | Graduated tokens, most recent first. |
| `GET /api/tokens/:mint` | Token with `curve`, `launchConfig`, `pool` and `graduation`. |
| `GET /api/tokens/:mint/chart?timeframe=` | `5m`, `15m`, `1h` (default), `4h`, `24h`, `7d`, `all`. |
| `GET /api/tokens/:mint/trades` | Newest first. Optional `side=BUY|SELL` and `trader`. |
| `GET /api/tokens/:mint/holders` | Ranked holders, excluded accounts and the methodology. |
| `GET /api/tokens/:mint/quote?side=buy|sell&amount=&slippageBps=` | Quote from the current on-chain curve. `amount` is lamports for buys and base units for sells. |

`status` is one of `Active`, `MigrationPending`, `Graduating`, `MigrationFailed`, `Graduated`.

### Charts

Charts are built only from indexed trades. Buckets without trades are omitted. `state` is `empty` when there are no trades in the range, `limited` when there are fewer than three trades or only one candle, and `ok` otherwise. `priceChangePct` is only set when `state` is `ok`. `markers` lists up to the last 100 trades.

### Holders

Every SPL token account for the mint is read from chain and summed per owner wallet. Zero balances are ignored. The bonding curve vault, the migration authority, and Raydium CPMM and Meteora DAMM v2 pool vaults are excluded from the count and listed under `excluded`. Holders refresh after each indexed transaction for the token and on a timer, which also catches plain transfers.

## Launch

| Route | Description |
| --- | --- |
| `GET /api/launch/config` | Ticker rules, tokenomics defaults and limits, fees and available destinations. |
| `GET /api/launch/ticker?base=CATZ` | Returns `{ baseTicker, finalTicker, available }`. |
| `POST /api/uploads/image` | `{ "data": "<base64>" }` for PNG, JPEG, GIF or WebP. Returns `{ id, url }`. |
| `GET /api/assets/:file` | Serves stored images and metadata. |
| `POST /api/launch/prepare` | Validates the launch and returns the transaction to sign. |
| `POST /api/launch/verify` | Confirms the launch on chain and indexes it. |

`POST /api/launch/prepare` body:

```json
{
  "creator": "<wallet>",
  "mint": "<optional public key of a client-generated mint keypair>",
  "name": "Catz Coin",
  "baseTicker": "CATZ",
  "description": "A cat coin",
  "logo": "<base64 image>",
  "website": "https://example.com",
  "twitter": "https://x.com/example",
  "telegram": "https://t.me/example",
  "socialLinks": [{ "label": "Discord", "url": "https://discord.gg/example" }],
  "graduationDestination": "Meteora",
  "tokenomics": { "decimals": 6, "totalSupply": "1000000000000000", "curveAllocation": "800000000000000", "creatorFeeEnabled": true }
}
```

- Only `baseTicker` is accepted. Unknown fields such as `symbol` or `ticker` are rejected. The final ticker is the uppercased base plus `TURE`.
- The final ticker is checked against the database and the on-chain `TickerRegistry` PDA. A duplicate returns 409 `ticker_taken`.
- `logoId` from `/api/uploads/image` can replace `logo`.
- Creator token allocations are not supported by the program. Creators can only waive their own fee.
- Raydium is available once the on-chain config has a Raydium AMM config.

The response has `transaction` (base64 v0 transaction), `requiredSigners`, `mint`, `finalTicker`, `metadataUri`, `accounts` and `preview` with the estimated cost. With a client `mint` the transaction is fully unsigned and both the creator and the mint keypair sign it. Without one, the server creates a throwaway mint keypair, adds only the mint signature and discards the key.

`POST /api/launch/verify` takes `{ signature, mint? }`. It fetches the transaction from RPC and checks that it succeeded and contains `create_launch`. It returns 202 `pending` until the transaction is visible, 400 for failed or unrelated transactions, and 200 `confirmed` with the indexed token.

## Wallets and community

| Route | Description |
| --- | --- |
| `GET /api/portfolio/:wallet` | On-chain SOL and FUTURE token balances, positions, PnL, trade history, launched and graduated tokens, creator activity. |
| `GET /api/creator/:wallet` | Public creator profile, stats, tokens, graduations and activity. |
| `PUT /api/creator/:wallet` | Owner only. `username`, `avatarUrl`, `bio`, `website`, `twitter`, `telegram`, `socialLinks`. |
| `POST /api/reports` | Signed in. `{ mint }` or `{ wallet }` plus `reason` (`scam`, `impersonation`, `spam`, `offensive`, `other`) and optional `details`. |
| `GET /api/leaderboard?period=24h|7d|30d|all&limit=10` | `topTokens`, `topCreators`, `highestVolume`, `mostActive`, `recentlyGraduated`, with `periodLabel` and a disclaimer. |
| `GET /api/platform/stats` | Totals computed from indexed data. |
| `GET /api/health` | Database, RPC and indexer status. |
| `GET /api/stream?mint=` | Server-sent `update` events for newly indexed transactions. |

Realized PnL uses average cost, with fees included. It is `null` with a `reason` when the on-chain balance doesn't match indexed trades, when tokens were sold without a known cost basis, or after graduation.

### Trending

The score combines unique traders (30%), adjusted volume (20%), activity (15%), sustained activity (15%), holder growth (10%), liquidity (5%) and price momentum (5%). Each wallet's volume is capped at 2 SOL, round-trip volume is discounted by 75%, trades under 0.001 SOL and the creator's own trades are ignored, and at least two independent traders are needed.

## Admin

Roles come from `ADMIN_WALLETS` and `MODERATOR_WALLETS`. Every change writes an `AdminLog` row, and the database rejects updates and deletes on that table. No admin route can move user funds.

| Route | Role | Description |
| --- | --- | --- |
| `GET /api/admin/me` | moderator | Current role |
| `GET /api/admin/metrics` | moderator | Platform metrics and revenue |
| `GET /api/admin/transactions` | moderator | Filter by `status`, `mint`, `instruction` |
| `GET /api/admin/migrations` | moderator | Failed or erroring migrations, or filter by `status` |
| `POST /api/admin/migrations/:mint/retry` | admin | Requeue for the graduation worker |
| `GET /api/admin/reports` | moderator | Filter by `status` |
| `PATCH /api/admin/reports/:id` | moderator | `{ status: REVIEWING|RESOLVED|DISMISSED, resolution? }` |
| `GET /api/admin/users` | moderator | `q`, `banned` |
| `PATCH /api/admin/users/:wallet` | moderator | `{ banned, reason? }` |
| `PATCH /api/admin/tokens/:mint` | moderator | `{ hidden, reason? }` |
| `GET /api/admin/fees` | admin | On-chain fee config and limits |
| `POST /api/admin/fees/transaction` | admin | Unsigned `update_config` for the on-chain admin to sign |
| `GET /api/admin/health` | moderator | Protocol and indexer health |
| `GET /api/admin/logs` | admin | Audit log |
