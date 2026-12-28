use anchor_lang::prelude::*;

pub const CONFIG_SEED: &[u8] = b"config";
pub const TICKER_SEED: &[u8] = b"ticker";
pub const CURVE_SEED: &[u8] = b"curve";
pub const CURVE_VAULT_SEED: &[u8] = b"curve_vault";
pub const SOL_VAULT_SEED: &[u8] = b"sol_vault";
pub const FEE_VAULT_SEED: &[u8] = b"fee_vault";
pub const MIGRATION_SEED: &[u8] = b"migration";
pub const RAYDIUM_POOL_SEED: &[u8] = b"raydium_pool";

pub const TICKER_SUFFIX: &str = "TURE";
pub const MAX_SYMBOL_LEN: usize = 10;
pub const MAX_BASE_TICKER_LEN: usize = MAX_SYMBOL_LEN - TICKER_SUFFIX.len();
pub const MAX_NAME_LEN: usize = 32;
pub const MAX_URI_LEN: usize = 200;

pub const BPS_DENOMINATOR: u64 = 10_000;
pub const MAX_PLATFORM_FEE_BPS: u16 = 200;
pub const MAX_CREATOR_FEE_BPS: u16 = 100;

pub const LAMPORTS_PER_SOL: u64 = 1_000_000_000;
pub const MIN_GRADUATION_THRESHOLD: u64 = LAMPORTS_PER_SOL / 10;
pub const MAX_GRADUATION_THRESHOLD: u64 = 10_000 * LAMPORTS_PER_SOL;

pub const MIN_DECIMALS: u8 = 6;
pub const MAX_DECIMALS: u8 = 9;
/// Bounds on total supply in base units.
pub const MIN_TOTAL_SUPPLY: u64 = 1_000_000_000_000;
pub const MAX_TOTAL_SUPPLY: u64 = 1_000_000_000_000_000_000;

/// Allowed share of supply sold on the curve, in basis points.
pub const MIN_CURVE_ALLOCATION_BPS: u64 = 7_000;
pub const MAX_CURVE_ALLOCATION_BPS: u64 = 8_500;

pub const WSOL_MINT: Pubkey = pubkey!("So11111111111111111111111111111111111111112");
pub const TOKEN_2022_PROGRAM_ID: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

pub const METEORA_DAMM_V2_PROGRAM_ID: Pubkey = pubkey!("cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG");
pub const METEORA_POOL_AUTHORITY: Pubkey = pubkey!("HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC");

#[cfg(not(feature = "mainnet"))]
pub const RAYDIUM_CPMM_PROGRAM_ID: Pubkey = pubkey!("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");
#[cfg(feature = "mainnet")]
pub const RAYDIUM_CPMM_PROGRAM_ID: Pubkey = pubkey!("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C");

#[cfg(not(feature = "mainnet"))]
pub const RAYDIUM_CREATE_POOL_FEE: Pubkey = pubkey!("3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy");
#[cfg(feature = "mainnet")]
pub const RAYDIUM_CREATE_POOL_FEE: Pubkey = pubkey!("DNXgeM9EiiaAbaWvwjHj9fQQLAX5ZsfHyvmYUNRAdNC8");

/// Flat Meteora pool fee for migrated pools: 0.25% (denominator 1e9).
pub const METEORA_POOL_FEE_NUMERATOR: u64 = 2_500_000;
