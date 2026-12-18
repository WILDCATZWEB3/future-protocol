use anchor_lang::prelude::*;
use anchor_lang::solana_program::hash::hash as sha256_hash;
use anchor_spl::token_interface::{
    self, Burn, Mint, MintTo, TokenAccount, TokenInterface, TransferChecked,
};
use future_conditions::{evaluate_graph_verified, evaluate_node, validate_graph, ConditionNode, EvalContext};
use future_types::{
    calculate_payout, calculate_protocol_fee, validate_risk_classification, validate_series_id,
    AssetType, BranchStatus, ClaimStatus, ConditionCombinator, ConditionOperator, ExpirationPolicy,
    OutcomeType, ReceiptStatus, RiskClassification, SeriesStatus, SettlementPolicy,
    BPS_DENOMINATOR, MAX_BRANCHES, MAX_CONDITIONS, MAX_PROTOCOL_FEE_BPS, STANDARD_VERSION_FSA1,
};
use future_vault::cpi::accounts::{
    ClaimProtocolFees as VaultClaimFees, DepositCollateral as VaultDeposit,
    ProcessRedemption as VaultRedeem, ProcessRefund as VaultRefund,
    WithdrawUnusedCollateral as VaultWithdrawUnused,
};
use future_vault::program::FutureVault;
use future_vault::VaultState;

pub mod errors;
pub mod events;
pub mod state;

use errors::FutureError;
use events::*;
use state::*;

declare_id!("3r5AajVLvu82sjEMCbqa96ZFZS2p7EZPuk33PrTTMFgR");

/// Derives the canonical future_core vault_authority PDA from the stored config bump.
pub fn derive_vault_authority(bump: u8) -> Result<Pubkey> {
    Pubkey::create_program_address(&[b"vault_authority", &[bump]], &crate::ID)
        .map_err(|_| error!(FutureError::InvalidVaultAccount))
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreateSeriesParams {
    pub series_id: String,
    pub name: String,
    pub symbol: String,
    pub asset_type: AssetType,
    pub risk_classification: RiskClassification,
    pub transferable: bool,
    pub collateral_mint: Pubkey,
    pub collateral_vault: Pubkey,
    pub total_supply: u64,
    pub expiry_slot: u64,
    pub expiration_policy: ExpirationPolicy,
    pub combinator: ConditionCombinator,
    pub threshold: u8,
    pub conditions: Vec<ConditionNode>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct UpdateDraftSeriesParams {
    pub total_supply: u64,
    pub expiry_slot: u64,
    pub transferable: bool,
    pub collateral_vault: Pubkey,
    pub combinator: ConditionCombinator,
    pub threshold: u8,
    pub conditions: Vec<ConditionNode>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct AddBranchParams {
    pub branch_id: u8,
    pub outcome_type: OutcomeType,
    pub condition_reference: u8,
    pub settlement_policy: SettlementPolicy,
    pub payout_bps: u16,
    pub extension_slots: u64,
}

#[program]
pub mod future_core {
    use super::*;

    /// 1. Initializes global FUTURE protocol configuration.
    pub fn initialize_protocol(
        ctx: Context<InitializeProtocol>,
        treasury: Pubkey,
        protocol_fee_bps: u16,
    ) -> Result<()> {
        require!(
            protocol_fee_bps <= MAX_PROTOCOL_FEE_BPS,
            FutureError::FeeTooHigh
        );
        require!(treasury != Pubkey::default(), FutureError::InvalidTreasuryAccount);

        let config = &mut ctx.accounts.config;
        config.authority = ctx.accounts.authority.key();
        config.treasury = treasury;
        config.protocol_fee_bps = protocol_fee_bps;
        config.paused = false;
        config.version = STANDARD_VERSION_FSA1;
        config.vault_authority_bump = ctx.bumps.vault_authority;
        config.bump = ctx.bumps.config;

        emit!(ProtocolInitialized {
            authority: config.authority,
            treasury,
            protocol_fee_bps,
            version: config.version,
        });
        Ok(())
    }

    /// 2. Creates a new FSA-1 series in DRAFT state along with its claim mint and ConditionGraph.
    pub fn create_series(ctx: Context<CreateSeries>, params: CreateSeriesParams) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        require!(
            validate_series_id(&params.series_id),
            FutureError::InvalidSeriesId
        );
        require!(
            !params.name.is_empty() && params.name.len() <= 64
                && !params.symbol.is_empty() && params.symbol.len() <= 16,
            FutureError::InvalidMetadata
        );
        require!(params.total_supply > 0, FutureError::InvalidSupply);
        require!(
            validate_risk_classification(params.asset_type, params.risk_classification),
            FutureError::InvalidRiskClassification
        );
        if params.asset_type == AssetType::Backed {
            require!(
                params.collateral_mint != Pubkey::default(),
                FutureError::TokenMintMismatch
            );
        }

        let clock = Clock::get()?;
        require!(params.expiry_slot > clock.slot, FutureError::InvalidExpirySlot);

        validate_graph(params.combinator, params.threshold, &params.conditions)
            .map_err(|_| FutureError::InvalidConditionGraph)?;

        let mut fixed_nodes = [ConditionNode::default(); MAX_CONDITIONS];
        for (idx, node) in params.conditions.iter().enumerate() {
            let mut clean = *node;
            clean.id = idx as u8;
            clean.verified = false;
            clean.verified_at_slot = 0;
            fixed_nodes[idx] = clean;
        }

        let series = &mut ctx.accounts.series;
        series.issuer = ctx.accounts.issuer.key();
        series.series_id = params.series_id.clone();
        series.name = params.name;
        series.symbol = params.symbol;
        series.asset_type = params.asset_type;
        series.risk_classification = params.risk_classification;
        series.transferable = params.transferable;
        series.claim_mint = ctx.accounts.claim_mint.key();
        series.collateral_mint = params.collateral_mint;
        series.collateral_vault = params.collateral_vault;
        series.total_supply = params.total_supply;
        series.minted_supply = 0;
        series.outstanding_supply = 0;
        series.redeemed_supply = 0;
        series.refunded_supply = 0;
        series.settlement_status = SeriesStatus::Draft;
        series.condition_graph = ctx.accounts.condition_graph.key();
        series.expiry_slot = params.expiry_slot;
        series.expiration_policy = params.expiration_policy;
        series.delay_used = false;
        series.active_branch = 0;
        series.has_active_branch = false;
        series.created_at = clock.unix_timestamp;
        series.activated_at = 0;
        series.bump = ctx.bumps.series;

        let graph = &mut ctx.accounts.condition_graph;
        graph.series = series.key();
        graph.combinator = params.combinator;
        graph.threshold = params.threshold;
        graph.condition_count = params.conditions.len() as u8;
        graph.conditions = fixed_nodes;
        graph.active_branch = 0;
        graph.status = SeriesStatus::Draft;
        graph.bump = ctx.bumps.condition_graph;

        emit!(SeriesCreated {
            series: series.key(),
            issuer: series.issuer,
            series_id: params.series_id,
            asset_type: series.asset_type,
            risk_classification: series.risk_classification,
            total_supply: series.total_supply,
            expiry_slot: series.expiry_slot,
        });
        Ok(())
    }

    /// Adds a predefined outcome branch while the series is still in DRAFT status.
    pub fn add_outcome_branch(
        ctx: Context<AddOutcomeBranch>,
        params: AddBranchParams,
    ) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        require!(
            ctx.accounts.series.settlement_status == SeriesStatus::Draft,
            FutureError::SeriesNotDraft
        );
        require!(
            (params.branch_id as usize) < MAX_BRANCHES,
            FutureError::InvalidBranchId
        );
        require!(
            (params.payout_bps as u64) <= BPS_DENOMINATOR,
            FutureError::InvalidPayoutBps
        );
        require!(
            params.condition_reference < ctx.accounts.condition_graph.condition_count
                || params.condition_reference == u8::MAX,
            FutureError::InvalidConditionIndex
        );
        if params.settlement_policy == SettlementPolicy::ExtendExpiry {
            require!(params.extension_slots > 0, FutureError::InvalidExpirySlot);
        }

        let branch = &mut ctx.accounts.outcome_branch;
        branch.series = ctx.accounts.series.key();
        branch.branch_id = params.branch_id;
        branch.outcome_type = params.outcome_type;
        branch.condition_reference = params.condition_reference;
        branch.settlement_policy = params.settlement_policy;
        branch.payout_bps = params.payout_bps;
        branch.extension_slots = params.extension_slots;
        branch.status = BranchStatus::Pending;
        branch.bump = ctx.bumps.outcome_branch;

        emit!(BranchAdded {
            series: branch.series,
            branch_id: branch.branch_id,
            outcome_type: branch.outcome_type,
            settlement_policy: branch.settlement_policy,
            payout_bps: branch.payout_bps,
        });
        Ok(())
    }

    /// 3. Updates terms of a DRAFT series. Strictly rejected once ACTIVE.
    pub fn update_draft_series(
        ctx: Context<UpdateDraftSeries>,
        params: UpdateDraftSeriesParams,
    ) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        let series = &mut ctx.accounts.series;
        require!(
            series.settlement_status == SeriesStatus::Draft,
            FutureError::SeriesNotDraft
        );
        require!(params.total_supply > 0, FutureError::InvalidSupply);
        require!(
            series.minted_supply == 0,
            FutureError::OutstandingClaimsRemain
        );

        let clock = Clock::get()?;
        require!(params.expiry_slot > clock.slot, FutureError::InvalidExpirySlot);

        validate_graph(params.combinator, params.threshold, &params.conditions)
            .map_err(|_| FutureError::InvalidConditionGraph)?;

        let mut fixed_nodes = [ConditionNode::default(); MAX_CONDITIONS];
        for (idx, node) in params.conditions.iter().enumerate() {
            let mut clean = *node;
            clean.id = idx as u8;
            clean.verified = false;
            clean.verified_at_slot = 0;
            fixed_nodes[idx] = clean;
        }

        series.total_supply = params.total_supply;
        series.expiry_slot = params.expiry_slot;
        series.transferable = params.transferable;
        series.collateral_vault = params.collateral_vault;

        let graph = &mut ctx.accounts.condition_graph;
        graph.combinator = params.combinator;
        graph.threshold = params.threshold;
        graph.condition_count = params.conditions.len() as u8;
        graph.conditions = fixed_nodes;

        emit!(SeriesUpdated {
            series: series.key(),
            issuer: series.issuer,
            total_supply: series.total_supply,
            expiry_slot: series.expiry_slot,
        });
        Ok(())
    }

    /// 4. Deposits collateral into the series vault via CPI to future_vault.
    pub fn deposit_collateral(ctx: Context<DepositCollateralCore>, amount: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        require!(amount > 0, FutureError::ZeroAmount);
        require!(
            ctx.accounts.series.asset_type == AssetType::Backed,
            FutureError::NotBackedAsset
        );
        let expected_auth = derive_vault_authority(ctx.accounts.config.vault_authority_bump)?;
        require!(
            ctx.accounts.vault_state.series == ctx.accounts.series.key()
                && ctx.accounts.vault_state.key() == ctx.accounts.series.collateral_vault
                && ctx.accounts.vault_state.core_authority == expected_auth,
            FutureError::InvalidVaultAccount
        );
        require!(
            ctx.accounts.collateral_mint.key() == ctx.accounts.series.collateral_mint
                && ctx.accounts.vault_state.collateral_mint == ctx.accounts.series.collateral_mint,
            FutureError::TokenMintMismatch
        );

        let cpi_accounts = VaultDeposit {
            depositor: ctx.accounts.depositor.to_account_info(),
            vault_state: ctx.accounts.vault_state.to_account_info(),
            collateral_mint: ctx.accounts.collateral_mint.to_account_info(),
            depositor_token_account: ctx.accounts.depositor_token_account.to_account_info(),
            vault_token_account: ctx.accounts.vault_token_account.to_account_info(),
            token_program: ctx.accounts.token_program.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.vault_program.to_account_info(), cpi_accounts);
        future_vault::cpi::deposit_collateral(cpi_ctx, amount)?;

        Ok(())
    }

    /// 5. Mints FSA-1 claim tokens and records a FutureClaim account.
    pub fn mint_claim(ctx: Context<MintClaim>, claim_id: u64, amount: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        require!(amount > 0, FutureError::ZeroAmount);

        let series = &mut ctx.accounts.series;
        require!(
            series.settlement_status == SeriesStatus::Draft
                || series.settlement_status == SeriesStatus::Active,
            FutureError::SeriesNotActive
        );
        let clock = Clock::get()?;
        require!(clock.slot < series.expiry_slot, FutureError::SeriesExpired);

        let new_minted = series
            .minted_supply
            .checked_add(amount)
            .ok_or(FutureError::MathOverflow)?;
        require!(
            new_minted <= series.total_supply,
            FutureError::SupplyCapExceeded
        );

        let new_outstanding = series
            .outstanding_supply
            .checked_add(amount)
            .ok_or(FutureError::MathOverflow)?;

        // For backed assets, ensure vault reserved collateral covers new outstanding liability
        if series.asset_type == AssetType::Backed {
            let vault_info = ctx
                .accounts
                .vault_state
                .as_ref()
                .ok_or(FutureError::InvalidVaultAccount)?;
            let expected_auth = derive_vault_authority(ctx.accounts.config.vault_authority_bump)?;
            require!(
                vault_info.series == series.key()
                    && vault_info.key() == series.collateral_vault
                    && vault_info.core_authority == expected_auth,
                FutureError::InvalidVaultAccount
            );
            require!(
                vault_info.collateral_mint == series.collateral_mint,
                FutureError::TokenMintMismatch
            );
            require!(
                vault_info.reserved_amount >= new_outstanding,
                FutureError::InsufficientCollateral
            );
        }

        series.minted_supply = new_minted;
        series.outstanding_supply = new_outstanding;

        let claim = &mut ctx.accounts.claim;
        claim.series = series.key();
        claim.claim_id = claim_id;
        claim.owner = ctx.accounts.recipient_token_account.owner;
        claim.amount = amount;
        claim.status = ClaimStatus::Active;
        claim.created_at = Clock::get()?.unix_timestamp;
        claim.bump = ctx.bumps.claim;

        // Mint claim tokens using FutureSeries PDA as mint authority
        let issuer_key = series.issuer;
        let series_id_bytes = series.series_id.as_bytes().to_vec();
        let bump = series.bump;
        let seeds: &[&[u8]] = &[b"series", issuer_key.as_ref(), &series_id_bytes, &[bump]];
        let signer_seeds = &[seeds];

        let cpi_accounts = MintTo {
            mint: ctx.accounts.claim_mint.to_account_info(),
            to: ctx.accounts.recipient_token_account.to_account_info(),
            authority: series.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            cpi_accounts,
            signer_seeds,
        );
        token_interface::mint_to(cpi_ctx, amount)?;

        emit!(ClaimMinted {
            series: series.key(),
            claim: claim.key(),
            claim_id,
            recipient: claim.owner,
            amount,
        });
        Ok(())
    }

    /// 6. Activates a DRAFT series. Backed series MUST have 100% collateral reserved first.
    pub fn activate_series(ctx: Context<ActivateSeries>) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        let series = &mut ctx.accounts.series;
        require!(
            series.settlement_status == SeriesStatus::Draft,
            FutureError::SeriesNotDraft
        );

        let clock = Clock::get()?;
        require!(series.expiry_slot > clock.slot, FutureError::SeriesExpired);

        if series.asset_type == AssetType::Backed {
            let vault = ctx
                .accounts
                .vault_state
                .as_ref()
                .ok_or(FutureError::InvalidVaultAccount)?;
            let expected_auth = derive_vault_authority(ctx.accounts.config.vault_authority_bump)?;
            require!(
                vault.series == series.key()
                    && vault.key() == series.collateral_vault
                    && vault.core_authority == expected_auth,
                FutureError::InvalidVaultAccount
            );
            require!(
                vault.collateral_mint == series.collateral_mint,
                FutureError::TokenMintMismatch
            );
            // Invariant: full backing required before activation
            require!(
                vault.reserved_amount >= series.total_supply,
                FutureError::InsufficientCollateral
            );
        }

        series.settlement_status = SeriesStatus::Active;
        series.activated_at = clock.unix_timestamp;
        ctx.accounts.condition_graph.status = SeriesStatus::Active;

        emit!(SeriesActivated {
            series: series.key(),
            issuer: series.issuer,
            activated_at: series.activated_at,
        });
        Ok(())
    }

    /// 7. Transfers claim tokens atomically between wallets when permitted by policy.
    /// Ownership is verified directly from the SPL token account at execution time.
    pub fn transfer_claim(ctx: Context<TransferClaim>, amount: u64) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        require!(amount > 0, FutureError::ZeroAmount);

        let series = &ctx.accounts.series;
        require!(
            series.settlement_status == SeriesStatus::Active,
            FutureError::SeriesNotActive
        );
        require!(series.transferable, FutureError::NonTransferable);

        let clock = Clock::get()?;
        require!(clock.slot < series.expiry_slot, FutureError::SeriesExpired);

        if let Some(claim) = ctx.accounts.claim.as_deref_mut() {
            require!(claim.series == series.key(), FutureError::InvalidVaultAccount);
            require!(
                claim.owner == ctx.accounts.holder.key(),
                FutureError::InvalidClaimOwner
            );
            require!(
                claim.status == ClaimStatus::Active,
                FutureError::ClaimAlreadyConsumed
            );
            if amount == claim.amount {
                claim.owner = ctx.accounts.to_token_account.owner;
            }
        }

        let cpi_accounts = TransferChecked {
            from: ctx.accounts.from_token_account.to_account_info(),
            mint: ctx.accounts.claim_mint.to_account_info(),
            to: ctx.accounts.to_token_account.to_account_info(),
            authority: ctx.accounts.holder.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts);
        token_interface::transfer_checked(cpi_ctx, amount, ctx.accounts.claim_mint.decimals)?;

        emit!(ClaimTransferred {
            series: series.key(),
            from: ctx.accounts.holder.key(),
            to: ctx.accounts.to_token_account.owner,
            amount,
        });
        Ok(())
    }

    /// 8. Registers an authenticated, replay-protected external oracle attestation.
    pub fn register_oracle_result(
        ctx: Context<RegisterOracleResult>,
        condition_index: u8,
        nonce: u64,
        outcome: bool,
    ) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        require!(
            ctx.accounts.series.settlement_status == SeriesStatus::Active,
            FutureError::SeriesNotActive
        );
        let clock = Clock::get()?;
        require!(
            clock.slot < ctx.accounts.series.expiry_slot,
            FutureError::SeriesExpired
        );
        let graph = &ctx.accounts.condition_graph;
        require!(
            condition_index < graph.condition_count,
            FutureError::InvalidConditionIndex
        );

        let node = &graph.conditions[condition_index as usize];
        require!(
            node.operator == ConditionOperator::OracleVerified,
            FutureError::InvalidConditionGraph
        );
        require!(
            node.oracle_authority == ctx.accounts.oracle_authority.key(),
            FutureError::UnauthorizedOracle
        );

        let attestation = &mut ctx.accounts.oracle_attestation;
        require!(nonce > attestation.last_nonce, FutureError::OracleReplayDetected);

        attestation.series = ctx.accounts.series.key();
        attestation.condition_index = condition_index;
        attestation.oracle_authority = ctx.accounts.oracle_authority.key();
        attestation.last_nonce = nonce;
        attestation.outcome = outcome;
        attestation.attested_at = Clock::get()?.unix_timestamp;
        attestation.bump = ctx.bumps.oracle_attestation;

        emit!(OracleResultRegistered {
            series: attestation.series,
            condition_index,
            oracle_authority: attestation.oracle_authority,
            nonce,
            outcome,
        });
        Ok(())
    }

    /// 9. Deterministically verifies a single condition node onchain.
    pub fn verify_condition(ctx: Context<VerifyCondition>, condition_index: u8) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        require!(
            ctx.accounts.series.settlement_status == SeriesStatus::Active,
            FutureError::SeriesNotActive
        );

        let graph = &mut ctx.accounts.condition_graph;
        require!(
            condition_index < graph.condition_count,
            FutureError::InvalidConditionIndex
        );

        let node = graph.conditions[condition_index as usize];
        require!(!node.verified, FutureError::ConditionAlreadyVerified);
        let clock = Clock::get()?;
        require!(
            clock.slot < ctx.accounts.series.expiry_slot,
            FutureError::SeriesExpired
        );

        let account_state_hash = if node.operator == ConditionOperator::AccountState {
            let target_info = ctx
                .accounts
                .target_state_account
                .as_ref()
                .ok_or(FutureError::InvalidStateAccount)?;
            require!(
                target_info.key() == node.target_account,
                FutureError::InvalidStateAccount
            );
            let data = target_info.try_borrow_data()?;
            Some((target_info.key(), sha256_hash(&data).to_bytes()))
        } else {
            None
        };

        let oracle_attestation = if node.operator == ConditionOperator::OracleVerified {
            let att = ctx
                .accounts
                .oracle_attestation
                .as_ref()
                .ok_or(FutureError::UnauthorizedOracle)?;
            require!(
                att.series == ctx.accounts.series.key()
                    && att.condition_index == condition_index
                    && att.oracle_authority == node.oracle_authority,
                FutureError::UnauthorizedOracle
            );
            Some((att.oracle_authority, att.outcome))
        } else {
            None
        };

        let eval_ctx = EvalContext {
            current_slot: clock.slot,
            current_timestamp: clock.unix_timestamp,
            account_state_hash,
            oracle_attestation,
        };

        require!(
            evaluate_node(&node, &eval_ctx),
            FutureError::ConditionNotSatisfied
        );

        graph.conditions[condition_index as usize].verified = true;
        graph.conditions[condition_index as usize].verified_at_slot = clock.slot;

        emit!(ConditionVerified {
            series: ctx.accounts.series.key(),
            condition_index,
            verified_at_slot: clock.slot,
        });
        Ok(())
    }

    /// 10. Selects an outcome branch once its condition (or graph combinator) is verified.
    pub fn select_settlement_branch(
        ctx: Context<SelectSettlementBranch>,
        branch_id: u8,
    ) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        let series = &mut ctx.accounts.series;
        require!(
            series.settlement_status == SeriesStatus::Active,
            FutureError::SeriesNotActive
        );
        let clock = Clock::get()?;
        require!(clock.slot < series.expiry_slot, FutureError::SeriesExpired);
        require!(!series.has_active_branch, FutureError::BranchAlreadySelected);

        let branch = &mut ctx.accounts.outcome_branch;
        require!(branch.branch_id == branch_id, FutureError::InvalidBranchId);
        require!(
            branch.status == BranchStatus::Pending,
            FutureError::BranchAlreadySelected
        );

        let graph = &mut ctx.accounts.condition_graph;
        let condition_met = if branch.condition_reference == u8::MAX {
            evaluate_graph_verified(
                graph.combinator,
                graph.threshold,
                &graph.conditions,
                graph.condition_count,
            )
        } else {
            let idx = branch.condition_reference as usize;
            idx < (graph.condition_count as usize) && graph.conditions[idx].verified
        };
        require!(condition_met, FutureError::ConditionNotSatisfied);

        if branch.outcome_type == OutcomeType::Delay
            && branch.settlement_policy == SettlementPolicy::ExtendExpiry
        {
            require!(!series.delay_used, FutureError::DelayAlreadyUsed);
            series.expiry_slot = series
                .expiry_slot
                .checked_add(branch.extension_slots)
                .ok_or(FutureError::MathOverflow)?;
            series.delay_used = true;
            branch.status = BranchStatus::Selected;
        } else {
            series.settlement_status = SeriesStatus::Settled;
            series.active_branch = branch_id;
            series.has_active_branch = true;
            graph.active_branch = branch_id;
            graph.status = SeriesStatus::Settled;
            branch.status = BranchStatus::Selected;
        }

        emit!(SettlementBranchSelected {
            series: series.key(),
            branch_id,
            outcome_type: branch.outcome_type,
            settlement_policy: branch.settlement_policy,
        });
        Ok(())
    }

    /// 11. Redeems claim tokens under a selected redeem settlement branch.
    /// Burns tokens, creates an immutable SettlementReceipt PDA, and releases vault collateral.
    pub fn redeem_claim(
        ctx: Context<RedeemClaim>,
        amount: u64,
        transaction_nonce: u64,
    ) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        require!(amount > 0, FutureError::ZeroAmount);

        let series = &mut ctx.accounts.series;
        require!(
            series.settlement_status == SeriesStatus::Settled && series.has_active_branch,
            FutureError::SeriesNotSettled
        );

        let branch = &ctx.accounts.outcome_branch;
        require!(
            branch.branch_id == series.active_branch && branch.status == BranchStatus::Selected,
            FutureError::InvalidBranchId
        );
        require!(
            branch.settlement_policy == SettlementPolicy::RedeemCollateral
                || branch.settlement_policy == SettlementPolicy::RedeemRight,
            FutureError::InvalidSettlementPolicy
        );

        // Verify ownership from actual SPL token account
        require!(
            ctx.accounts.claimant_claim_token_account.owner == ctx.accounts.claimant.key(),
            FutureError::InvalidClaimOwner
        );
        require!(
            ctx.accounts.claimant_claim_token_account.amount >= amount,
            FutureError::InsufficientCollateral
        );

        // Burn claim tokens FIRST to prevent double redemption
        let burn_accounts = Burn {
            mint: ctx.accounts.claim_mint.to_account_info(),
            from: ctx.accounts.claimant_claim_token_account.to_account_info(),
            authority: ctx.accounts.claimant.to_account_info(),
        };
        let burn_ctx = CpiContext::new(ctx.accounts.token_program.to_account_info(), burn_accounts);
        token_interface::burn(burn_ctx, amount)?;

        // Update supply accounting BEFORE external vault CPI (checks-effects-interactions)
        series.outstanding_supply = series
            .outstanding_supply
            .checked_sub(amount)
            .ok_or(FutureError::MathOverflow)?;
        series.redeemed_supply = series
            .redeemed_supply
            .checked_add(amount)
            .ok_or(FutureError::MathOverflow)?;

        let mut net_payout: u64 = 0;
        let mut fee_amount: u64 = 0;

        if series.asset_type == AssetType::Backed
            && branch.settlement_policy == SettlementPolicy::RedeemCollateral
        {
            let gross_payout = calculate_payout(amount, branch.payout_bps)
                .map_err(|_| FutureError::MathOverflow)?;
            let (net, fee) =
                calculate_protocol_fee(gross_payout, ctx.accounts.config.protocol_fee_bps)
                    .map_err(|_| FutureError::MathOverflow)?;
            net_payout = net;
            fee_amount = fee;

            let vault_state = ctx
                .accounts
                .vault_state
                .as_ref()
                .ok_or(FutureError::InvalidVaultAccount)?;
            require!(
                vault_state.series == series.key()
                    && vault_state.key() == series.collateral_vault,
                FutureError::InvalidVaultAccount
            );
            let collateral_mint = ctx
                .accounts
                .collateral_mint
                .as_ref()
                .ok_or(FutureError::TokenMintMismatch)?;
            require!(
                collateral_mint.key() == series.collateral_mint,
                FutureError::TokenMintMismatch
            );

            // Skip vault CPI on zero-payout / dust redemptions so claims can still be burned
            // and series can be closed without reverting on VaultError::ZeroAmount.
            if gross_payout > 0 {
                let vault_auth_bump = ctx.accounts.config.vault_authority_bump;
                let auth_seeds: &[&[u8]] = &[b"vault_authority", &[vault_auth_bump]];
                let signer_seeds = &[auth_seeds];

                let cpi_accounts = VaultRedeem {
                    core_authority: ctx.accounts.vault_authority.to_account_info(),
                    vault_state: vault_state.to_account_info(),
                    collateral_mint: collateral_mint.to_account_info(),
                    vault_token_account: ctx
                        .accounts
                        .vault_token_account
                        .as_ref()
                        .ok_or(FutureError::InvalidVaultAccount)?
                        .to_account_info(),
                    claimant_token_account: ctx
                        .accounts
                        .claimant_collateral_account
                        .as_ref()
                        .ok_or(FutureError::InvalidClaimOwner)?
                        .to_account_info(),
                    token_program: ctx.accounts.collateral_token_program.to_account_info(),
                };
                let cpi_ctx = CpiContext::new_with_signer(
                    ctx.accounts.vault_program.to_account_info(),
                    cpi_accounts,
                    signer_seeds,
                );
                future_vault::cpi::process_redemption(cpi_ctx, net_payout, fee_amount)?;
            }
        }

        let receipt = &mut ctx.accounts.settlement_receipt;
        receipt.series = series.key();
        receipt.claimant = ctx.accounts.claimant.key();
        receipt.amount = amount;
        receipt.branch_id = branch.branch_id;
        receipt.transaction_nonce = transaction_nonce;
        receipt.executed_at = Clock::get()?.unix_timestamp;
        receipt.status = ReceiptStatus::Executed;
        receipt.bump = ctx.bumps.settlement_receipt;

        emit!(ClaimSettled {
            series: series.key(),
            claimant: receipt.claimant,
            amount,
            payout_net: net_payout,
            fee_amount,
            branch_id: branch.branch_id,
            transaction_nonce,
            status: ReceiptStatus::Executed,
        });
        Ok(())
    }

    /// 12. Refunds collateral to a claim holder on failure branch or expired-refund series.
    pub fn refund_claim(
        ctx: Context<RefundClaim>,
        amount: u64,
        transaction_nonce: u64,
    ) -> Result<()> {
        require!(!ctx.accounts.config.paused, FutureError::ProtocolPaused);
        require!(amount > 0, FutureError::ZeroAmount);

        let series = &mut ctx.accounts.series;
        require!(
            series.asset_type == AssetType::Backed,
            FutureError::NotBackedAsset
        );

        let refund_allowed = if series.settlement_status == SeriesStatus::Expired {
            series.expiration_policy == ExpirationPolicy::Refund
        } else if series.settlement_status == SeriesStatus::Settled && series.has_active_branch {
            let branch = ctx
                .accounts
                .outcome_branch
                .as_ref()
                .ok_or(FutureError::InvalidBranchId)?;
            let (expected_branch_pda, _) = Pubkey::find_program_address(
                &[b"branch", series.key().as_ref(), &[series.active_branch]],
                &crate::ID,
            );
            branch.key() == expected_branch_pda
                && branch.series == series.key()
                && branch.branch_id == series.active_branch
                && branch.status == BranchStatus::Selected
                && branch.settlement_policy == SettlementPolicy::RefundCollateral
        } else {
            false
        };
        require!(refund_allowed, FutureError::RefundNotAvailable);
        require!(
            ctx.accounts.vault_state.series == series.key(),
            FutureError::InvalidVaultAccount
        );

        require!(
            ctx.accounts.claimant_claim_token_account.owner == ctx.accounts.claimant.key(),
            FutureError::InvalidClaimOwner
        );

        // Burn claim tokens first
        let burn_accounts = Burn {
            mint: ctx.accounts.claim_mint.to_account_info(),
            from: ctx.accounts.claimant_claim_token_account.to_account_info(),
            authority: ctx.accounts.claimant.to_account_info(),
        };
        let burn_ctx = CpiContext::new(ctx.accounts.token_program.to_account_info(), burn_accounts);
        token_interface::burn(burn_ctx, amount)?;

        series.outstanding_supply = series
            .outstanding_supply
            .checked_sub(amount)
            .ok_or(FutureError::MathOverflow)?;
        series.refunded_supply = series
            .refunded_supply
            .checked_add(amount)
            .ok_or(FutureError::MathOverflow)?;

        let vault_auth_bump = ctx.accounts.config.vault_authority_bump;
        let auth_seeds: &[&[u8]] = &[b"vault_authority", &[vault_auth_bump]];
        let signer_seeds = &[auth_seeds];

        let cpi_accounts = VaultRefund {
            core_authority: ctx.accounts.vault_authority.to_account_info(),
            vault_state: ctx.accounts.vault_state.to_account_info(),
            collateral_mint: ctx.accounts.collateral_mint.to_account_info(),
            vault_token_account: ctx.accounts.vault_token_account.to_account_info(),
            claimant_token_account: ctx.accounts.claimant_collateral_account.to_account_info(),
            token_program: ctx.accounts.collateral_token_program.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.vault_program.to_account_info(),
            cpi_accounts,
            signer_seeds,
        );
        future_vault::cpi::process_refund(cpi_ctx, amount)?;

        let receipt = &mut ctx.accounts.settlement_receipt;
        receipt.series = series.key();
        receipt.claimant = ctx.accounts.claimant.key();
        receipt.amount = amount;
        receipt.branch_id = series.active_branch;
        receipt.transaction_nonce = transaction_nonce;
        receipt.executed_at = Clock::get()?.unix_timestamp;
        receipt.status = ReceiptStatus::Refunded;
        receipt.bump = ctx.bumps.settlement_receipt;

        emit!(ClaimSettled {
            series: series.key(),
            claimant: receipt.claimant,
            amount,
            payout_net: amount,
            fee_amount: 0,
            branch_id: receipt.branch_id,
            transaction_nonce,
            status: ReceiptStatus::Refunded,
        });
        Ok(())
    }

    /// 13. Marks an ACTIVE series EXPIRED once clock.slot >= expiry_slot.
    pub fn expire_series(ctx: Context<ExpireSeries>) -> Result<()> {
        let series = &mut ctx.accounts.series;
        require!(
            series.settlement_status == SeriesStatus::Active,
            FutureError::SeriesNotActive
        );
        let clock = Clock::get()?;
        require!(
            clock.slot >= series.expiry_slot,
            FutureError::SeriesNotExpired
        );

        series.settlement_status = SeriesStatus::Expired;
        ctx.accounts.condition_graph.status = SeriesStatus::Expired;

        emit!(SeriesExpired {
            series: series.key(),
            expired_at_slot: clock.slot,
        });
        Ok(())
    }

    /// 14. Closes a DRAFT (unminted) or fully settled/expired series with zero outstanding claims.
    pub fn close_series(ctx: Context<CloseSeries>) -> Result<()> {
        let series = &mut ctx.accounts.series;
        let can_close = match series.settlement_status {
            SeriesStatus::Draft => series.minted_supply == 0,
            SeriesStatus::Settled | SeriesStatus::Expired => series.outstanding_supply == 0,
            _ => false,
        };
        require!(can_close, FutureError::OutstandingClaimsRemain);

        series.settlement_status = SeriesStatus::Closed;
        ctx.accounts.condition_graph.status = SeriesStatus::Closed;

        emit!(SeriesClosed {
            series: series.key(),
            issuer: series.issuer,
        });
        Ok(())
    }

    /// 15. Pauses the protocol (emergency circuit breaker, authority only).
    pub fn pause_protocol(ctx: Context<ProtocolAdminAction>) -> Result<()> {
        ctx.accounts.config.paused = true;
        emit!(ProtocolPauseChanged {
            paused: true,
            authority: ctx.accounts.authority.key(),
        });
        Ok(())
    }

    /// 16. Unpauses the protocol (authority only).
    pub fn unpause_protocol(ctx: Context<ProtocolAdminAction>) -> Result<()> {
        ctx.accounts.config.paused = false;
        emit!(ProtocolPauseChanged {
            paused: false,
            authority: ctx.accounts.authority.key(),
        });
        Ok(())
    }

    /// 17. Withdraws unused collateral back to the issuer ONLY when outstanding_supply == 0
    /// and the series is SETTLED, EXPIRED, or CLOSED.
    pub fn withdraw_unused_collateral(
        ctx: Context<WithdrawUnusedCollateralCore>,
        amount: u64,
    ) -> Result<()> {
        require!(amount > 0, FutureError::ZeroAmount);
        let series = &ctx.accounts.series;
        require!(
            series.asset_type == AssetType::Backed,
            FutureError::NotBackedAsset
        );
        require!(
            matches!(
                series.settlement_status,
                SeriesStatus::Settled | SeriesStatus::Expired | SeriesStatus::Closed
            ),
            FutureError::OutstandingClaimsRemain
        );
        require!(
            series.outstanding_supply == 0,
            FutureError::OutstandingClaimsRemain
        );

        let vault_auth_bump = ctx.accounts.config.vault_authority_bump;
        let auth_seeds: &[&[u8]] = &[b"vault_authority", &[vault_auth_bump]];
        let signer_seeds = &[auth_seeds];

        let cpi_accounts = VaultWithdrawUnused {
            core_authority: ctx.accounts.vault_authority.to_account_info(),
            issuer: ctx.accounts.issuer.to_account_info(),
            vault_state: ctx.accounts.vault_state.to_account_info(),
            collateral_mint: ctx.accounts.collateral_mint.to_account_info(),
            vault_token_account: ctx.accounts.vault_token_account.to_account_info(),
            issuer_token_account: ctx.accounts.issuer_token_account.to_account_info(),
            token_program: ctx.accounts.collateral_token_program.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.vault_program.to_account_info(),
            cpi_accounts,
            signer_seeds,
        );
        future_vault::cpi::withdraw_unused_collateral(cpi_ctx, amount)?;
        Ok(())
    }

    /// 18. Claims accrued protocol fees from a series vault to the configured protocol treasury.
    pub fn claim_protocol_fees(ctx: Context<ClaimProtocolFeesCore>, amount: u64) -> Result<()> {
        require!(amount > 0, FutureError::ZeroAmount);
        require!(
            ctx.accounts.treasury_token_account.owner == ctx.accounts.config.treasury,
            FutureError::InvalidTreasuryAccount
        );

        let vault_auth_bump = ctx.accounts.config.vault_authority_bump;
        let auth_seeds: &[&[u8]] = &[b"vault_authority", &[vault_auth_bump]];
        let signer_seeds = &[auth_seeds];

        let cpi_accounts = VaultClaimFees {
            core_authority: ctx.accounts.vault_authority.to_account_info(),
            vault_state: ctx.accounts.vault_state.to_account_info(),
            collateral_mint: ctx.accounts.collateral_mint.to_account_info(),
            vault_token_account: ctx.accounts.vault_token_account.to_account_info(),
            treasury_token_account: ctx.accounts.treasury_token_account.to_account_info(),
            token_program: ctx.accounts.collateral_token_program.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.vault_program.to_account_info(),
            cpi_accounts,
            signer_seeds,
        );
        future_vault::cpi::claim_protocol_fees(cpi_ctx, amount)?;
        Ok(())
    }
}

// ==================== ACCOUNT CONTEXTS ====================

#[derive(Accounts)]
pub struct InitializeProtocol<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        init,
        payer = authority,
        space = 8 + FutureConfig::INIT_SPACE,
        seeds = [b"config"],
        bump
    )]
    pub config: Account<'info, FutureConfig>,

    /// CHECK: PDA used solely as CPI signer for future_vault instructions.
    #[account(seeds = [b"vault_authority"], bump)]
    pub vault_authority: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(params: CreateSeriesParams)]
pub struct CreateSeries<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    #[account(
        init,
        payer = issuer,
        space = 8 + FutureSeries::INIT_SPACE,
        seeds = [b"series", issuer.key().as_ref(), params.series_id.as_bytes()],
        bump
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(
        init,
        payer = issuer,
        seeds = [b"claim_mint", series.key().as_ref()],
        bump,
        mint::decimals = 6,
        mint::authority = series,
        mint::token_program = token_program
    )]
    pub claim_mint: InterfaceAccount<'info, Mint>,

    #[account(
        init,
        payer = issuer,
        space = 8 + ConditionGraph::INIT_SPACE,
        seeds = [b"conditions", series.key().as_ref()],
        bump
    )]
    pub condition_graph: Box<Account<'info, ConditionGraph>>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(params: AddBranchParams)]
pub struct AddOutcomeBranch<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    #[account(
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump,
        has_one = issuer @ FutureError::UnauthorizedIssuer
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(
        seeds = [b"conditions", series.key().as_ref()],
        bump = condition_graph.bump
    )]
    pub condition_graph: Box<Account<'info, ConditionGraph>>,

    #[account(
        init,
        payer = issuer,
        space = 8 + OutcomeBranch::INIT_SPACE,
        seeds = [b"branch", series.key().as_ref(), &[params.branch_id]],
        bump
    )]
    pub outcome_branch: Account<'info, OutcomeBranch>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateDraftSeries<'info> {
    pub issuer: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    #[account(
        mut,
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump,
        has_one = issuer @ FutureError::UnauthorizedIssuer
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(
        mut,
        seeds = [b"conditions", series.key().as_ref()],
        bump = condition_graph.bump
    )]
    pub condition_graph: Box<Account<'info, ConditionGraph>>,
}

#[derive(Accounts)]
pub struct DepositCollateralCore<'info> {
    #[account(mut)]
    pub depositor: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    #[account(
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(mut)]
    pub vault_state: Account<'info, VaultState>,

    pub collateral_mint: InterfaceAccount<'info, Mint>,

    #[account(mut)]
    pub depositor_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(mut)]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub vault_program: Program<'info, FutureVault>,
}

#[derive(Accounts)]
#[instruction(claim_id: u64)]
pub struct MintClaim<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    #[account(
        mut,
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump,
        has_one = issuer @ FutureError::UnauthorizedIssuer,
        has_one = claim_mint @ FutureError::TokenMintMismatch
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(mut)]
    pub claim_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        token::mint = claim_mint,
        token::token_program = token_program
    )]
    pub recipient_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init,
        payer = issuer,
        space = 8 + FutureClaim::INIT_SPACE,
        seeds = [b"claim", series.key().as_ref(), &claim_id.to_le_bytes()],
        bump
    )]
    pub claim: Account<'info, FutureClaim>,

    pub vault_state: Option<Account<'info, VaultState>>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ActivateSeries<'info> {
    pub issuer: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    #[account(
        mut,
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump,
        has_one = issuer @ FutureError::UnauthorizedIssuer
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(
        mut,
        seeds = [b"conditions", series.key().as_ref()],
        bump = condition_graph.bump
    )]
    pub condition_graph: Box<Account<'info, ConditionGraph>>,

    pub vault_state: Option<Account<'info, VaultState>>,
}

#[derive(Accounts)]
pub struct TransferClaim<'info> {
    pub holder: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    #[account(
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump,
        has_one = claim_mint @ FutureError::TokenMintMismatch
    )]
    pub series: Account<'info, FutureSeries>,

    pub claim_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        token::mint = claim_mint,
        token::authority = holder,
        token::token_program = token_program
    )]
    pub from_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = claim_mint,
        token::token_program = token_program
    )]
    pub to_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(mut)]
    pub claim: Option<Account<'info, FutureClaim>>,

    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
#[instruction(condition_index: u8)]
pub struct RegisterOracleResult<'info> {
    #[account(mut)]
    pub oracle_authority: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    #[account(
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(
        seeds = [b"conditions", series.key().as_ref()],
        bump = condition_graph.bump
    )]
    pub condition_graph: Box<Account<'info, ConditionGraph>>,

    #[account(
        init_if_needed,
        payer = oracle_authority,
        space = 8 + OracleAttestation::INIT_SPACE,
        seeds = [b"oracle", series.key().as_ref(), &[condition_index]],
        bump
    )]
    pub oracle_attestation: Account<'info, OracleAttestation>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct VerifyCondition<'info> {
    pub verifier: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    #[account(
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(
        mut,
        seeds = [b"conditions", series.key().as_ref()],
        bump = condition_graph.bump
    )]
    pub condition_graph: Box<Account<'info, ConditionGraph>>,

    /// CHECK: Optional account whose raw data hash is compared for ACCOUNT_STATE conditions.
    pub target_state_account: Option<UncheckedAccount<'info>>,

    pub oracle_attestation: Option<Account<'info, OracleAttestation>>,
}

#[derive(Accounts)]
#[instruction(branch_id: u8)]
pub struct SelectSettlementBranch<'info> {
    pub caller: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    #[account(
        mut,
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(
        mut,
        seeds = [b"conditions", series.key().as_ref()],
        bump = condition_graph.bump
    )]
    pub condition_graph: Box<Account<'info, ConditionGraph>>,

    #[account(
        mut,
        seeds = [b"branch", series.key().as_ref(), &[branch_id]],
        bump = outcome_branch.bump
    )]
    pub outcome_branch: Account<'info, OutcomeBranch>,
}

#[derive(Accounts)]
#[instruction(amount: u64, transaction_nonce: u64)]
pub struct RedeemClaim<'info> {
    #[account(mut)]
    pub claimant: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    /// CHECK: PDA CPI signer for future_vault.
    #[account(seeds = [b"vault_authority"], bump = config.vault_authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump,
        has_one = claim_mint @ FutureError::TokenMintMismatch
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(
        seeds = [b"branch", series.key().as_ref(), &[series.active_branch]],
        bump = outcome_branch.bump
    )]
    pub outcome_branch: Account<'info, OutcomeBranch>,

    #[account(mut)]
    pub claim_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        token::mint = claim_mint,
        token::authority = claimant,
        token::token_program = token_program
    )]
    pub claimant_claim_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init,
        payer = claimant,
        space = 8 + SettlementReceipt::INIT_SPACE,
        seeds = [b"receipt", series.key().as_ref(), claimant.key().as_ref(), &transaction_nonce.to_le_bytes()],
        bump
    )]
    pub settlement_receipt: Account<'info, SettlementReceipt>,

    #[account(mut)]
    pub vault_state: Option<Account<'info, VaultState>>,
    pub collateral_mint: Option<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub vault_token_account: Option<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut)]
    pub claimant_collateral_account: Option<InterfaceAccount<'info, TokenAccount>>,

    pub token_program: Interface<'info, TokenInterface>,
    pub collateral_token_program: Interface<'info, TokenInterface>,
    pub vault_program: Program<'info, FutureVault>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(amount: u64, transaction_nonce: u64)]
pub struct RefundClaim<'info> {
    #[account(mut)]
    pub claimant: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    /// CHECK: PDA CPI signer for future_vault.
    #[account(seeds = [b"vault_authority"], bump = config.vault_authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump,
        has_one = claim_mint @ FutureError::TokenMintMismatch
    )]
    pub series: Account<'info, FutureSeries>,

    pub outcome_branch: Option<Account<'info, OutcomeBranch>>,

    #[account(mut)]
    pub claim_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        token::mint = claim_mint,
        token::authority = claimant,
        token::token_program = token_program
    )]
    pub claimant_claim_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init,
        payer = claimant,
        space = 8 + SettlementReceipt::INIT_SPACE,
        seeds = [b"receipt", series.key().as_ref(), claimant.key().as_ref(), &transaction_nonce.to_le_bytes()],
        bump
    )]
    pub settlement_receipt: Account<'info, SettlementReceipt>,

    #[account(mut, address = series.collateral_vault @ FutureError::InvalidVaultAccount)]
    pub vault_state: Account<'info, VaultState>,
    #[account(address = series.collateral_mint @ FutureError::TokenMintMismatch)]
    pub collateral_mint: InterfaceAccount<'info, Mint>,
    #[account(mut)]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,
    #[account(mut)]
    pub claimant_collateral_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub collateral_token_program: Interface<'info, TokenInterface>,
    pub vault_program: Program<'info, FutureVault>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ExpireSeries<'info> {
    #[account(
        mut,
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(
        mut,
        seeds = [b"conditions", series.key().as_ref()],
        bump = condition_graph.bump
    )]
    pub condition_graph: Box<Account<'info, ConditionGraph>>,
}

#[derive(Accounts)]
pub struct CloseSeries<'info> {
    pub issuer: Signer<'info>,

    #[account(
        mut,
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump,
        has_one = issuer @ FutureError::UnauthorizedIssuer
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(
        mut,
        seeds = [b"conditions", series.key().as_ref()],
        bump = condition_graph.bump
    )]
    pub condition_graph: Box<Account<'info, ConditionGraph>>,
}

#[derive(Accounts)]
pub struct ProtocolAdminAction<'info> {
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [b"config"],
        bump = config.bump,
        has_one = authority @ FutureError::UnauthorizedAuthority
    )]
    pub config: Account<'info, FutureConfig>,
}

#[derive(Accounts)]
pub struct WithdrawUnusedCollateralCore<'info> {
    pub issuer: Signer<'info>,

    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, FutureConfig>,

    /// CHECK: PDA CPI signer for future_vault.
    #[account(seeds = [b"vault_authority"], bump = config.vault_authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(
        seeds = [b"series", series.issuer.as_ref(), series.series_id.as_bytes()],
        bump = series.bump,
        has_one = issuer @ FutureError::UnauthorizedIssuer
    )]
    pub series: Account<'info, FutureSeries>,

    #[account(mut, address = series.collateral_vault @ FutureError::InvalidVaultAccount)]
    pub vault_state: Account<'info, VaultState>,
    #[account(address = series.collateral_mint @ FutureError::TokenMintMismatch)]
    pub collateral_mint: InterfaceAccount<'info, Mint>,
    #[account(mut)]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,
    #[account(mut)]
    pub issuer_token_account: InterfaceAccount<'info, TokenAccount>,

    pub collateral_token_program: Interface<'info, TokenInterface>,
    pub vault_program: Program<'info, FutureVault>,
}

#[derive(Accounts)]
pub struct ClaimProtocolFeesCore<'info> {
    pub authority: Signer<'info>,

    #[account(
        seeds = [b"config"],
        bump = config.bump,
        has_one = authority @ FutureError::UnauthorizedAuthority
    )]
    pub config: Account<'info, FutureConfig>,

    /// CHECK: PDA CPI signer for future_vault.
    #[account(seeds = [b"vault_authority"], bump = config.vault_authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(mut)]
    pub vault_state: Account<'info, VaultState>,
    pub collateral_mint: InterfaceAccount<'info, Mint>,
    #[account(mut)]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,
    #[account(mut)]
    pub treasury_token_account: InterfaceAccount<'info, TokenAccount>,

    pub collateral_token_program: Interface<'info, TokenInterface>,
    pub vault_program: Program<'info, FutureVault>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_derive_vault_authority_matches_pda() {
        let (expected_pda, bump) = Pubkey::find_program_address(&[b"vault_authority"], &crate::ID);
        let derived = derive_vault_authority(bump).unwrap();
        assert_eq!(derived, expected_pda);

        // Attacker wallet pubkey must never match canonical vault_authority
        let attacker = Pubkey::new_unique();
        assert_ne!(derived, attacker);
    }

    #[test]
    fn test_refund_branch_pda_rejects_cross_series_spoofing() {
        let series_a = Pubkey::new_unique();
        let series_b = Pubkey::new_unique();
        let (branch_a_pda, _) =
            Pubkey::find_program_address(&[b"branch", series_a.as_ref(), &[0u8]], &crate::ID);
        let (branch_b_pda, _) =
            Pubkey::find_program_address(&[b"branch", series_b.as_ref(), &[0u8]], &crate::ID);
        assert_ne!(branch_a_pda, branch_b_pda);
    }

    #[test]
    fn test_dust_redemption_rounding_down_never_exceeds_backing() {
        // 1000 holders redeeming 7 units each at 3333 bps (33.33%) with 250 bps fee
        let total_supply: u64 = 7_000;
        let mut total_released: u64 = 0;
        for _ in 0..1_000 {
            let gross = calculate_payout(7, 3_333).unwrap();
            let (net, fee) = calculate_protocol_fee(gross, 250).unwrap();
            assert_eq!(net + fee, gross);
            total_released = total_released.checked_add(gross).unwrap();
        }
        // Aggregate payout must never exceed floor(total_supply * 3333 / 10000)
        let whole_payout = calculate_payout(total_supply, 3_333).unwrap();
        assert!(total_released <= whole_payout);
        assert!(total_released <= total_supply);
    }

    #[test]
    fn test_zero_payout_and_dust_amount_yields_zero_gross() {
        assert_eq!(calculate_payout(1_000_000, 0).unwrap(), 0);
        assert_eq!(calculate_payout(1, 5_000).unwrap(), 0);
        let (net, fee) = calculate_protocol_fee(0, MAX_PROTOCOL_FEE_BPS).unwrap();
        assert_eq!(net, 0);
        assert_eq!(fee, 0);
    }

    #[test]
    fn test_account_space_invariants() {
        // Verify InitSpace fits well within Solana's 10KB CPI init limit
        assert!(8 + FutureConfig::INIT_SPACE < 10_240);
        assert!(8 + FutureSeries::INIT_SPACE < 10_240);
        assert!(8 + FutureClaim::INIT_SPACE < 10_240);
        assert!(8 + ConditionGraph::INIT_SPACE < 10_240);
        assert!(8 + OutcomeBranch::INIT_SPACE < 10_240);
        assert!(8 + OracleAttestation::INIT_SPACE < 10_240);
        assert!(8 + SettlementReceipt::INIT_SPACE < 10_240);
    }
}
