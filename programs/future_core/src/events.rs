use anchor_lang::prelude::*;
use future_types::{AssetType, OutcomeType, ReceiptStatus, RiskClassification, SettlementPolicy};

#[event]
pub struct ProtocolInitialized {
    pub authority: Pubkey,
    pub treasury: Pubkey,
    pub protocol_fee_bps: u16,
    pub version: u16,
}

#[event]
pub struct SeriesCreated {
    pub series: Pubkey,
    pub issuer: Pubkey,
    pub series_id: String,
    pub asset_type: AssetType,
    pub risk_classification: RiskClassification,
    pub total_supply: u64,
    pub expiry_slot: u64,
}

#[event]
pub struct SeriesUpdated {
    pub series: Pubkey,
    pub issuer: Pubkey,
    pub total_supply: u64,
    pub expiry_slot: u64,
}

#[event]
pub struct BranchAdded {
    pub series: Pubkey,
    pub branch_id: u8,
    pub outcome_type: OutcomeType,
    pub settlement_policy: SettlementPolicy,
    pub payout_bps: u16,
}

#[event]
pub struct SeriesActivated {
    pub series: Pubkey,
    pub issuer: Pubkey,
    pub activated_at: i64,
}

#[event]
pub struct ClaimMinted {
    pub series: Pubkey,
    pub claim: Pubkey,
    pub claim_id: u64,
    pub recipient: Pubkey,
    pub amount: u64,
}

#[event]
pub struct ClaimTransferred {
    pub series: Pubkey,
    pub from: Pubkey,
    pub to: Pubkey,
    pub amount: u64,
}

#[event]
pub struct ConditionVerified {
    pub series: Pubkey,
    pub condition_index: u8,
    pub verified_at_slot: u64,
}

#[event]
pub struct OracleResultRegistered {
    pub series: Pubkey,
    pub condition_index: u8,
    pub oracle_authority: Pubkey,
    pub nonce: u64,
    pub outcome: bool,
}

#[event]
pub struct SettlementBranchSelected {
    pub series: Pubkey,
    pub branch_id: u8,
    pub outcome_type: OutcomeType,
    pub settlement_policy: SettlementPolicy,
}

#[event]
pub struct ClaimSettled {
    pub series: Pubkey,
    pub claimant: Pubkey,
    pub amount: u64,
    pub payout_net: u64,
    pub fee_amount: u64,
    pub branch_id: u8,
    pub transaction_nonce: u64,
    pub status: ReceiptStatus,
}

#[event]
pub struct SeriesExpired {
    pub series: Pubkey,
    pub expired_at_slot: u64,
}

#[event]
pub struct SeriesClosed {
    pub series: Pubkey,
    pub issuer: Pubkey,
}

#[event]
pub struct ProtocolPauseChanged {
    pub paused: bool,
    pub authority: Pubkey,
}
