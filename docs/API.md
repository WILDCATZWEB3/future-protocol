# FUTURE Protocol REST API

Base URL: `http://localhost:4000/api/v1`  
Interactive OpenAPI 3.1 Spec: `http://localhost:4000/docs` (`/docs/json`)

- `POST /auth/nonce` — Request ed25519 sign-in challenge
- `POST /auth/verify` — Verify Solana wallet signature, receive bearer session token
- `GET /auth/session` — Inspect active session
- `GET /series` — List/search/filter FSA-1 series (`status`, `assetType`, `issuer`, `q`, `sort`, `page`, `limit`)
- `GET /series/:id` — Detailed series with conditions, branches, vault, receipts, transfers
- `POST /series/draft` — Authenticated draft metadata registration
- `GET /claims` / `GET /claims/:id` / `GET /claims/:id/history`
- `GET /vaults` / `GET /vaults/:seriesPda`
- `GET /conditions/:seriesPda`
- `GET /marketplace/listings` / `POST /marketplace/listings` / `GET /marketplace/history`
- `GET /activity` / `GET /activity/stats`
- `GET /health` — Database, Solana RPC, and indexer checkpoint health
