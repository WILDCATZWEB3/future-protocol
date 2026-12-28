import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { CurveError, quoteBuy, quoteSell } from "@future/shared";
import { buildChart, HOLDER_METHODOLOGY, TIMEFRAMES, TIMEFRAME_KEYS, toBig, TRENDING_WEIGHTS } from "@future/core";
import type { Ctx } from "../context";
import { amount, badRequest, HttpError, page, pagination, pubkey, skip } from "../http";
import { findToken, listQuery, listTokens, share, tokenDetail, tradeInclude, tradeView } from "../tokens";

const mintParam = z.object({ mint: pubkey });

export function tokenRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get("/api/tokens", async (req) => listTokens(ctx, listQuery.parse(req.query)));
  for (const f of ["trending", "new", "graduated"] as const) {
    app.get(`/api/tokens/${f}`, async (req) => {
      const r = await listTokens(ctx, { ...listQuery.parse(req.query), filter: f });
      return f === "trending" ? { ...r, period: "24h", weights: TRENDING_WEIGHTS } : r;
    });
  }

  app.get("/api/tokens/:mint", async (req) => tokenDetail(ctx, await findToken(ctx, mintParam.parse(req.params).mint)));

  app.get("/api/tokens/:mint/chart", async (req) => {
    const t = await findToken(ctx, mintParam.parse(req.params).mint);
    const { timeframe } = z.object({ timeframe: z.enum(TIMEFRAME_KEYS).default("1h") }).parse(req.query);
    const now = new Date();
    const range = TIMEFRAMES[timeframe].range;
    const rows = await ctx.db.trade.findMany({
      where: { tokenId: t.id, ...(range ? { timestamp: { gte: new Date(now.getTime() - range * 1000) } } : {}) },
      orderBy: [{ timestamp: "asc" }, { slot: "asc" }, { eventIndex: "asc" }],
      select: { timestamp: true, price: true, marketCap: true, grossSol: true, side: true, signature: true, tokenAmount: true, trader: { select: { wallet: true } } },
    });
    return { mint: t.mint, ...buildChart(rows.map((r) => ({
      timestamp: r.timestamp, price: Number(r.price), marketCap: toBig(r.marketCap), grossSol: toBig(r.grossSol), side: r.side,
      signature: r.signature, trader: r.trader.wallet, tokenAmount: toBig(r.tokenAmount),
    })), timeframe, now) };
  });

  app.get("/api/tokens/:mint/trades", async (req) => {
    const t = await findToken(ctx, mintParam.parse(req.params).mint);
    const q = pagination.extend({ side: z.enum(["BUY", "SELL"]).optional(), trader: pubkey.optional() }).parse(req.query);
    const where = { tokenId: t.id, ...(q.side ? { side: q.side } : {}), ...(q.trader ? { trader: { wallet: q.trader } } : {}) };
    const [rows, total] = await Promise.all([
      ctx.db.trade.findMany({ where, orderBy: [{ slot: "desc" }, { eventIndex: "desc" }], skip: skip(q), take: q.limit, include: tradeInclude }),
      ctx.db.trade.count({ where }),
    ]);
    return page(rows.map((r) => tradeView(ctx, r)), total, q);
  });

  app.get("/api/tokens/:mint/holders", async (req) => {
    const t = await findToken(ctx, mintParam.parse(req.params).mint);
    const q = pagination.parse(req.query);
    const where = { tokenId: t.id, excluded: false };
    const [rows, total, excluded] = await Promise.all([
      ctx.db.holder.findMany({ where, orderBy: [{ balance: "desc" }, { owner: "asc" }], skip: skip(q), take: q.limit }),
      ctx.db.holder.count({ where }),
      ctx.db.holder.findMany({ where: { tokenId: t.id, excluded: true }, orderBy: { balance: "desc" } }),
    ]);
    const supply = toBig(t.circulatingSupply);
    const view = (h: (typeof rows)[number]) => ({ owner: h.owner, balance: h.balance, accountCount: h.accountCount, sharePct: share(toBig(h.balance), supply) });
    return {
      mint: t.mint, holderCount: total, syncedAt: t.holdersSyncedAt,
      ...page(rows.map((h, i) => ({ rank: skip(q) + i + 1, ...view(h), isCreator: h.owner === t.creator.wallet })), total, q),
      excluded: excluded.map((h) => ({ ...view(h), reason: h.excludeReason })),
      methodology: HOLDER_METHODOLOGY,
    };
  });

  app.get("/api/tokens/:mint/quote", async (req) => {
    const t = await findToken(ctx, mintParam.parse(req.params).mint);
    const q = z.object({ side: z.enum(["buy", "sell"]), amount, slippageBps: z.coerce.number().int().min(0).max(5000).default(100) }).parse(req.query);
    const c = await ctx.client.fetchCurve(t.mint);
    if (!c) throw new HttpError(503, "curve_unavailable", "Curve account is not available");
    if (c.status !== "Active") throw badRequest("curve_not_active", `Curve is ${c.status}`);
    const r = { virtualSol: c.virtualSol, virtualToken: c.virtualToken, realSol: c.realSol, realToken: c.realToken };
    const f = { platformBps: BigInt(c.platformFeeBps), creatorBps: BigInt(c.creatorFeeBps) };
    try {
      const qt = q.side === "buy" ? quoteBuy(r, f, c.graduationThreshold, q.amount) : quoteSell(r, f, q.amount);
      const out = q.side === "buy" ? qt.tokenAmount : qt.netSol;
      const before = Number(r.virtualSol) / Number(r.virtualToken), after = Number(qt.after.virtualSol) / Number(qt.after.virtualToken);
      return { mint: t.mint, side: q.side, source: "on_chain", ...qt, minOut: (out * BigInt(10_000 - q.slippageBps)) / 10_000n, priceImpactPct: ((after - before) / before) * 100 };
    } catch (e) {
      if (e instanceof CurveError) throw badRequest("quote_failed", e.message);
      throw e;
    }
  });
}
