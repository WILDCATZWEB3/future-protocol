use anchor_lang::prelude::*;

pub mod constants;
pub mod curve;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod migration;
pub mod state;
pub mod ticker;
pub mod utils;
pub mod wide;

use instructions::*;

declare_id!("7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC");

#[program]
pub mod future_launchpad {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeConfig>, params: ConfigParams) -> Result<()> {
        instructions::config::initialize_config(ctx, params)
    }

    pub fn update_config(ctx: Context<UpdateConfig>, params: ConfigParams, new_admin: Option<Pubkey>) -> Result<()> {
        instructions::config::update_config(ctx, params, new_admin)
    }

    pub fn create_launch(ctx: Context<CreateLaunch>, params: CreateLaunchParams) -> Result<()> {
        instructions::launch::create_launch(ctx, params)
    }

    pub fn buy(ctx: Context<Trade>, sol_in: u64, min_tokens_out: u64) -> Result<()> {
        instructions::trade::buy(ctx, sol_in, min_tokens_out)
    }

    pub fn sell(ctx: Context<Trade>, tokens_in: u64, min_sol_out: u64) -> Result<()> {
        instructions::trade::sell(ctx, tokens_in, min_sol_out)
    }

    pub fn begin_graduation(ctx: Context<GraduationStep>) -> Result<()> {
        instructions::graduation::begin_graduation(ctx)
    }

    pub fn complete_graduation<'info>(
        ctx: Context<'_, '_, 'info, 'info, CompleteGraduation<'info>>,
        rent_budget: u64,
    ) -> Result<()> {
        instructions::graduation::complete_graduation(ctx, rent_budget)
    }

    pub fn mark_migration_failed(ctx: Context<GraduationStep>) -> Result<()> {
        instructions::graduation::mark_migration_failed(ctx)
    }

    pub fn retry_graduation(ctx: Context<GraduationStep>) -> Result<()> {
        instructions::graduation::retry_graduation(ctx)
    }

    pub fn claim_platform_fees(ctx: Context<ClaimPlatformFees>) -> Result<()> {
        instructions::config::claim_platform_fees(ctx)
    }

    pub fn claim_creator_fees(ctx: Context<ClaimCreatorFees>) -> Result<()> {
        instructions::trade::claim_creator_fees(ctx)
    }
}
