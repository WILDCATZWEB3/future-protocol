# Security & Upgrade Governance Model

- **Upgrade Authority & Governance:** `future_registry` enforces a two-step governance transfer (`propose_governance_transfer` -> `accept_governance_transfer`). Production deployments must transfer BPF loader upgrade authority to a multisig (e.g., Squads v4) with timelock disclosure; active series terms cannot be retroactively modified by any upgrade.
- **No Unbounded Vectors:** `ConditionGraph` uses a fixed `[ConditionNode; 8]` array; `MAX_BRANCHES = 4`.
- **No Floating Point:** All payouts and fees use `u128` checked integer arithmetic in basis points.
- **Checks-Effects-Interactions:** Claim tokens are burned and supply/vault accounting is updated before CPI token transfers.
- **Backstop Invariants (Backed Assets):**
  1. `vault.reserved_amount >= series.outstanding_supply`
  2. `reserved + redeemed + refunded + withdrawn_unused + fees_accrued == deposited`
  3. Issuers cannot withdraw unused collateral until `outstanding_supply == 0` and series is terminal.
  4. Double redemption is prevented by both SPL token burning and unique `SettlementReceipt` PDA creation.
