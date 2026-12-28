use crate::state::{CurveStatus, GraduationDestination};
use anchor_lang::prelude::*;

#[event]
pub struct ConfigUpdatedEvent {
    pub admin: Pubkey,
    pub fee_recipient: Pubkey,
    pub platform_fee_bps: u16,
    pub creator_fee_bps: u16,
    pub graduation_threshold_lamports: u64,
    pub paused: bool,
    pub timestamp: i64,
}

#[event]
pub struct LaunchCreatedEvent {
    pub mint: Pubkey,
    pub curve: Pubkey,
    pub creator: Pubkey,
    pub name: String,
    pub final_ticker: String,
    pub uri: String,
    pub graduation_destination: GraduationDestination,
    pub total_supply: u64,
    pub decimals: u8,
    pub curve_token_allocation: u64,
    pub virtual_sol_reserves: u64,
    pub virtual_token_reserves: u64,
    pub graduation_threshold_lamports: u64,
    pub platform_fee_bps: u16,
    pub creator_fee_bps: u16,
    pub timestamp: i64,
}

#[event]
pub struct TradeEvent {
    pub mint: Pubkey,
    pub trader: Pubkey,
    pub is_buy: bool,
    pub gross_sol: u64,
    pub net_sol: u64,
    pub token_amount: u64,
    pub platform_fee: u64,
    pub creator_fee: u64,
    pub virtual_sol_reserves: u64,
    pub virtual_token_reserves: u64,
    pub real_sol_reserves: u64,
    pub real_token_reserves: u64,
    pub timestamp: i64,
}

#[event]
pub struct GraduationReadyEvent {
    pub mint: Pubkey,
    pub curve: Pubkey,
    pub graduation_destination: GraduationDestination,
    pub real_sol_reserves: u64,
    pub migration_token_amount: u64,
    pub timestamp: i64,
}

#[event]
pub struct GraduationStatusEvent {
    pub mint: Pubkey,
    pub curve: Pubkey,
    pub previous: CurveStatus,
    pub status: CurveStatus,
    pub actor: Pubkey,
    pub attempts: u16,
    pub timestamp: i64,
}

#[event]
pub struct GraduationCompletedEvent {
    pub mint: Pubkey,
    pub curve: Pubkey,
    pub graduation_destination: GraduationDestination,
    pub pool: Pubkey,
    pub sol_migrated: u64,
    pub tokens_migrated: u64,
    pub tokens_burned: u64,
    pub timestamp: i64,
}

#[event]
pub struct FeesClaimedEvent {
    pub recipient: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    pub is_platform: bool,
    pub timestamp: i64,
}
