import { INDEXER_ID, toBig, type Db } from "@future/core";

export async function platformStats(db: Db) {
  const day = new Date(Date.now() - 86_400_000);
  const [byStatus, totals, day24, fees, users, creators, pools, state, cfg] = await Promise.all([
    db.token.groupBy({ by: ["status"], _count: true }),
    db.token.aggregate({ _sum: { volume: true, liquidity: true, tradeCount: true, buyCount: true, sellCount: true, marketCap: true } }),
    db.trade.aggregate({ where: { timestamp: { gte: day } }, _sum: { grossSol: true }, _count: true }),
    db.platformFee.groupBy({ by: ["kind"], _sum: { amount: true } }),
    db.trade.groupBy({ by: ["traderId"] }).then((r) => r.length),
    db.token.groupBy({ by: ["creatorId"] }).then((r) => r.length),
    db.liquidityPool.groupBy({ by: ["destination"], _count: true }),
    db.indexerState.findUnique({ where: { id: INDEXER_ID } }),
    db.protocolConfig.findUnique({ where: { id: INDEXER_ID } }),
  ]);
  const s = Object.fromEntries(byStatus.map((x) => [x.status, x._count])) as Record<string, number>;
  const f = Object.fromEntries(fees.map((x) => [x.kind, toBig(x._sum.amount)])) as Record<string, bigint>;
  return {
    totalLaunches: byStatus.reduce((a, x) => a + x._count, 0),
    activeTokens: s.Active ?? 0, graduatedTokens: s.Graduated ?? 0,
    migrating: (s.MigrationPending ?? 0) + (s.Graduating ?? 0), failedMigrations: s.MigrationFailed ?? 0,
    totalVolume: toBig(totals._sum.volume), volume24h: toBig(day24._sum.grossSol),
    totalTrades: totals._sum.tradeCount ?? 0, trades24h: day24._count, buys: totals._sum.buyCount ?? 0, sells: totals._sum.sellCount ?? 0,
    totalLiquidity: toBig(totals._sum.liquidity), totalMarketCap: toBig(totals._sum.marketCap),
    platformFees: f.PLATFORM ?? 0n, creatorFees: f.CREATOR ?? 0n, platformFeesClaimed: f.PLATFORM_CLAIM ?? 0n,
    uniqueTraders: users, creators,
    pools: Object.fromEntries(pools.map((p) => [p.destination, p._count])),
    config: cfg && { platformFeeBps: cfg.platformFeeBps, creatorFeeBps: cfg.creatorFeeBps, graduationThreshold: cfg.graduationThreshold, paused: cfg.paused, onChainLaunches: cfg.totalLaunches },
    indexer: { lastSlot: state?.lastSlot ?? 0n, reconciledAt: state?.reconciledAt ?? null, heartbeatAt: state?.heartbeatAt ?? null },
    source: "indexed_on_chain_data",
  };
}
