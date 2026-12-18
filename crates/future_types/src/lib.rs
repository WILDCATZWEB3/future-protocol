use anchor_lang::prelude::*;

pub mod math;
pub use math::*;

pub const MAX_CONDITIONS: usize = 8;
pub const MAX_BRANCHES: usize = 4;
pub const MAX_SERIES_ID_LEN: usize = 64;
pub const MIN_SERIES_ID_LEN: usize = 3;
pub const MAX_PROTOCOL_FEE_BPS: u16 = 500; // 5.00% hard cap
pub const BPS_DENOMINATOR: u64 = 10_000;
pub const STANDARD_VERSION_FSA1: u16 = 1;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum AssetType {
    Backed = 0,
    Conditional = 1,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum RiskClassification {
    FullyCollateralized = 0,
    IssuerDependent = 1,
    UncollateralizedRight = 2,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum SeriesStatus {
    Draft = 0,
    Active = 1,
    Settled = 2,
    Expired = 3,
    Closed = 4,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum ClaimStatus {
    Active = 0,
    Redeemed = 1,
    Refunded = 2,
    Expired = 3,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum ConditionCombinator {
    And = 0,
    Or = 1,
    Threshold = 2,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum ConditionOperator {
    Before = 0,
    After = 1,
    SlotReached = 2,
    TimestampReached = 3,
    AccountState = 4,
    OracleVerified = 5,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum OutcomeType {
    Success = 0,
    Delay = 1,
    Failure = 2,
    Fallback = 3,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum SettlementPolicy {
    RedeemCollateral = 0,
    RefundCollateral = 1,
    ExtendExpiry = 2,
    RedeemRight = 3,
    ExpireVoid = 4,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum BranchStatus {
    Pending = 0,
    Selected = 1,
    Inactive = 2,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum ExpirationPolicy {
    Refund = 0,
    ExpireVoid = 1,
    FallbackBranch = 2,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum ReceiptStatus {
    Executed = 0,
    Refunded = 1,
}

/// Validates that a series_id is lowercase ASCII [a-z0-9-] with length 3..=64
/// and does not start or end with a hyphen.
pub fn validate_series_id(series_id: &str) -> bool {
    let bytes = series_id.as_bytes();
    if bytes.len() < MIN_SERIES_ID_LEN || bytes.len() > MAX_SERIES_ID_LEN {
        return false;
    }
    if bytes[0] == b'-' || bytes[bytes.len() - 1] == b'-' {
        return false;
    }
    bytes
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

/// Validates risk classification consistency with asset type.
/// Uncollateralized conditional assets may NEVER claim FullyCollateralized.
pub fn validate_risk_classification(asset_type: AssetType, risk: RiskClassification) -> bool {
    match asset_type {
        AssetType::Backed => risk == RiskClassification::FullyCollateralized,
        AssetType::Conditional => {
            risk == RiskClassification::IssuerDependent
                || risk == RiskClassification::UncollateralizedRight
        }
    }
}

impl Default for ConditionOperator {
    fn default() -> Self {
        ConditionOperator::SlotReached
    }
}
