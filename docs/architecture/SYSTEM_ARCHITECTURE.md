# System Architecture

FUTURE separates onchain settlement truth from offchain indexing and presentation:

1. **Onchain Layer (Solana / Anchor):**
   - `future_core`: Owns protocol config, FSA-1 series, condition graphs, outcome branches, claim minting/transfers, oracle attestations, and immutable settlement receipts.
   - `future_vault`: Holds collateral in PDA-controlled SPL Token / Token-2022 accounts. Releases funds solely via verified CPI from `future_core`'s `vault_authority` PDA.
   - `future_registry`: Tracks FSA-1 standard versions, series metadata URIs, condition adapters, and two-step governance transfers.
2. **SDK Layer (`@future-protocol/sdk`):**
   - Self-contained TypeScript client with bundled Anchor IDLs and deterministic PDA derivation helpers. Independent of the FUTURE web UI.
3. **Indexer & API Layer (`backend/api`):**
   - Idempotent Solana RPC log/event indexer writing to PostgreSQL via Prisma (18 models).
   - Fastify v5 REST API with wallet ed25519 challenge-response auth, rate limiting, Zod validation, and OpenAPI 3.1 docs at `/docs`.
   - The backend never acts as the authority for balances or settlement validity.
4. **Frontend Layer (`app/web`):**
   - Next.js App Router + Tailwind CSS + Phantom/Solflare Wallet Standard adapters.
