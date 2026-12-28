import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { PublicKey } from "@solana/web3.js";
import { Prisma, realizedPnl, SOCIAL_HOSTS, toBig, valueOf } from "@future/core";
import type { Ctx } from "../context";
import { HttpError, page, pagination, pubkey, skip, text, url } from "../http";
import { tokenInclude, tokenView, tradeInclude, tradeView } from "../tokens";

const walletParam = z.object({ wallet: pubkey });

export const profileSchema = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9_]{3,20}$/, "Username must be 3-20 letters, digits or underscores").nullable().optional(),
  avatarUrl: url().nullable().optional(),
  bio: text(280).nullable().optional(),
  website: url().nullable().optional(),
  twitter: url(SOCIAL_HOSTS.twitter).nullable().optional(),
  telegram: url(SOCIAL_HOSTS.telegram).nullable().optional(),
  socialLinks: z.array(z.object({ label: text(30, 1), url: url().refine((v) => !!v, "Required") }).strict()).max(5).optional(),
}).strict();

async function creatorView(ctx: Ctx, wallet: string) {
  const user = await ctx.db.user.findUnique({ where: { wallet }, include: { profile: true } });
  const p = user?.profile;
  const tokens = user ? await ctx.db.token.findMany({ where: { creatorId: user.id, hidden: false }, include: { ...tokenInclude, curve: true }, orderBy: { launchedAt: "desc" } }) : [];
  const activity = user ? await ctx.db.creatorActivity.findMany({ where: { creatorId: user.id, token: { hidden: false } }, orderBy: { timestamp: "desc" }, take: 50, include: { token: { select: { mint: true, ticker: true } } } }) : [];
  const fees = user ? await ctx.db.platformFee.aggregate({ where: { kind: "CREATOR", token: { creatorId: user.id } }, _sum: { amount: true } }) : null;
  const graduated = tokens.filter((t) => t.status === "Graduated");
  return {
    wallet, username: p?.username ?? null, avatarUrl: p?.avatarUrl ?? null, bio: p?.bio ?? null,
    links: { website: p?.website ?? null, twitter: p?.twitter ?? null, telegram: p?.telegram ?? null, social: p?.socialLinks ?? [] },
    joinedAt: user?.firstSeenAt ?? null,
    stats: {
      tokensLaunched: tokens.length, tokensGraduated: graduated.length,
      totalVolume: tokens.reduce((a, t) => a + toBig(t.volume), 0n), totalTrades: tokens.reduce((a, t) => a + t.tradeCount, 0),
      creatorFeesEarned: toBig(fees?._sum.amount), creatorFeesClaimable: tokens.reduce((a, t) => a + toBig(t.curve?.creatorFeesAccrued), 0n),
    },
    tokens: tokens.map((t) => tokenView(ctx, t)),
    graduations: graduated.map((t) => ({ mint: t.mint, ticker: t.ticker, destination: t.destination, graduatedAt: t.graduatedAt })),
    activity: activity.map((a) => ({ kind: a.kind, mint: a.token.mint, ticker: a.token.ticker, signature: a.signature, amount: a.amount, timestamp: a.timestamp })),
  };
}

export function userRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, client } = ctx;

  app.get("/api/creator/:wallet", async (req) => creatorView(ctx, walletParam.parse(req.params).wallet));

  app.put("/api/creator/:wallet", async (req) => {
    const { wallet } = walletParam.parse(req.params);
    const me = await ctx.auth.require(req);
    if (me.wallet !== wallet) throw new HttpError(403, "forbidden", "You can only edit your own profile");
    const b = profileSchema.parse(req.body);
    const data = { ...b, socialLinks: b.socialLinks as any };
    try { await db.profile.upsert({ where: { userId: me.user.id }, create: { userId: me.user.id, ...data }, update: data }); }
    catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new HttpError(409, "username_taken", "Username is taken");
      throw e;
    }
    return creatorView(ctx, wallet);
  });

  app.get("/api/portfolio/:wallet", async (req) => {
    const { wallet } = walletParam.parse(req.params);
    const q = pagination.parse(req.query);
    const key = new PublicKey(wallet);
    const [sol, accounts, user] = await Promise.all([
      client.rpc.getBalance(key, client.commitment), client.walletTokens(key), db.user.findUnique({ where: { wallet } }),
    ]);
    const balances = new Map<string, bigint>();
    for (const a of accounts) balances.set(a.mint, (balances.get(a.mint) ?? 0n) + a.amount);
    const trades = user ? await db.trade.findMany({ where: { traderId: user.id }, orderBy: [{ slot: "asc" }, { eventIndex: "asc" }], include: tradeInclude }) : [];
    const mints = new Set([...[...balances].filter(([, v]) => v > 0n).map(([m]) => m), ...trades.map((t) => t.token.mint)]);
    const tokens = await db.token.findMany({ where: { mint: { in: [...mints] } }, include: { ...tokenInclude, curve: true, pool: true } });
    const byMint = new Map<string, typeof trades>();
    for (const t of trades) { const l = byMint.get(t.token.mint) ?? []; l.push(t); byMint.set(t.token.mint, l); }
    const positions = tokens.map((t) => {
      const bal = balances.get(t.mint) ?? 0n;
      const ts = byMint.get(t.mint) ?? [];
      const graduated = t.status === "Graduated";
      const pnl = realizedPnl(ts.map((x) => ({ side: x.side, grossSol: toBig(x.grossSol), netSol: toBig(x.netSol), tokenAmount: toBig(x.tokenAmount) })), bal, graduated);
      const usePool = graduated && t.pool?.verified;
      const value = usePool ? valueOf(bal, toBig(t.pool!.solReserve), toBig(t.pool!.tokenReserve)) : valueOf(bal, toBig(t.curve!.virtualSol), toBig(t.curve!.virtualToken));
      return {
        mint: t.mint, name: t.name, ticker: t.ticker, image: t.metadata?.imageUrl ?? null, status: t.status, decimals: t.decimals,
        balance: bal, price: t.price, estimatedValue: value, open: bal > 0n, tradeCount: ts.length,
        pnl: { ...pnl, unrealized: pnl.reliable && pnl.costBasis !== null ? value - pnl.costBasis : null },
      };
    }).sort((a, b) => (a.estimatedValue === b.estimatedValue ? 0 : a.estimatedValue > b.estimatedValue ? -1 : 1));
    const launched = user ? await db.token.findMany({ where: { creatorId: user.id, hidden: false }, include: tokenInclude, orderBy: { launchedAt: "desc" } }) : [];
    const activity = user ? await db.creatorActivity.findMany({ where: { creatorId: user.id }, orderBy: { timestamp: "desc" }, take: 20, include: { token: { select: { mint: true, ticker: true } } } }) : [];
    const reliable = positions.filter((p) => p.pnl.reliable);
    const history = [...trades].reverse();
    return {
      wallet, solBalance: BigInt(sol), balanceSource: "on_chain",
      holdings: positions.filter((p) => p.open), positions,
      totalEstimatedValue: positions.reduce((a, p) => a + p.estimatedValue, 0n),
      realizedPnl: { total: reliable.reduce((a, p) => a + (p.pnl.realized ?? 0n), 0n), reliablePositions: reliable.length, excludedPositions: positions.length - reliable.length },
      trades: page(history.slice(skip(q), skip(q) + q.limit).map((t) => tradeView(ctx, t)), history.length, q),
      launched: launched.map((t) => tokenView(ctx, t)),
      graduated: launched.filter((t) => t.status === "Graduated").map((t) => tokenView(ctx, t)),
      creatorActivity: activity.map((a) => ({ kind: a.kind, mint: a.token.mint, ticker: a.token.ticker, signature: a.signature, amount: a.amount, timestamp: a.timestamp })),
    };
  });

  app.post("/api/reports", async (req, reply) => {
    const me = await ctx.auth.require(req);
    const b = z.object({
      mint: pubkey.optional(), wallet: pubkey.optional(),
      reason: z.enum(["scam", "impersonation", "spam", "offensive", "other"]), details: text(1000).optional(),
    }).strict().refine((v) => !!v.mint !== !!v.wallet, "Provide either mint or wallet").parse(req.body);
    const token = b.mint ? await db.token.findUnique({ where: { mint: b.mint } }) : null;
    const target = b.wallet ? await db.user.findUnique({ where: { wallet: b.wallet } }) : null;
    if (!token && !target) throw new HttpError(404, "not_found", "Report target not found");
    const dup = await db.report.findFirst({ where: { reporterId: me.user.id, tokenId: token?.id ?? null, reportedUserId: target?.id ?? null, status: { in: ["OPEN", "REVIEWING"] } } });
    if (dup) throw new HttpError(409, "duplicate_report", "You already have an open report for this target");
    const r = await db.report.create({ data: { reporterId: me.user.id, tokenId: token?.id, reportedUserId: target?.id, reason: b.reason, details: b.details } });
    reply.code(201);
    return { id: r.id, status: r.status };
  });
}
