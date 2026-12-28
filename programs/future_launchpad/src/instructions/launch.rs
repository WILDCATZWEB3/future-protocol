use crate::constants::*;
use crate::curve;
use crate::errors::LaunchpadError;
use crate::events::*;
use crate::state::*;
use crate::ticker;
use crate::utils;
use anchor_lang::prelude::*;
use anchor_spl::token::{self, spl_token::instruction::AuthorityType, Mint, MintTo, SetAuthority, Token, TokenAccount};
use mpl_token_metadata::instructions::CreateMetadataAccountV3CpiBuilder;
use mpl_token_metadata::types::DataV2;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct CreateLaunchParams {
    pub name: String,
    pub base_ticker: String,
    pub uri: String,
    pub graduation_destination: GraduationDestination,
    pub total_supply: u64,
    pub decimals: u8,
    pub curve_token_allocation: u64,
    /// Creators may waive their own fee; they cannot raise it.
    pub creator_fee_enabled: bool,
}

#[derive(Accounts)]
#[instruction(params: CreateLaunchParams)]
pub struct CreateLaunch<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, GlobalConfig>>,
    #[account(init, payer = creator, mint::decimals = params.decimals, mint::authority = curve)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = creator,
        space = 8 + LaunchCurve::INIT_SPACE,
        seeds = [CURVE_SEED, mint.key().as_ref()],
        bump
    )]
    pub curve: Box<Account<'info, LaunchCurve>>,
    #[account(
        init,
        payer = creator,
        seeds = [CURVE_VAULT_SEED, mint.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = curve
    )]
    pub curve_vault: Box<Account<'info, TokenAccount>>,
    /// CHECK: system-owned PDA holding the curve's SOL.
    #[account(mut, seeds = [SOL_VAULT_SEED, mint.key().as_ref()], bump)]
    pub sol_vault: SystemAccount<'info>,
    /// CHECK: derived from [b"ticker", final_ticker] and created in the handler.
    #[account(mut)]
    pub ticker_registry: UncheckedAccount<'info>,
    /// CHECK: Metaplex metadata PDA for this mint.
    #[account(
        mut,
        seeds = [b"metadata", mpl_token_metadata::ID.as_ref(), mint.key().as_ref()],
        bump,
        seeds::program = mpl_token_metadata::ID
    )]
    pub metadata: UncheckedAccount<'info>,
    /// CHECK: Metaplex Token Metadata program.
    #[account(address = mpl_token_metadata::ID)]
    pub token_metadata_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn create_launch(ctx: Context<CreateLaunch>, params: CreateLaunchParams) -> Result<()> {
    require!(!ctx.accounts.config.paused, LaunchpadError::Paused);
    let final_ticker = ticker::final_ticker(&params.base_ticker)?;
    require!(
        !params.name.trim().is_empty() && params.name.len() <= MAX_NAME_LEN,
        LaunchpadError::InvalidName
    );
    require!(!params.uri.is_empty() && params.uri.len() <= MAX_URI_LEN, LaunchpadError::InvalidUri);
    require!((MIN_DECIMALS..=MAX_DECIMALS).contains(&params.decimals), LaunchpadError::InvalidDecimals);

    let threshold = ctx.accounts.config.graduation_threshold_lamports;
    let initial = curve::initial_curve(params.total_supply, params.curve_token_allocation, threshold)?;

    let now = Clock::get()?.unix_timestamp;
    let creator = ctx.accounts.creator.key();
    let mint_key = ctx.accounts.mint.key();
    let curve_key = ctx.accounts.curve.key();
    let system = ctx.accounts.system_program.to_account_info();
    let payer = ctx.accounts.creator.to_account_info();

    // Register the final ticker globally.
    let registry = ctx.accounts.ticker_registry.to_account_info();
    let (registry_key, registry_bump) =
        Pubkey::find_program_address(&[TICKER_SEED, final_ticker.as_bytes()], ctx.program_id);
    require_keys_eq!(registry.key(), registry_key, ErrorCode::ConstraintSeeds);
    require!(
        *registry.owner == anchor_lang::system_program::ID && registry.data_is_empty(),
        LaunchpadError::TickerTaken
    );
    let rb = [registry_bump];
    utils::create_pda_account(
        &system,
        &payer,
        &registry,
        8 + TickerRegistry::INIT_SPACE,
        &[TICKER_SEED, final_ticker.as_bytes(), &rb],
        ctx.program_id,
    )?;
    let entry = TickerRegistry {
        final_ticker: final_ticker.clone(),
        mint: mint_key,
        creator,
        created_at: now,
        bump: registry_bump,
    };
    entry.try_serialize(&mut &mut registry.try_borrow_mut_data()?[..])?;

    utils::fund_rent_exempt(&system, &payer, &ctx.accounts.sol_vault.to_account_info())?;

    let cb = [ctx.bumps.curve];
    let curve_seeds: &[&[u8]] = &[CURVE_SEED, mint_key.as_ref(), &cb];
    let signer = &[curve_seeds];
    let curve_info = ctx.accounts.curve.to_account_info();
    let mint_info = ctx.accounts.mint.to_account_info();
    let token_program = ctx.accounts.token_program.to_account_info();

    token::mint_to(
        CpiContext::new_with_signer(
            token_program.clone(),
            MintTo {
                mint: mint_info.clone(),
                to: ctx.accounts.curve_vault.to_account_info(),
                authority: curve_info.clone(),
            },
            signer,
        ),
        params.total_supply,
    )?;

    let metadata_info = ctx.accounts.metadata.to_account_info();
    let mpl_info = ctx.accounts.token_metadata_program.to_account_info();
    CreateMetadataAccountV3CpiBuilder::new(&mpl_info)
        .metadata(&metadata_info)
        .mint(&mint_info)
        .mint_authority(&curve_info)
        .payer(&payer)
        .update_authority(&curve_info, true)
        .system_program(&system)
        .data(DataV2 {
            name: params.name.clone(),
            symbol: final_ticker.clone(),
            uri: params.uri.clone(),
            seller_fee_basis_points: 0,
            creators: None,
            collection: None,
            uses: None,
        })
        .is_mutable(false)
        .invoke_signed(signer)?;

    token::set_authority(
        CpiContext::new_with_signer(
            token_program,
            SetAuthority { current_authority: curve_info, account_or_mint: mint_info },
            signer,
        ),
        AuthorityType::MintTokens,
        None,
    )?;

    let platform_fee_bps = ctx.accounts.config.platform_fee_bps;
    let creator_fee_bps = if params.creator_fee_enabled { ctx.accounts.config.creator_fee_bps } else { 0 };

    let c = &mut ctx.accounts.curve;
    c.creator = creator;
    c.mint = mint_key;
    c.name = params.name.clone();
    c.final_ticker = final_ticker.clone();
    c.uri = params.uri.clone();
    c.graduation_destination = params.graduation_destination;
    c.total_supply = params.total_supply;
    c.decimals = params.decimals;
    c.curve_token_allocation = params.curve_token_allocation;
    c.virtual_sol_reserves = initial.virtual_sol;
    c.virtual_token_reserves = initial.virtual_token;
    c.real_sol_reserves = 0;
    c.real_token_reserves = params.curve_token_allocation;
    c.graduation_threshold_lamports = threshold;
    c.status = CurveStatus::Active;
    c.migrated_pool_address = Pubkey::default();
    c.fees_collected = 0;
    c.created_at = now;
    c.platform_fee_bps = platform_fee_bps;
    c.creator_fee_bps = creator_fee_bps;
    c.creator_fees_accrued = 0;
    c.migration_operator = Pubkey::default();
    c.migration_attempts = 0;
    c.bump = ctx.bumps.curve;
    c.sol_vault_bump = ctx.bumps.sol_vault;
    c.curve_vault_bump = ctx.bumps.curve_vault;

    ctx.accounts.config.total_launches = curve::add(ctx.accounts.config.total_launches, 1)?;

    emit!(LaunchCreatedEvent {
        mint: mint_key,
        curve: curve_key,
        creator,
        name: params.name,
        final_ticker,
        uri: params.uri,
        graduation_destination: params.graduation_destination,
        total_supply: params.total_supply,
        decimals: params.decimals,
        curve_token_allocation: params.curve_token_allocation,
        virtual_sol_reserves: initial.virtual_sol,
        virtual_token_reserves: initial.virtual_token,
        graduation_threshold_lamports: threshold,
        platform_fee_bps,
        creator_fee_bps,
        timestamp: now,
    });
    Ok(())
}
