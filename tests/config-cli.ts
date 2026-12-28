// Reads, initializes and updates the on-chain GlobalConfig.
// Writes only happen with --execute; otherwise the planned change is printed.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import anchor from "@coral-xyz/anchor";
import type { Idl } from "@coral-xyz/anchor";
import { Connection, PublicKey, SystemProgram } from "@solana/web3.js";
import { DEFAULTS, SEEDS } from "@future/shared";
import { bn, loadKeypair, LOADER, ROOT } from "./client";

const { positionals, values: v } = parseArgs({
  allowPositionals: true,
  options: {
    rpc: { type: "string" }, keypair: { type: "string" }, "fee-recipient": { type: "string" },
    "platform-fee-bps": { type: "string" }, "creator-fee-bps": { type: "string" }, "threshold-sol": { type: "string" },
    paused: { type: "string" }, raydium: { type: "string" }, meteora: { type: "string" }, "new-admin": { type: "string" },
    execute: { type: "boolean", default: false },
  },
});
const cmd = positionals[0];
const usage = "usage: config-cli <show|init|update> --rpc <url> [--keypair <file>] [--fee-recipient <addr>] [--platform-fee-bps n] [--creator-fee-bps n] [--threshold-sol n] [--paused true|false] [--raydium <addr>] [--meteora <addr>] [--new-admin <addr>] [--execute]";
if (!["show", "init", "update"].includes(cmd ?? "") || !v.rpc) { console.error(usage); process.exit(2); }

const idl = JSON.parse(readFileSync(resolve(ROOT, "packages/shared/idl/future_launchpad.json"), "utf8")) as Idl;
const conn = new Connection(v.rpc!, "confirmed");
const signer = v.keypair ? loadKeypair(resolve(process.env.INIT_CWD ?? process.cwd(), v.keypair)) : null;
const provider = signer ? new anchor.AnchorProvider(conn, new anchor.Wallet(signer), { commitment: "confirmed", preflightCommitment: "confirmed" }) : { connection: conn };
const program = new anchor.Program(idl, provider as any) as any;
const id: PublicKey = program.programId;
const pda = (s: string) => PublicKey.findProgramAddressSync([Buffer.from(s)], id)[0];
const config = pda(SEEDS.config);
const show = (c: any) => Object.fromEntries(Object.entries(c).map(([k, x]: [string, any]) => [k, x?.toBase58 ? x.toBase58() : typeof x?.toString === "function" && typeof x === "object" ? x.toString() : x]));
const current = await program.account.globalConfig.fetchNullable(config);
console.log(JSON.stringify({ programId: id.toBase58(), genesis: await conn.getGenesisHash(), config: config.toBase58(), current: current && show(current) }, null, 2));
if (cmd === "show") process.exit(0);
if (!signer) { console.error("--keypair is required"); process.exit(2); }

const key = (s: string | undefined) => (s ? new PublicKey(s) : null);
const int = (s: string | undefined, d: number) => { if (s === undefined) return d; if (!/^\d+$/.test(s)) throw new Error("Invalid integer " + s); return Number(s); };
const sol = (s: string) => {
  const m = /^(\d+)(?:\.(\d{1,9}))?$/.exec(s);
  if (!m) throw new Error("Invalid SOL amount " + s);
  return BigInt(m[1]) * 1_000_000_000n + BigInt((m[2] ?? "").padEnd(9, "0"));
};
if (v.paused !== undefined && v.paused !== "true" && v.paused !== "false") throw new Error("--paused must be true or false");

if (cmd === "init" && current) throw new Error("GlobalConfig already exists");
if (cmd === "update" && !current) throw new Error("GlobalConfig does not exist");
if (cmd === "init" && !v["fee-recipient"]) throw new Error("--fee-recipient is required for init");
if (cmd === "init" && (v.raydium || v.meteora || v["new-admin"])) throw new Error("Set DEX configs and a new admin with update after init");

const next = {
  feeRecipient: key(v["fee-recipient"]) ?? current.feeRecipient,
  platformFeeBps: int(v["platform-fee-bps"], current?.platformFeeBps ?? Number(DEFAULTS.platformFeeBps)),
  creatorFeeBps: int(v["creator-fee-bps"], current?.creatorFeeBps ?? Number(DEFAULTS.creatorFeeBps)),
  graduationThresholdLamports: bn(v["threshold-sol"] ? sol(v["threshold-sol"]) : current ? BigInt(current.graduationThresholdLamports.toString()) : DEFAULTS.graduationThreshold),
  paused: v.paused !== undefined ? v.paused === "true" : current?.paused ?? true,
};
console.log(JSON.stringify({ action: cmd, signer: signer.publicKey.toBase58(), next: show(next), raydium: v.raydium ?? null, meteora: v.meteora ?? null, newAdmin: v["new-admin"] ?? null }, null, 2));
if (!v.execute) { console.log("Dry run. Add --execute to send this transaction."); process.exit(0); }

const sig = cmd === "init"
  ? await program.methods.initializeConfig(next).accountsPartial({
      admin: signer.publicKey, config, feeVault: pda(SEEDS.feeVault), program: id,
      programData: PublicKey.findProgramAddressSync([id.toBuffer()], LOADER)[0], systemProgram: SystemProgram.programId,
    }).rpc()
  : await program.methods.updateConfig(next, key(v["new-admin"])).accountsPartial({
      admin: signer.publicKey, config, raydiumAmmConfig: key(v.raydium), meteoraFallbackConfig: key(v.meteora),
    }).rpc();
console.log(JSON.stringify({ signature: sig, current: show(await program.account.globalConfig.fetch(config)) }, null, 2));
