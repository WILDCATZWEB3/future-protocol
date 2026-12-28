import { afterEach, describe, expect, it, vi } from "vitest";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction, ComputeBudgetProgram } from "@solana/web3.js";
import bs58 from "bs58";
import { api, ApiError, apiUrl, errorMessage, FILTERS, isFilter, request, waitForLaunch } from "@/lib/api";
import { cleanLaunchName, estimateLaunchCost, verifyConfigArgs, verifyLaunchArgs, associatedTokenAddress, claimCreatorFeesInstruction, decodeTransaction, inspectPrepared, isRejection, pdas, programError, programId, signAndSend, tradeInstruction, walletErrorMessage, type TxState } from "@/lib/chain";
import { chartSeries, pricePrecision, TIMEFRAMES } from "@/lib/chart";
import { dexUrl, explorerUrl, networkFromGenesis, parseNetwork } from "@/lib/config";
import { checkPublicEnv } from "@/lib/env-check";
import idl from "@future/shared/idl";
import { formatBps, formatPrice, formatSol, formatTokens, parseUnits, safeUrl, shortAddress, unitsToString } from "@/lib/format";
import { loadSession, saveSession, signIn } from "@/lib/session";
import { previewTicker, sanitizeBaseTicker } from "@/lib/ticker";
import { computeTokenomics } from "@/lib/tokenomics";
import { minOut, parseSlippage, percentOf, summarizeQuote } from "@/lib/trade";
import type { ChartData, LaunchConfig, QuoteResponse } from "@/lib/types";
import { urlError, HOSTS } from "@/lib/validate";

afterEach(() => vi.unstubAllGlobals());

function mockFetch(handler: (url: string, init: RequestInit) => { status?: number; body: unknown }) {
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    const r = handler(url, init);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

const quote: QuoteResponse = {
  mint: "m", side: "buy", source: "on_chain", grossSol: "1000000000", netSol: "992500000", tokenAmount: "40000000000000",
  platformFee: "5000000", creatorFee: "2500000", after: { virtualSol: "1", virtualToken: "1", realSol: "1", realToken: "1" },
  graduated: false, minOut: "39600000000000", priceImpactPct: 8.1,
};

describe("ticker", () => {
  it("appends TURE and uppercases", () => {
    expect(previewTicker("catz").final).toBe("CATZTURE");
    expect(sanitizeBaseTicker("ca-tz 9!")).toBe("CATZ9");
    expect(sanitizeBaseTicker("abcdefghij")).toBe("ABCDEF");
  });
  it("rejects empty and invalid bases", () => {
    expect(previewTicker("").final).toBeNull();
    expect(previewTicker("TOOLONG").error).toMatch(/too long/);
    expect(previewTicker("A-B").error).toMatch(/A-Z/);
  });
});

describe("format", () => {
  it("parses and prints units exactly", () => {
    expect(parseUnits("1.5", 9)).toBe(1_500_000_000n);
    expect(parseUnits(".25", 6)).toBe(250_000n);
    expect(parseUnits("1.0000001", 6)).toBeNull();
    expect(parseUnits("abc", 6)).toBeNull();
    expect(unitsToString(1_500_000_000n, 9)).toBe("1.5");
    expect(unitsToString(-5n, 2)).toBe("-0.05");
  });
  it("formats display values", () => {
    expect(formatSol(75_000_000_000n)).toBe("75 SOL");
    expect(formatSol(5000n)).toBe("0.000005 SOL");
    expect(formatTokens(1_000_000_000_000_000n, 6)).toBe("1.00B");
    expect(formatBps(50)).toBe("0.5%");
    expect(formatBps(25)).toBe("0.25%");
    expect(formatPrice("0.0000000234375")).toBe("0.00000002344");
    expect(shortAddress("7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC")).toBe("7YdD…K7oC");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("trade math", () => {
  it("handles slippage and percentages", () => {
    expect(parseSlippage("1.5")).toBe(150);
    expect(parseSlippage("51")).toBeNull();
    expect(parseSlippage("")).toBeNull();
    expect(minOut(1000n, 100)).toBe(990n);
    expect(percentOf(1000n, 25)).toBe(250n);
    expect(percentOf(999n, 100)).toBe(999n);
  });
  it("summarizes fees", () => {
    const s = summarizeQuote(quote, { decimals: 6, ticker: "CATZTURE", slippageBps: 100, platformFeeBps: 50, creatorFeeBps: 25, input: 1_000_000_000n });
    expect(s.platformFee).toBe("0.005 SOL (0.5%)");
    expect(s.creatorFee).toBe("0.0025 SOL (0.25%)");
    expect(s.networkFee).toBe("0.000005 SOL");
    expect(s.totalFees).toBe("0.007505 SOL");
    expect(s.slippage).toBe("1%");
    expect(s.minReceived).toBe("39,600,000 CATZTURE");
    expect(s.priceImpact).toBe("8.10%");
    expect(s.capped).toBe(false);
  });
  it("flags capped buys", () => {
    const s = summarizeQuote(quote, { decimals: 6, ticker: "X", slippageBps: 100, platformFeeBps: 50, creatorFeeBps: 25, input: 2_000_000_000n });
    expect(s.capped).toBe(true);
  });
});

describe("tokenomics", () => {
  const cfg = {
    ticker: { suffix: "TURE", maxBaseLength: 6, pattern: "" },
    defaults: { decimals: 6, totalSupply: "1000000000000000", curveAllocation: "800000000000000", creatorFeeEnabled: true },
    limits: { minDecimals: 6, maxDecimals: 9, minTotalSupply: "1000000000000", maxTotalSupply: "1000000000000000000", minCurveAllocationBps: "7000", maxCurveAllocationBps: "8500", creatorAllocationSupported: false },
    fees: { platformFeeBps: 50, creatorFeeBps: 25, launchFee: "0" }, graduationThreshold: "75000000000", paused: false, destinations: [],
  } satisfies LaunchConfig;
  it("computes the default curve", () => {
    const r = computeTokenomics({ supply: "1000000000", decimals: 6, curvePct: 80, creatorFeeEnabled: false }, cfg);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.reserves.virtualSol).toBe(25_000_000_000n);
    expect(r.curve + r.migration).toBe(r.supply);
    expect(r.creatorFeeBps).toBe(0);
  });
  it("rejects out-of-range values", () => {
    expect(computeTokenomics({ supply: "1", decimals: 6, curvePct: 80, creatorFeeEnabled: true }, cfg).ok).toBe(false);
    expect(computeTokenomics({ supply: "1000000000", decimals: 6, curvePct: 90, creatorFeeEnabled: true }, cfg).ok).toBe(false);
  });
});

describe("chart data", () => {
  it("lists all timeframes and groups markers into buckets", () => {
    expect(TIMEFRAMES.map((t) => t[1])).toEqual(["5m", "15m", "1h", "4h", "24h", "7d", "All"]);
    const d: ChartData = { mint: "m", timeframe: "1h", bucketSeconds: 60, from: null, to: "", state: "ok", tradeCount: 3, source: "indexed_trades", priceChangePct: 1,
      candles: [{ time: 120, open: 1, high: 2, low: 1, close: 2, marketCap: "2000000000", volume: "3000000000", buyVolume: "2000000000", sellVolume: "1000000000", buys: 2, sells: 1 }],
      markers: [
        { time: 121, side: "BUY", price: 1, sol: "1000000000", tokens: "1", trader: "a", signature: "s1" },
        { time: 130, side: "BUY", price: 1, sol: "1000000000", tokens: "1", trader: "b", signature: "s2" },
        { time: 150, side: "SELL", price: 1, sol: "1000000000", tokens: "1", trader: "a", signature: "s3" },
      ] };
    const s = chartSeries(d, "mcap");
    expect(s.mcap[0].value).toBe(2);
    expect(s.markers).toHaveLength(2);
    expect(s.markers[0]).toMatchObject({ time: 120, side: "BUY", count: 2, sol: 2 });
    expect(pricePrecision([2.3e-8]).precision).toBe(11);
  });
});

describe("api client", () => {
  it("builds URLs without empty params", () => {
    expect(apiUrl("/api/tokens", { filter: "new", q: "", page: 2, x: undefined }, "http://h")).toBe("http://h/api/tokens?filter=new&page=2");
  });
  it("knows all nine filters", () => {
    expect(FILTERS).toHaveLength(9);
    expect(isFilter("almost_graduating")).toBe(true);
    expect(isFilter("nope")).toBe(false);
  });
  it("sends auth and JSON", async () => {
    const f = mockFetch(() => ({ body: { id: "1", status: "OPEN" } }));
    await api.report({ mint: "abc", reason: "scam" }, "tok");
    const [url, init] = f.mock.calls[0];
    expect(url).toMatch(/\/api\/reports$/);
    expect((init.headers as any).authorization).toBe("Bearer tok");
    expect(init.body).toBe(JSON.stringify({ mint: "abc", reason: "scam" }));
  });
  it("maps API errors", async () => {
    mockFetch(() => ({ status: 400, body: { error: { code: "validation_error", message: "Invalid request", details: [{ path: "name", message: "Required" }] } } }));
    const e: any = await request("/x").catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe("validation_error");
    expect(errorMessage(e)).toBe("name: Required");
  });
  it("maps network failures", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    await expect(api.stats()).rejects.toMatchObject({ code: "network_error" });
  });
  it("polls launch verification until confirmed", async () => {
    let n = 0;
    mockFetch(() => (++n < 3 ? { status: 202, body: { status: "pending", signature: "s" } } : { body: { status: "confirmed", signature: "s", mint: "m" } }));
    const r = await waitForLaunch("s", "m", { delayMs: 1 });
    expect(r.status).toBe("confirmed");
    expect(n).toBe(3);
  });
  it("stops polling on a failed launch", async () => {
    mockFetch(() => ({ status: 400, body: { error: { code: "transaction_failed", message: "failed" } } }));
    await expect(waitForLaunch("s", "m", { delayMs: 1 })).rejects.toMatchObject({ code: "transaction_failed" });
  });
});

describe("session", () => {
  it("signs the nonce message and stores the session", async () => {
    const wallet = Keypair.generate().publicKey.toBase58();
    const nonce = "a".repeat(32);
    const sig = new Uint8Array(64).fill(7);
    const f = mockFetch((url) => url.endsWith("/nonce")
      ? { body: { nonce, message: "Sign in Nonce: " + nonce, expiresAt: "" } }
      : { body: { token: "t", wallet, role: "user", expiresAt: new Date(Date.now() + 3600_000).toISOString() } });
    const sign = vi.fn(async () => sig);
    const s = await signIn(wallet, sign);
    expect(s.token).toBe("t");
    expect(JSON.parse(String(f.mock.calls[1][1].body)).signature).toBe(bs58.encode(sig));
    expect(loadSession(wallet)?.token).toBe("t");
    expect(loadSession("other")).toBeNull();
    saveSession(null);
    expect(loadSession(wallet)).toBeNull();
  });
});

describe("chain helpers", () => {
  const trader = Keypair.generate();
  const mint = Keypair.generate();
  const vtx = (ixs: any[], payer = trader.publicKey) => new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: PublicKey.default.toBase58(), instructions: ixs }).compileToV0Message());

  it("encodes buy and sell instructions from the IDL", () => {
    const ix = tradeInstruction("buy", trader.publicKey, mint.publicKey, 1_000_000_000n, 42n);
    expect(ix.programId.equals(programId())).toBe(true);
    expect([...ix.data.subarray(0, 8)]).toEqual([102, 6, 61, 18, 1, 218, 235, 234]);
    expect(ix.data.readBigUInt64LE(8)).toBe(1_000_000_000n);
    expect(ix.data.readBigUInt64LE(16)).toBe(42n);
    expect(ix.keys).toHaveLength(11);
    expect(ix.keys[0]).toMatchObject({ isSigner: true, isWritable: true });
    expect(ix.keys[2].pubkey.equals(pdas.curve(mint.publicKey))).toBe(true);
    expect(ix.keys[7].pubkey.equals(associatedTokenAddress(mint.publicKey, trader.publicKey))).toBe(true);
    expect([...tradeInstruction("sell", trader.publicKey, mint.publicKey, 1n, 0n).data.subarray(0, 8)]).toEqual([51, 230, 133, 164, 1, 127, 131, 173]);
    expect(claimCreatorFeesInstruction(trader.publicKey, mint.publicKey, "CATZTURE").keys).toHaveLength(5);
  });

  it("inspects prepared transactions", () => {
    const ix = tradeInstruction("buy", trader.publicKey, mint.publicKey, 1n, 0n);
    const tx = vtx([ComputeBudgetProgram.setComputeUnitLimit({ units: 1000 }), ix]);
    const round = decodeTransaction(Buffer.from(tx.serialize()).toString("base64"));
    expect(() => inspectPrepared(round, { payer: trader.publicKey.toBase58(), instruction: "buy", mustInclude: [mint.publicKey.toBase58()] })).not.toThrow();
    expect(() => inspectPrepared(round, { payer: trader.publicKey.toBase58(), instruction: "create_launch" })).toThrow(/unexpected instruction/);
    expect(() => inspectPrepared(round, { payer: mint.publicKey.toBase58(), instruction: "buy" })).toThrow(/fee payer/);
    const evil = vtx([ix, SystemProgram.transfer({ fromPubkey: trader.publicKey, toPubkey: mint.publicKey, lamports: 1 })]);
    expect(() => inspectPrepared(evil, { payer: trader.publicKey.toBase58(), instruction: "buy" })).toThrow(/unexpected program/);
    const pricey = vtx([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000_000_000 }), ix]);
    expect(() => inspectPrepared(pricey, { payer: trader.publicKey.toBase58(), instruction: "buy" })).toThrow(/priority fee/);
    const fair = vtx([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }), ix]);
    expect(() => inspectPrepared(fair, { payer: trader.publicKey.toBase58(), instruction: "buy" })).not.toThrow();
  });

  const raw = (name: string, body: Buffer, accounts: Record<string, PublicKey> = {}) => {
    const d = idl.instructions.find((i) => i.name === name)!;
    const keys = d.accounts.map((a: any) => ({ pubkey: accounts[a.name] ?? (a.address ? new PublicKey(a.address) : programId()), isSigner: !!a.signer, isWritable: !!a.writable }));
    return new TransactionInstruction({ programId: programId(), keys, data: Buffer.concat([Buffer.from(d.discriminator), body]) });
  };
  const le = (v: bigint | number, n: number) => { const b = Buffer.alloc(n); if (n === 8) b.writeBigUInt64LE(BigInt(v)); else if (n === 4) b.writeUInt32LE(Number(v)); else if (n === 2) b.writeUInt16LE(Number(v)); else b[0] = Number(v); return b; };
  const str = (s: string) => Buffer.concat([le(Buffer.byteLength(s), 4), Buffer.from(s)]);

  it("verifies the arguments of a prepared launch", () => {
    const want = { name: "Catz", baseTicker: "CATZ", uri: "https://example.com/m.json", destination: "Raydium" as const, totalSupply: 10n ** 15n, decimals: 6, curveAllocation: 8n * 10n ** 14n, creatorFeeEnabled: true };
    const body = Buffer.concat([str(want.name), str(want.baseTicker), str(want.uri), le(1, 1), le(want.totalSupply, 8), le(6, 1), le(want.curveAllocation, 8), le(1, 1)]);
    const call = inspectPrepared(vtx([raw("create_launch", body, { creator: trader.publicKey, mint: mint.publicKey })]), { payer: trader.publicKey.toBase58(), instruction: "create_launch" });
    expect(call.account("mint")).toBe(mint.publicKey.toBase58());
    expect(() => verifyLaunchArgs(call.args, want)).not.toThrow();
    expect(() => verifyLaunchArgs(call.args, { ...want, destination: "Meteora" })).toThrow(/doesn't match/);
    expect(() => verifyLaunchArgs(call.args, { ...want, totalSupply: 1n })).toThrow(/doesn't match/);
    expect(() => verifyLaunchArgs(call.args.subarray(0, 20), want)).toThrow(/malformed/);
    expect(cleanLaunchName("  Ca\u200Btz ")).toBe("Catz");
  });

  it("verifies the arguments of a prepared config update", () => {
    const recipient = Keypair.generate().publicKey;
    const want = { feeRecipient: recipient.toBase58(), platformFeeBps: 50, creatorFeeBps: 25, graduationThreshold: 75_000_000_000n, paused: false };
    const body = Buffer.concat([recipient.toBuffer(), le(50, 2), le(25, 2), le(want.graduationThreshold, 8), le(0, 1)]);
    const prep = (b: Buffer, extra: Record<string, PublicKey> = {}) => inspectPrepared(vtx([raw("update_config", b, { admin: trader.publicKey, config: mint.publicKey, ...extra })]), { payer: trader.publicKey.toBase58(), instruction: "update_config" });
    const ok = prep(Buffer.concat([body, le(0, 1)]));
    expect(() => verifyConfigArgs(ok, want)).not.toThrow();
    expect(() => verifyConfigArgs(ok, { ...want, feeRecipient: trader.publicKey.toBase58() })).toThrow(/doesn't match/);
    expect(() => verifyConfigArgs(prep(Buffer.concat([body, le(1, 1), mint.publicKey.toBuffer()])), want)).toThrow(/doesn't match/);
    expect(() => verifyConfigArgs(prep(Buffer.concat([body, le(0, 1)]), { raydium_amm_config: recipient }), want)).toThrow(/doesn't match/);
  });

  it("includes the Metaplex metadata fee in the launch estimate", async () => {
    const c = await estimateLaunchCost({ getMinimumBalanceForRentExemption: async (n: number) => (n + 128) * 2575 } as any);
    expect(c.metadataFee).toBe(10_000_000n);
    expect(c.total).toBe(15_672_425n);
  });

  it("classifies wallet and program errors", () => {
    expect(isRejection({ code: 4001 })).toBe(true);
    expect(isRejection(new Error("User rejected the request."))).toBe(true);
    expect(isRejection(new Error("boom"))).toBe(false);
    expect(walletErrorMessage({ name: "WalletNotReadyError" })).toMatch(/isn't installed/);
    expect(programError({ InstructionError: [1, { Custom: 6018 }] })).toBe("Slippage limit exceeded");
    expect(programError("custom program error: 0x1779")).toBe("Ticker is already taken");
  });

  const conn = (status: any, height = 1) => ({
    sendRawTransaction: vi.fn(async () => "sig"),
    getSignatureStatuses: vi.fn(async () => ({ value: [status] })),
    getBlockHeight: vi.fn(async () => height),
  }) as any;
  const signer = { signTransaction: async (t: any) => { t.sign([trader]); return t; } };

  it("reports pending then confirmed only after confirmation", async () => {
    const states: TxState[] = [];
    const verify = vi.fn(async () => { expect(states.at(-1)?.status).toBe("pending"); });
    const r = await signAndSend({ conn: conn({ err: null, confirmationStatus: "confirmed" }), signer, tx: vtx([tradeInstruction("buy", trader.publicKey, mint.publicKey, 1n, 0n)]), lastValidBlockHeight: 10, onState: (s) => states.push(s), verify, intervalMs: 1 });
    expect(states.map((s) => s.status)).toEqual(["signing", "pending", "confirmed"]);
    expect(r.signature).toBe("sig");
    expect(verify).toHaveBeenCalledWith("sig");
  });
  it("reports rejection, failure and expiry", async () => {
    const mk = () => vtx([tradeInstruction("buy", trader.publicKey, mint.publicKey, 1n, 0n)]);
    const rej = await signAndSend({ conn: conn(null), signer: { signTransaction: async () => { throw new Error("User rejected the request."); } }, tx: mk(), lastValidBlockHeight: 10, onState: () => {} });
    expect(rej.status).toBe("rejected");
    const fail = await signAndSend({ conn: conn({ err: { InstructionError: [0, { Custom: 6018 }] } }), signer, tx: mk(), lastValidBlockHeight: 10, onState: () => {}, intervalMs: 1 });
    expect(fail).toMatchObject({ status: "failed", message: "Slippage limit exceeded" });
    const exp = await signAndSend({ conn: conn(null, 11), signer, tx: mk(), lastValidBlockHeight: 10, onState: () => {}, intervalMs: 1 });
    expect(exp.status).toBe("failed");
    expect(exp.message).toMatch(/expired/);
  });
});

describe("config and validation", () => {
  it("detects networks and builds explorer links", () => {
    expect(parseNetwork("mainnet")).toBe("mainnet-beta");
    expect(parseNetwork(undefined)).toBe("devnet");
    expect(networkFromGenesis("EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG")).toBe("devnet");
    expect(networkFromGenesis("5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d")).toBe("mainnet-beta");
    expect(explorerUrl("tx", "abc", "devnet")).toBe("https://explorer.solana.com/tx/abc?cluster=devnet");
    expect(explorerUrl("tx", "abc", "mainnet-beta")).toBe("https://explorer.solana.com/tx/abc");
    expect(dexUrl("Meteora", "pool", "mint", "mainnet-beta")).toBe("https://app.meteora.ag/dammv2/pool");
    expect(dexUrl("Raydium", "pool", "mint", "mainnet-beta")).toBe("https://raydium.io/swap/?inputMint=sol&outputMint=mint");
  });
  it("validates the public Solana environment", () => {
    expect(checkPublicEnv({})).toEqual([]);
    expect(checkPublicEnv({ NEXT_PUBLIC_SOLANA_NETWORK: "devnet", NEXT_PUBLIC_SOLANA_RPC_URL: "https://api.devnet.solana.com" })).toEqual([]);
    expect(checkPublicEnv({ NEXT_PUBLIC_SOLANA_NETWORK: "mainet" })).toHaveLength(1);
    expect(checkPublicEnv({ NEXT_PUBLIC_SOLANA_NETWORK: "devnet", NEXT_PUBLIC_SOLANA_CLUSTER: "mainnet-beta" })).toHaveLength(1);
    expect(checkPublicEnv({ NEXT_PUBLIC_FUTURE_LAUNCHPAD_PROGRAM_ID: "a", NEXT_PUBLIC_PROGRAM_ID: "b" })).toHaveLength(1);
    const main = { NEXT_PUBLIC_SOLANA_CLUSTER: "mainnet", NEXT_PUBLIC_BACKEND_URL: "https://api.futurelaunch.live" };
    expect(checkPublicEnv(main)).toHaveLength(1);
    expect(checkPublicEnv({ ...main, NEXT_PUBLIC_SOLANA_RPC_URL: "https://api.devnet.solana.com" })).toHaveLength(1);
    expect(checkPublicEnv({ ...main, NEXT_PUBLIC_SOLANA_RPC_URL: "https://api.mainnet-beta.solana.com" })).toHaveLength(1);
    expect(checkPublicEnv({ ...main, NEXT_PUBLIC_SOLANA_RPC_URL: "https://rpc.example.com" })).toEqual([]);
  });
  it("validates social URLs", () => {
    expect(urlError("https://x.com/a", HOSTS.twitter)).toBeNull();
    expect(urlError("https://evil.com/a", HOSTS.twitter)).toMatch(/x.com/);
    expect(urlError("nope")).toMatch(/https/);
  });
});
