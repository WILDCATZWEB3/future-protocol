use crate::constants::*;
use crate::errors::LaunchpadError;
use crate::events::*;
use crate::migration;
use crate::program::FutureLaunchpad;
use crate::state::GlobalConfig;
use crate::utils;
use anchor_lang::prelude::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct ConfigParams {
    pub fee_recipient: Pubkey,
    pub platform_fee_bps: u16,
    pub creator_fee_bps: u16,
    pub graduation_threshold_lamports: u64,
    pub paused: bool,
}

fn validate(p: &ConfigParams) -> Result<()> {
    require!(p.fee_recipient != Pubkey::default(), LaunchpadError::InvalidFeeRecipient);
    require!(p.platform_fee_bps <= MAX_PLATFORM_FEE_BPS, LaunchpadError::FeeTooHigh);
    require!(p.creator_fee_bps <= MAX_CREATOR_FEE_BPS, LaunchpadError::FeeTooHigh);
    require!(
        (MIN_GRADUATION_THRESHOLD..=MAX_GRADUATION_THRESHOLD).contains(&p.graduation_threshold_lamports),
        LaunchpadError::InvalidGraduationThreshold
    );
    Ok(())
}

fn apply(c: &mut GlobalConfig, p: &ConfigParams) {
    c.fee_recipient = p.fee_recipient;
    c.platform_fee_bps = p.platform_fee_bps;
    c.creator_fee_bps = p.creator_fee_bps;
    c.graduation_threshold_lamports = p.graduation_threshold_lamports;
    c.paused = p.paused;
}

fn emit_config(c: &GlobalConfig) -> Result<()> {
    emit!(ConfigUpdatedEvent {
        admin: c.admin,
        fee_recipient: c.fee_recipient,
        platform_fee_bps: c.platform_fee_bps,
        creator_fee_bps: c.creator_fee_bps,
        graduation_threshold_lamports: c.graduation_threshold_lamports,
        paused: c.paused,
        timestamp: Clock::get()?.unix_timestamp,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + GlobalConfig::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, GlobalConfig>,
    /// CHECK: system-owned PDA that holds platform fees.
    #[account(mut, seeds = [FEE_VAULT_SEED], bump)]
    pub fee_vault: SystemAccount<'info>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ LaunchpadError::Unauthorized)]
    pub program: Program<'info, FutureLaunchpad>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ LaunchpadError::Unauthorized)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

pub fn initialize_config(ctx: Context<InitializeConfig>, params: ConfigParams) -> Result<()> {
    validate(&params)?;
    utils::fund_rent_exempt(
        &ctx.accounts.system_program.to_account_info(),
        &ctx.accounts.admin.to_account_info(),
        &ctx.accounts.fee_vault.to_account_info(),
    )?;
    let c = &mut ctx.accounts.config;
    c.admin = ctx.accounts.admin.key();
    apply(c, &params);
    c.raydium_amm_config = Pubkey::default();
    c.meteora_fallback_config = Pubkey::default();
    c.total_launches = 0;
    c.bump = ctx.bumps.config;
    c.fee_vault_bump = ctx.bumps.fee_vault;
    emit_config(c)
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ LaunchpadError::Unauthorized)]
    pub config: Account<'info, GlobalConfig>,
    /// CHECK: validated as a Raydium CPMM AmmConfig when supplied.
    pub raydium_amm_config: Option<UncheckedAccount<'info>>,
    /// CHECK: validated as a Meteora DAMM v2 compounding Config when supplied.
    pub meteora_fallback_config: Option<UncheckedAccount<'info>>,
}

pub fn update_config(ctx: Context<UpdateConfig>, params: ConfigParams, new_admin: Option<Pubkey>) -> Result<()> {
    validate(&params)?;
    let c = &mut ctx.accounts.config;
    apply(c, &params);
    if let Some(acc) = ctx.accounts.raydium_amm_config.as_ref() {
        migration::validate_raydium_config(acc)?;
        c.raydium_amm_config = acc.key();
    }
    if let Some(acc) = ctx.accounts.meteora_fallback_config.as_ref() {
        migration::validate_meteora_config(acc)?;
        c.meteora_fallback_config = acc.key();
    }
    if let Some(next) = new_admin {
        require!(next != Pubkey::default(), LaunchpadError::InvalidAdmin);
        c.admin = next;
    }
    emit_config(c)
}

#[derive(Accounts)]
pub struct ClaimPlatformFees<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = fee_recipient @ LaunchpadError::InvalidFeeRecipient)]
    pub config: Account<'info, GlobalConfig>,
    /// CHECK: system-owned PDA holding platform fees.
    #[account(mut, seeds = [FEE_VAULT_SEED], bump = config.fee_vault_bump)]
    pub fee_vault: SystemAccount<'info>,
    /// CHECK: must equal config.fee_recipient.
    #[account(mut)]
    pub fee_recipient: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn claim_platform_fees(ctx: Context<ClaimPlatformFees>) -> Result<()> {
    let vault = ctx.accounts.fee_vault.to_account_info();
    let amount = utils::spendable(&vault)?;
    require!(amount > 0, LaunchpadError::NothingToClaim);
    let bump = [ctx.accounts.config.fee_vault_bump];
    utils::transfer_sol(
        &ctx.accounts.system_program.to_account_info(),
        &vault,
        &ctx.accounts.fee_recipient.to_account_info(),
        amount,
        &[&[FEE_VAULT_SEED, &bump]],
    )?;
    emit!(FeesClaimedEvent {
        recipient: ctx.accounts.fee_recipient.key(),
        mint: Pubkey::default(),
        amount,
        is_platform: true,
        timestamp: Clock::get()?.unix_timestamp,
    });
    Ok(())
}
