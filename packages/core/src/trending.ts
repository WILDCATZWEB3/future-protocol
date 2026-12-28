export interface TrendTrade { trader: string; side: "BUY" | "SELL"; sol: bigint; timestamp: Date; price: number }
export interface TrendInput { trades: TrendTrade[]; liquidity: bigint; newHolders: number; creator?: string; now?: Date; windowMs?: number }

export const TRENDING_WINDOW_MS = 24 * 3600 * 1000;
export const TRENDING_WEIGHTS = { uniqueTraders: 0.3, volume: 0.2, activity: 0.15, sustained: 0.15, holderGrowth: 0.1, liquidity: 0.05, momentum: 0.05 };
const MIN_TRADE = 1_000_000n; // 0.001 SOL dust filter
const WALLET_CAP = 2; // SOL
const sat = (x: number, k: number) => (x <= 0 ? 0 : x / (x + k));

/**
 * Composite score in [0, 100]. Each wallet's volume is capped, round-trip
 * (wash) volume is discounted, dust is ignored and the creator's own trades
 * do not count. A token needs at least two independent traders to score.
 */
export function trendingScore(input: TrendInput) {
  const now = input.now ?? new Date();
  const windowMs = input.windowMs ?? TRENDING_WINDOW_MS;
  const start = now.getTime() - windowMs;
  const trades = input.trades.filter((t) => t.timestamp.getTime() >= start && t.timestamp <= now && t.sol >= MIN_TRADE && t.trader !== input.creator)
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const wallets = new Map<string, { buy: number; sell: number; n: number }>();
  const buckets = new Set<number>();
  const bucketMs = windowMs / 24;
  for (const t of trades) {
    const w = wallets.get(t.trader) ?? { buy: 0, sell: 0, n: 0 };
    const sol = Number(t.sol) / 1e9;
    if (t.side === "BUY") w.buy += sol; else w.sell += sol;
    w.n++;
    wallets.set(t.trader, w);
    buckets.add(Math.floor((t.timestamp.getTime() - start) / bucketMs));
  }
  let volume = 0, activity = 0, buyers = 0, sellers = 0;
  for (const w of wallets.values()) {
    const total = w.buy + w.sell;
    const wash = Math.min(w.buy, w.sell) * 2;
    volume += Math.min(WALLET_CAP, total - wash * 0.75);
    activity += Math.min(w.n, 5);
    if (w.buy > 0) buyers++;
    if (w.sell > 0) sellers++;
  }
  const unique = wallets.size;
  const momentum = trades.length > 1 && trades[0].price > 0 ? Math.max(-1, Math.min(1, (trades[trades.length - 1].price - trades[0].price) / trades[0].price)) : 0;
  const components = {
    uniqueTraders: sat(unique, 20),
    volume: sat(volume, 20),
    activity: sat(activity, 60),
    sustained: sat(buckets.size, 6),
    holderGrowth: sat(Math.min(input.newHolders, buyers), 15),
    liquidity: sat(Number(input.liquidity) / 1e9, 30),
    momentum: (momentum + 1) / 2,
  };
  if (unique < 2) return { score: 0, components, uniqueTraders: unique, uniqueBuyers: buyers, uniqueSellers: sellers, adjustedVolumeSol: volume };
  let score = 0;
  for (const [k, w] of Object.entries(TRENDING_WEIGHTS)) score += w * components[k as keyof typeof components];
  // Dampen tokens driven by only a handful of wallets.
  score *= Math.min(1, unique / 5);
  return { score: Math.round(score * 10000) / 100, components, uniqueTraders: unique, uniqueBuyers: buyers, uniqueSellers: sellers, adjustedVolumeSol: volume };
}
