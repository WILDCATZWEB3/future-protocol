export const env = {
  host: process.env.BACKEND_HOST ?? "0.0.0.0",
  port: Number(process.env.PORT ?? process.env.BACKEND_PORT ?? 4000),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:3000",
  solanaRpcUrl: process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899",
  coreProgramId: process.env.FUTURE_CORE_PROGRAM_ID ?? "3r5AajVLvu82sjEMCbqa96ZFZS2p7EZPuk33PrTTMFgR",
  vaultProgramId: process.env.FUTURE_VAULT_PROGRAM_ID ?? "Efg3mSuzrYvzNwVtFK82pNi4K69XuHSVMERT2T1EYVrb",
  registryProgramId: process.env.FUTURE_REGISTRY_PROGRAM_ID ?? "82hGPm8XhBur7nYKAGkw4aNeUayKsutAKLGEz4k3xoC9",
  sessionSecret: process.env.SESSION_SECRET ?? "future-local-dev-session-secret-change-in-prod",
  nonceTtlSeconds: Number(process.env.AUTH_NONCE_TTL_SECONDS ?? 300),
  sessionTtlSeconds: Number(process.env.AUTH_SESSION_TTL_SECONDS ?? 86400),
  logLevel: process.env.LOG_LEVEL ?? "info",
};
