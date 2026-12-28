export * from "./ticker";
export * from "./curve";

export const FUTURE_LAUNCHPAD_PROGRAM_ID = "7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC";
export const SEEDS = {
  config: "config", ticker: "ticker", curve: "curve", curveVault: "curve_vault",
  solVault: "sol_vault", feeVault: "fee_vault", migration: "migration", raydiumPool: "raydium_pool",
} as const;
export const DEX_PROGRAMS = {
  meteoraDammV2: "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
  meteoraPoolAuthority: "HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC",
  raydiumCpmmDevnet: "DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb",
  raydiumCreatePoolFeeDevnet: "3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy",
  raydiumCpmmMainnet: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
  raydiumCreatePoolFeeMainnet: "DNXgeM9EiiaAbaWvwjHj9fQQLAX5ZsfHyvmYUNRAdNC8",
} as const;
/** Size of the Metaplex metadata account created for each launch. */
export const METADATA_ACCOUNT_SIZE = 607;
/** Protocol fee Metaplex charges when it creates a metadata account. */
export const METADATA_CREATE_FEE_LAMPORTS = 10_000_000n;

export type GraduationDestination = "Meteora" | "Raydium";
export type CurveStatus = "Active" | "Graduating" | "Graduated" | "MigrationPending" | "MigrationFailed";
