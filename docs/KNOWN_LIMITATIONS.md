# Known Limitations & Outstanding Work

1. **Marketplace Escrow (v2):** The Marketplace module indexes transferable FSA-1 listings and peer-to-peer transfers, but atomic onchain order-book escrow is intentionally deferred to v2 (clearly labeled in the API and UI).
2. **Token-2022 Transfer-Fee Mints:** `future_vault` uses `token_interface` for SPL Token / Token-2022 compatibility, but mints with non-zero transfer fees should be explicitly accounted for via pre/post balance delta checks before mainnet support.
3. **Audit & Mainnet Readiness:** Programs have passed unit tests and a 24-case local validator suite, but have not undergone an independent external smart contract audit.
4. **Devnet Deployment:** Requires a funded Devnet wallet (~4–6 SOL across all three programs) when Devnet faucets are available.
