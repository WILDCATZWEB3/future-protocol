import { config as loadDotenv } from "dotenv";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { FUTURE_LAUNCHPAD_PROGRAM_ID, DEX_PROGRAMS } from "@future/shared";

for (const p of [".env", "../.env"]) {
  const full = resolve(process.cwd(), p);
  if (existsSync(full)) { loadDotenv({ path: full }); break; }
}

const list = z.string().default("").transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean));
const bool = (d: boolean) => z.string().optional().transform((v) => (v === undefined || v === "" ? d : ["1", "true", "yes"].includes(v.toLowerCase())));
const int = (d: number) => z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().nonnegative().default(d));

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SOLANA_NETWORK: z.enum(["devnet", "mainnet-beta", "localnet"]).default("devnet"),
  SOLANA_RPC_URL: z.string().url().default("https://api.devnet.solana.com"),
  SOLANA_WS_URL: z.string().optional(),
  SOLANA_COMMITMENT: z.enum(["confirmed", "finalized"]).default("confirmed"),
  FUTURE_LAUNCHPAD_PROGRAM_ID: z.string().default(FUTURE_LAUNCHPAD_PROGRAM_ID),
  DATABASE_URL: z.string().min(1),
  DATABASE_SCHEMA: z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/).optional(),
  BACKEND_URL: z.string().url().default("http://localhost:4000"),
  FRONTEND_URL: z.string().url().default("http://localhost:3000"),
  BACKEND_HOST: z.string().default("0.0.0.0"),
  BACKEND_PORT: int(4000),
  PORT: z.string().optional(),
  CORS_ORIGINS: list,
  TRUST_PROXY: bool(false),
  RATE_LIMIT_MAX: int(120),
  RATE_LIMIT_WINDOW: z.string().default("1 minute"),
  AUTH_RATE_LIMIT_MAX: int(20),
  LAUNCH_RATE_LIMIT_MAX: int(10),

  STORAGE_PROVIDER: z.enum(["database", "pinata", "s3"]).default("database"),
  PUBLIC_ASSET_URL: z.string().optional(),
  PINATA_JWT: z.string().optional(),
  IPFS_GATEWAY_URL: z.string().default("https://gateway.pinata.cloud/ipfs"),
  S3_ENDPOINT: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_PUBLIC_URL: z.string().optional(),
  MAX_LOGO_BYTES: int(2 * 1024 * 1024),

  SESSION_SECRET: z.string().optional(),
  SESSION_TTL_SECONDS: int(86400),
  AUTH_NONCE_TTL_SECONDS: int(300),
  ADMIN_WALLETS: list,
  MODERATOR_WALLETS: list,

  LOG_LEVEL: z.string().default("info"),

  RAYDIUM_CPMM_PROGRAM_ID: z.string().optional(),
  RAYDIUM_CREATE_POOL_FEE: z.string().optional(),
  METEORA_DAMM_V2_PROGRAM_ID: z.string().default(DEX_PROGRAMS.meteoraDammV2),

  INDEXER_RECONCILE_INTERVAL_MS: int(30_000),
  INDEXER_HOLDER_REFRESH_MS: int(120_000),
  INDEXER_STATS_INTERVAL_MS: int(30_000),
  INDEXER_MAX_RETRIES: int(5),
  INDEXER_RETRY_BASE_MS: int(500),
  INDEXER_HEALTH_PORT: int(4100),
  INDEXER_HEALTH_HOST: z.string().optional(),
  INDEXER_FETCH_METADATA: bool(true),

  GRADUATION_WORKER_ENABLED: bool(true),
  GRADUATION_CRANK_KEYPAIR_PATH: z.string().optional(),
  GRADUATION_CRANK_SECRET: z.string().optional(),
  GRADUATION_INTERVAL_MS: int(10_000),
  GRADUATION_MAX_ATTEMPTS: int(5),
  GRADUATION_RETRY_BASE_MS: int(30_000),
  GRADUATION_RENT_BUDGET_LAMPORTS: int(500_000_000),
  GRADUATION_PRIORITY_FEE_MICROLAMPORTS: int(0),
  GRADUATION_TAKEOVER_MS: int(120_000),
});

export type Env = z.infer<typeof envSchema>;

/** Points a PostgreSQL URL at one schema, leaving the credentials untouched. */
export function withSchema(url: string, schema: string): string {
  const i = url.indexOf("?");
  const base = i < 0 ? url : url.slice(0, i);
  const params = new URLSearchParams(i < 0 ? "" : url.slice(i + 1));
  params.set("schema", schema);
  return base + "?" + params.toString();
}

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const cleaned: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(source)) cleaned[k] = v === "" ? undefined : v;
  if (cleaned.FUTURE_LAUNCHPAD_PROGRAM_ID && cleaned.FUTURE_PROGRAM_ID && cleaned.FUTURE_LAUNCHPAD_PROGRAM_ID !== cleaned.FUTURE_PROGRAM_ID) {
    throw new Error("FUTURE_LAUNCHPAD_PROGRAM_ID and FUTURE_PROGRAM_ID are both set to different values");
  }
  cleaned.FUTURE_LAUNCHPAD_PROGRAM_ID ??= cleaned.FUTURE_PROGRAM_ID;
  if (cleaned.SOLANA_NETWORK === "mainnet") cleaned.SOLANA_NETWORK = "mainnet-beta";
  if (cleaned.SOLANA_NETWORK === "mainnet-beta" && !cleaned.SOLANA_RPC_URL) {
    throw new Error("SOLANA_RPC_URL must be set explicitly when SOLANA_NETWORK is mainnet-beta");
  }
  const env = envSchema.parse(cleaned);
  if (env.SOLANA_NETWORK === "mainnet-beta") {
    for (const k of ["SOLANA_RPC_URL", "SOLANA_WS_URL"] as const) {
      const v = env[k];
      if (v && /\b(devnet|testnet)\b/i.test(v)) throw new Error(`${k} points at a test cluster while SOLANA_NETWORK is mainnet-beta`);
    }
    if (env.RAYDIUM_CPMM_PROGRAM_ID && env.RAYDIUM_CPMM_PROGRAM_ID !== DEX_PROGRAMS.raydiumCpmmMainnet) throw new Error("RAYDIUM_CPMM_PROGRAM_ID is not the mainnet Raydium CPMM program");
    if (env.RAYDIUM_CREATE_POOL_FEE && env.RAYDIUM_CREATE_POOL_FEE !== DEX_PROGRAMS.raydiumCreatePoolFeeMainnet) throw new Error("RAYDIUM_CREATE_POOL_FEE is not the mainnet Raydium fee account");
    if (env.METEORA_DAMM_V2_PROGRAM_ID !== DEX_PROGRAMS.meteoraDammV2) throw new Error("METEORA_DAMM_V2_PROGRAM_ID is not the Meteora DAMM v2 program");
  }
  if (env.DATABASE_SCHEMA) env.DATABASE_URL = withSchema(env.DATABASE_URL, env.DATABASE_SCHEMA);
  if (env.FUTURE_LAUNCHPAD_PROGRAM_ID !== FUTURE_LAUNCHPAD_PROGRAM_ID) {
    throw new Error("FUTURE_LAUNCHPAD_PROGRAM_ID does not match the bundled IDL");
  }
  return env;
}

export function dexAddresses(env: Pick<Env, "SOLANA_NETWORK" | "RAYDIUM_CPMM_PROGRAM_ID" | "RAYDIUM_CREATE_POOL_FEE" | "METEORA_DAMM_V2_PROGRAM_ID">) {
  const mainnet = env.SOLANA_NETWORK === "mainnet-beta";
  return {
    raydium: env.RAYDIUM_CPMM_PROGRAM_ID ?? (mainnet ? DEX_PROGRAMS.raydiumCpmmMainnet : DEX_PROGRAMS.raydiumCpmmDevnet),
    raydiumFee: env.RAYDIUM_CREATE_POOL_FEE ?? (mainnet ? DEX_PROGRAMS.raydiumCreatePoolFeeMainnet : DEX_PROGRAMS.raydiumCreatePoolFeeDevnet),
    meteora: env.METEORA_DAMM_V2_PROGRAM_ID,
    meteoraAuthority: DEX_PROGRAMS.meteoraPoolAuthority,
  };
}
export type DexAddresses = ReturnType<typeof dexAddresses>;
