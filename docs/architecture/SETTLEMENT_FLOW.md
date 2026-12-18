# Settlement & Branching Flow

1. **Draft & Configure:** Issuer calls `create_series`, adds 1–4 `OutcomeBranch` accounts, and (for `BACKED` series) initializes `VaultState` and deposits 100% of required collateral.
2. **Activate:** Issuer calls `activate_series`. Backed series must satisfy `vault.reserved_amount >= series.total_supply`. Terms lock permanently.
3. **Mint & Transfer:** Issuer mints claims up to `total_supply`. Holders can transfer claims via `transfer_claim` while `ACTIVE` and before `expiry_slot`.
4. **Condition Verification:** Deterministic onchain checks (`verify_condition`) validate slot, timestamp, SHA-256 account state, or authenticated `OracleAttestation` (registered via `register_oracle_result`).
5. **Branch Selection:** `select_settlement_branch` resolves either a one-time `DELAY` expiry extension or locks a terminal settlement branch (`SETTLED`).
6. **Redemption / Refund:** Holders burn claim tokens in `redeem_claim` or `refund_claim`, mint an immutable `SettlementReceipt` PDA, and receive collateral from `future_vault` via verified CPI.
