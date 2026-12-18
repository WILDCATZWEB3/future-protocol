use anchor_lang::prelude::*;
use future_conditions::ConditionNode;
use future_types::{
    AssetType, BranchStatus, ClaimStatus, ConditionCombinator, ExpirationPolicy, OutcomeType,
    ReceiptStatus, RiskClassification, SeriesStatus, SettlementPolicy, MAX_CONDITIONS,
};

#[account]
#[derive(InitSpace)]
pub struct FutureConfig {
    pub authority: Pubkey,
    pub treasury: Pubkey,
    pub protocol_fee_bps: u16,
    pub paused: bool,
    pub version: u16,
    pub vault_authority_bump: u8,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct FutureSeries {
    pub issuer: Pubkey,
    #[max_len(64)]
    pub series_id: String,
    #[max_len(64)]
    pub name: String,
    #[max_len(16)]
    pub symbol: String,
    pub asset_type: AssetType,
    pub risk_classification: RiskClassification,
    pub transferable: bool,
    pub claim_mint: Pubkey,
    pub collateral_mint: Pubkey,
    pub collateral_vault: Pubkey,
    pub total_supply: u64,
    pub minted_supply: u64,
    pub outstanding_supply: u64,
    pub redeemed_supply: u64,
    pub refunded_supply: u64,
    pub settlement_status: SeriesStatus,
    pub condition_graph: Pubkey,
    pub expiry_slot: u64,
    pub expiration_policy: ExpirationPolicy,
    pub delay_used: bool,
    pub active_branch: u8,
    pub has_active_branch: bool,
    pub created_at: i64,
    pub activated_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct FutureClaim {
    pub series: Pubkey,
    pub claim_id: u64,
    pub owner: Pubkey,
    pub amount: u64,
    pub status: ClaimStatus,
    pub created_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct ConditionGraph {
    pub series: Pubkey,
    pub combinator: ConditionCombinator,
    pub threshold: u8,
    pub condition_count: u8,
    pub conditions: [ConditionNode; MAX_CONDITIONS],
    pub active_branch: u8,
    pub status: SeriesStatus,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct OutcomeBranch {
    pub series: Pubkey,
    pub branch_id: u8,
    pub outcome_type: OutcomeType,
    pub condition_reference: u8,
    pub settlement_policy: SettlementPolicy,
    pub payout_bps: u16,
    pub extension_slots: u64,
    pub status: BranchStatus,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct OracleAttestation {
    pub series: Pubkey,
    pub condition_index: u8,
    pub oracle_authority: Pubkey,
    pub last_nonce: u64,
    pub outcome: bool,
    pub attested_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct SettlementReceipt {
    pub series: Pubkey,
    pub claimant: Pubkey,
    pub amount: u64,
    pub branch_id: u8,
    pub transaction_nonce: u64,
    pub executed_at: i64,
    pub status: ReceiptStatus,
    pub bump: u8,
}
