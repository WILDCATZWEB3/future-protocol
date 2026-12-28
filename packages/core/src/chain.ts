import anchor from "@coral-xyz/anchor";
import type { Idl, Program } from "@coral-xyz/anchor";
import {
  Connection, PublicKey, SystemProgram, ComputeBudgetProgram, SYSVAR_RENT_PUBKEY, TransactionMessage,
  VersionedTransaction, type AccountMeta, type TransactionInstruction, type VersionedTransactionResponse,
} from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import BN from "bn.js";
import bs58 from "bs58";
import idlJson from "@future/shared/idl";
import type { FutureLaunchpad } from "@future/shared/idl-types";
import { SEEDS, DEX_PROGRAMS, type CurveStatus, type GraduationDestination } from "@future/shared";
import type { DexAddresses } from "./env";

export type { FutureLaunchpad };
export const IDL = idlJson as unknown as Idl;
export const MPL_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const bn = (v: bigint | number) => new BN(v.toString());
export const big = (v: BN | bigint | number) => BigInt(v.toString());
export const pda = (seeds: (Buffer | Uint8Array | string)[], prog: PublicKey) =>
  PublicKey.findProgramAddressSync(seeds.map((s) => (typeof s === "string" ? Buffer.from(s) : s)), prog)[0];

export function isPubkey(v: string): boolean {
  if (typeof v !== "string" || v.length < 32 || v.length > 44) return false;
  try { return new PublicKey(v).toBase58() === v; } catch { return false; }
}
export function isSignature(v: string): boolean {
  if (typeof v !== "string" || v.length < 64 || v.length > 90) return false;
  try { return bs58.decode(v).length === 64; } catch { return false; }
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const enumOf = <T extends string>(v: object): T => cap(Object.keys(v)[0]) as T;
export const enumArg = (v: string) => ({ [v[0].toLowerCase() + v.slice(1)]: {} });
const optKey = (k: PublicKey) => (k.equals(PublicKey.default) ? null : k.toBase58());

export interface CurveAccount {
  address: string; creator: string; mint: string; name: string; finalTicker: string; uri: string;
  destination: GraduationDestination; totalSupply: bigint; decimals: number; curveAllocation: bigint;
  virtualSol: bigint; virtualToken: bigint; realSol: bigint; realToken: bigint; graduationThreshold: bigint;
  status: CurveStatus; migratedPool: string | null; feesCollected: bigint; createdAt: Date;
  platformFeeBps: number; creatorFeeBps: number; creatorFeesAccrued: bigint; migrationOperator: string | null; migrationAttempts: number;
}
export interface ConfigAccount {
  admin: string; feeRecipient: string; platformFeeBps: number; creatorFeeBps: number; graduationThreshold: bigint;
  paused: boolean; raydiumAmmConfig: string | null; meteoraFallbackConfig: string | null; totalLaunches: bigint;
}
export interface TokenAccountBalance { address: string; owner: string; amount: bigint }
export interface SignatureInfo { signature: string; slot: number; err: unknown; blockTime?: number | null }

export interface DecodedEvent { name: string; index: number; data: Record<string, any> }
export interface DecodedInstruction { name: string; accounts: string[]; args: Record<string, any> }
export interface DecodedTx {
  signature: string; slot: number; blockTime: Date; failed: boolean; error: string | null;
  feePayer: string; networkFee: bigint; instructions: DecodedInstruction[]; events: DecodedEvent[];
  logsTruncated: boolean;
  tokenBalances: { mint: string; address: string; owner: string; amount: bigint }[];
}

export class TxVerificationError extends Error {}

/** Subset of Connection the services use, so tests can supply a fake. */
export type Rpc = Pick<Connection,
  "getTransaction" | "getSignaturesForAddress" | "getAccountInfo" | "getMultipleAccountsInfo" | "getBalance" |
  "getProgramAccounts" | "getTokenAccountsByOwner" | "getLatestBlockhash" | "getSlot" | "getMinimumBalanceForRentExemption" |
  "getSignatureStatuses" | "getFeeForMessage">;

export const DEFAULT_DEX: DexAddresses = {
  raydium: DEX_PROGRAMS.raydiumCpmmDevnet, raydiumFee: DEX_PROGRAMS.raydiumCreatePoolFeeDevnet,
  meteora: DEX_PROGRAMS.meteoraDammV2, meteoraAuthority: DEX_PROGRAMS.meteoraPoolAuthority,
};

export function parseTokenAccount(address: PublicKey, data: Buffer): TokenAccountBalance & { mint: string } {
  return {
    address: address.toBase58(), mint: new PublicKey(data.subarray(0, 32)).toBase58(),
    owner: new PublicKey(data.subarray(32, 64)).toBase58(), amount: data.readBigUInt64LE(64),
  };
}

const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const snake = (s: string) => s.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());

function normalize(v: any): any {
  if (v instanceof PublicKey || (v && typeof v.toBase58 === "function")) return v.toBase58();
  if (BN.isBN(v)) return BigInt(v.toString());
  if (Array.isArray(v)) return v.map(normalize);
  if (v && typeof v === "object" && !(v instanceof Uint8Array)) {
    const out: Record<string, any> = {};
    for (const [k, x] of Object.entries(v)) out[camel(k)] = normalize(x);
    return out;
  }
  return v;
}

export interface LaunchParams {
  name: string; baseTicker: string; uri: string; destination: GraduationDestination;
  totalSupply: bigint; decimals: number; curveAllocation: bigint; creatorFeeEnabled: boolean;
}
export interface FeeConfigParams { feeRecipient: string; platformFeeBps: number; creatorFeeBps: number; graduationThreshold: bigint; paused: boolean }

export class LaunchpadClient {
  readonly id: PublicKey;
  readonly program: Program<FutureLaunchpad>;
  readonly coder: anchor.BorshCoder;
  readonly config: PublicKey;
  readonly feeVault: PublicKey;
  readonly raydium: PublicKey;
  readonly meteora: PublicKey;
  readonly raydiumAuthority: PublicKey;
  private readonly ixByName = new Map(IDL.instructions.map((i) => [i.name, i]));

  constructor(readonly rpc: Rpc, readonly dex: DexAddresses = DEFAULT_DEX, readonly commitment: "confirmed" | "finalized" = "confirmed") {
    this.program = new anchor.Program<FutureLaunchpad>(IDL as unknown as FutureLaunchpad, { connection: rpc as Connection });
    this.id = this.program.programId;
    this.coder = new anchor.BorshCoder(IDL);
    this.config = pda([SEEDS.config], this.id);
    this.feeVault = pda([SEEDS.feeVault], this.id);
    this.raydium = new PublicKey(dex.raydium);
    this.meteora = new PublicKey(dex.meteora);
    this.raydiumAuthority = pda(["vault_and_lp_mint_auth_seed"], this.raydium);
  }

  private get methods(): any { return this.program.methods; }
  private k(v: string | PublicKey) { return typeof v === "string" ? new PublicKey(v) : v; }
  curve(mint: string | PublicKey) { return pda([SEEDS.curve, this.k(mint).toBuffer()], this.id); }
  curveVault(mint: string | PublicKey) { return pda([SEEDS.curveVault, this.k(mint).toBuffer()], this.id); }
  solVault(mint: string | PublicKey) { return pda([SEEDS.solVault, this.k(mint).toBuffer()], this.id); }
  registry(finalTicker: string) { return pda([SEEDS.ticker, finalTicker], this.id); }
  metadata(mint: string | PublicKey) { return pda(["metadata", MPL_PROGRAM_ID.toBuffer(), this.k(mint).toBuffer()], MPL_PROGRAM_ID); }
  migrationAuthority(mint: string | PublicKey) { return pda([SEEDS.migration, this.k(mint).toBuffer()], this.id); }
  raydiumPool(mint: string | PublicKey) { return pda([SEEDS.raydiumPool, this.k(mint).toBuffer()], this.id); }
  meteoraPool(mint: string | PublicKey, fallback?: string | PublicKey) {
    const m = this.k(mint);
    const [hi, lo] = Buffer.compare(m.toBuffer(), NATIVE_MINT.toBuffer()) > 0 ? [m, NATIVE_MINT] : [NATIVE_MINT, m];
    return fallback ? pda(["pool", this.k(fallback).toBuffer(), hi.toBuffer(), lo.toBuffer()], this.meteora) : pda(["cpool", hi.toBuffer(), lo.toBuffer()], this.meteora);
  }

  poolVaults(dest: GraduationDestination, mint: string | PublicKey, pool: string | PublicKey) {
    const m = this.k(mint), p = this.k(pool);
    if (dest === "Raydium") return {
      programId: this.raydium.toBase58(), authority: this.raydiumAuthority.toBase58(),
      tokenVault: pda(["pool_vault", p.toBuffer(), m.toBuffer()], this.raydium).toBase58(),
      solVault: pda(["pool_vault", p.toBuffer(), NATIVE_MINT.toBuffer()], this.raydium).toBase58(),
    };
    return {
      programId: this.meteora.toBase58(), authority: this.dex.meteoraAuthority,
      tokenVault: pda(["token_vault", m.toBuffer(), p.toBuffer()], this.meteora).toBase58(),
      solVault: pda(["token_vault", NATIVE_MINT.toBuffer(), p.toBuffer()], this.meteora).toBase58(),
    };
  }

  /** Program-controlled holders that are excluded from holder statistics. */
  excludedOwners(mint: string | PublicKey): Map<string, string> {
    return new Map([
      [this.curve(mint).toBase58(), "bonding_curve_vault"],
      [this.migrationAuthority(mint).toBase58(), "migration_authority"],
      [this.raydiumAuthority.toBase58(), "raydium_pool_vault"],
      [this.dex.meteoraAuthority, "meteora_pool_vault"],
    ]);
  }

  decodeCurve(address: PublicKey, data: Buffer): CurveAccount {
    const c: any = this.coder.accounts.decode("LaunchCurve", data);
    return {
      address: address.toBase58(), creator: c.creator.toBase58(), mint: c.mint.toBase58(), name: c.name, finalTicker: c.final_ticker, uri: c.uri,
      destination: enumOf(c.graduation_destination), totalSupply: big(c.total_supply), decimals: c.decimals, curveAllocation: big(c.curve_token_allocation),
      virtualSol: big(c.virtual_sol_reserves), virtualToken: big(c.virtual_token_reserves), realSol: big(c.real_sol_reserves), realToken: big(c.real_token_reserves),
      graduationThreshold: big(c.graduation_threshold_lamports), status: enumOf(c.status), migratedPool: optKey(c.migrated_pool_address),
      feesCollected: big(c.fees_collected), createdAt: new Date(Number(c.created_at) * 1000), platformFeeBps: c.platform_fee_bps, creatorFeeBps: c.creator_fee_bps,
      creatorFeesAccrued: big(c.creator_fees_accrued), migrationOperator: optKey(c.migration_operator), migrationAttempts: c.migration_attempts,
    };
  }
  decodeConfig(data: Buffer): ConfigAccount {
    const c: any = this.coder.accounts.decode("GlobalConfig", data);
    return {
      admin: c.admin.toBase58(), feeRecipient: c.fee_recipient.toBase58(), platformFeeBps: c.platform_fee_bps, creatorFeeBps: c.creator_fee_bps,
      graduationThreshold: big(c.graduation_threshold_lamports), paused: c.paused, raydiumAmmConfig: optKey(c.raydium_amm_config),
      meteoraFallbackConfig: optKey(c.meteora_fallback_config), totalLaunches: big(c.total_launches),
    };
  }
  discriminator(account: string) { return Buffer.from(IDL.accounts!.find((a) => a.name === account)!.discriminator); }

  async fetchConfig(): Promise<ConfigAccount | null> {
    const info = await this.rpc.getAccountInfo(this.config, this.commitment);
    if (!info || !info.owner.equals(this.id)) return null;
    return this.decodeConfig(info.data);
  }
  async fetchCurve(mint: string | PublicKey): Promise<CurveAccount | null> {
    const key = this.curve(mint);
    const info = await this.rpc.getAccountInfo(key, this.commitment);
    if (!info || !info.owner.equals(this.id)) return null;
    return this.decodeCurve(key, info.data);
  }
  async fetchAllCurves(): Promise<CurveAccount[]> {
    const res = await this.rpc.getProgramAccounts(this.id, {
      commitment: this.commitment, filters: [{ memcmp: { offset: 0, bytes: bs58.encode(this.discriminator("LaunchCurve")) } }],
    });
    return res.map((r) => this.decodeCurve(r.pubkey, r.account.data));
  }
  async tickerTaken(finalTicker: string): Promise<boolean> {
    const info = await this.rpc.getAccountInfo(this.registry(finalTicker), this.commitment);
    return !!info && !(info.owner.equals(SystemProgram.programId) && info.data.length === 0);
  }
  async accountExists(key: string | PublicKey) { return !!(await this.rpc.getAccountInfo(this.k(key), this.commitment)); }

  async tokenAccounts(mint: string | PublicKey): Promise<TokenAccountBalance[]> {
    const res = await this.rpc.getProgramAccounts(TOKEN_PROGRAM_ID, {
      commitment: this.commitment,
      filters: [{ dataSize: 165 }, { memcmp: { offset: 0, bytes: this.k(mint).toBase58() } }],
    });
    return res.map((r) => parseTokenAccount(r.pubkey, r.account.data));
  }
  async walletTokens(wallet: string | PublicKey) {
    const res = await this.rpc.getTokenAccountsByOwner(this.k(wallet), { programId: TOKEN_PROGRAM_ID }, this.commitment);
    return res.value.map((r) => parseTokenAccount(r.pubkey, r.account.data));
  }

  async verifyPool(dest: GraduationDestination, mint: string, pool: string) {
    const v = this.poolVaults(dest, mint, pool);
    const [p, t, s] = await this.rpc.getMultipleAccountsInfo([pool, v.tokenVault, v.solVault].map((x) => new PublicKey(x)), this.commitment);
    const ok = !!p && p.owner.toBase58() === v.programId && !!t && t.owner.equals(TOKEN_PROGRAM_ID) && !!s && s.owner.equals(TOKEN_PROGRAM_ID);
    return {
      ...v, verified: ok,
      tokenReserve: ok ? parseTokenAccount(new PublicKey(v.tokenVault), t!.data).amount : 0n,
      solReserve: ok ? parseTokenAccount(new PublicKey(v.solVault), s!.data).amount : 0n,
    };
  }

  async getTransaction(signature: string) {
    // Mainnet carries v1 transactions; refusing them would stall the indexer cursor.
    return this.rpc.getTransaction(signature, { commitment: this.commitment, maxSupportedTransactionVersion: 1 });
  }
  async signatures(opts: { before?: string; until?: string; limit?: number } = {}): Promise<SignatureInfo[]> {
    return this.rpc.getSignaturesForAddress(this.id, opts, this.commitment);
  }

  decodeEvents(logs: string[]): DecodedEvent[] {
    const parser = new anchor.EventParser(this.id, this.coder);
    const out: DecodedEvent[] = [];
    for (const e of parser.parseLogs(logs)) out.push({ name: cap(e.name), index: out.length, data: normalize(e.data) });
    return out;
  }

  decodeTransaction(signature: string, tx: VersionedTransactionResponse): DecodedTx {
    if (!isSignature(signature)) throw new TxVerificationError("Invalid signature");
    if (!tx.meta) throw new TxVerificationError("Transaction has no metadata");
    if (tx.transaction.signatures[0] !== signature) throw new TxVerificationError("Signature mismatch");
    const msg = tx.transaction.message;
    const keys = msg.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses });
    const instructions: DecodedInstruction[] = [];
    const push = (programIdx: number, accIdx: number[] | Uint8Array, data: Buffer) => {
      const pid = keys.get(programIdx);
      if (!pid || !pid.equals(this.id)) return;
      const d = this.coder.instruction.decode(data);
      if (!d) return;
      const name = snake(d.name);
      const accounts = Array.from(accIdx).map((i) => keys.get(i)?.toBase58() ?? "");
      instructions.push({ name, accounts, args: normalize(d.data) });
    };
    for (const ix of msg.compiledInstructions) push(ix.programIdIndex, ix.accountKeyIndexes, Buffer.from(ix.data));
    for (const inner of tx.meta.innerInstructions ?? []) {
      for (const ix of inner.instructions) push(ix.programIdIndex, ix.accounts, Buffer.from(bs58.decode(ix.data)));
    }
    const logs = tx.meta.logMessages ?? [];
    const failed = tx.meta.err !== null;
    const events = failed ? [] : this.decodeEvents(logs);
    if (!instructions.length && !events.length) throw new TxVerificationError("Transaction does not invoke the FUTURE program");
    const tokenBalances: DecodedTx["tokenBalances"] = [];
    const post = new Map((tx.meta.postTokenBalances ?? []).map((b) => [b.accountIndex, b]));
    for (const b of post.values()) {
      if (b.owner) tokenBalances.push({ mint: b.mint, address: keys.get(b.accountIndex)!.toBase58(), owner: b.owner, amount: BigInt(b.uiTokenAmount.amount) });
    }
    for (const b of tx.meta.preTokenBalances ?? []) {
      if (!post.has(b.accountIndex) && b.owner) tokenBalances.push({ mint: b.mint, address: keys.get(b.accountIndex)!.toBase58(), owner: b.owner, amount: 0n });
    }
    return {
      signature, slot: tx.slot, blockTime: new Date((tx.blockTime ?? Math.floor(Date.now() / 1000)) * 1000),
      failed, error: failed ? JSON.stringify(tx.meta.err) : null, feePayer: keys.get(0)!.toBase58(), networkFee: BigInt(tx.meta.fee),
      instructions, events, logsTruncated: logs.some((l) => l.includes("Log truncated")), tokenBalances,
    };
  }

  /** Finds the mint an instruction refers to. */
  instructionMint(ix: DecodedInstruction): string | null {
    const def = this.ixByName.get(ix.name);
    const i = def?.accounts.findIndex((a) => a.name === "mint") ?? -1;
    return i >= 0 ? ix.accounts[i] ?? null : null;
  }
  instructionAccount(ix: DecodedInstruction, account: string): string | null {
    const def = this.ixByName.get(ix.name);
    const i = def?.accounts.findIndex((a) => a.name === account) ?? -1;
    return i >= 0 ? ix.accounts[i] ?? null : null;
  }

  async createLaunchIx(creator: string, mint: string, p: LaunchParams): Promise<TransactionInstruction> {
    const m = new PublicKey(mint);
    return this.methods.createLaunch({
      name: p.name, baseTicker: p.baseTicker, uri: p.uri, graduationDestination: enumArg(p.destination),
      totalSupply: bn(p.totalSupply), decimals: p.decimals, curveTokenAllocation: bn(p.curveAllocation), creatorFeeEnabled: p.creatorFeeEnabled,
    }).accountsPartial({
      creator: new PublicKey(creator), config: this.config, mint: m, curve: this.curve(m), curveVault: this.curveVault(m),
      solVault: this.solVault(m), tickerRegistry: this.registry(p.baseTicker + "TURE"), metadata: this.metadata(m),
      tokenMetadataProgram: MPL_PROGRAM_ID, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    }).instruction();
  }
  async launchInstructions(creator: string, mint: string, p: LaunchParams) {
    return [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), await this.createLaunchIx(creator, mint, p)];
  }
  async updateConfigIx(admin: string, p: FeeConfigParams): Promise<TransactionInstruction> {
    return this.methods.updateConfig({
      feeRecipient: new PublicKey(p.feeRecipient), platformFeeBps: p.platformFeeBps, creatorFeeBps: p.creatorFeeBps,
      graduationThresholdLamports: bn(p.graduationThreshold), paused: p.paused,
    }, null).accountsPartial({ admin: new PublicKey(admin), config: this.config, raydiumAmmConfig: null, meteoraFallbackConfig: null }).instruction();
  }
  async graduationStepIx(kind: "beginGraduation" | "markMigrationFailed" | "retryGraduation", operator: PublicKey, mint: string): Promise<TransactionInstruction> {
    return this.methods[kind]().accountsPartial({ operator, config: this.config, curve: this.curve(mint) }).instruction();
  }

  async completeGraduationIx(o: { operator: PublicKey; mint: string; dest: GraduationDestination; rentBudget: bigint; raydiumConfig?: string | null; meteoraFallback?: string | null; nftMint?: PublicKey }) {
    const mint = new PublicKey(o.mint);
    const auth = this.migrationAuthority(mint);
    const meta = (pubkey: PublicKey, isWritable = false, isSigner = false): AccountMeta => ({ pubkey, isWritable, isSigner });
    let pool: PublicKey, dex: PublicKey, rest: AccountMeta[];
    if (o.dest === "Raydium") {
      if (!o.raydiumConfig) throw new Error("Raydium AMM config is not set on chain");
      dex = this.raydium; pool = this.raydiumPool(mint);
      const [m0, m1] = Buffer.compare(mint.toBuffer(), NATIVE_MINT.toBuffer()) < 0 ? [mint, NATIVE_MINT] : [NATIVE_MINT, mint];
      const lp = pda(["pool_lp_mint", pool.toBuffer()], dex);
      rest = [
        meta(new PublicKey(o.raydiumConfig)), meta(this.raydiumAuthority), meta(lp, true),
        meta(getAssociatedTokenAddressSync(lp, auth, true), true),
        meta(pda(["pool_vault", pool.toBuffer(), m0.toBuffer()], dex), true),
        meta(pda(["pool_vault", pool.toBuffer(), m1.toBuffer()], dex), true),
        meta(new PublicKey(this.dex.raydiumFee), true),
        meta(pda(["observation", pool.toBuffer()], dex), true),
        meta(SYSVAR_RENT_PUBKEY),
      ];
    } else {
      if (!o.nftMint) throw new Error("Meteora position NFT mint is required");
      dex = this.meteora; pool = this.meteoraPool(mint, o.meteoraFallback ?? undefined);
      const nft = o.nftMint;
      rest = [
        meta(nft, true, true), meta(pda(["position_nft_account", nft.toBuffer()], dex), true),
        meta(new PublicKey(this.dex.meteoraAuthority)), meta(pda(["position", nft.toBuffer()], dex), true),
        meta(pda(["token_vault", mint.toBuffer(), pool.toBuffer()], dex), true),
        meta(pda(["token_vault", NATIVE_MINT.toBuffer(), pool.toBuffer()], dex), true),
        meta(TOKEN_2022_PROGRAM_ID), meta(pda(["__event_authority"], dex)),
      ];
      if (o.meteoraFallback) rest.push(meta(new PublicKey(o.meteoraFallback)));
    }
    const ix: TransactionInstruction = await this.methods.completeGraduation(bn(o.rentBudget)).accountsPartial({
      operator: o.operator, config: this.config, curve: this.curve(mint), mint, wsolMint: NATIVE_MINT,
      curveVault: this.curveVault(mint), solVault: this.solVault(mint), migrationAuthority: auth,
      migrationTokenAccount: getAssociatedTokenAddressSync(mint, auth, true),
      migrationWsolAccount: getAssociatedTokenAddressSync(NATIVE_MINT, auth, true),
      pool, dexProgram: dex, tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    }).remainingAccounts(rest).instruction();
    return { ix, pool };
  }

  async unsignedTx(payer: string, ixs: TransactionInstruction[]) {
    const { blockhash, lastValidBlockHeight } = await this.rpc.getLatestBlockhash(this.commitment);
    const message = new TransactionMessage({ payerKey: new PublicKey(payer), recentBlockhash: blockhash, instructions: ixs }).compileToV0Message();
    const tx = new VersionedTransaction(message);
    return { tx, blockhash, lastValidBlockHeight };
  }
}

export const serializeTx = (tx: VersionedTransaction) => Buffer.from(tx.serialize()).toString("base64");

export const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

/** Refuses to run a mainnet service against an RPC on another cluster. */
export async function assertCluster(conn: Pick<Connection, "getGenesisHash">, network: string) {
  if (network !== "mainnet-beta") return;
  const hash = await conn.getGenesisHash();
  if (hash !== MAINNET_GENESIS) throw new Error(`SOLANA_RPC_URL is not mainnet-beta (genesis ${hash})`);
}

export function connect(rpcUrl: string, wsUrl?: string, commitment: "confirmed" | "finalized" = "confirmed") {
  return new Connection(rpcUrl, { commitment, wsEndpoint: wsUrl || undefined });
}
