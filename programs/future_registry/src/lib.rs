use anchor_lang::prelude::*;

declare_id!("82hGPm8XhBur7nYKAGkw4aNeUayKsutAKLGEz4k3xoC9");

/// Program ID of future_core used to verify FutureSeries ownership on metadata registration.
pub const FUTURE_CORE_PROGRAM_ID: Pubkey =
    pubkey!("3r5AajVLvu82sjEMCbqa96ZFZS2p7EZPuk33PrTTMFgR");
/// Anchor 8-byte discriminator for future_core::state::FutureSeries.
pub const FUTURE_SERIES_DISCRIMINATOR: [u8; 8] = [30, 13, 46, 145, 2, 203, 102, 254];

pub fn verify_series_issuer_bytes(data: &[u8], expected_issuer: &Pubkey) -> bool {
    if data.len() < 40 {
        return false;
    }
    data[0..8] == FUTURE_SERIES_DISCRIMINATOR && data[8..40] == expected_issuer.as_ref()[..]
}

#[program]
pub mod future_registry {
    use super::*;

    pub fn initialize_registry(
        ctx: Context<InitializeRegistry>,
        protocol_version: u16,
    ) -> Result<()> {
        require!(protocol_version >= 1, RegistryError::InvalidVersion);

        let cfg = &mut ctx.accounts.registry_config;
        cfg.governance_authority = ctx.accounts.governance_authority.key();
        cfg.pending_governance_authority = Pubkey::default();
        cfg.protocol_version = protocol_version;
        cfg.active_standard_count = 0;
        cfg.adapter_count = 0;
        cfg.settlement_type_count = 0;
        cfg.bump = ctx.bumps.registry_config;

        emit!(RegistryInitialized {
            governance_authority: cfg.governance_authority,
            protocol_version,
        });
        Ok(())
    }

    pub fn register_standard(
        ctx: Context<RegisterStandard>,
        code: String,
        version: u16,
        schema_uri: String,
    ) -> Result<()> {
        require!(!code.is_empty() && code.len() <= 16, RegistryError::InvalidCode);
        require!(
            !schema_uri.is_empty() && schema_uri.len() <= 200,
            RegistryError::InvalidUri
        );
        require!(version >= 1, RegistryError::InvalidVersion);

        let cfg = &mut ctx.accounts.registry_config;
        cfg.active_standard_count = cfg
            .active_standard_count
            .checked_add(1)
            .ok_or(RegistryError::MathOverflow)?;

        let rec = &mut ctx.accounts.standard_record;
        rec.code = code.clone();
        rec.version = version;
        rec.schema_uri = schema_uri;
        rec.deprecated = false;
        rec.registered_at = Clock::get()?.unix_timestamp;
        rec.bump = ctx.bumps.standard_record;

        emit!(StandardRegistered { code, version });
        Ok(())
    }

    pub fn register_series_metadata(
        ctx: Context<RegisterSeriesMetadata>,
        series: Pubkey,
        standard_code: String,
        metadata_uri: String,
    ) -> Result<()> {
        require!(series != Pubkey::default(), RegistryError::InvalidSeries);
        let series_info = &ctx.accounts.series_account;
        require!(series_info.key() == series, RegistryError::InvalidSeries);
        require!(
            series_info.owner == &FUTURE_CORE_PROGRAM_ID,
            RegistryError::InvalidSeries
        );
        let series_data = series_info.try_borrow_data()?;
        require!(
            verify_series_issuer_bytes(&series_data, &ctx.accounts.issuer.key()),
            RegistryError::UnauthorizedGovernance
        );
        require!(
            !standard_code.is_empty() && standard_code.len() <= 16,
            RegistryError::InvalidCode
        );
        require!(
            !metadata_uri.is_empty() && metadata_uri.len() <= 200,
            RegistryError::InvalidUri
        );

        let rec = &mut ctx.accounts.series_metadata;
        rec.series = series;
        rec.issuer = ctx.accounts.issuer.key();
        rec.standard_code = standard_code.clone();
        rec.metadata_uri = metadata_uri.clone();
        rec.registered_at = Clock::get()?.unix_timestamp;
        rec.bump = ctx.bumps.series_metadata;

        emit!(SeriesMetadataRegistered {
            series,
            issuer: rec.issuer,
            standard_code,
            metadata_uri,
        });
        Ok(())
    }

    pub fn register_condition_adapter(
        ctx: Context<RegisterConditionAdapter>,
        adapter_id: u16,
        name: String,
        adapter_authority: Pubkey,
    ) -> Result<()> {
        require!(!name.is_empty() && name.len() <= 48, RegistryError::InvalidName);
        require!(
            adapter_authority != Pubkey::default(),
            RegistryError::InvalidAuthority
        );

        let cfg = &mut ctx.accounts.registry_config;
        cfg.adapter_count = cfg
            .adapter_count
            .checked_add(1)
            .ok_or(RegistryError::MathOverflow)?;

        let rec = &mut ctx.accounts.condition_adapter;
        rec.adapter_id = adapter_id;
        rec.name = name.clone();
        rec.authority = adapter_authority;
        rec.enabled = true;
        rec.registered_at = Clock::get()?.unix_timestamp;
        rec.bump = ctx.bumps.condition_adapter;

        emit!(ConditionAdapterRegistered {
            adapter_id,
            name,
            authority: adapter_authority,
        });
        Ok(())
    }

    pub fn register_settlement_type(
        ctx: Context<RegisterSettlementType>,
        settlement_type_id: u16,
        name: String,
    ) -> Result<()> {
        require!(!name.is_empty() && name.len() <= 48, RegistryError::InvalidName);

        let cfg = &mut ctx.accounts.registry_config;
        cfg.settlement_type_count = cfg
            .settlement_type_count
            .checked_add(1)
            .ok_or(RegistryError::MathOverflow)?;

        let rec = &mut ctx.accounts.settlement_type;
        rec.settlement_type_id = settlement_type_id;
        rec.name = name.clone();
        rec.enabled = true;
        rec.registered_at = Clock::get()?.unix_timestamp;
        rec.bump = ctx.bumps.settlement_type;

        emit!(SettlementTypeRegistered {
            settlement_type_id,
            name,
        });
        Ok(())
    }

    /// Two-step governance transfer (step 1): prevents accidental loss or unilateral backdoors.
    pub fn propose_governance_transfer(
        ctx: Context<GovernanceAction>,
        new_authority: Pubkey,
    ) -> Result<()> {
        require!(
            new_authority != Pubkey::default(),
            RegistryError::InvalidAuthority
        );
        ctx.accounts.registry_config.pending_governance_authority = new_authority;
        emit!(GovernanceTransferProposed {
            current: ctx.accounts.registry_config.governance_authority,
            proposed: new_authority,
        });
        Ok(())
    }

    /// Two-step governance transfer (step 2): proposed authority must sign to accept.
    pub fn accept_governance_transfer(ctx: Context<AcceptGovernanceTransfer>) -> Result<()> {
        let cfg = &mut ctx.accounts.registry_config;
        require!(
            cfg.pending_governance_authority != Pubkey::default()
                && cfg.pending_governance_authority == ctx.accounts.new_authority.key(),
            RegistryError::UnauthorizedGovernance
        );
        let previous = cfg.governance_authority;
        cfg.governance_authority = ctx.accounts.new_authority.key();
        cfg.pending_governance_authority = Pubkey::default();

        emit!(GovernanceTransferred {
            previous,
            current: cfg.governance_authority,
        });
        Ok(())
    }

    pub fn bump_protocol_version(
        ctx: Context<GovernanceAction>,
        new_version: u16,
    ) -> Result<()> {
        let cfg = &mut ctx.accounts.registry_config;
        require!(
            new_version > cfg.protocol_version,
            RegistryError::InvalidVersion
        );
        let old = cfg.protocol_version;
        cfg.protocol_version = new_version;

        emit!(ProtocolVersionBumped {
            old_version: old,
            new_version,
        });
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct RegistryConfig {
    pub governance_authority: Pubkey,
    pub pending_governance_authority: Pubkey,
    pub protocol_version: u16,
    pub active_standard_count: u32,
    pub adapter_count: u32,
    pub settlement_type_count: u32,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct StandardRecord {
    #[max_len(16)]
    pub code: String,
    pub version: u16,
    #[max_len(200)]
    pub schema_uri: String,
    pub deprecated: bool,
    pub registered_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct SeriesMetadataRecord {
    pub series: Pubkey,
    pub issuer: Pubkey,
    #[max_len(16)]
    pub standard_code: String,
    #[max_len(200)]
    pub metadata_uri: String,
    pub registered_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct ConditionAdapterRecord {
    pub adapter_id: u16,
    #[max_len(48)]
    pub name: String,
    pub authority: Pubkey,
    pub enabled: bool,
    pub registered_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct SettlementTypeRecord {
    pub settlement_type_id: u16,
    #[max_len(48)]
    pub name: String,
    pub enabled: bool,
    pub registered_at: i64,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct InitializeRegistry<'info> {
    #[account(mut)]
    pub governance_authority: Signer<'info>,

    #[account(
        init,
        payer = governance_authority,
        space = 8 + RegistryConfig::INIT_SPACE,
        seeds = [b"registry_config"],
        bump
    )]
    pub registry_config: Account<'info, RegistryConfig>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(code: String)]
pub struct RegisterStandard<'info> {
    #[account(mut)]
    pub governance_authority: Signer<'info>,

    #[account(
        mut,
        seeds = [b"registry_config"],
        bump = registry_config.bump,
        has_one = governance_authority @ RegistryError::UnauthorizedGovernance
    )]
    pub registry_config: Account<'info, RegistryConfig>,

    #[account(
        init,
        payer = governance_authority,
        space = 8 + StandardRecord::INIT_SPACE,
        seeds = [b"standard", code.as_bytes()],
        bump
    )]
    pub standard_record: Account<'info, StandardRecord>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(series: Pubkey)]
pub struct RegisterSeriesMetadata<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,

    /// CHECK: Verified in handler to match series pubkey, be owned by future_core,
    /// carry the FutureSeries discriminator, and list issuer as its issuer.
    pub series_account: UncheckedAccount<'info>,

    #[account(
        init,
        payer = issuer,
        space = 8 + SeriesMetadataRecord::INIT_SPACE,
        seeds = [b"series_meta", series.as_ref()],
        bump
    )]
    pub series_metadata: Account<'info, SeriesMetadataRecord>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(adapter_id: u16)]
pub struct RegisterConditionAdapter<'info> {
    #[account(mut)]
    pub governance_authority: Signer<'info>,

    #[account(
        mut,
        seeds = [b"registry_config"],
        bump = registry_config.bump,
        has_one = governance_authority @ RegistryError::UnauthorizedGovernance
    )]
    pub registry_config: Account<'info, RegistryConfig>,

    #[account(
        init,
        payer = governance_authority,
        space = 8 + ConditionAdapterRecord::INIT_SPACE,
        seeds = [b"adapter", adapter_id.to_le_bytes().as_ref()],
        bump
    )]
    pub condition_adapter: Account<'info, ConditionAdapterRecord>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(settlement_type_id: u16)]
pub struct RegisterSettlementType<'info> {
    #[account(mut)]
    pub governance_authority: Signer<'info>,

    #[account(
        mut,
        seeds = [b"registry_config"],
        bump = registry_config.bump,
        has_one = governance_authority @ RegistryError::UnauthorizedGovernance
    )]
    pub registry_config: Account<'info, RegistryConfig>,

    #[account(
        init,
        payer = governance_authority,
        space = 8 + SettlementTypeRecord::INIT_SPACE,
        seeds = [b"settlement_type", settlement_type_id.to_le_bytes().as_ref()],
        bump
    )]
    pub settlement_type: Account<'info, SettlementTypeRecord>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct GovernanceAction<'info> {
    pub governance_authority: Signer<'info>,

    #[account(
        mut,
        seeds = [b"registry_config"],
        bump = registry_config.bump,
        has_one = governance_authority @ RegistryError::UnauthorizedGovernance
    )]
    pub registry_config: Account<'info, RegistryConfig>,
}

#[derive(Accounts)]
pub struct AcceptGovernanceTransfer<'info> {
    pub new_authority: Signer<'info>,

    #[account(
        mut,
        seeds = [b"registry_config"],
        bump = registry_config.bump
    )]
    pub registry_config: Account<'info, RegistryConfig>,
}

#[event]
pub struct RegistryInitialized {
    pub governance_authority: Pubkey,
    pub protocol_version: u16,
}

#[event]
pub struct StandardRegistered {
    pub code: String,
    pub version: u16,
}

#[event]
pub struct SeriesMetadataRegistered {
    pub series: Pubkey,
    pub issuer: Pubkey,
    pub standard_code: String,
    pub metadata_uri: String,
}

#[event]
pub struct ConditionAdapterRegistered {
    pub adapter_id: u16,
    pub name: String,
    pub authority: Pubkey,
}

#[event]
pub struct SettlementTypeRegistered {
    pub settlement_type_id: u16,
    pub name: String,
}

#[event]
pub struct GovernanceTransferProposed {
    pub current: Pubkey,
    pub proposed: Pubkey,
}

#[event]
pub struct GovernanceTransferred {
    pub previous: Pubkey,
    pub current: Pubkey,
}

#[event]
pub struct ProtocolVersionBumped {
    pub old_version: u16,
    pub new_version: u16,
}

#[error_code]
pub enum RegistryError {
    #[msg("Unauthorized governance authority")]
    UnauthorizedGovernance,
    #[msg("Invalid standard code")]
    InvalidCode,
    #[msg("Invalid metadata or schema URI")]
    InvalidUri,
    #[msg("Invalid version")]
    InvalidVersion,
    #[msg("Invalid series address")]
    InvalidSeries,
    #[msg("Invalid name")]
    InvalidName,
    #[msg("Invalid authority")]
    InvalidAuthority,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_verify_series_issuer_bytes_valid_and_adversarial() {
        let issuer = Pubkey::new_unique();
        let attacker = Pubkey::new_unique();

        let mut data = vec![0u8; 64];
        data[0..8].copy_from_slice(&FUTURE_SERIES_DISCRIMINATOR);
        data[8..40].copy_from_slice(issuer.as_ref());

        assert!(verify_series_issuer_bytes(&data, &issuer));
        assert!(!verify_series_issuer_bytes(&data, &attacker));

        // Spoofed discriminator must fail
        let mut bad_disc = data.clone();
        bad_disc[0] ^= 0xff;
        assert!(!verify_series_issuer_bytes(&bad_disc, &issuer));

        // Truncated account data must fail
        assert!(!verify_series_issuer_bytes(&data[..39], &issuer));
    }
}
