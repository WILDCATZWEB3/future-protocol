use crate::constants::*;
use crate::curve;
use crate::errors::LaunchpadError;
use crate::events::*;
use crate::migration::{self, MigrationAccounts};
use crate::state::*;
use crate::utils;
use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Burn, CloseAccount, Mint, SyncNative, Token, TokenAccount, Transfer};

#[derive(Accounts)]
pub struct GraduationStep<'info> {
    pub operator: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [CURVE_SEED, curve.mint.as_ref()], bump = curve.bump)]
    pub curve: Box<Account<'info, LaunchCurve>>,
}

fn transition(c: &mut Account<LaunchCurve>, next: CurveStatus, actor: Pubkey) -> Result<()> {
    let previous = c.status;
    c.status = next;
    emit!(GraduationStatusEvent {
        mint: c.mint,
        curve: c.key(),
        previous,
        status: next,
        actor,
        attempts: c.migration_attempts,
        timestamp: Clock::get()?.unix_timestamp,
    });
    Ok(())
}

fn start(ctx: Context<GraduationStep>, from: CurveStatus) -> Result<()> {
    let operator = ctx.accounts.operator.key();
    let c = &mut ctx.accounts.curve;
    require!(c.status == from, LaunchpadError::InvalidStatus);
    require!(c.eligible(), LaunchpadError::NotEligibleForGraduation);
    c.migration_operator = operator;
    c.migration_attempts = c.migration_attempts.saturating_add(1);
    transition(c, CurveStatus::Graduating, operator)
}

pub fn begin_graduation(ctx: Context<GraduationStep>) -> Result<()> {
    start(ctx, CurveStatus::MigrationPending)
}

pub fn retry_graduation(ctx: Context<GraduationStep>) -> Result<()> {
    start(ctx, CurveStatus::MigrationFailed)
}

pub fn mark_migration_failed(ctx: Context<GraduationStep>) -> Result<()> {
    let operator = ctx.accounts.operator.key();
    let admin = ctx.accounts.config.admin;
    let c = &mut ctx.accounts.curve;
    require!(c.status == CurveStatus::Graduating, LaunchpadError::InvalidStatus);
    require!(operator == admin || operator == c.migration_operator, LaunchpadError::Unauthorized);
    transition(c, CurveStatus::MigrationFailed, operator)
}

#[derive(Accounts)]
pub struct CompleteGraduation<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, GlobalConfig>>,
    #[account(
        mut,
        seeds = [CURVE_SEED, mint.key().as_ref()],
        bump = curve.bump,
        has_one = mint
    )]
    pub curve: Box<Account<'info, LaunchCurve>>,
    #[account(mut)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(address = WSOL_MINT)]
    pub wsol_mint: Box<Account<'info, Mint>>,
    #[account(
        mut,
        seeds = [CURVE_VAULT_SEED, mint.key().as_ref()],
        bump = curve.curve_vault_bump,
        token::mint = mint,
        token::authority = curve
    )]
    pub curve_vault: Box<Account<'info, TokenAccount>>,
    /// CHECK: system-owned PDA holding the curve's SOL.
    #[account(mut, seeds = [SOL_VAULT_SEED, mint.key().as_ref()], bump = curve.sol_vault_bump)]
    pub sol_vault: SystemAccount<'info>,
    /// CHECK: system-owned PDA that acts as the DEX pool creator for this mint.
    #[account(mut, seeds = [MIGRATION_SEED, mint.key().as_ref()], bump)]
    pub migration_authority: SystemAccount<'info>,
    #[account(
        init_if_needed,
        payer = operator,
        associated_token::mint = mint,
        associated_token::authority = migration_authority
    )]
    pub migration_token_account: Box<Account<'info, TokenAccount>>,
    #[account(
        init_if_needed,
        payer = operator,
        associated_token::mint = wsol_mint,
        associated_token::authority = migration_authority
    )]
    pub migration_wsol_account: Box<Account<'info, TokenAccount>>,
    /// CHECK: validated against the selected DEX in the handler.
    #[account(mut)]
    pub pool: UncheckedAccount<'info>,
    /// CHECK: must be the program of the selected graduation destination.
    pub dex_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// Atomically moves curve liquidity into a new DEX pool, locks that liquidity,
/// and records the verified pool. `rent_budget` is advanced by the operator to
/// pay DEX account creation; any unused lamports are returned.
pub fn complete_graduation<'info>(
    ctx: Context<'_, '_, 'info, 'info, CompleteGraduation<'info>>,
    rent_budget: u64,
) -> Result<()> {
    let a = &ctx.accounts;
    require!(a.curve.status == CurveStatus::Graduating, LaunchpadError::InvalidStatus);
    require!(a.curve.eligible(), LaunchpadError::NotEligibleForGraduation);
    let destination = a.curve.graduation_destination;
    let expected_dex = match destination {
        GraduationDestination::Meteora => METEORA_DAMM_V2_PROGRAM_ID,
        GraduationDestination::Raydium => RAYDIUM_CPMM_PROGRAM_ID,
    };
    require_keys_eq!(a.dex_program.key(), expected_dex, LaunchpadError::InvalidDexProgram);

    let mint_key = a.mint.key();
    let sol = a.curve.real_sol_reserves;
    let vault_tokens = a.curve_vault.amount;
    let tokens = curve::migration_tokens(a.curve.reserves(), vault_tokens)?;
    require!(sol > 0 && tokens > 0, LaunchpadError::MigrationLiquidityTooSmall);

    let cb = [a.curve.bump];
    let sb = [a.curve.sol_vault_bump];
    let mb = [ctx.bumps.migration_authority];
    let curve_seeds: &[&[u8]] = &[CURVE_SEED, mint_key.as_ref(), &cb];
    let sol_seeds: &[&[u8]] = &[SOL_VAULT_SEED, mint_key.as_ref(), &sb];
    let auth_seeds: &[&[u8]] = &[MIGRATION_SEED, mint_key.as_ref(), &mb];

    let system = a.system_program.to_account_info();
    let token_program = a.token_program.to_account_info();
    let operator = a.operator.to_account_info();
    let curve_info = a.curve.to_account_info();
    let curve_vault = a.curve_vault.to_account_info();
    let sol_vault = a.sol_vault.to_account_info();
    let authority = a.migration_authority.to_account_info();
    let mint = a.mint.to_account_info();
    let wsol_mint = a.wsol_mint.to_account_info();
    let token_account = a.migration_token_account.to_account_info();
    let wsol_account = a.migration_wsol_account.to_account_info();
    let pool = a.pool.to_account_info();
    let dex_program = a.dex_program.to_account_info();
    let ata_program = a.associated_token_program.to_account_info();

    utils::transfer_sol(&system, &operator, &authority, rent_budget, &[])?;
    utils::transfer_sol(&system, &sol_vault, &wsol_account, sol, &[sol_seeds])?;
    token::sync_native(CpiContext::new(token_program.clone(), SyncNative { account: wsol_account.clone() }))?;
    token::transfer(
        CpiContext::new_with_signer(
            token_program.clone(),
            Transfer { from: curve_vault.clone(), to: token_account.clone(), authority: curve_info.clone() },
            &[curve_seeds],
        ),
        tokens,
    )?;

    let m = MigrationAccounts {
        authority: &authority,
        mint: &mint,
        wsol_mint: &wsol_mint,
        token_account: &token_account,
        wsol_account: &wsol_account,
        pool: &pool,
        dex_program: &dex_program,
        token_program: &token_program,
        associated_token_program: &ata_program,
        system_program: &system,
    };
    let migrated = match destination {
        GraduationDestination::Meteora => migration::migrate_meteora(
            &m, ctx.remaining_accounts, a.config.meteora_fallback_config, tokens, sol, auth_seeds,
        )?,
        GraduationDestination::Raydium => migration::migrate_raydium(
            &m, ctx.remaining_accounts, a.config.raydium_amm_config, tokens, sol, auth_seeds,
        )?,
    };

    // Burn every token that did not go into the pool.
    let leftover = utils::token_account_info(&token_account)?.2;
    let in_vault = vault_tokens - tokens;
    if leftover > 0 {
        token::burn(
            CpiContext::new_with_signer(
                token_program.clone(),
                Burn { mint: mint.clone(), from: token_account.clone(), authority: authority.clone() },
                &[auth_seeds],
            ),
            leftover,
        )?;
    }
    if in_vault > 0 {
        token::burn(
            CpiContext::new_with_signer(
                token_program.clone(),
                Burn { mint: mint.clone(), from: curve_vault.clone(), authority: curve_info.clone() },
                &[curve_seeds],
            ),
            in_vault,
        )?;
    }

    // Unwrap any rounding dust of WSOL and credit it to the creator's claimable fees.
    let wsol_left = utils::token_account_info(&wsol_account)?.2;
    token::close_account(CpiContext::new_with_signer(
        token_program.clone(),
        CloseAccount { account: wsol_account.clone(), destination: authority.clone(), authority: authority.clone() },
        &[auth_seeds],
    ))?;
    utils::transfer_sol(&system, &authority, &sol_vault, wsol_left, &[auth_seeds])?;
    token::close_account(CpiContext::new_with_signer(
        token_program.clone(),
        CloseAccount { account: token_account.clone(), destination: operator.clone(), authority: authority.clone() },
        &[auth_seeds],
    ))?;

    let refund = authority.lamports();
    utils::transfer_sol(&system, &authority, &operator, refund, &[auth_seeds])?;

    let operator_key = operator.key();
    let curve_key = curve_info.key();
    let c = &mut ctx.accounts.curve;
    c.creator_fees_accrued = curve::add(c.creator_fees_accrued, wsol_left)?;
    c.real_sol_reserves = 0;
    c.real_token_reserves = 0;
    c.migrated_pool_address = pool.key();
    transition(c, CurveStatus::Graduated, operator_key)?;
    emit!(GraduationCompletedEvent {
        mint: mint_key,
        curve: curve_key,
        graduation_destination: destination,
        pool: pool.key(),
        sol_migrated: migrated.sol,
        tokens_migrated: migrated.tokens,
        tokens_burned: curve::add(leftover, in_vault)?,
        timestamp: Clock::get()?.unix_timestamp,
    });
    Ok(())
}
