use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

declare_id!("Efg3mSuzrYvzNwVtFK82pNi4K69XuHSVMERT2T1EYVrb");

#[program]
pub mod future_vault {
    use super::*;

    /// Initializes a program-controlled collateral vault for a FUTURE series.
    pub fn initialize_vault(
        ctx: Context<InitializeVault>,
        series: Pubkey,
        core_authority: Pubkey,
    ) -> Result<()> {
        require!(series != Pubkey::default(), VaultError::InvalidSeries);
        require!(
            core_authority != Pubkey::default(),
            VaultError::InvalidCoreAuthority
        );

        let vault = &mut ctx.accounts.vault_state;
        vault.series = series;
        vault.issuer = ctx.accounts.issuer.key();
        vault.core_authority = core_authority;
        vault.collateral_mint = ctx.accounts.collateral_mint.key();
        vault.vault_token_account = ctx.accounts.vault_token_account.key();
        vault.deposited_amount = 0;
        vault.reserved_amount = 0;
        vault.redeemed_amount = 0;
        vault.refunded_amount = 0;
        vault.withdrawn_unused_amount = 0;
        vault.protocol_fees_accrued = 0;
        vault.protocol_fees_claimed = 0;
        vault.bump = ctx.bumps.vault_state;

        emit!(VaultInitialized {
            series,
            vault: vault.key(),
            collateral_mint: vault.collateral_mint,
            issuer: vault.issuer,
        });
        Ok(())
    }

    /// Accepts SPL Token / Token-2022 collateral deposits into the series vault.
    pub fn deposit_collateral(ctx: Context<DepositCollateral>, amount: u64) -> Result<()> {
        require!(amount > 0, VaultError::ZeroAmount);

        let vault = &mut ctx.accounts.vault_state;
        require!(
            ctx.accounts.collateral_mint.key() == vault.collateral_mint,
            VaultError::TokenMintMismatch
        );
        require!(
            ctx.accounts.vault_token_account.key() == vault.vault_token_account,
            VaultError::InvalidVaultTokenAccount
        );

        // Checked arithmetic before CPI
        vault.deposited_amount = vault
            .deposited_amount
            .checked_add(amount)
            .ok_or(VaultError::MathOverflow)?;
        vault.reserved_amount = vault
            .reserved_amount
            .checked_add(amount)
            .ok_or(VaultError::MathOverflow)?;

        vault.assert_conservation_invariant()?;

        let balance_before = ctx.accounts.vault_token_account.amount;
        let cpi_accounts = TransferChecked {
            from: ctx.accounts.depositor_token_account.to_account_info(),
            mint: ctx.accounts.collateral_mint.to_account_info(),
            to: ctx.accounts.vault_token_account.to_account_info(),
            authority: ctx.accounts.depositor.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts);
        token_interface::transfer_checked(cpi_ctx, amount, ctx.accounts.collateral_mint.decimals)?;

        // Reject fee-on-transfer / deflationary Token-2022 mints that break 1:1 backing
        ctx.accounts.vault_token_account.reload()?;
        let received = ctx
            .accounts
            .vault_token_account
            .amount
            .checked_sub(balance_before)
            .ok_or(VaultError::CollateralInvariantViolated)?;
        require!(received == amount, VaultError::CollateralInvariantViolated);

        emit!(CollateralDeposited {
            series: vault.series,
            depositor: ctx.accounts.depositor.key(),
            amount,
            reserved_amount: vault.reserved_amount,
        });
        Ok(())
    }

    /// Releases collateral to a verified claimant on redemption.
    /// Callable ONLY by the verified future_core PDA authority via CPI.
    pub fn process_redemption(
        ctx: Context<ProcessRedemption>,
        net_amount: u64,
        fee_amount: u64,
    ) -> Result<()> {
        let total_release = net_amount
            .checked_add(fee_amount)
            .ok_or(VaultError::MathOverflow)?;
        require!(total_release > 0, VaultError::ZeroAmount);

        let vault = &mut ctx.accounts.vault_state;
        require!(
            ctx.accounts.core_authority.key() == vault.core_authority,
            VaultError::UnauthorizedVaultAuthority
        );
        require!(
            ctx.accounts.collateral_mint.key() == vault.collateral_mint,
            VaultError::TokenMintMismatch
        );
        require!(
            vault.reserved_amount >= total_release,
            VaultError::InsufficientReservedCollateral
        );

        // Effects before interactions (reentrancy-safe)
        vault.reserved_amount = vault
            .reserved_amount
            .checked_sub(total_release)
            .ok_or(VaultError::MathOverflow)?;
        vault.redeemed_amount = vault
            .redeemed_amount
            .checked_add(net_amount)
            .ok_or(VaultError::MathOverflow)?;
        vault.protocol_fees_accrued = vault
            .protocol_fees_accrued
            .checked_add(fee_amount)
            .ok_or(VaultError::MathOverflow)?;

        // Collateral conservation invariant check
        vault.assert_conservation_invariant()?;

        if net_amount > 0 {
            let series_key = vault.series;
            let bump = vault.bump;
            let seeds: &[&[u8]] = &[b"vault", series_key.as_ref(), &[bump]];
            let signer_seeds = &[seeds];

            let cpi_accounts = TransferChecked {
                from: ctx.accounts.vault_token_account.to_account_info(),
                mint: ctx.accounts.collateral_mint.to_account_info(),
                to: ctx.accounts.claimant_token_account.to_account_info(),
                authority: vault.to_account_info(),
            };
            let cpi_ctx = CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                cpi_accounts,
                signer_seeds,
            );
            token_interface::transfer_checked(
                cpi_ctx,
                net_amount,
                ctx.accounts.collateral_mint.decimals,
            )?;
        }

        emit!(CollateralRedeemed {
            series: vault.series,
            claimant: ctx.accounts.claimant_token_account.owner,
            net_amount,
            fee_amount,
            reserved_remaining: vault.reserved_amount,
        });
        Ok(())
    }

    /// Releases collateral to a verified claimant on refund (failure or expiration).
    /// Callable ONLY by the verified future_core PDA authority via CPI.
    pub fn process_refund(ctx: Context<ProcessRefund>, refund_amount: u64) -> Result<()> {
        require!(refund_amount > 0, VaultError::ZeroAmount);

        let vault = &mut ctx.accounts.vault_state;
        require!(
            ctx.accounts.core_authority.key() == vault.core_authority,
            VaultError::UnauthorizedVaultAuthority
        );
        require!(
            ctx.accounts.collateral_mint.key() == vault.collateral_mint,
            VaultError::TokenMintMismatch
        );
        require!(
            vault.reserved_amount >= refund_amount,
            VaultError::InsufficientReservedCollateral
        );

        // Effects before interactions
        vault.reserved_amount = vault
            .reserved_amount
            .checked_sub(refund_amount)
            .ok_or(VaultError::MathOverflow)?;
        vault.refunded_amount = vault
            .refunded_amount
            .checked_add(refund_amount)
            .ok_or(VaultError::MathOverflow)?;

        vault.assert_conservation_invariant()?;

        let series_key = vault.series;
        let bump = vault.bump;
        let seeds: &[&[u8]] = &[b"vault", series_key.as_ref(), &[bump]];
        let signer_seeds = &[seeds];

        let cpi_accounts = TransferChecked {
            from: ctx.accounts.vault_token_account.to_account_info(),
            mint: ctx.accounts.collateral_mint.to_account_info(),
            to: ctx.accounts.claimant_token_account.to_account_info(),
            authority: vault.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            cpi_accounts,
            signer_seeds,
        );
        token_interface::transfer_checked(
            cpi_ctx,
            refund_amount,
            ctx.accounts.collateral_mint.decimals,
        )?;

        emit!(CollateralRefunded {
            series: vault.series,
            claimant: ctx.accounts.claimant_token_account.owner,
            refund_amount,
            reserved_remaining: vault.reserved_amount,
        });
        Ok(())
    }

    /// Releases unused collateral to the series issuer after zero outstanding liability
    /// is verified by future_core. Requires BOTH core_authority and issuer signatures.
    pub fn withdraw_unused_collateral(
        ctx: Context<WithdrawUnusedCollateral>,
        amount: u64,
    ) -> Result<()> {
        require!(amount > 0, VaultError::ZeroAmount);

        let vault = &mut ctx.accounts.vault_state;
        require!(
            ctx.accounts.core_authority.key() == vault.core_authority,
            VaultError::UnauthorizedVaultAuthority
        );
        require!(
            ctx.accounts.issuer.key() == vault.issuer,
            VaultError::UnauthorizedIssuer
        );
        require!(
            ctx.accounts.collateral_mint.key() == vault.collateral_mint,
            VaultError::TokenMintMismatch
        );
        require!(
            vault.reserved_amount >= amount,
            VaultError::InsufficientReservedCollateral
        );

        vault.reserved_amount = vault
            .reserved_amount
            .checked_sub(amount)
            .ok_or(VaultError::MathOverflow)?;
        vault.withdrawn_unused_amount = vault
            .withdrawn_unused_amount
            .checked_add(amount)
            .ok_or(VaultError::MathOverflow)?;

        vault.assert_conservation_invariant()?;

        let series_key = vault.series;
        let bump = vault.bump;
        let seeds: &[&[u8]] = &[b"vault", series_key.as_ref(), &[bump]];
        let signer_seeds = &[seeds];

        let cpi_accounts = TransferChecked {
            from: ctx.accounts.vault_token_account.to_account_info(),
            mint: ctx.accounts.collateral_mint.to_account_info(),
            to: ctx.accounts.issuer_token_account.to_account_info(),
            authority: vault.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            cpi_accounts,
            signer_seeds,
        );
        token_interface::transfer_checked(cpi_ctx, amount, ctx.accounts.collateral_mint.decimals)?;

        emit!(UnusedCollateralWithdrawn {
            series: vault.series,
            issuer: vault.issuer,
            amount,
        });
        Ok(())
    }

    /// Transfers accrued protocol fees to the protocol treasury token account.
    /// Callable ONLY by future_core's PDA authority.
    pub fn claim_protocol_fees(ctx: Context<ClaimProtocolFees>, amount: u64) -> Result<()> {
        require!(amount > 0, VaultError::ZeroAmount);

        let vault = &mut ctx.accounts.vault_state;
        require!(
            ctx.accounts.core_authority.key() == vault.core_authority,
            VaultError::UnauthorizedVaultAuthority
        );
        require!(
            ctx.accounts.collateral_mint.key() == vault.collateral_mint,
            VaultError::TokenMintMismatch
        );

        let claimable = vault
            .protocol_fees_accrued
            .checked_sub(vault.protocol_fees_claimed)
            .ok_or(VaultError::MathOverflow)?;
        require!(amount <= claimable, VaultError::InsufficientAccruedFees);

        vault.protocol_fees_claimed = vault
            .protocol_fees_claimed
            .checked_add(amount)
            .ok_or(VaultError::MathOverflow)?;

        vault.assert_conservation_invariant()?;

        let series_key = vault.series;
        let bump = vault.bump;
        let seeds: &[&[u8]] = &[b"vault", series_key.as_ref(), &[bump]];
        let signer_seeds = &[seeds];

        let cpi_accounts = TransferChecked {
            from: ctx.accounts.vault_token_account.to_account_info(),
            mint: ctx.accounts.collateral_mint.to_account_info(),
            to: ctx.accounts.treasury_token_account.to_account_info(),
            authority: vault.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            cpi_accounts,
            signer_seeds,
        );
        token_interface::transfer_checked(cpi_ctx, amount, ctx.accounts.collateral_mint.decimals)?;

        emit!(ProtocolFeesClaimed {
            series: vault.series,
            amount,
        });
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct VaultState {
    pub series: Pubkey,
    pub issuer: Pubkey,
    pub core_authority: Pubkey,
    pub collateral_mint: Pubkey,
    pub vault_token_account: Pubkey,
    pub deposited_amount: u64,
    pub reserved_amount: u64,
    pub redeemed_amount: u64,
    pub refunded_amount: u64,
    pub withdrawn_unused_amount: u64,
    pub protocol_fees_accrued: u64,
    pub protocol_fees_claimed: u64,
    pub bump: u8,
}

impl VaultState {
    /// Strict collateral conservation invariant:
    /// reserved + redeemed + refunded + withdrawn_unused + fees_accrued == deposited
    pub fn assert_conservation_invariant(&self) -> Result<()> {
        let accounted = (self.reserved_amount as u128)
            .checked_add(self.redeemed_amount as u128)
            .and_then(|v| v.checked_add(self.refunded_amount as u128))
            .and_then(|v| v.checked_add(self.withdrawn_unused_amount as u128))
            .and_then(|v| v.checked_add(self.protocol_fees_accrued as u128))
            .ok_or(VaultError::MathOverflow)?;
        require!(
            accounted == self.deposited_amount as u128,
            VaultError::CollateralInvariantViolated
        );
        require!(
            self.protocol_fees_claimed <= self.protocol_fees_accrued,
            VaultError::CollateralInvariantViolated
        );
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(series: Pubkey)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,

    pub collateral_mint: InterfaceAccount<'info, Mint>,

    #[account(
        init,
        payer = issuer,
        space = 8 + VaultState::INIT_SPACE,
        seeds = [b"vault", series.as_ref()],
        bump
    )]
    pub vault_state: Account<'info, VaultState>,

    #[account(
        init,
        payer = issuer,
        seeds = [b"vault_token", series.as_ref()],
        bump,
        token::mint = collateral_mint,
        token::authority = vault_state,
        token::token_program = token_program
    )]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct DepositCollateral<'info> {
    #[account(mut)]
    pub depositor: Signer<'info>,

    #[account(
        mut,
        seeds = [b"vault", vault_state.series.as_ref()],
        bump = vault_state.bump
    )]
    pub vault_state: Account<'info, VaultState>,

    pub collateral_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        token::mint = collateral_mint,
        token::authority = depositor,
        token::token_program = token_program
    )]
    pub depositor_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        address = vault_state.vault_token_account,
        token::mint = collateral_mint,
        token::authority = vault_state,
        token::token_program = token_program
    )]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct ProcessRedemption<'info> {
    pub core_authority: Signer<'info>,

    #[account(
        mut,
        seeds = [b"vault", vault_state.series.as_ref()],
        bump = vault_state.bump
    )]
    pub vault_state: Account<'info, VaultState>,

    pub collateral_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        address = vault_state.vault_token_account,
        token::mint = collateral_mint,
        token::authority = vault_state,
        token::token_program = token_program
    )]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = collateral_mint,
        token::token_program = token_program
    )]
    pub claimant_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct ProcessRefund<'info> {
    pub core_authority: Signer<'info>,

    #[account(
        mut,
        seeds = [b"vault", vault_state.series.as_ref()],
        bump = vault_state.bump
    )]
    pub vault_state: Account<'info, VaultState>,

    pub collateral_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        address = vault_state.vault_token_account,
        token::mint = collateral_mint,
        token::authority = vault_state,
        token::token_program = token_program
    )]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = collateral_mint,
        token::token_program = token_program
    )]
    pub claimant_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct WithdrawUnusedCollateral<'info> {
    pub core_authority: Signer<'info>,
    pub issuer: Signer<'info>,

    #[account(
        mut,
        seeds = [b"vault", vault_state.series.as_ref()],
        bump = vault_state.bump
    )]
    pub vault_state: Account<'info, VaultState>,

    pub collateral_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        address = vault_state.vault_token_account,
        token::mint = collateral_mint,
        token::authority = vault_state,
        token::token_program = token_program
    )]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = collateral_mint,
        token::authority = issuer,
        token::token_program = token_program
    )]
    pub issuer_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct ClaimProtocolFees<'info> {
    pub core_authority: Signer<'info>,

    #[account(
        mut,
        seeds = [b"vault", vault_state.series.as_ref()],
        bump = vault_state.bump
    )]
    pub vault_state: Account<'info, VaultState>,

    pub collateral_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        address = vault_state.vault_token_account,
        token::mint = collateral_mint,
        token::authority = vault_state,
        token::token_program = token_program
    )]
    pub vault_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = collateral_mint,
        token::token_program = token_program
    )]
    pub treasury_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
}

#[event]
pub struct VaultInitialized {
    pub series: Pubkey,
    pub vault: Pubkey,
    pub collateral_mint: Pubkey,
    pub issuer: Pubkey,
}

#[event]
pub struct CollateralDeposited {
    pub series: Pubkey,
    pub depositor: Pubkey,
    pub amount: u64,
    pub reserved_amount: u64,
}

#[event]
pub struct CollateralRedeemed {
    pub series: Pubkey,
    pub claimant: Pubkey,
    pub net_amount: u64,
    pub fee_amount: u64,
    pub reserved_remaining: u64,
}

#[event]
pub struct CollateralRefunded {
    pub series: Pubkey,
    pub claimant: Pubkey,
    pub refund_amount: u64,
    pub reserved_remaining: u64,
}

#[event]
pub struct UnusedCollateralWithdrawn {
    pub series: Pubkey,
    pub issuer: Pubkey,
    pub amount: u64,
}

#[event]
pub struct ProtocolFeesClaimed {
    pub series: Pubkey,
    pub amount: u64,
}

#[error_code]
pub enum VaultError {
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Invalid series address")]
    InvalidSeries,
    #[msg("Invalid core authority")]
    InvalidCoreAuthority,
    #[msg("Unauthorized vault authority")]
    UnauthorizedVaultAuthority,
    #[msg("Unauthorized issuer")]
    UnauthorizedIssuer,
    #[msg("Collateral mint does not match vault")]
    TokenMintMismatch,
    #[msg("Invalid vault token account")]
    InvalidVaultTokenAccount,
    #[msg("Insufficient reserved collateral")]
    InsufficientReservedCollateral,
    #[msg("Insufficient accrued protocol fees")]
    InsufficientAccruedFees,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Collateral conservation invariant violated")]
    CollateralInvariantViolated,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_vault_conservation_invariant() {
        let mut vault = VaultState {
            series: Pubkey::new_unique(),
            issuer: Pubkey::new_unique(),
            core_authority: Pubkey::new_unique(),
            collateral_mint: Pubkey::new_unique(),
            vault_token_account: Pubkey::new_unique(),
            deposited_amount: 1_000_000,
            reserved_amount: 600_000,
            redeemed_amount: 295_000,
            refunded_amount: 100_000,
            withdrawn_unused_amount: 0,
            protocol_fees_accrued: 5_000,
            protocol_fees_claimed: 2_000,
            bump: 255,
        };
        assert!(vault.assert_conservation_invariant().is_ok());

        // Violate conservation by inflating redeemed_amount
        vault.redeemed_amount = 300_000;
        assert!(vault.assert_conservation_invariant().is_err());
    }

    #[test]
    fn test_vault_claimed_fees_cannot_exceed_accrued() {
        let vault = VaultState {
            series: Pubkey::new_unique(),
            issuer: Pubkey::new_unique(),
            core_authority: Pubkey::new_unique(),
            collateral_mint: Pubkey::new_unique(),
            vault_token_account: Pubkey::new_unique(),
            deposited_amount: 1_000_000,
            reserved_amount: 995_000,
            redeemed_amount: 0,
            refunded_amount: 0,
            withdrawn_unused_amount: 0,
            protocol_fees_accrued: 5_000,
            protocol_fees_claimed: 5_001,
            bump: 255,
        };
        assert!(vault.assert_conservation_invariant().is_err());
    }

    #[test]
    fn test_vault_conservation_u64_max_boundary() {
        let vault = VaultState {
            series: Pubkey::new_unique(),
            issuer: Pubkey::new_unique(),
            core_authority: Pubkey::new_unique(),
            collateral_mint: Pubkey::new_unique(),
            vault_token_account: Pubkey::new_unique(),
            deposited_amount: u64::MAX,
            reserved_amount: u64::MAX - 100,
            redeemed_amount: 50,
            refunded_amount: 25,
            withdrawn_unused_amount: 15,
            protocol_fees_accrued: 10,
            protocol_fees_claimed: 10,
            bump: 254,
        };
        assert!(vault.assert_conservation_invariant().is_ok());

        // Under-accounting by 1 unit must fail
        let mut under = vault;
        under.reserved_amount -= 1;
        assert!(under.assert_conservation_invariant().is_err());
    }
}
