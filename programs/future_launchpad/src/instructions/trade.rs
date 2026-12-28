use crate::constants::*;
use crate::curve::{self, Quote};
use crate::errors::LaunchpadError;
use crate::events::*;
use crate::state::*;
use crate::utils;
use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

#[derive(Accounts)]
pub struct Trade<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, GlobalConfig>>,
    #[account(
        mut,
        seeds = [CURVE_SEED, mint.key().as_ref()],
        bump = curve.bump,
        has_one = mint
    )]
    pub curve: Box<Account<'info, LaunchCurve>>,
    pub mint: Box<Account<'info, Mint>>,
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
    /// CHECK: system-owned PDA holding platform fees.
    #[account(mut, seeds = [FEE_VAULT_SEED], bump = config.fee_vault_bump)]
    pub fee_vault: SystemAccount<'info>,
    #[account(
        init_if_needed,
        payer = trader,
        associated_token::mint = mint,
        associated_token::authority = trader
    )]
    pub trader_token_account: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

fn record(c: &mut LaunchCurve, trader: Pubkey, is_buy: bool, q: &Quote, now: i64) -> Result<()> {
    c.set_reserves(q.after);
    c.fees_collected = curve::add(c.fees_collected, curve::add(q.platform_fee, q.creator_fee)?)?;
    c.creator_fees_accrued = curve::add(c.creator_fees_accrued, q.creator_fee)?;
    emit!(TradeEvent {
        mint: c.mint,
        trader,
        is_buy,
        gross_sol: q.gross_sol,
        net_sol: q.net_sol,
        token_amount: q.token_amount,
        platform_fee: q.platform_fee,
        creator_fee: q.creator_fee,
        virtual_sol_reserves: c.virtual_sol_reserves,
        virtual_token_reserves: c.virtual_token_reserves,
        real_sol_reserves: c.real_sol_reserves,
        real_token_reserves: c.real_token_reserves,
        timestamp: now,
    });
    Ok(())
}

fn check_backing(a: &Trade) -> Result<()> {
    let owed = curve::add(a.curve.real_sol_reserves, a.curve.creator_fees_accrued)?;
    require!(utils::spendable(&a.sol_vault.to_account_info())? >= owed, LaunchpadError::ReserveMismatch);
    Ok(())
}

pub fn buy(ctx: Context<Trade>, sol_in: u64, min_tokens_out: u64) -> Result<()> {
    require!(!ctx.accounts.config.paused, LaunchpadError::Paused);
    require!(ctx.accounts.curve.status == CurveStatus::Active, LaunchpadError::CurveNotActive);
    check_backing(ctx.accounts)?;

    let c = &ctx.accounts.curve;
    let q = curve::quote_buy(c.reserves(), c.fees(), c.graduation_threshold_lamports, sol_in)?;
    require!(q.token_amount >= min_tokens_out, LaunchpadError::SlippageExceeded);
    require!(ctx.accounts.curve_vault.amount >= q.token_amount, LaunchpadError::InsufficientReserves);

    let system = ctx.accounts.system_program.to_account_info();
    let trader = ctx.accounts.trader.to_account_info();
    utils::transfer_sol(&system, &trader, &ctx.accounts.sol_vault.to_account_info(), curve::add(q.net_sol, q.creator_fee)?, &[])?;
    utils::transfer_sol(&system, &trader, &ctx.accounts.fee_vault.to_account_info(), q.platform_fee, &[])?;

    let mint_key = ctx.accounts.mint.key();
    let cb = [ctx.accounts.curve.bump];
    let seeds: &[&[u8]] = &[CURVE_SEED, mint_key.as_ref(), &cb];
    if q.token_amount > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.curve_vault.to_account_info(),
                    to: ctx.accounts.trader_token_account.to_account_info(),
                    authority: ctx.accounts.curve.to_account_info(),
                },
                &[seeds],
            ),
            q.token_amount,
        )?;
    }

    let now = Clock::get()?.unix_timestamp;
    let trader_key = ctx.accounts.trader.key();
    let curve_key = ctx.accounts.curve.key();
    let vault_after = curve::sub(ctx.accounts.curve_vault.amount, q.token_amount)?;
    let c = &mut ctx.accounts.curve;
    record(c, trader_key, true, &q, now)?;

    if q.graduated {
        c.status = CurveStatus::MigrationPending;
        emit!(GraduationReadyEvent {
            mint: mint_key,
            curve: curve_key,
            graduation_destination: c.graduation_destination,
            real_sol_reserves: c.real_sol_reserves,
            migration_token_amount: curve::migration_tokens(c.reserves(), vault_after)?,
            timestamp: now,
        });
    }
    check_backing(ctx.accounts)
}

pub fn sell(ctx: Context<Trade>, tokens_in: u64, min_sol_out: u64) -> Result<()> {
    // Sells stay open while paused so holders can always exit.
    require!(ctx.accounts.curve.status == CurveStatus::Active, LaunchpadError::CurveNotActive);
    check_backing(ctx.accounts)?;
    require_keys_eq!(ctx.accounts.trader_token_account.owner, ctx.accounts.trader.key(), LaunchpadError::Unauthorized);
    require!(tokens_in > 0, LaunchpadError::ZeroAmount);
    require!(ctx.accounts.trader_token_account.amount >= tokens_in, LaunchpadError::InsufficientTokenBalance);

    let c = &ctx.accounts.curve;
    let q = curve::quote_sell(c.reserves(), c.fees(), tokens_in)?;
    require!(q.after.real_token <= c.curve_token_allocation, LaunchpadError::InsufficientReserves);
    require!(q.net_sol >= min_sol_out, LaunchpadError::SlippageExceeded);

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.trader_token_account.to_account_info(),
                to: ctx.accounts.curve_vault.to_account_info(),
                authority: ctx.accounts.trader.to_account_info(),
            },
        ),
        tokens_in,
    )?;

    let mint_key = ctx.accounts.mint.key();
    let sb = [ctx.accounts.curve.sol_vault_bump];
    let seeds: &[&[u8]] = &[SOL_VAULT_SEED, mint_key.as_ref(), &sb];
    let system = ctx.accounts.system_program.to_account_info();
    let vault = ctx.accounts.sol_vault.to_account_info();
    utils::transfer_sol(&system, &vault, &ctx.accounts.trader.to_account_info(), q.net_sol, &[seeds])?;
    utils::transfer_sol(&system, &vault, &ctx.accounts.fee_vault.to_account_info(), q.platform_fee, &[seeds])?;

    let now = Clock::get()?.unix_timestamp;
    let trader_key = ctx.accounts.trader.key();
    record(&mut ctx.accounts.curve, trader_key, false, &q, now)?;
    check_backing(ctx.accounts)
}

#[derive(Accounts)]
pub struct ClaimCreatorFees<'info> {
    #[account(mut, seeds = [CURVE_SEED, curve.mint.as_ref()], bump = curve.bump, has_one = creator)]
    pub curve: Box<Account<'info, LaunchCurve>>,
    #[account(
        seeds = [TICKER_SEED, curve.final_ticker.as_bytes()],
        bump = ticker_registry.bump,
        constraint = ticker_registry.mint == curve.mint @ LaunchpadError::Unauthorized
    )]
    pub ticker_registry: Box<Account<'info, TickerRegistry>>,
    /// CHECK: must equal curve.creator.
    #[account(mut)]
    pub creator: UncheckedAccount<'info>,
    /// CHECK: system-owned PDA holding the curve's SOL.
    #[account(mut, seeds = [SOL_VAULT_SEED, curve.mint.as_ref()], bump = curve.sol_vault_bump)]
    pub sol_vault: SystemAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn claim_creator_fees(ctx: Context<ClaimCreatorFees>) -> Result<()> {
    let c = &mut ctx.accounts.curve;
    let amount = c.creator_fees_accrued;
    require!(amount > 0, LaunchpadError::NothingToClaim);
    c.creator_fees_accrued = 0;
    let mint_key = c.mint;
    let sb = [c.sol_vault_bump];
    let vault = ctx.accounts.sol_vault.to_account_info();
    utils::transfer_sol(
        &ctx.accounts.system_program.to_account_info(),
        &vault,
        &ctx.accounts.creator.to_account_info(),
        amount,
        &[&[SOL_VAULT_SEED, mint_key.as_ref(), &sb]],
    )?;
    require!(utils::spendable(&vault)? >= c.real_sol_reserves, LaunchpadError::ReserveMismatch);
    emit!(FeesClaimedEvent {
        recipient: ctx.accounts.creator.key(),
        mint: mint_key,
        amount,
        is_platform: false,
        timestamp: Clock::get()?.unix_timestamp,
    });
    Ok(())
}
