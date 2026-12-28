import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { INDEXER_ID, toBig, trendingScore } from "@future/core";
import type { Ctx } from "../context";
import { notFound, toJson } from "../http";
import { platformStats } from "../stats";
import { tokenInclude, tokenView, tradeInclude, tradeView } from "../tokens";

const PERIODS = { "24h": 86_400_000, "7d": 7 * 86_400_000, "30d": 30 * 86_400_000, all: null } as const;
const LABELS = { "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days", all: "All time" };

export function platformRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db } = ctx;

  app.get("/api/leaderboard", async (req) => {
    const q = z.object({ period: z.enum(["24h", "7d", "30d", "all"]).default("24h"), limit: z.coerce.number().int().min(1).max(50).default(10) }).parse(req.query);
    const now = new Date();
    const span = PERIODS[q.period];
    const since = span ? new Date(now.getTime() - span) : new Date(0);
    const where = { timestamp: { gte: since }, token: { hidden: false } };
    const [vol, act] = await Promise.all([
      db.trade.groupBy({ by: ["tokenId"], where, _sum: { grossSol: true }, _count: true, orderBy: { _sum: { grossSol: "desc" } }, take: 200 }),
      db.trade.groupBy({ by: ["tokenId"], where, _sum: { grossSol: true }, _count: { _all: true }, orderBy: { _count: { tokenId: "desc" } }, take: q.limit }),
    ]);
    const ids = [...new Set([...vol, ...act].map((v) => v.tokenId))];
    const tokens = new Map((await db.token.findMany({ where: { id: { in: ids } }, include: tokenInclude })).map((t) => [t.id, t]));
    const row = (g: (typeof vol)[number]) => ({ token: tokenView(ctx, tokens.get(g.tokenId)!), periodVolume: toBig(g._sum.grossSol), periodTrades: g._count });

    const candidates = vol.slice(0, 50);
    const candTrades = await db.trade.findMany({ where: { ...where, tokenId: { in: candidates.map((c) => c.tokenId) } }, select: { tokenId: true, side: true, grossSol: true, timestamp: true, price: true, trader: { select: { wallet: true } } } });
    const grouped = new Map<string, typeof candTrades>();
    for (const t of candTrades) { const l = grouped.get(t.tokenId) ?? []; l.push(t); grouped.set(t.tokenId, l); }
    const earliest = candTrades.reduce((m, t) => Math.min(m, t.timestamp.getTime()), now.getTime());
    const top = candidates.map((c) => {
      const t = tokens.get(c.tokenId)!;
      const s = trendingScore({
        trades: (grouped.get(c.tokenId) ?? []).map((x) => ({ trader: x.trader.wallet, side: x.side, sol: toBig(x.grossSol), timestamp: x.timestamp, price: Number(x.price) })),
        liquidity: toBig(t.liquidity), newHolders: t.holderCount, creator: t.creator.wallet, now, windowMs: span ?? Math.max(1, now.getTime() - earliest),
      });
      return { ...row(c), score: s.score, uniqueTraders: s.uniqueTraders };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, q.limit);

    const creators = new Map<string, { wallet: string; username: string | null; avatarUrl: string | null; periodVolume: bigint; periodTrades: number; activeTokens: number }>();
    for (const g of vol) {
      const t = tokens.get(g.tokenId)!;
      const c = creators.get(t.creatorId) ?? { wallet: t.creator.wallet, username: t.creator.profile?.username ?? null, avatarUrl: t.creator.profile?.avatarUrl ?? null, periodVolume: 0n, periodTrades: 0, activeTokens: 0 };
      c.periodVolume += toBig(g._sum.grossSol); c.periodTrades += g._count; c.activeTokens++;
      creators.set(t.creatorId, c);
    }
    const topCreators = [...creators].sort((a, b) => (a[1].periodVolume > b[1].periodVolume ? -1 : 1)).slice(0, q.limit);
    const launches = await db.token.groupBy({ by: ["creatorId", "status"], where: { creatorId: { in: topCreators.map(([id]) => id) } }, _count: true });
    const grads = await db.token.findMany({ where: { status: "Graduated", hidden: false, graduatedAt: { gte: since } }, orderBy: { graduatedAt: "desc" }, take: q.limit, include: tokenInclude });
    const rank = <T>(xs: T[]) => xs.map((x, i) => ({ rank: i + 1, ...x }));
    return {
      period: q.period, periodLabel: LABELS[q.period], from: span ? since : null, to: now,
      disclaimer: "Rankings reflect past on-chain activity and are not investment recommendations.",
      topTokens: rank(top),
      topCreators: rank(topCreators.map(([id, c]) => ({ ...c,
        tokensLaunched: launches.filter((l) => l.creatorId === id).reduce((a, l) => a + l._count, 0),
        tokensGraduated: launches.find((l) => l.creatorId === id && l.status === "Graduated")?._count ?? 0 }))),
      highestVolume: rank(vol.slice(0, q.limit).map(row)),
      mostActive: rank(act.map((g) => ({ token: tokenView(ctx, tokens.get(g.tokenId)!), periodVolume: toBig(g._sum.grossSol), periodTrades: g._count._all }))),
      recentlyGraduated: rank(grads.map((t) => ({ token: tokenView(ctx, t) }))),
    };
  });

  app.get("/api/platform/stats", async () => platformStats(db));

  app.get("/api/health", async (_req, reply) => {
    // Bounded so a slow upstream can't stall the platform health probe.
    const check = async (fn: () => Promise<unknown>) => {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("timeout")), 3000); })]);
        return true;
      } catch { return false; } finally { clearTimeout(timer); }
    };
    const [database, rpc] = await Promise.all([check(() => db.$queryRaw`SELECT 1`), check(() => ctx.client.rpc.getSlot(ctx.client.commitment))]);
    const state = database ? await db.indexerState.findUnique({ where: { id: INDEXER_ID } }) : null;
    const lag = state?.heartbeatAt ? Date.now() - state.heartbeatAt.getTime() : null;
    const indexer = lag !== null && lag < 5 * 60_000;
    if (!database) reply.code(503);
    return { status: database && rpc ? "ok" : "degraded", database, rpc, indexer: { alive: indexer, lastHeartbeat: state?.heartbeatAt ?? null, lastSlot: state?.lastSlot ?? 0n },
      network: ctx.env.SOLANA_NETWORK, programId: ctx.client.id.toBase58(), time: new Date() };
  });

  app.get("/api/assets/:file", async (req, reply) => {
    const { file } = z.object({ file: z.string().regex(/^[a-f0-9]{64}(\.[a-z0-9]{2,4})?$/) }).parse(req.params);
    const a = await db.asset.findUnique({ where: { id: file.slice(0, 64) } });
    if (!a) throw notFound("Asset");
    reply.header("content-type", a.contentType).header("cache-control", "public, max-age=31536000, immutable")
      .header("cross-origin-resource-policy", "cross-origin").header("content-security-policy", "default-src 'none'; sandbox");
    return reply.send(Buffer.from(a.data));
  });

  // Server-sent events for live updates.
  app.get("/api/stream", async (req, reply) => {
    const { mint } = z.object({ mint: z.string().max(44).optional() }).parse(req.query);
    reply.hijack();
    const origin = req.headers.origin;
    const allowed = origin && (ctx.env.CORS_ORIGINS.length ? ctx.env.CORS_ORIGINS : [ctx.env.FRONTEND_URL]).includes(origin);
    reply.raw.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", ...(allowed ? { "access-control-allow-origin": origin } : {}) });
    reply.raw.write(": connected\n\n");
    let since = new Date();
    const timer = setInterval(async () => {
      try {
        const txs = await db.transaction.findMany({ where: { indexedAt: { gt: since }, status: "CONFIRMED", ...(mint ? { mint } : {}) }, orderBy: { indexedAt: "asc" }, take: 100, include: { trades: { include: tradeInclude } } });
        if (!txs.length) { reply.raw.write(": ping\n\n"); return; }
        since = txs[txs.length - 1].indexedAt;
        for (const t of txs) {
          reply.raw.write(`event: update\ndata: ${JSON.stringify(toJson({ signature: t.signature, mint: t.mint, instructions: t.instructions, trades: t.trades.map((x) => tradeView(ctx, x)) }))}\n\n`);
        }
      } catch { /* keep the stream open */ }
    }, 2000);
    req.raw.on("close", () => clearInterval(timer));
  });
}
