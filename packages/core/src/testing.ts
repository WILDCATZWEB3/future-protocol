// Test helpers: an in-memory Solana RPC that serves real Anchor-encoded data.
import { createHash, randomBytes } from "node:crypto";
import { Keypair, PublicKey, SystemProgram, TransactionMessage, type TransactionInstruction, type VersionedTransactionResponse } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import bs58 from "bs58";
import { DEFAULTS, initialCurve, quoteBuy, quoteSell, type Reserves, type CurveStatus, type GraduationDestination } from "@future/shared";
import { bn, IDL, LaunchpadClient, type Rpc } from "./chain";
import { createDb, type Db } from "./db";
import { createLogger } from "./log";

export const testLogger = createLogger("test", "silent");
export const testDb = (): Db => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is required; run pnpm test:services");
  return createDb(url);
};
export async function resetDb(db: Db) {
  const tables = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`;
  await db.$transaction(async (t) => {
    await t.$executeRawUnsafe(`ALTER TABLE "AdminLog" DISABLE TRIGGER USER`);
    await t.$executeRawUnsafe(`TRUNCATE ${tables.map((x) => `"${x.tablename}"`).join(",")} CASCADE`);
    await t.$executeRawUnsafe(`ALTER TABLE "AdminLog" ENABLE TRIGGER USER`);
  });
}

const pk = (s: string | PublicKey) => (typeof s === "string" ? new PublicKey(s) : s);
export const randKey = () => Keypair.generate().publicKey.toBase58();
export const randSig = () => bs58.encode(randomBytes(64));

function encodeValue(type: any, v: any): any {
  if (v === undefined) throw new Error("missing field");
  if (type === "pubkey") return pk(v);
  if (type === "u64" || type === "i64" || type === "u128") return bn(BigInt(v));
  if (typeof type === "object" && type.defined) {
    const t: any = IDL.types!.find((x) => x.name === type.defined.name);
    if (t.type.kind === "enum") return typeof v === "string" ? { [v]: {} } : v;
    return Object.fromEntries(t.type.fields.map((f: any) => [f.name, encodeValue(f.type, v[f.name])]));
  }
  return v;
}
function encodeStruct(name: string, data: Record<string, any>) {
  const t: any = IDL.types!.find((x) => x.name === name);
  return Object.fromEntries(t.type.fields.map((f: any) => [f.name, encodeValue(f.type, data[f.name])]));
}

export function tokenAccountData(mint: string, owner: string, amount: bigint) {
  const b = Buffer.alloc(165);
  pk(mint).toBuffer().copy(b, 0); pk(owner).toBuffer().copy(b, 32); b.writeBigUInt64LE(amount, 64); b[108] = 1;
  return b;
}

interface FakeToken { mint: string; creator: string; name: string; ticker: string; uri: string; dest: GraduationDestination; r: Reserves; status: CurveStatus; supply: bigint; alloc: bigint; decimals: number; threshold: bigint; pf: number; cf: number; created: number; pool?: string; attempts: number; operator?: string }

export class FakeChain {
  accounts = new Map<string, { owner: PublicKey; data: Buffer; lamports: number }>();
  txs = new Map<string, VersionedTransactionResponse>();
  order: string[] = [];
  slot = 100;
  now = Math.floor(Date.now() / 1000) - 3600;
  failures = 0;
  tokens = new Map<string, FakeToken>();
  client: LaunchpadClient;
  rpc: Rpc;
  admin = randKey();
  cfg = { platform_fee_bps: 50, creator_fee_bps: 25, threshold: DEFAULTS.graduationThreshold, paused: false, raydium: "5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy" as string | null, meteora: null as string | null };

  constructor() {
    const info = (k: PublicKey) => { const a = this.accounts.get(k.toBase58()); return a ? { ...a, executable: false, rentEpoch: 0 } : null; };
    const flaky = () => { if (this.failures > 0) { this.failures--; throw new Error("rpc unavailable"); } };
    this.rpc = {
      getTransaction: async (s: string) => { flaky(); return this.txs.get(s) ?? null; },
      getSignaturesForAddress: async (_k: PublicKey, o: any = {}) => {
        flaky();
        let list = [...this.order].reverse();
        if (o.before) list = list.slice(list.indexOf(o.before) + 1);
        if (o.until && list.includes(o.until)) list = list.slice(0, list.indexOf(o.until));
        return list.slice(0, o.limit ?? 1000).map((s) => ({ signature: s, slot: this.txs.get(s)!.slot, err: this.txs.get(s)!.meta!.err, memo: null }));
      },
      getAccountInfo: async (k: PublicKey) => { flaky(); return info(k); },
      getMultipleAccountsInfo: async (ks: PublicKey[]) => ks.map(info),
      getBalance: async (k: PublicKey) => this.accounts.get(k.toBase58())?.lamports ?? 0,
      getProgramAccounts: async (prog: PublicKey, o: any) => {
        const out: any[] = [];
        for (const [k, a] of this.accounts) {
          if (!a.owner.equals(prog)) continue;
          const ok = (o.filters ?? []).every((f: any) => f.dataSize !== undefined ? a.data.length === f.dataSize
            : Buffer.from(bs58.decode(f.memcmp.bytes)).equals(a.data.subarray(f.memcmp.offset, f.memcmp.offset + bs58.decode(f.memcmp.bytes).length)));
          if (ok) out.push({ pubkey: pk(k), account: info(pk(k)) });
        }
        return out;
      },
      getTokenAccountsByOwner: async (owner: PublicKey) => ({ context: { slot: this.slot }, value: [...this.accounts].filter(([, a]) => a.owner.equals(TOKEN_PROGRAM_ID) && a.data.subarray(32, 64).equals(owner.toBuffer())).map(([k]) => ({ pubkey: pk(k), account: info(pk(k)) })) }),
      getLatestBlockhash: async () => ({ blockhash: randKey(), lastValidBlockHeight: 1000 }),
      getSlot: async () => this.slot,
      getMinimumBalanceForRentExemption: async (n: number) => 890_880 + n * 6960,
      getSignatureStatuses: async (ss: string[]) => ({ context: { slot: this.slot }, value: ss.map((s) => (this.txs.has(s) ? { slot: this.txs.get(s)!.slot, confirmations: 1, err: this.txs.get(s)!.meta!.err, confirmationStatus: "confirmed" } : null)) }),
      getFeeForMessage: async () => ({ context: { slot: this.slot }, value: 10000 }),
    } as unknown as Rpc;
    this.client = new LaunchpadClient(this.rpc);
    this.setConfig();
  }

  async account(name: string, data: Record<string, any>) { return this.client.coder.accounts.encode(name, encodeStruct(name, data)); }
  setConfig(o: Partial<FakeChain["cfg"]> = {}) {
    Object.assign(this.cfg, o);
    const c = this.cfg;
    const data = this.client.coder.accounts.encode("GlobalConfig", encodeStruct("GlobalConfig", {
      admin: this.admin, fee_recipient: this.admin, platform_fee_bps: c.platform_fee_bps, creator_fee_bps: c.creator_fee_bps,
      graduation_threshold_lamports: c.threshold, paused: c.paused, raydium_amm_config: c.raydium ?? PublicKey.default,
      meteora_fallback_config: c.meteora ?? PublicKey.default, total_launches: this.tokens.size, bump: 255, fee_vault_bump: 255,
    }));
    this.pending.push(data.then((d) => { this.accounts.set(this.client.config.toBase58(), { owner: this.client.id, data: d, lamports: 1 }); }));
  }
  pending: Promise<unknown>[] = [];
  async ready() { await Promise.all(this.pending); this.pending = []; return this; }

  eventLog(name: string, data: Record<string, any>) {
    const disc = Buffer.from(IDL.events!.find((e) => e.name === name)!.discriminator);
    const body = this.client.coder.types.encode(name, encodeStruct(name, data));
    return "Program data: " + Buffer.concat([disc, body]).toString("base64");
  }

  record(payer: string, ixs: TransactionInstruction[], logs: string[], err: unknown = null) {
    const sig = randSig();
    const message = new TransactionMessage({ payerKey: pk(payer), recentBlockhash: randKey(), instructions: ixs }).compileToV0Message();
    const id = this.client.id.toBase58();
    this.slot++;
    this.txs.set(sig, {
      slot: this.slot, blockTime: this.now, version: 0,
      transaction: { message, signatures: [sig] },
      meta: { err, fee: 5000, preBalances: [], postBalances: [], innerInstructions: [], logMessages: [`Program ${id} invoke [1]`, ...logs, `Program ${id} success`], preTokenBalances: [], postTokenBalances: [] },
    } as unknown as VersionedTransactionResponse);
    this.order.push(sig);
    return sig;
  }

  async writeCurve(t: FakeToken) {
    const key = this.client.curve(t.mint);
    const data = await this.account("LaunchCurve", {
      creator: t.creator, mint: t.mint, name: t.name, final_ticker: t.ticker, uri: t.uri, graduation_destination: t.dest,
      total_supply: t.supply, decimals: t.decimals, curve_token_allocation: t.alloc, virtual_sol_reserves: t.r.virtualSol,
      virtual_token_reserves: t.r.virtualToken, real_sol_reserves: t.r.realSol, real_token_reserves: t.r.realToken,
      graduation_threshold_lamports: t.threshold, status: t.status, migrated_pool_address: t.pool ?? PublicKey.default,
      fees_collected: 0, created_at: t.created, platform_fee_bps: t.pf, creator_fee_bps: t.cf, creator_fees_accrued: 0,
      migration_operator: t.operator ?? PublicKey.default, migration_attempts: t.attempts, bump: 1, sol_vault_bump: 1, curve_vault_bump: 1,
    });
    this.accounts.set(key.toBase58(), { owner: this.client.id, data, lamports: 1 });
  }

  hold(mint: string, owner: string, amount: bigint, address = randKey()) {
    this.accounts.set(address, { owner: TOKEN_PROGRAM_ID, data: tokenAccountData(mint, owner, amount), lamports: 1 });
    return address;
  }
  private balanceOf(mint: string, owner: string) {
    for (const [k, a] of this.accounts) if (a.owner.equals(TOKEN_PROGRAM_ID) && a.data.subarray(0, 32).equals(pk(mint).toBuffer()) && a.data.subarray(32, 64).equals(pk(owner).toBuffer())) return { k, v: a.data.readBigUInt64LE(64) };
    return null;
  }
  private adjust(mint: string, owner: string, delta: bigint) {
    const b = this.balanceOf(mint, owner);
    if (b) this.hold(mint, owner, b.v + delta, b.k); else this.hold(mint, owner, delta);
  }

  async launch(o: { base?: string; name?: string; creator?: string; dest?: GraduationDestination; uri?: string; mint?: string } = {}) {
    const base = o.base ?? createHash("sha256").update(randomBytes(8)).digest("hex").slice(0, 5).toUpperCase();
    const t: FakeToken = {
      mint: o.mint ?? randKey(), creator: o.creator ?? randKey(), name: o.name ?? "Token " + base, ticker: base + "TURE", uri: o.uri ?? "https://example.com/m.json",
      dest: o.dest ?? "Raydium", supply: DEFAULTS.totalSupply, alloc: DEFAULTS.curveAllocation, decimals: 6, threshold: this.cfg.threshold,
      r: initialCurve(DEFAULTS.totalSupply, DEFAULTS.curveAllocation, this.cfg.threshold), status: "Active", pf: this.cfg.platform_fee_bps, cf: this.cfg.creator_fee_bps, created: this.now, attempts: 0,
    };
    this.tokens.set(t.mint, t);
    await this.writeCurve(t);
    this.accounts.set(this.client.registry(t.ticker).toBase58(), { owner: this.client.id, data: await this.account("TickerRegistry", { final_ticker: t.ticker, mint: t.mint, creator: t.creator, created_at: this.now, bump: 1 }), lamports: 1 });
    this.hold(t.mint, this.client.curve(t.mint).toBase58(), t.supply, this.client.curveVault(t.mint).toBase58());
    const ix = await this.client.createLaunchIx(t.creator, t.mint, { name: t.name, baseTicker: base, uri: t.uri, destination: t.dest, totalSupply: t.supply, decimals: 6, curveAllocation: t.alloc, creatorFeeEnabled: true });
    const sig = this.record(t.creator, [ix], [this.eventLog("LaunchCreatedEvent", {
      mint: t.mint, curve: this.client.curve(t.mint), creator: t.creator, name: t.name, final_ticker: t.ticker, uri: t.uri, graduation_destination: t.dest,
      total_supply: t.supply, decimals: 6, curve_token_allocation: t.alloc, virtual_sol_reserves: t.r.virtualSol, virtual_token_reserves: t.r.virtualToken,
      graduation_threshold_lamports: t.threshold, platform_fee_bps: t.pf, creator_fee_bps: t.cf, timestamp: this.now,
    })]);
    return { mint: t.mint, sig, creator: t.creator, ticker: t.ticker };
  }

  private async tradeIx(kind: "buy" | "sell", trader: string, mint: string, amt: bigint): Promise<TransactionInstruction> {
    const c = this.client;
    return (c.program.methods as any)[kind](bn(amt), bn(0)).accountsPartial({
      trader: pk(trader), config: c.config, curve: c.curve(mint), mint: pk(mint), curveVault: c.curveVault(mint), solVault: c.solVault(mint),
      feeVault: c.feeVault, traderTokenAccount: pk(randKey()), tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    }).instruction();
  }

  async trade(mint: string, trader: string, side: "buy" | "sell", amount: bigint) {
    const t = this.tokens.get(mint)!;
    const f = { platformBps: BigInt(t.pf), creatorBps: BigInt(t.cf) };
    const q = side === "buy" ? quoteBuy(t.r, f, t.threshold, amount) : quoteSell(t.r, f, amount);
    t.r = q.after;
    const curve = this.client.curve(mint).toBase58();
    const d = side === "buy" ? q.tokenAmount : -q.tokenAmount;
    this.adjust(mint, trader, d); this.adjust(mint, curve, -d);
    const logs = [this.eventLog("TradeEvent", {
      mint, trader, is_buy: side === "buy", gross_sol: q.grossSol, net_sol: q.netSol, token_amount: q.tokenAmount, platform_fee: q.platformFee, creator_fee: q.creatorFee,
      virtual_sol_reserves: q.after.virtualSol, virtual_token_reserves: q.after.virtualToken, real_sol_reserves: q.after.realSol, real_token_reserves: q.after.realToken, timestamp: this.now,
    })];
    if (q.graduated) {
      t.status = "MigrationPending";
      logs.push(this.eventLog("GraduationReadyEvent", { mint, curve, graduation_destination: t.dest, real_sol_reserves: q.after.realSol, migration_token_amount: t.supply - t.alloc, timestamp: this.now }));
    }
    await this.writeCurve(t);
    return { sig: this.record(trader, [await this.tradeIx(side, trader, mint, amount)], logs), quote: q };
  }

  async failedTrade(mint: string, trader: string) {
    return this.record(trader, [await this.tradeIx("buy", trader, mint, 1n)], [], { InstructionError: [0, { Custom: 6000 }] });
  }

  async step(mint: string, kind: "beginGraduation" | "markMigrationFailed" | "retryGraduation", operator = randKey()) {
    const t = this.tokens.get(mint)!;
    const prev = t.status;
    t.status = kind === "markMigrationFailed" ? "MigrationFailed" : "Graduating";
    if (t.status === "Graduating") { t.attempts++; t.operator = operator; }
    await this.writeCurve(t);
    const ix = await this.client.graduationStepIx(kind, pk(operator), mint);
    return this.record(operator, [ix], [this.eventLog("GraduationStatusEvent", { mint, curve: this.client.curve(mint), previous: prev, status: t.status, actor: operator, attempts: t.attempts, timestamp: this.now })]);
  }

  async complete(mint: string, operator = randKey()) {
    const t = this.tokens.get(mint)!;
    const { ix, pool } = await this.client.completeGraduationIx({ operator: pk(operator), mint, dest: t.dest, rentBudget: 1n, raydiumConfig: this.cfg.raydium, nftMint: pk(randKey()) });
    const p = pool.toBase58();
    const v = this.client.poolVaults(t.dest, mint, p);
    const sol = t.r.realSol, toks = t.supply - t.alloc;
    const vault = this.balanceOf(mint, this.client.curve(mint).toBase58())!;
    const burned = vault.v - toks;
    this.hold(mint, this.client.curve(mint).toBase58(), 0n, vault.k);
    this.accounts.set(p, { owner: pk(v.programId), data: Buffer.alloc(8), lamports: 1 });
    this.hold(mint, v.authority, toks, v.tokenVault);
    this.hold("So11111111111111111111111111111111111111112", v.authority, sol, v.solVault);
    t.status = "Graduated"; t.pool = p; t.r = { ...t.r, realSol: 0n, realToken: 0n };
    await this.writeCurve(t);
    const curve = this.client.curve(mint);
    return { pool: p, sig: this.record(operator, [ix], [
      this.eventLog("GraduationStatusEvent", { mint, curve, previous: "Graduating", status: "Graduated", actor: operator, attempts: t.attempts, timestamp: this.now }),
      this.eventLog("GraduationCompletedEvent", { mint, curve, graduation_destination: t.dest, pool: p, sol_migrated: sol, tokens_migrated: toks, tokens_burned: burned, timestamp: this.now }),
    ]) };
  }
}
