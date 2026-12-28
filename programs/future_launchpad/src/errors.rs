use anchor_lang::prelude::*;

#[error_code]
pub enum LaunchpadError {
    #[msg("Unauthorized")]
    Unauthorized,
    #[msg("Launchpad is paused")]
    Paused,
    #[msg("Fee exceeds the allowed maximum")]
    FeeTooHigh,
    #[msg("Graduation threshold is out of range")]
    InvalidGraduationThreshold,
    #[msg("Invalid fee recipient")]
    InvalidFeeRecipient,
    #[msg("Invalid admin authority")]
    InvalidAdmin,
    #[msg("Base ticker cannot be empty")]
    EmptyTicker,
    #[msg("Base ticker is too long; the final ticker must fit in 10 characters")]
    TickerTooLong,
    #[msg("Base ticker must contain only uppercase A-Z and 0-9")]
    InvalidTickerCharacter,
    #[msg("Ticker is already taken")]
    TickerTaken,
    #[msg("Token name must be 1 to 32 bytes")]
    InvalidName,
    #[msg("Metadata URI must be 1 to 200 bytes")]
    InvalidUri,
    #[msg("Decimals must be between 6 and 9")]
    InvalidDecimals,
    #[msg("Total supply is out of range")]
    InvalidSupply,
    #[msg("Curve allocation must be between 70% and 85% of total supply")]
    InvalidCurveAllocation,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Trade output is zero")]
    ZeroOutput,
    #[msg("Slippage limit exceeded")]
    SlippageExceeded,
    #[msg("Curve is not active")]
    CurveNotActive,
    #[msg("Insufficient reserves")]
    InsufficientReserves,
    #[msg("Insufficient token balance")]
    InsufficientTokenBalance,
    #[msg("Invalid curve status for this operation")]
    InvalidStatus,
    #[msg("Graduation threshold has not been reached")]
    NotEligibleForGraduation,
    #[msg("Invalid DEX program for the selected graduation destination")]
    InvalidDexProgram,
    #[msg("Invalid DEX account")]
    InvalidDexAccount,
    #[msg("Invalid DEX configuration")]
    InvalidDexConfig,
    #[msg("Migrated pool failed verification")]
    PoolVerificationFailed,
    #[msg("Migration liquidity is too small")]
    MigrationLiquidityTooSmall,
    #[msg("Nothing to claim")]
    NothingToClaim,
    #[msg("Reserve accounting mismatch")]
    ReserveMismatch,
}
