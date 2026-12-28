export const TIMEFRAMES = {
  "5m": { range: 5 * 60, bucket: 10 },
  "15m": { range: 15 * 60, bucket: 30 },
  "1h": { range: 3600, bucket: 60 },
  "4h": { range: 4 * 3600, bucket: 300 },
  "24h": { range: 86400, bucket: 900 },
  "7d": { range: 7 * 86400, bucket: 7200 },
  all: { range: null, bucket: 0 },
} as const;
export type Timeframe = keyof typeof TIMEFRAMES;
export const TIMEFRAME_KEYS = Object.keys(TIMEFRAMES) as [Timeframe, ...Timeframe[]];
export const LIMITED_DATA_TRADES = 3;

export interface ChartTrade { timestamp: Date; price: number; marketCap: bigint; grossSol: bigint; side: "BUY" | "SELL"; signature: string; trader: string; tokenAmount: bigint }
export interface Ohlcv { time: number; open: number; high: number; low: number; close: number; marketCap: string; volume: string; buyVolume: string; sellVolume: string; buys: number; sells: number }

const BUCKETS = [10, 30, 60, 300, 900, 1800, 3600, 7200, 14400, 43200, 86400];
export function bucketFor(tf: Timeframe, spanSeconds: number): number {
  if (tf !== "all") return TIMEFRAMES[tf].bucket;
  return BUCKETS.find((b) => spanSeconds / b <= 200) ?? 86400;
}

/** Builds candles only for buckets that contain trades. Gaps stay empty. */
export function buildChart(trades: ChartTrade[], tf: Timeframe, now = new Date()) {
  const range = TIMEFRAMES[tf].range;
  const from = range ? new Date(now.getTime() - range * 1000) : null;
  const inRange = trades.filter((t) => (!from || t.timestamp >= from) && t.timestamp <= now)
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const span = inRange.length ? (inRange[inRange.length - 1].timestamp.getTime() - inRange[0].timestamp.getTime()) / 1000 : 0;
  const bucket = bucketFor(tf, span);
  const map = new Map<number, { o: number; h: number; l: number; c: number; mc: bigint; bv: bigint; sv: bigint; b: number; s: number }>();
  for (const t of inRange) {
    const k = Math.floor(t.timestamp.getTime() / 1000 / bucket) * bucket;
    let c = map.get(k);
    if (!c) { c = { o: t.price, h: t.price, l: t.price, c: t.price, mc: t.marketCap, bv: 0n, sv: 0n, b: 0, s: 0 }; map.set(k, c); }
    c.h = Math.max(c.h, t.price); c.l = Math.min(c.l, t.price); c.c = t.price; c.mc = t.marketCap;
    if (t.side === "BUY") { c.bv += t.grossSol; c.b++; } else { c.sv += t.grossSol; c.s++; }
  }
  const candles: Ohlcv[] = [...map].map(([time, c]) => ({
    time, open: c.o, high: c.h, low: c.l, close: c.c, marketCap: c.mc.toString(),
    volume: (c.bv + c.sv).toString(), buyVolume: c.bv.toString(), sellVolume: c.sv.toString(), buys: c.b, sells: c.s,
  }));
  const state = inRange.length === 0 ? "empty" : inRange.length < LIMITED_DATA_TRADES || candles.length < 2 ? "limited" : "ok";
  const first = inRange[0], last = inRange[inRange.length - 1];
  return {
    timeframe: tf, bucketSeconds: bucket, from: from?.toISOString() ?? first?.timestamp.toISOString() ?? null, to: now.toISOString(),
    state, tradeCount: inRange.length, source: "indexed_trades" as const,
    priceChangePct: state === "ok" && first.price > 0 ? ((last.price - first.price) / first.price) * 100 : null,
    candles,
    markers: inRange.slice(-100).map((t) => ({
      time: Math.floor(t.timestamp.getTime() / 1000), side: t.side, price: t.price, sol: t.grossSol.toString(),
      tokens: t.tokenAmount.toString(), trader: t.trader, signature: t.signature,
    })),
  };
}
