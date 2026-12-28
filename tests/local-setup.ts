// Initializes the launchpad config on a local validator for the browser flow test.
import { Connection, Keypair } from "@solana/web3.js";
import { writeFileSync } from "node:fs";
import { Client, loadKeypair, METEORA_CONFIG, RAYDIUM_CONFIG } from "./client";

const conn = new Connection(process.env.TEST_RPC!, "confirmed");
const admin = loadKeypair(process.env.TEST_ADMIN!);
const c = new Client(conn, admin);
const cfg = { feeRecipient: admin.publicKey, platformFeeBps: 50, creatorFeeBps: 25, graduationThresholdLamports: 2_000_000_000n, paused: false };
await c.initConfig(admin, cfg);
await c.updateConfig(admin, cfg, { raydium: RAYDIUM_CONFIG, meteora: METEORA_CONFIG });
const user = Keypair.generate();
const sig = await conn.requestAirdrop(user.publicKey, 20_000_000_000);
await conn.confirmTransaction(sig, "confirmed");
writeFileSync(process.env.TEST_USER!, JSON.stringify(Array.from(user.secretKey)));
console.log("local config ready");
