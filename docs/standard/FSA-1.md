# FSA-1: Future State Asset Standard

**Status:** Draft v1.0  
**Network:** Solana  
**Programs:** `future_core`, `future_vault`, `future_registry`

---

## 1. Standard Overview

FSA-1 (Future State Asset Standard) defines a deterministic, onchain representation for programmable future claims on Solana. An FSA-1 asset represents a verifiable claim on a future settlement — collateral, a future token allocation, access rights, or a conditional obligation — whose execution depends on predefined onchain conditions and outcome branches.

Unlike standard fungible tokens or NFTs, an FSA-1 asset encodes its settlement rules, branching outcomes, expiration policy, and collateral backing directly in program-controlled state. Settlement truth lives strictly onchain; offchain services may index and present FSA-1 assets, but cannot alter ownership or settlement outcomes.

## 2. Asset Identification

Every FSA-1 series is uniquely identified onchain by its Program Derived Address (PDA):

- **FutureSeries PDA:** `["series", issuer_pubkey, series_id_bytes]` under `future_core`
- **Claim Mint PDA:** `["claim_mint", series_pda]` (SPL Token / Token-2022 compatible mint controlled by `future_core`)
- **ConditionGraph PDA:** `["conditions", series_pda]`
- **OutcomeBranch PDA:** `["branch", series_pda, branch_id_u8]`
- **VaultState PDA:** `["vault", series_pda]` under `future_vault`

`series_id` is a lowercase ASCII slug (3 to 64 bytes, `[a-z0-9-]`) unique per issuer.

## 3. Asset Creation

Creation follows a two-stage lifecycle so terms are verified before any claim becomes active:

1. **Draft (`DRAFT`):** The issuer calls `create_series`, defining the asset class (`BACKED` or `CONDITIONAL`), claim supply cap, collateral mint (if backed), bounded condition graph (up to 8 condition nodes), outcome branches (up to 4 branches), transferability flag, and expiration slot. While in `DRAFT`, the issuer may amend terms via `update_draft_series`.
2. **Activation (`ACTIVE`):** The issuer calls `activate_series`. For `BACKED` assets, activation is rejected unless the associated `VaultState` holds reserved collateral covering 100% of total redeemable liability. Once `ACTIVE`, conditions, branches, and payout ratios are immutable.

## 4. Asset Ownership

FSA-1 supports two complementary ownership representations:

- **Tokenized Claim Ownership (SPL Token / Token-2022):** Minting a claim issues claim tokens from `claim_mint` to the holder's token account. At redemption or transfer, `future_core` validates actual token account ownership and balance directly from the SPL Token account rather than trusting a cached owner field.
- **Claim Record (`FutureClaim` PDA):** Records `series`, `claim_id`, initial/last recorded `owner`, `amount`, `status` (`ACTIVE`, `REDEEMED`, `REFUNDED`, `EXPIRED`), and creation timestamp.

## 5. Asset Transfer

When a series has `transferable = true` and is in `ACTIVE` status, holders may transfer claims via `transfer_claim`. Transfers:
- Require the current holder's signature and actual token account ownership.
- Move the exact token balance atomically via SPL Token CPI — no duplication is possible.
- Reject transfers of consumed (`REDEEMED`, `REFUNDED`) or `EXPIRED` claims.
- Record the updated holder on the `FutureClaim` account when transferring a discrete claim record.

## 6. Claim Types

FSA-1 distinguishes two explicit classes:

| Class | Code | Collateral Requirement | Risk Classification |
|---|---|---|---|
| **Backed Future Asset** | `BACKED` (0) | 100% collateralized in `future_vault` before activation | `FULLY_COLLATERALIZED` |
| **Conditional Future Asset** | `CONDITIONAL` (1) | Optional / 0% onchain collateral | `ISSUER_DEPENDENT` or `UNCOLLATERALIZED_RIGHT` |

Interfaces and integrators **must** display `CONDITIONAL` assets with their explicit risk classification and never imply guaranteed financial redemption.

## 7. Collateralization

For `BACKED` assets:
- Collateral is held in a token account owned by the `VaultState` PDA in `future_vault`.
- Only `future_core` (via verified CPI signer authority) may instruct `future_vault` to release collateral for redemptions or refunds.
- **Invariants enforced on every state transition:**
  1. `reserved_amount >= outstanding_liability`
  2. `redeemed_amount + refunded_amount <= deposited_amount`
  3. Issuers cannot withdraw reserved collateral while valid claims remain outstanding.
  4. Unused collateral may only be withdrawn after the series reaches `SETTLED`, `EXPIRED`, or `CLOSED` with zero outstanding redeemable liability.

## 8. Condition Representation

Conditions are stored in a fixed-size `ConditionGraph` account (maximum 8 nodes, no unbounded vectors).

Supported top-level combinators:
- `AND`: All configured nodes must be verified.
- `OR`: At least one configured node must be verified.
- `THRESHOLD`: At least `threshold` (1..=node_count) nodes must be verified.

Supported deterministic node operators:
- `SLOT_REACHED`: `clock.slot >= target_slot`
- `TIMESTAMP_REACHED`: `clock.unix_timestamp >= target_timestamp`
- `BEFORE`: `clock.unix_timestamp < target_timestamp`
- `AFTER`: `clock.unix_timestamp > target_timestamp`
- `ACCOUNT_STATE`: Verifies a target Solana account's SHA-256 data hash matches `expected_hash` (checked against an approved account).
- `ORACLE_VERIFIED`: Verifies an authenticated, replay-protected `OracleResult` signed by the series' designated `oracle_authority` with a strictly monotonic nonce.

Arbitrary user-supplied bytecode or untrusted CPI targets are strictly prohibited.

## 9. Branching Logic

Each series defines 1 to 4 `OutcomeBranch` accounts before activation:
- `SUCCESS`: Primary settlement (e.g., `REDEEM_COLLATERAL` or `REDEEM_RIGHT`).
- `DELAY`: Extends `expiry_slot` by a bounded, predefined `extension_slots` value once when its condition triggers.
- `FAILURE`: Triggers `REFUND_COLLATERAL` or `EXPIRE_VOID`.
- `FALLBACK`: Secondary settlement path if primary conditions do not resolve before fallback criteria.

Once a terminal settlement branch is selected via `select_settlement_branch`, no other terminal branch may be selected.

## 10. Settlement Rules

1. A branch's referenced condition (or graph combinator) must be verified onchain via `verify_condition`.
2. `select_settlement_branch` transitions the series from `ACTIVE` to `SETTLED` (or extends `expiry_slot` for a `DELAY` branch) and locks `active_branch`.
3. Eligible holders execute `redeem_claim` (for redeem branches) or `refund_claim` (for refund branches).
4. Protocol fees (in basis points, capped at 500 bps / 5%) are calculated with checked integer arithmetic and routed to the protocol treasury.

## 11. Expiration

If `clock.slot >= series.expiry_slot` while the series is still `ACTIVE`, any actor may call `expire_series`. Expiration transitions the series to `EXPIRED` and applies its predefined expiration policy (`REFUND` for backed claims, `EXPIRE_VOID`, or `FALLBACK_BRANCH`). Expired claims cannot be redeemed under the primary success branch.

## 12. Revocation

Active FSA-1 series **cannot** be unilaterally revoked by the issuer. Draft series that have never been activated and have zero outstanding claims may be closed via `close_series`.

## 13. Redemption

`redeem_claim`:
- Verifies protocol is not paused, series is `SETTLED`, selected branch permits redemption, and the claimant owns the claim token account.
- Burns the redeemed claim tokens (preventing reuse or transfer).
- Creates a unique `SettlementReceipt` PDA (`["receipt", series_pda, claimant, nonce_le_bytes]`) — preventing replay and double redemption.
- For `BACKED` series, invokes `future_vault::process_redemption` via CPI using `future_core`'s PDA signer to transfer net collateral to the claimant and protocol fee to the treasury.

## 14. Execution Receipts

Every settlement produces an immutable `SettlementReceipt` account containing:
- `series`, `claimant`, `amount`, `branch_id`, `transaction_nonce`, `executed_at`, `status`, `bump`.

## 15. Version Compatibility

`FutureConfig` and `future_registry` track semantic standard versions (`standard_version = 1` for FSA-1). Upgrades require explicit governance authorization recorded in `future_registry` and cannot retroactively mutate active series rules.

## 16. Error Handling

All instructions return deterministic Anchor error codes (6000–6099 in `future_core`, 6100–6199 in `future_vault`, 6200–6299 in `future_registry`). Failed instructions abort atomically with no partial state mutation.

## 17. Security Requirements

- Checked integer arithmetic everywhere; zero floating-point math.
- Strict PDA seed and bump verification on all accounts.
- Mint, owner, and vault authority verification on every token operation.
- Reentrancy-safe state updates before CPI transfers.
- Monotonic nonce replay protection for oracle attestations and settlement receipts.

## 18. Third-Party Integration

Developers can integrate FSA-1 without using the FUTURE web application by:
1. Validating series metadata against `docs/standard/fsa-1.schema.json`.
2. Installing `@future-protocol/sdk` or invoking `future_core` / `future_vault` / `future_registry` directly via their Anchor IDLs.
3. Reading onchain accounts directly from any Solana RPC endpoint.
