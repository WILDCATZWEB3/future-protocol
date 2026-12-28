import { formatBps, formatPct, formatSol, formatTokens, toBig } from "./format";
import type { QuoteResponse } from "./types";

export const BUY_PRESETS = ["0.1", "0.5", "1", "5"];
export const SELL_PRESETS = [25, 50, 75, 100];
export const SLIPPAGE_PRESETS = [50, 100, 300, 500];
export const MAX_SLIPPAGE_BPS = 5000;
export const NETWORK_FEE_LAMPORTS = 5_000n;

export function percentOf(balance: bigint, pct: number): bigint {
  if (pct >= 100) return balance;
  if (pct <= 0) return 0n;
  return (balance * BigInt(Math.round(pct * 100))) / 10_000n;
}

export function parseSlippage(input: string): number | null {
  const n = Number(input);
  if (input.trim() === "" || !Number.isFinite(n) || n < 0) return null;
  const bps = Math.round(n * 100);
  return bps > MAX_SLIPPAGE_BPS ? null : bps;
}

export function minOut(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(10_000 - slippageBps)) / 10_000n;
}

/** Rejects a quote whose minimum output doesn't follow from the chosen slippage. */
export function checkedMinOut(q: QuoteResponse, side: "buy" | "sell", mint: string, slippageBps: number): bigint {
  const out = toBig(side === "buy" ? q.tokenAmount : q.netSol);
  const shown = toBig(q.minOut);
  if (q.side !== side || q.mint !== mint || shown !== minOut(out, slippageBps)) throw new Error("This quote doesn't match your slippage setting. Refresh and try again.");
  return shown;
}

export interface QuoteSummary {
  receive: string; minReceived: string; priceImpact: string; slippage: string;
  platformFee: string; creatorFee: string; networkFee: string; totalFees: string;
  spent: string; capped: boolean; highImpact: boolean;
}

export function summarizeQuote(q: QuoteResponse, o: { decimals: number; ticker: string; slippageBps: number; platformFeeBps: number; creatorFeeBps: number; input: bigint; networkFee?: bigint }): QuoteSummary {
  const buy = q.side === "buy";
  const out = toBig(buy ? q.tokenAmount : q.netSol);
  const fmtOut = (v: bigint) => (buy ? formatTokens(v, o.decimals, true) + " " + o.ticker : formatSol(v, { digits: 6 }));
  const net = o.networkFee ?? NETWORK_FEE_LAMPORTS;
  const platform = toBig(q.platformFee), creator = toBig(q.creatorFee);
  const fee = (v: bigint) => formatSol(v, { digits: 9 });
  return {
    receive: fmtOut(out),
    minReceived: fmtOut(toBig(q.minOut)),
    priceImpact: formatPct(Math.abs(q.priceImpactPct)),
    slippage: formatBps(o.slippageBps),
    platformFee: fee(platform) + " (" + formatBps(o.platformFeeBps) + ")",
    creatorFee: fee(creator) + " (" + formatBps(o.creatorFeeBps) + ")",
    networkFee: fee(net),
    totalFees: fee(platform + creator + net),
    spent: buy ? formatSol(q.grossSol, { digits: 9 }) : formatTokens(q.tokenAmount, o.decimals, true) + " " + o.ticker,
    capped: buy && toBig(q.grossSol) < o.input,
    highImpact: Math.abs(q.priceImpactPct) >= 10,
  };
}

export const QUOTE_ERRORS: Record<string, string> = {
  ZeroAmount: "Enter an amount greater than zero.",
  ZeroOutput: "That amount is too small to trade.",
  InsufficientReserves: "The curve doesn't hold enough reserves for this trade.",
  CurveNotActive: "This curve is no longer trading.",
  MathOverflow: "That amount is out of range.",
};
