use anchor_lang::prelude::*;

#[error_code]
pub enum FutureError {
    #[msg("Protocol is currently paused")]
    ProtocolPaused,
    #[msg("Unauthorized protocol authority")]
    UnauthorizedAuthority,
    #[msg("Unauthorized series issuer")]
    UnauthorizedIssuer,
    #[msg("Protocol fee exceeds maximum allowed basis points (500 bps)")]
    FeeTooHigh,
    #[msg("Invalid series identifier (must be 3-64 lowercase alphanumeric/hyphen chars)")]
    InvalidSeriesId,
    #[msg("Invalid series name or symbol")]
    InvalidMetadata,
    #[msg("Total supply must be greater than zero")]
    InvalidSupply,
    #[msg("Risk classification does not match asset type")]
    InvalidRiskClassification,
    #[msg("Expiry slot must be strictly in the future")]
    InvalidExpirySlot,
    #[msg("Invalid condition graph configuration")]
    InvalidConditionGraph,
    #[msg("Series is not in DRAFT status; terms are immutable once active")]
    SeriesNotDraft,
    #[msg("Series is not in ACTIVE status")]
    SeriesNotActive,
    #[msg("Series is not in SETTLED status")]
    SeriesNotSettled,
    #[msg("Series is not eligible for refund")]
    RefundNotAvailable,
    #[msg("Series has expired")]
    SeriesExpired,
    #[msg("Series has not yet reached expiry slot")]
    SeriesNotExpired,
    #[msg("Insufficient collateral deposited in vault to cover liability")]
    InsufficientCollateral,
    #[msg("Minting exceeds total configured claim supply")]
    SupplyCapExceeded,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Claims for this series are non-transferable")]
    NonTransferable,
    #[msg("Claim has already been consumed or expired")]
    ClaimAlreadyConsumed,
    #[msg("Condition index out of bounds")]
    InvalidConditionIndex,
    #[msg("Condition is not yet satisfied")]
    ConditionNotSatisfied,
    #[msg("Invalid oracle authority for this condition")]
    UnauthorizedOracle,
    #[msg("Oracle nonce must strictly increase (replay detected)")]
    OracleReplayDetected,
    #[msg("Branch ID exceeds maximum allowed branches (0..3)")]
    InvalidBranchId,
    #[msg("Payout basis points must be between 0 and 10000")]
    InvalidPayoutBps,
    #[msg("Settlement branch already selected")]
    BranchAlreadySelected,
    #[msg("Delay extension has already been used")]
    DelayAlreadyUsed,
    #[msg("Selected branch does not support this settlement operation")]
    InvalidSettlementPolicy,
    #[msg("Vault does not belong to this series")]
    InvalidVaultAccount,
    #[msg("Token mint mismatch")]
    TokenMintMismatch,
    #[msg("Claimant does not own the provided claim token account")]
    InvalidClaimOwner,
    #[msg("Treasury token account owner does not match protocol treasury")]
    InvalidTreasuryAccount,
    #[msg("Cannot close series or withdraw unused collateral while claims are outstanding")]
    OutstandingClaimsRemain,
    #[msg("Operation only valid for backed assets")]
    NotBackedAsset,
    #[msg("Arithmetic overflow or underflow")]
    MathOverflow,
    #[msg("Target account missing or invalid for ACCOUNT_STATE condition")]
    InvalidStateAccount,
    #[msg("Condition has already been verified")]
    ConditionAlreadyVerified,
}
