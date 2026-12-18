# Security Threat Model

| Threat | Mitigation Implemented | Residual Risk / Audit Focus |
|---|---|---|
| Unauthorized vault drain | `future_vault` requires `vault_authority` PDA signer from `future_core` on all outflows | Formal verification of CPI signer seeds |
| Double redemption / replay | Claim tokens burned before payout + unique `SettlementReceipt` PDA per `(series, claimant, nonce)` | Concurrent tx stress testing on mainnet-beta |
| Under-collateralized backed series | `activate_series` and `mint_claim` enforce `vault.reserved_amount >= liability` | Token-2022 transfer-fee mints need net-received accounting in v2 |
| Oracle spoofing / replay | Strict `oracle_authority` signer check + strictly increasing `nonce > last_nonce` | Single-signer oracle key compromise (use multisig/Pyth/Switchboard adapter in v2) |
| Post-activation rug of terms | `update_draft_series` and `add_outcome_branch` strictly require `SeriesStatus::Draft` | External offchain metadata URI mutability (pin to IPFS/Arweave) |
| Conditional asset misrepresentation | `validate_risk_classification` blocks `CONDITIONAL` assets from claiming `FULLY_COLLATERALIZED` | Third-party UIs must honor FSA-1 risk labels |

**Audit Status:** No independent third-party security audit has been completed yet. Do not deploy to Solana Mainnet-Beta without an external audit and multisig upgrade authority.
