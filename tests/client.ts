import anchor from "@coral-xyz/anchor";
import type { Idl, Program } from "@coral-xyz/anchor";
import {
  Connection, Keypair, PublicKey, SystemProgram, ComputeBudgetProgram, SYSVAR_RENT_PUBKEY,
  TransactionMessage, VersionedTransaction, AddressLookupTableProgram, type AccountMeta, type TransactionInstruction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import BN from "bn.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { DEX_PROGRAMS, SEEDS, DEFAULTS, type Reserves } from "@future/shared";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const MPL = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
/** Set TEST_CLUSTER=mainnet to run against the mainnet build and mainnet DEX fixtures. */
export const MAINNET = process.env.TEST_CLUSTER === "mainnet";
export const RAYDIUM = new PublicKey(MAINNET ? DEX_PROGRAMS.raydiumCpmmMainnet : DEX_PROGRAMS.raydiumCpmmDevnet);
export const RAYDIUM_FEE = new PublicKey(MAINNET ? DEX_PROGRAMS.raydiumCreatePoolFeeMainnet : DEX_PROGRAMS.raydiumCreatePoolFeeDevnet);
export const METEORA = new PublicKey(DEX_PROGRAMS.meteoraDammV2);
export const RAYDIUM_CONFIG = new PublicKey(MAINNET ? "D4FPEruKEHrG5TenZ2mpDGEfu1iUvTiqBxvpU8HLBvC2" : "5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy");
export const METEORA_CONFIG = new PublicKey("9m3uWcWo37E7eUz9MQubmx28H3PUrir7FfLyQfZzADY");

export const bn = (v: bigint | number) => new BN(v.toString());
export const big = (v: BN) => BigInt(v.toString());
export const loadKeypair = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
const pda = (seeds: (Buffer | Uint8Array)[], prog: PublicKey) => PublicKey.findProgramAddressSync(seeds, prog)[0];
const s = (x: string) => Buffer.from(x);

export function loadIdl(): Idl {
  return JSON.parse(readFileSync(resolve(ROOT, "target/idl/future_launchpad.json"), "utf8"));
}

export interface ConfigInput {
  feeRecipient: PublicKey; platformFeeBps: number; creatorFeeBps: number; graduationThresholdLamports: bigint; paused: boolean;
}
const cfg = (c: ConfigInput) => ({ ...c, graduationThresholdLamports: bn(c.graduationThresholdLamports) });

export interface LaunchInput {
  name?: string; baseTicker: string; uri?: string; destination?: "meteora" | "raydium";
  totalSupply?: bigint; decimals?: number; curveAllocation?: bigint; creatorFeeEnabled?: boolean;
}

export class Client {
  readonly program: Program<any>;
  readonly id: PublicKey;
  readonly config: PublicKey;
  readonly feeVault: PublicKey;
  constructor(readonly connection: Connection, payer: Keypair) {
    const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(payer), { commitment: "confirmed", preflightCommitment: "confirmed" });
    this.program = new anchor.Program(loadIdl(), provider);
    this.id = this.program.programId;
    this.config = this.pda(SEEDS.config);
    this.feeVault = this.pda(SEEDS.feeVault);
  }
  pda(seed: string, ...rest: (Buffer | Uint8Array)[]) { return pda([s(seed), ...rest], this.id); }
  curve(mint: PublicKey) { return this.pda(SEEDS.curve, mint.toBuffer()); }
  curveVault(mint: PublicKey) { return this.pda(SEEDS.curveVault, mint.toBuffer()); }
  solVault(mint: PublicKey) { return this.pda(SEEDS.solVault, mint.toBuffer()); }
  registry(finalTicker: string) { return this.pda(SEEDS.ticker, s(finalTicker)); }
  metadata(mint: PublicKey) { return pda([s("metadata"), MPL.toBuffer(), mint.toBuffer()], MPL); }
  migrationAuthority(mint: PublicKey) { return this.pda(SEEDS.migration, mint.toBuffer()); }

  get accounts(): any { return this.program.account; }

  initConfig(admin: Keypair, c: ConfigInput) {
    return this.program.methods.initializeConfig(cfg(c)).accountsPartial({
      admin: admin.publicKey, config: this.config, feeVault: this.feeVault, program: this.id,
      programData: pda([this.id.toBuffer()], LOADER), systemProgram: SystemProgram.programId,
    }).signers([admin]).rpc();
  }
  updateConfig(admin: Keypair, c: ConfigInput, opts: { newAdmin?: PublicKey; raydium?: PublicKey; meteora?: PublicKey } = {}) {
    return this.program.methods.updateConfig(cfg(c), opts.newAdmin ?? null).accountsPartial({
      admin: admin.publicKey, config: this.config,
      raydiumAmmConfig: opts.raydium ?? null, meteoraFallbackConfig: opts.meteora ?? null,
    }).signers([admin]).rpc();
  }
  createLaunch(creator: Keypair, mint: Keypair, l: LaunchInput, registryOverride?: PublicKey) {
    const params = {
      name: l.name ?? "Test Token", baseTicker: l.baseTicker, uri: l.uri ?? "https://example.com/meta.json",
      graduationDestination: { [l.destination ?? "raydium"]: {} },
      totalSupply: bn(l.totalSupply ?? DEFAULTS.totalSupply), decimals: l.decimals ?? DEFAULTS.decimals,
      curveTokenAllocation: bn(l.curveAllocation ?? DEFAULTS.curveAllocation), creatorFeeEnabled: l.creatorFeeEnabled ?? true,
    };
    const m = mint.publicKey;
    return this.program.methods.createLaunch(params).accountsPartial({
      creator: creator.publicKey, config: this.config, mint: m, curve: this.curve(m), curveVault: this.curveVault(m),
      solVault: this.solVault(m), tickerRegistry: registryOverride ?? this.registry(l.baseTicker + "TURE"),
      metadata: this.metadata(m), tokenMetadataProgram: MPL, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    }).preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })]).signers([creator, mint]).rpc();
  }
  tradeAccounts(trader: PublicKey, mint: PublicKey) {
    return {
      trader, config: this.config, curve: this.curve(mint), mint, curveVault: this.curveVault(mint), solVault: this.solVault(mint),
      feeVault: this.feeVault, traderTokenAccount: getAssociatedTokenAddressSync(mint, trader),
      tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    };
  }
  buy(trader: Keypair, mint: PublicKey, solIn: bigint, minOut = 0n) {
    return this.program.methods.buy(bn(solIn), bn(minOut)).accountsPartial(this.tradeAccounts(trader.publicKey, mint)).signers([trader]).rpc();
  }
  sell(trader: Keypair, mint: PublicKey, tokensIn: bigint, minOut = 0n) {
    return this.program.methods.sell(bn(tokensIn), bn(minOut)).accountsPartial(this.tradeAccounts(trader.publicKey, mint)).signers([trader]).rpc();
  }
  step(kind: "beginGraduation" | "markMigrationFailed" | "retryGraduation", op: Keypair, mint: PublicKey) {
    return this.program.methods[kind]().accountsPartial({ operator: op.publicKey, config: this.config, curve: this.curve(mint) }).signers([op]).rpc();
  }
  claimPlatform(recipient: PublicKey) {
    return this.program.methods.claimPlatformFees().accountsPartial({
      config: this.config, feeVault: this.feeVault, feeRecipient: recipient, systemProgram: SystemProgram.programId,
    }).rpc();
  }
  async claimCreator(mint: PublicKey, creator: PublicKey) {
    const { finalTicker } = await this.fetchCurve(mint);
    return this.program.methods.claimCreatorFees().accountsPartial({
      curve: this.curve(mint), tickerRegistry: this.registry(finalTicker), creator, solVault: this.solVault(mint), systemProgram: SystemProgram.programId,
    }).rpc();
  }

  raydiumPool(mint: PublicKey) { return this.pda(SEEDS.raydiumPool, mint.toBuffer()); }
  meteoraPool(mint: PublicKey, config?: PublicKey) {
    const [hi, lo] = Buffer.compare(mint.toBuffer(), NATIVE_MINT.toBuffer()) > 0 ? [mint, NATIVE_MINT] : [NATIVE_MINT, mint];
    return config
      ? pda([s("pool"), config.toBuffer(), hi.toBuffer(), lo.toBuffer()], METEORA)
      : pda([s("cpool"), hi.toBuffer(), lo.toBuffer()], METEORA);
  }

  async completeGraduation(op: Keypair, mint: PublicKey, dest: "raydium" | "meteora", opts: { fallback?: PublicKey; dexOverride?: PublicKey; poolOverride?: PublicKey } = {}) {
    const auth = this.migrationAuthority(mint);
    const meta = (pubkey: PublicKey, isWritable = false, isSigner = false): AccountMeta => ({ pubkey, isWritable, isSigner });
    const signers = [op];
    let pool: PublicKey, dex: PublicKey, rest: AccountMeta[];
    if (dest === "raydium") {
      dex = RAYDIUM; pool = this.raydiumPool(mint);
      const [m0, m1] = Buffer.compare(mint.toBuffer(), NATIVE_MINT.toBuffer()) < 0 ? [mint, NATIVE_MINT] : [NATIVE_MINT, mint];
      const lp = pda([s("pool_lp_mint"), pool.toBuffer()], RAYDIUM);
      rest = [
        meta(RAYDIUM_CONFIG),
        meta(pda([s("vault_and_lp_mint_auth_seed")], RAYDIUM)),
        meta(lp, true),
        meta(getAssociatedTokenAddressSync(lp, auth, true), true),
        meta(pda([s("pool_vault"), pool.toBuffer(), m0.toBuffer()], RAYDIUM), true),
        meta(pda([s("pool_vault"), pool.toBuffer(), m1.toBuffer()], RAYDIUM), true),
        meta(RAYDIUM_FEE, true),
        meta(pda([s("observation"), pool.toBuffer()], RAYDIUM), true),
        meta(SYSVAR_RENT_PUBKEY),
      ];
    } else {
      dex = METEORA; pool = this.meteoraPool(mint, opts.fallback);
      const nft = Keypair.generate(); signers.push(nft);
      rest = [
        meta(nft.publicKey, true, true),
        meta(pda([s("position_nft_account"), nft.publicKey.toBuffer()], METEORA), true),
        meta(new PublicKey(DEX_PROGRAMS.meteoraPoolAuthority)),
        meta(pda([s("position"), nft.publicKey.toBuffer()], METEORA), true),
        meta(pda([s("token_vault"), mint.toBuffer(), pool.toBuffer()], METEORA), true),
        meta(pda([s("token_vault"), NATIVE_MINT.toBuffer(), pool.toBuffer()], METEORA), true),
        meta(TOKEN_2022_PROGRAM_ID),
        meta(pda([s("__event_authority")], METEORA)),
      ];
      if (opts.fallback) rest.push(meta(opts.fallback));
    }
    const ix: TransactionInstruction = await this.program.methods.completeGraduation(bn(500_000_000n)).accountsPartial({
      operator: op.publicKey, config: this.config, curve: this.curve(mint), mint, wsolMint: NATIVE_MINT,
      curveVault: this.curveVault(mint), solVault: this.solVault(mint), migrationAuthority: auth,
      migrationTokenAccount: getAssociatedTokenAddressSync(mint, auth, true),
      migrationWsolAccount: getAssociatedTokenAddressSync(NATIVE_MINT, auth, true),
      pool: opts.poolOverride ?? pool, dexProgram: opts.dexOverride ?? dex,
      tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    }).remainingAccounts(rest).instruction();
    const sig = await this.sendWithLookup(op, signers, [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), ix]);
    return { sig, pool, rest };
  }

  private async send(payer: Keypair, signers: Keypair[], ixs: TransactionInstruction[], luts: any[] = []) {
    const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(luts);
    const tx = new VersionedTransaction(msg); tx.sign(signers);
    const sig = await this.connection.sendTransaction(tx, { preflightCommitment: "confirmed" });
    const res = await this.connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
    if (res.value.err) throw new Error(`tx failed: ${JSON.stringify(res.value.err)}`);
    return sig;
  }

  /** Migration touches too many accounts for a legacy transaction, so use a lookup table. */
  private async sendWithLookup(payer: Keypair, signers: Keypair[], ixs: TransactionInstruction[]) {
    const slot = await this.connection.getSlot("finalized");
    const [create, lut] = AddressLookupTableProgram.createLookupTable({ authority: payer.publicKey, payer: payer.publicKey, recentSlot: slot });
    const keys = new Map<string, PublicKey>();
    for (const ix of ixs) for (const k of ix.keys) if (!k.isSigner) keys.set(k.pubkey.toBase58(), k.pubkey);
    const all = [...keys.values()];
    await this.send(payer, [payer], [create, AddressLookupTableProgram.extendLookupTable({ lookupTable: lut, authority: payer.publicKey, payer: payer.publicKey, addresses: all.slice(0, 20) })]);
    if (all.length > 20) await this.send(payer, [payer], [AddressLookupTableProgram.extendLookupTable({ lookupTable: lut, authority: payer.publicKey, payer: payer.publicKey, addresses: all.slice(20) })]);
    const table = (await this.connection.getAddressLookupTable(lut)).value!;
    while ((await this.connection.getSlot("confirmed")) <= table.state.lastExtendedSlot) await new Promise((r) => setTimeout(r, 400));
    return this.send(payer, signers, ixs, [table]);
  }

  async fetchCurve(mint: PublicKey): Promise<any> { return this.accounts.launchCurve.fetch(this.curve(mint)); }
  async reserves(mint: PublicKey): Promise<Reserves> {
    const c = await this.fetchCurve(mint);
    return { virtualSol: big(c.virtualSolReserves), virtualToken: big(c.virtualTokenReserves), realSol: big(c.realSolReserves), realToken: big(c.realTokenReserves) };
  }
  async readMetadata(mint: PublicKey) {
    const info = await this.connection.getAccountInfo(this.metadata(mint));
    if (!info || !info.owner.equals(MPL)) throw new Error("metadata missing");
    const d = info.data; let o = 1 + 32 + 32;
    const str = () => { const n = d.readUInt32LE(o); o += 4; const v = d.subarray(o, o + n).toString("utf8").replace(/\0+$/, ""); o += n; return v; };
    const name = str(), symbol = str(), uri = str();
    return { name, symbol, uri };
  }
  async events(sig: string) {
    const tx = await this.connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    const parser = new anchor.EventParser(this.id, this.program.coder);
    return [...parser.parseLogs(tx!.meta!.logMessages!)];
  }
}

export const status = (c: any) => Object.keys(c.status)[0];
