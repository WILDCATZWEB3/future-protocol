import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { DEFAULTS } from "@future/shared";
import { Client, loadKeypair, ROOT, RAYDIUM_CONFIG, METEORA_CONFIG } from "./client";

const conn = new Connection(process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
const deployer = loadKeypair(resolve(ROOT, ".devnet-keys/deployer.json"));
const c = new Client(conn, deployer);
const out: Record<string, string> = { programId: c.id.toBase58(), deployer: deployer.publicKey.toBase58() };

if (!(await conn.getAccountInfo(c.config))) {
  const cfg = {
    feeRecipient: deployer.publicKey, platformFeeBps: Number(DEFAULTS.platformFeeBps), creatorFeeBps: Number(DEFAULTS.creatorFeeBps),
    graduationThresholdLamports: DEFAULTS.graduationThreshold, paused: false,
  };
  out.initializeConfig = await c.initConfig(deployer, cfg);
  out.updateConfig = await c.updateConfig(deployer, cfg, { raydium: RAYDIUM_CONFIG, meteora: METEORA_CONFIG });
}
const mint = Keypair.generate();
const ticker = "T" + Date.now().toString(36).toUpperCase().slice(-5);
out.mint = mint.publicKey.toBase58();
out.createLaunch = await c.createLaunch(deployer, mint, { name: "FUTURE Devnet Smoke", baseTicker: ticker });
const meta = await c.readMetadata(mint.publicKey);
assert.equal(meta.symbol, ticker + "TURE");
out.symbol = meta.symbol;
out.buy = await c.buy(deployer, mint.publicKey, BigInt(LAMPORTS_PER_SOL / 20));
const held = (await getAccount(conn, getAssociatedTokenAddressSync(mint.publicKey, deployer.publicKey))).amount;
assert.ok(held > 0n);
out.sell = await c.sell(deployer, mint.publicKey, held / 2n);
writeFileSync(resolve(ROOT, "docs/devnet-smoke.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
