# Onchain Account Model

All accounts use Anchor 8-byte discriminators, explicit PDA seeds, and canonical bumps:

| Account | Program | PDA Seeds | Purpose |
|---|---|---|---|
| `FutureConfig` | `future_core` | `["config"]` | Global authority, treasury, fee bps (<=500), pause flag, version |
| `FutureSeries` | `future_core` | `["series", issuer, series_id]` | FSA-1 series terms, supply counters, status, expiry, active branch |
| `ClaimMint` | `future_core` | `["claim_mint", series]` | SPL Token / Token-2022 mint controlled by `FutureSeries` PDA |
| `ConditionGraph` | `future_core` | `["conditions", series]` | Fixed-size array of up to 8 `ConditionNode`s + combinator |
| `OutcomeBranch` | `future_core` | `["branch", series, branch_id]` | Predefined settlement branch (Success/Delay/Failure/Fallback) |
| `FutureClaim` | `future_core` | `["claim", series, claim_id_le]` | Discrete claim metadata record |
| `OracleAttestation` | `future_core` | `["oracle", series, cond_idx]` | Monotonic-nonce replay-protected oracle outcome |
| `SettlementReceipt` | `future_core` | `["receipt", series, claimant, nonce_le]` | Immutable settlement / refund proof |
| `VaultState` | `future_vault` | `["vault", series]` | Deposited, reserved, redeemed, refunded, fee accounting |
| `VaultTokenAccount` | `future_vault` | `["vault_token", series]` | Program-owned SPL token account holding collateral |
