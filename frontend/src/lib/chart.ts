import { lamportsToSol } from "./format";
import type { ChartData, Timeframe } from "./types";

export const TIMEFRAMES: readonly (readonly [Timeframe, string])[] = [["5m", "5m"], ["15m", "15m"], ["1h", "1h"], ["4h", "4h"], ["24h", "24h"], ["7d", "7d"], ["all", "All"]];
export type ChartMode = "price" | "mcap";

export function chartSeries(d: ChartData, mode: ChartMode) {
  const candles = d.candles.map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close }));
  const mcap = d.candles.map((c) => ({ time: c.time, value: lamportsToSol(c.marketCap) }));
  const volume = d.candles.map((c) => {
    const b = lamportsToSol(c.buyVolume), s = lamportsToSol(c.sellVolume);
    return { time: c.time, value: lamportsToSol(c.volume), buy: b, sell: s };
  });
  const seen = new Map<string, { time: number; side: "BUY" | "SELL"; count: number; sol: number }>();
  const bucket = Math.max(1, d.bucketSeconds);
  for (const m of d.markers) {
    const t = Math.floor(m.time / bucket) * bucket;
    const k = t + m.side;
    const cur = seen.get(k) ?? { time: t, side: m.side, count: 0, sol: 0 };
    cur.count++; cur.sol += lamportsToSol(m.sol);
    seen.set(k, cur);
  }
  const times = new Set(d.candles.map((c) => c.time));
  const markers = [...seen.values()].filter((m) => times.has(m.time)).sort((a, b) => a.time - b.time);
  return { mode, candles, mcap, volume, markers };
}

export function pricePrecision(values: number[]) {
  const min = Math.min(...values.filter((v) => v > 0));
  if (!Number.isFinite(min)) return { precision: 4, minMove: 0.0001 };
  const precision = Math.min(16, Math.max(2, Math.ceil(-Math.log10(min)) + 3));
  return { precision, minMove: 10 ** -precision };
}
