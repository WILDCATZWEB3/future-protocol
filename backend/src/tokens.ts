import { z } from "zod";
import { cleanText, isPubkey, Prisma, toBig } from "@future/core";
import { explorer, type Ctx } from "./context";
import { notFound, page, pagination, skip } from "./http";

export const FILTERS = ["new", "trending", "most_bought", "most_sold", "highest_volume", "highest_mcap", "almost_graduating", "graduated", "recently_active"] as const;
export type Filter = (typeof FILTERS)[number];
export const ALMOST_GRADUATING_BPS = 7_500;

export const listQuery = pagination.extend({
  filter: z.enum(FILTERS).default("new"),
  q: z.string().max(64).optional(),
  search: z.string().max(64).optional(),
  destination: z.enum(["Meteora", "Raydium"]).optional(),
});

export const tokenInclude = {
  metadata: true,
  creator: { select: { wallet: true, profile: { select: { username: true, avatarUrl: true } } } },
} satisfies Prisma.TokenInclude;
type TokenRow = Prisma.TokenGetPayload<{ include: typeof tokenInclude }>;

export function tokenView(ctx: Ctx, t: TokenRow) {
  const m = t.metadata;
  return {
    mint: t.mint, name: t.name, ticker: t.ticker, symbol: t.ticker, image: m?.imageUrl ?? null, description: m?.description ?? null,
    status: t.status, graduationDestination: t.destination, decimals: t.decimals, totalSupply: t.totalSupply, circulatingSupply: t.circulatingSupply,
    price: t.price, marketCap: t.marketCap, liquidity: t.liquidity, volume: t.volume, buyVolume: t.buyVolume, sellVolume: t.sellVolume,
    buys: t.buyCount, sells: t.sellCount, trades: t.tradeCount, holders: t.holderCount, progressBps: t.progressBps,
    trendingScore: t.trendingScore, launchedAt: t.launchedAt, lastTradeAt: t.lastTradeAt, graduatedAt: t.graduatedAt,
    launchSignature: t.launchSignature,
    creator: { wallet: t.creator.wallet, username: t.creator.profile?.username ?? null, avatarUrl: t.creator.profile?.avatarUrl ?? null },
    links: { website: m?.website ?? null, twitter: m?.twitter ?? null, telegram: m?.telegram ?? null, social: m?.socialLinks ?? [] },
    explorerUrl: explorer(ctx.env, "address", t.mint),
  };
}

export function filterSpec(f: Filter): { where: Prisma.TokenWhereInput; orderBy: Prisma.TokenOrderByWithRelationInput[] } {
  const tb: Prisma.TokenOrderByWithRelationInput = { id: "asc" };
  switch (f) {
    case "new": return { where: {}, orderBy: [{ launchedAt: "desc" }, { launchSlot: "desc" }, tb] };
    case "trending": return { where: { trendingScore: { gt: 0 } }, orderBy: [{ trendingScore: "desc" }, tb] };
    case "most_bought": return { where: { buyCount: { gt: 0 } }, orderBy: [{ buyVolume: "desc" }, tb] };
    case "most_sold": return { where: { sellCount: { gt: 0 } }, orderBy: [{ sellVolume: "desc" }, tb] };
    case "highest_volume": return { where: {}, orderBy: [{ volume: "desc" }, tb] };
    case "highest_mcap": return { where: {}, orderBy: [{ marketCap: "desc" }, tb] };
    case "almost_graduating": return { where: { status: "Active", progressBps: { gte: ALMOST_GRADUATING_BPS } }, orderBy: [{ progressBps: "desc" }, tb] };
    case "graduated": return { where: { status: "Graduated" }, orderBy: [{ graduatedAt: { sort: "desc", nulls: "last" } }, tb] };
    case "recently_active": return { where: { lastTradeAt: { not: null } }, orderBy: [{ lastTradeAt: "desc" }, tb] };
  }
}

export async function listTokens(ctx: Ctx, q: z.infer<typeof listQuery>) {
  const spec = filterSpec(q.filter);
  const and: Prisma.TokenWhereInput[] = [{ hidden: false }, spec.where];
  if (q.destination) and.push({ destination: q.destination });
  const term = cleanText(q.q ?? q.search ?? "", 64).replace(/^\$/, "");
  if (term) {
    and.push(isPubkey(term) ? { mint: term } : { OR: [
      { name: { contains: term, mode: "insensitive" } }, { ticker: { contains: term, mode: "insensitive" } }, { mint: { startsWith: term } },
    ] });
  }
  const where = { AND: and };
  const [rows, total] = await Promise.all([
    ctx.db.token.findMany({ where, orderBy: spec.orderBy, skip: skip(q), take: q.limit, include: tokenInclude }),
    ctx.db.token.count({ where }),
  ]);
  return { filter: q.filter, ...page(rows.map((r) => tokenView(ctx, r)), total, q) };
}

export async function findToken(ctx: Ctx, mint: string) {
  const t = await ctx.db.token.findUnique({ where: { mint }, include: { ...tokenInclude, curve: true, launchConfig: true, pool: true, graduation: true } });
  if (!t || t.hidden) throw notFound("Token");
  return t;
}

export function tokenDetail(ctx: Ctx, t: Awaited<ReturnType<typeof findToken>>) {
  const c = t.curve!, l = t.launchConfig!;
  return {
    ...tokenView(ctx, t),
    metadataUri: t.metadata?.uri ?? null,
    curve: {
      address: c.address, curveVault: c.curveVault, solVault: c.solVault, status: c.status,
      virtualSol: c.virtualSol, virtualToken: c.virtualToken, realSol: c.realSol, realToken: c.realToken,
      graduationThreshold: c.graduationThreshold, progressBps: c.progressBps, feesCollected: c.feesCollected, lastSlot: c.lastSlot,
    },
    launchConfig: {
      destination: l.destination, totalSupply: l.totalSupply, decimals: l.decimals, curveAllocation: l.curveAllocation,
      migrationAllocation: l.migrationAllocation, graduationThreshold: l.graduationThreshold, platformFeeBps: l.platformFeeBps,
      creatorFeeBps: l.creatorFeeBps, tickerRegistry: l.tickerRegistry,
    },
    pool: t.pool && {
      address: t.pool.address, destination: t.pool.destination, programId: t.pool.programId, tokenVault: t.pool.tokenVault, solVault: t.pool.solVault,
      solMigrated: t.pool.solMigrated, tokensMigrated: t.pool.tokensMigrated, tokenReserve: t.pool.tokenReserve, solReserve: t.pool.solReserve,
      verified: t.pool.verified, signature: t.pool.signature, explorerUrl: explorer(ctx.env, "address", t.pool.address),
    },
    graduation: t.graduation && {
      status: t.graduation.status, attempts: t.graduation.attempts, readyAt: t.graduation.readyAt, completedAt: t.graduation.completedAt,
      completedSignature: t.graduation.completedSignature, poolAddress: t.graduation.poolAddress,
    },
  };
}

export const tradeInclude = { trader: { select: { wallet: true } }, token: { select: { mint: true, ticker: true, name: true, decimals: true } } } satisfies Prisma.TradeInclude;
export function tradeView(ctx: Ctx, t: Prisma.TradeGetPayload<{ include: typeof tradeInclude }>) {
  return {
    signature: t.signature, eventIndex: t.eventIndex, mint: t.token.mint, ticker: t.token.ticker, trader: t.trader.wallet, side: t.side,
    grossSol: t.grossSol, netSol: t.netSol, tokenAmount: t.tokenAmount, platformFee: t.platformFee, creatorFee: t.creatorFee,
    price: t.price, marketCap: t.marketCap, slot: t.slot, timestamp: t.timestamp, explorerUrl: explorer(ctx.env, "tx", t.signature),
  };
}

export const share = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 1_000_000n) / whole) / 10_000);
export { toBig };
