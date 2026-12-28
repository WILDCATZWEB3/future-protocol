use crate::constants::*;
use crate::curve::{Fees, Reserves};
use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct GlobalConfig {
    pub admin: Pubkey,
    pub fee_recipient: Pubkey,
    pub platform_fee_bps: u16,
    pub creator_fee_bps: u16,
    pub graduation_threshold_lamports: u64,
    pub paused: bool,
    /// Raydium CPMM AmmConfig used for migrations.
    pub raydium_amm_config: Pubkey,
    /// Optional Meteora DAMM v2 compounding Config used if the customizable pool is taken.
    pub meteora_fallback_config: Pubkey,
    pub total_launches: u64,
    pub bump: u8,
    pub fee_vault_bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct TickerRegistry {
    #[max_len(MAX_SYMBOL_LEN)]
    pub final_ticker: String,
    pub mint: Pubkey,
    pub creator: Pubkey,
    pub created_at: i64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum GraduationDestination {
    Meteora,
    Raydium,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum CurveStatus {
    Active,
    Graduating,
    Graduated,
    MigrationPending,
    MigrationFailed,
}

#[account]
#[derive(InitSpace)]
pub struct LaunchCurve {
    pub creator: Pubkey,
    pub mint: Pubkey,
    #[max_len(MAX_NAME_LEN)]
    pub name: String,
    #[max_len(MAX_SYMBOL_LEN)]
    pub final_ticker: String,
    #[max_len(MAX_URI_LEN)]
    pub uri: String,
    pub graduation_destination: GraduationDestination,
    pub total_supply: u64,
    pub decimals: u8,
    pub curve_token_allocation: u64,
    pub virtual_sol_reserves: u64,
    pub virtual_token_reserves: u64,
    pub real_sol_reserves: u64,
    pub real_token_reserves: u64,
    pub graduation_threshold_lamports: u64,
    pub status: CurveStatus,
    pub migrated_pool_address: Pubkey,
    pub fees_collected: u64,
    pub created_at: i64,
    /// Fees are fixed for the lifetime of a launch.
    pub platform_fee_bps: u16,
    pub creator_fee_bps: u16,
    pub creator_fees_accrued: u64,
    pub migration_operator: Pubkey,
    pub migration_attempts: u16,
    pub bump: u8,
    pub sol_vault_bump: u8,
    pub curve_vault_bump: u8,
}

impl LaunchCurve {
    pub fn reserves(&self) -> Reserves {
        Reserves {
            virtual_sol: self.virtual_sol_reserves,
            virtual_token: self.virtual_token_reserves,
            real_sol: self.real_sol_reserves,
            real_token: self.real_token_reserves,
        }
    }

    pub fn set_reserves(&mut self, r: Reserves) {
        self.virtual_sol_reserves = r.virtual_sol;
        self.virtual_token_reserves = r.virtual_token;
        self.real_sol_reserves = r.real_sol;
        self.real_token_reserves = r.real_token;
    }

    pub fn fees(&self) -> Fees {
        Fees { platform_bps: self.platform_fee_bps, creator_bps: self.creator_fee_bps }
    }

    pub fn eligible(&self) -> bool {
        self.real_sol_reserves >= self.graduation_threshold_lamports
    }
}
