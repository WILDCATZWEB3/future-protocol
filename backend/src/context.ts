import type { Db, Env, Indexer, LaunchpadClient } from "@future/core";
import type { Auth } from "./auth";
import type { Storage } from "./storage";

export interface Ctx { db: Db; env: Env; client: LaunchpadClient; indexer: Indexer; auth: Auth; storage: Storage }

export function explorer(env: Env, kind: "tx" | "address", v: string) {
  const q = env.SOLANA_NETWORK === "mainnet-beta" ? "" : env.SOLANA_NETWORK === "localnet" ? `?cluster=custom&customUrl=${encodeURIComponent(env.SOLANA_RPC_URL)}` : `?cluster=${env.SOLANA_NETWORK}`;
  return `https://explorer.solana.com/${kind}/${v}${q}`;
}
