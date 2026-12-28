import { Buffer } from "buffer";
import {
  ComputeBudgetProgram, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction,
  type Connection, type Keypair,
} from "@solana/web3.js";
import { METADATA_ACCOUNT_SIZE, METADATA_CREATE_FEE_LAMPORTS, SEEDS } from "@future/shared";
import idl from "@future/shared/idl";
import { config } from "./config";

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const COMPUTE_BUDGET_ID = ComputeBudgetProgram.programId;

export const programId = () => new PublicKey(config.programId);
const enc = (s: string) => Buffer.from(s, "utf8");
const pda = (seeds: Uint8Array[], prog = programId()) => PublicKey.findProgramAddressSync(seeds.map((s) => Buffer.from(s)), prog)[0];

export const pdas = {
  config: () => pda([enc(SEEDS.config)]),
  feeVault: () => pda([enc(SEEDS.feeVault)]),
  curve: (mint: PublicKey) => pda([enc(SEEDS.curve), mint.toBytes()]),
  curveVault: (mint: PublicKey) => pda([enc(SEEDS.curveVault), mint.toBytes()]),
  solVault: (mint: PublicKey) => pda([enc(SEEDS.solVault), mint.toBytes()]),
  registry: (ticker: string) => pda([enc(SEEDS.ticker), enc(ticker)]),
};

export function associatedTokenAddress(mint: PublicKey, owner: PublicKey) {
  return pda([owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mint.toBytes()], ATA_PROGRAM_ID);
}

function ixDef(name: string) {
  const d = idl.instructions.find((i) => i.name === name);
  if (!d) throw new Error("Unknown instruction " + name);
  return d;
}

function u64(v: bigint): Uint8Array {
  if (v < 0n || v > (1n << 64n) - 1n) throw new Error("Amount out of range");
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, v, true);
  return b;
}

function buildIx(name: string, accounts: Record<string, PublicKey>, args: bigint[] = []) {
  const d = ixDef(name);
  const keys = d.accounts.map((a: any) => {
    const pubkey = a.address ? new PublicKey(a.address) : accounts[a.name];
    if (!pubkey) throw new Error("Missing account " + a.name);
    return { pubkey, isSigner: !!a.signer, isWritable: !!a.writable };
  });
  const data = Buffer.concat([Buffer.from(d.discriminator), ...args.map((x) => Buffer.from(u64(x)))]);
  return new TransactionInstruction({ programId: programId(), keys, data });
}

export function tradeInstruction(side: "buy" | "sell", trader: PublicKey, mint: PublicKey, amountIn: bigint, minOut: bigint) {
  return buildIx(side, {
    trader, config: pdas.config(), curve: pdas.curve(mint), mint, curve_vault: pdas.curveVault(mint),
    sol_vault: pdas.solVault(mint), fee_vault: pdas.feeVault(), trader_token_account: associatedTokenAddress(mint, trader),
    system_program: SystemProgram.programId,
  }, [amountIn, minOut]);
}

export function claimCreatorFeesInstruction(creator: PublicKey, mint: PublicKey, ticker: string) {
  return buildIx("claim_creator_fees", {
    curve: pdas.curve(mint), ticker_registry: pdas.registry(ticker), creator, sol_vault: pdas.solVault(mint),
  });
}

export async function buildTransaction(conn: Connection, payer: PublicKey, ixs: TransactionInstruction[], computeUnits = 120_000) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({
    payerKey: payer, recentBlockhash: blockhash,
    instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: computeUnits }), ...ixs],
  }).compileToV0Message();
  return { tx: new VersionedTransaction(message), blockhash, lastValidBlockHeight };
}

export function decodeTransaction(base64: string): VersionedTransaction {
  return VersionedTransaction.deserialize(Buffer.from(base64, "base64"));
}

/** Highest priority fee a server-built transaction may carry: 0.01 SOL. */
export const MAX_PREPARED_PRIORITY_FEE = 10_000_000n;

/**
 * Checks a server-built transaction before the wallet sees it: the user pays,
 * and the only instructions are compute budget plus the expected FUTURE call.
 * Returns the arguments of that call so the caller can compare them.
 */
export function inspectPrepared(tx: VersionedTransaction, o: { payer: string; instruction: string; mustInclude?: string[] }) {
  const msg = tx.message;
  const keys = msg.staticAccountKeys;
  if (msg.addressTableLookups.length) throw new Error("Unexpected lookup tables in the prepared transaction");
  if (keys[0]?.toBase58() !== o.payer) throw new Error("The prepared transaction has a different fee payer");
  const def = ixDef(o.instruction);
  const want = def.discriminator;
  let found = 0;
  let args: Uint8Array = new Uint8Array();
  let accounts: string[] = [];
  let units = 1_400_000n, price = 0n;
  for (const ix of msg.compiledInstructions) {
    const prog = keys[ix.programIdIndex];
    if (prog.equals(COMPUTE_BUDGET_ID)) {
      const d = Buffer.from(ix.data);
      if (d[0] === 2 && d.length === 5) units = BigInt(d.readUInt32LE(1));
      else if (d[0] === 3 && d.length === 9) price = d.readBigUInt64LE(1);
      else throw new Error("The prepared transaction has an unexpected compute budget instruction");
      continue;
    }
    if (!prog.equals(programId())) throw new Error("The prepared transaction calls an unexpected program");
    if (!want.every((b, i) => ix.data[i] === b)) throw new Error("The prepared transaction has an unexpected instruction");
    args = Uint8Array.from(ix.data.subarray(8));
    accounts = ix.accountKeyIndexes.map((i) => keys[i].toBase58());
    found++;
  }
  if (found !== 1) throw new Error("The prepared transaction is missing " + o.instruction);
  if ((units * price + 999_999n) / 1_000_000n > MAX_PREPARED_PRIORITY_FEE) throw new Error("The prepared transaction asks for an unusually high priority fee");
  for (const k of o.mustInclude ?? []) if (!keys.some((x) => x.toBase58() === k)) throw new Error("The prepared transaction is missing an expected account");
  const account = (name: string) => accounts[def.accounts.findIndex((a: any) => a.name === name)];
  return { args, account };
}

class Borsh {
  private o = 0;
  private b: Buffer;
  constructor(data: Uint8Array) { this.b = Buffer.from(data); }
  private take(n: number) {
    if (this.o + n > this.b.length) throw new Error("The prepared transaction is malformed");
    const s = this.b.subarray(this.o, this.o + n); this.o += n; return s;
  }
  u8() { return this.take(1)[0]; }
  bool() { const v = this.u8(); if (v > 1) throw new Error("The prepared transaction is malformed"); return v === 1; }
  u16() { return this.take(2).readUInt16LE(0); }
  u64() { return this.take(8).readBigUInt64LE(0); }
  key() { return new PublicKey(this.take(32)).toBase58(); }
  str() { return this.take(this.take(4).readUInt32LE(0)).toString("utf8"); }
  end() { if (this.o !== this.b.length) throw new Error("The prepared transaction is malformed"); }
}

export function decodeLaunchArgs(data: Uint8Array) {
  const r = new Borsh(data);
  const name = r.str(), baseTicker = r.str(), uri = r.str();
  const d = r.u8();
  if (d > 1) throw new Error("The prepared transaction is malformed");
  const out = { name, baseTicker, uri, destination: (d === 0 ? "Meteora" : "Raydium") as "Meteora" | "Raydium",
    totalSupply: r.u64(), decimals: r.u8(), curveAllocation: r.u64(), creatorFeeEnabled: r.bool() };
  r.end();
  return out;
}

// eslint-disable-next-line no-control-regex
const NAME_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;
/** Mirrors how the API cleans a token name before putting it on chain. */
export const cleanLaunchName = (v: string) => v.normalize("NFC").replace(NAME_CONTROL, "").replace(/<[^>]*>/g, "").replace(/[<>]/g, "").trim();

export function verifyLaunchArgs(data: Uint8Array, want: ReturnType<typeof decodeLaunchArgs>) {
  const got = decodeLaunchArgs(data);
  const same = (Object.keys(want) as (keyof typeof want)[]).every((k) => got[k] === want[k]);
  if (!same) throw new Error("The prepared launch doesn't match what you approved.");
}

export function decodeConfigArgs(data: Uint8Array) {
  const r = new Borsh(data);
  const out = { feeRecipient: r.key(), platformFeeBps: r.u16(), creatorFeeBps: r.u16(), graduationThreshold: r.u64(), paused: r.bool(),
    newAdmin: r.bool() ? r.key() : null };
  r.end();
  return out;
}

export function verifyConfigArgs(prepared: ReturnType<typeof inspectPrepared>, want: Omit<ReturnType<typeof decodeConfigArgs>, "newAdmin">) {
  const got = decodeConfigArgs(prepared.args);
  const same = got.newAdmin === null && (Object.keys(want) as (keyof typeof want)[]).every((k) => got[k] === want[k]);
  // Anchor encodes an absent optional account as the program ID itself.
  const noDexChange = ["raydium_amm_config", "meteora_fallback_config"].every((n) => prepared.account(n) === config.programId);
  if (!same || !noDexChange) throw new Error("The prepared config update doesn't match what you entered.");
}

export function addSigner(tx: VersionedTransaction, signer: Keypair) {
  tx.sign([signer]);
  return tx;
}

export function programError(err: unknown): string {
  const text = typeof err === "string" ? err : JSON.stringify(err);
  const m = /"Custom":(\d+)/.exec(text) ?? /custom program error: (0x[0-9a-f]+)/i.exec(text) ?? /Error Number: (\d+)/.exec(text);
  if (m) {
    const code = Number(m[1]);
    const def = idl.errors.find((x) => x.code === code);
    if (def) return def.msg;
  }
  if (/insufficient (funds|lamports)|InsufficientFundsForFee|AccountNotFound/i.test(text)) return "Not enough SOL in your wallet for this transaction";
  if (/already in use/i.test(text)) return "That account already exists. The ticker may have just been taken.";
  return "Transaction failed: " + text.slice(0, 200);
}

export function isRejection(e: unknown): boolean {
  const err = e as any;
  const inner = err?.error ?? err?.cause;
  const code = err?.code ?? inner?.code;
  if (code === 4001) return true;
  const text = [err?.name, err?.message, inner?.message].filter(Boolean).join(" ");
  return /reject|denied|declin|cancel|user closed|WindowClosed/i.test(text);
}

export function walletErrorMessage(e: unknown): string {
  if (isRejection(e)) return "You rejected the request in your wallet.";
  const err = e as any;
  const msg: string = err?.error?.message || err?.message || "";
  if (err?.name === "WalletNotReadyError") return "That wallet isn't installed in this browser.";
  if (err?.name === "WalletWindowBlockedError") return "Your browser blocked the wallet window. Allow pop-ups and try again.";
  if (err?.name === "WalletNotConnectedError") return "Connect your wallet first.";
  if (/custom program error|Error Number|insufficient/i.test(msg)) return programError(msg);
  return msg || "The wallet returned an error.";
}

export type TxStatus = "idle" | "signing" | "pending" | "confirmed" | "failed" | "rejected";
export interface TxState { status: TxStatus; signature?: string; message?: string }

export interface Signer {
  signTransaction: <T extends VersionedTransaction>(tx: T) => Promise<T>;
}

type Conn = Pick<Connection, "sendRawTransaction" | "getSignatureStatuses" | "getBlockHeight">;

/** Polls until the signature is confirmed, fails, or the blockhash expires. */
export async function confirmSignature(conn: Conn, signature: string, lastValidBlockHeight: number, intervalMs = 1200): Promise<void> {
  for (;;) {
    let st;
    try { st = (await conn.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0]; }
    catch { await new Promise((r) => setTimeout(r, intervalMs)); continue; }
    if (st?.err) throw new Error(programError(st.err));
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return;
    const height = await conn.getBlockHeight("confirmed").catch(() => 0);
    if (height > lastValidBlockHeight) {
      const last = (await conn.getSignatureStatuses([signature], { searchTransactionHistory: true }).catch(() => null))?.value[0];
      if (last?.err) throw new Error(programError(last.err));
      if (last && (last.confirmationStatus === "confirmed" || last.confirmationStatus === "finalized")) return;
      throw new Error("The transaction expired before it was confirmed. Nothing was executed.");
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/** Signs with the wallet, submits and waits for on-chain confirmation. */
export async function signAndSend(o: {
  conn: Conn; signer: Signer; tx: VersionedTransaction; lastValidBlockHeight: number;
  extraSigners?: Keypair[]; onState: (s: TxState) => void; intervalMs?: number;
  verify?: (signature: string) => Promise<void>;
}): Promise<TxState> {
  const emit = (s: TxState) => { o.onState(s); return s; };
  emit({ status: "signing" });
  let signed: VersionedTransaction;
  try { signed = await o.signer.signTransaction(o.tx); }
  catch (e) { return emit({ status: isRejection(e) ? "rejected" : "failed", message: walletErrorMessage(e) }); }
  let signature: string | undefined;
  try {
    for (const k of o.extraSigners ?? []) addSigner(signed, k);
    signature = await o.conn.sendRawTransaction(signed.serialize(), { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 5 });
    emit({ status: "pending", signature });
    await confirmSignature(o.conn, signature, o.lastValidBlockHeight, o.intervalMs);
    if (o.verify) await o.verify(signature);
    return emit({ status: "confirmed", signature });
  } catch (e) {
    const err = e as any;
    const logs: string[] | undefined = err?.logs;
    const message = logs?.length ? programError(logs.join("\n") + " " + err.message) : walletErrorMessage(e);
    return emit({ status: "failed", signature, message });
  }
}

export async function tokenBalance(conn: Connection, owner: PublicKey, mint: PublicKey): Promise<bigint> {
  const res = await conn.getParsedTokenAccountsByOwner(owner, { mint }, "confirmed");
  return res.value.reduce((a, x) => a + BigInt(x.account.data.parsed.info.tokenAmount.amount), 0n);
}

// Sizes of the accounts created by create_launch (mint, curve vault, LaunchCurve, TickerRegistry, metadata, SOL vault).
export const LAUNCH_ACCOUNT_SIZES = [82, 165, 8 + 32 + 32 + 36 + 14 + 204 + 1 + 8 + 1 + 8 * 6 + 1 + 32 + 8 + 8 + 2 + 2 + 8 + 32 + 2 + 3, 8 + 14 + 32 + 32 + 8 + 1, METADATA_ACCOUNT_SIZE, 0];
export const BASE_FEE_PER_SIGNATURE = 5_000n;

export async function estimateLaunchCost(conn: Connection) {
  const rents = await Promise.all(LAUNCH_ACCOUNT_SIZES.map((s) => conn.getMinimumBalanceForRentExemption(s)));
  const rent = rents.reduce((a, b) => a + BigInt(b), 0n);
  const network = BASE_FEE_PER_SIGNATURE * 2n;
  const metadataFee = METADATA_CREATE_FEE_LAMPORTS;
  return { rent, metadataFee, network, total: rent + metadataFee + network };
}
