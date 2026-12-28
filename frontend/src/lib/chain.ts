import { Buffer } from "buffer";
import {
  ComputeBudgetProgram, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction,
  type Connection, type Keypair,
} from "@solana/web3.js";
import { SEEDS } from "@future/shared";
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

/**
 * Checks a server-built transaction before the wallet sees it: the user pays,
 * and the only instructions are compute budget plus the expected FUTURE call.
 */
export function inspectPrepared(tx: VersionedTransaction, o: { payer: string; instruction: string; mustInclude?: string[] }) {
  const msg = tx.message;
  const keys = msg.staticAccountKeys;
  if (msg.addressTableLookups.length) throw new Error("Unexpected lookup tables in the prepared transaction");
  if (keys[0]?.toBase58() !== o.payer) throw new Error("The prepared transaction has a different fee payer");
  const want = ixDef(o.instruction).discriminator;
  let found = 0;
  for (const ix of msg.compiledInstructions) {
    const prog = keys[ix.programIdIndex];
    if (prog.equals(COMPUTE_BUDGET_ID)) continue;
    if (!prog.equals(programId())) throw new Error("The prepared transaction calls an unexpected program");
    if (!want.every((b, i) => ix.data[i] === b)) throw new Error("The prepared transaction has an unexpected instruction");
    found++;
  }
  if (found !== 1) throw new Error("The prepared transaction is missing " + o.instruction);
  for (const k of o.mustInclude ?? []) if (!keys.some((x) => x.toBase58() === k)) throw new Error("The prepared transaction is missing an expected account");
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
export const LAUNCH_ACCOUNT_SIZES = [82, 165, 8 + 32 + 32 + 36 + 14 + 204 + 1 + 8 + 1 + 8 * 6 + 1 + 32 + 8 + 8 + 2 + 2 + 8 + 32 + 2 + 3, 8 + 14 + 32 + 32 + 8 + 1, 679, 0];
export const BASE_FEE_PER_SIGNATURE = 5_000n;

export async function estimateLaunchCost(conn: Connection) {
  const rents = await Promise.all(LAUNCH_ACCOUNT_SIZES.map((s) => conn.getMinimumBalanceForRentExemption(s)));
  const rent = rents.reduce((a, b) => a + BigInt(b), 0n);
  const network = BASE_FEE_PER_SIGNATURE * 2n;
  return { rent, network, total: rent + network };
}
