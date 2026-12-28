import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { MAX_CREATOR_FEE_BPS, MAX_GRADUATION_THRESHOLD, MAX_PLATFORM_FEE_BPS, MIN_GRADUATION_THRESHOLD } from "@future/shared";
import { INDEXER_ID, serializeTx, toBig, type Tx } from "@future/core";
import type { Principal } from "../auth";
import { explorer, type Ctx } from "../context";
import { amount, badRequest, HttpError, notFound, page, pagination, pubkey, skip, text, toJson } from "../http";
import { platformStats } from "../stats";

export function adminRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, client } = ctx;
  const audit = (t: Tx, p: Principal, req: FastifyRequest, action: string, target: string | null, details: object = {}) =>
    t.adminLog.create({ data: { adminId: p.user.id, role: p.role, action, target, details: toJson(details) as any, ip: req.ip } });

  app.get("/api/admin/me", async (req) => { const p = await ctx.auth.require(req, "moderator"); return { wallet: p.wallet, role: p.role }; });

  app.get("/api/admin/metrics", async (req) => {
    await ctx.auth.require(req, "moderator");
    const [stats, openReports, failedTx, users, banned, hidden] = await Promise.all([
      platformStats(db), db.report.count({ where: { status: { in: ["OPEN", "REVIEWING"] } } }),
      db.transaction.count({ where: { status: "FAILED" } }), db.user.count(), db.user.count({ where: { banned: true } }), db.token.count({ where: { hidden: true } }),
    ]);
    return { ...stats, platformRevenue: stats.platformFees, openReports, failedTransactions: failedTx, users, bannedUsers: banned, hiddenTokens: hidden };
  });

  app.get("/api/admin/transactions", async (req) => {
    await ctx.auth.require(req, "moderator");
    const q = pagination.extend({ status: z.enum(["CONFIRMED", "FAILED"]).optional(), mint: pubkey.optional(), instruction: z.string().max(40).optional() }).parse(req.query);
    const where = { ...(q.status ? { status: q.status } : {}), ...(q.mint ? { mint: q.mint } : {}), ...(q.instruction ? { instructions: { has: q.instruction } } : {}) };
    const [rows, total] = await Promise.all([db.transaction.findMany({ where, orderBy: { slot: "desc" }, skip: skip(q), take: q.limit }), db.transaction.count({ where })]);
    return page(rows.map((r) => ({ ...r, explorerUrl: explorer(ctx.env, "tx", r.signature) })), total, q);
  });

  app.get("/api/admin/migrations", async (req) => {
    await ctx.auth.require(req, "moderator");
    const q = pagination.extend({ status: z.enum(["MigrationPending", "Graduating", "MigrationFailed", "Graduated"]).optional() }).parse(req.query);
    const where = q.status ? { status: q.status } : { OR: [{ status: "MigrationFailed" as const }, { lastError: { not: null } }] };
    const [rows, total] = await Promise.all([
      db.graduationRecord.findMany({ where, orderBy: { updatedAt: "desc" }, skip: skip(q), take: q.limit, include: { token: { select: { mint: true, ticker: true, name: true } } } }),
      db.graduationRecord.count({ where }),
    ]);
    return page(rows, total, q);
  });

  app.post("/api/admin/migrations/:mint/retry", async (req) => {
    const p = await ctx.auth.require(req, "admin");
    const { mint } = z.object({ mint: pubkey }).parse(req.params);
    const g = await db.graduationRecord.findFirst({ where: { token: { mint } } });
    if (!g) throw notFound("Graduation record");
    if (g.status === "Graduated") throw badRequest("already_graduated", "Token has already graduated");
    return db.$transaction(async (t) => {
      const r = await t.graduationRecord.update({ where: { id: g.id }, data: { workerFailures: 0, nextRetryAt: null } });
      await audit(t, p, req, "migration.retry", mint, { previousError: g.lastError });
      return { mint, status: r.status, scheduled: true };
    });
  });

  app.get("/api/admin/reports", async (req) => {
    await ctx.auth.require(req, "moderator");
    const q = pagination.extend({ status: z.enum(["OPEN", "REVIEWING", "RESOLVED", "DISMISSED"]).optional() }).parse(req.query);
    const where = q.status ? { status: q.status } : {};
    const [rows, total] = await Promise.all([
      db.report.findMany({ where, orderBy: { createdAt: "desc" }, skip: skip(q), take: q.limit, include: {
        reporter: { select: { wallet: true } }, reportedUser: { select: { wallet: true } }, token: { select: { mint: true, ticker: true, name: true, hidden: true } } } }),
      db.report.count({ where }),
    ]);
    return page(rows, total, q);
  });

  app.patch("/api/admin/reports/:id", async (req) => {
    const p = await ctx.auth.require(req, "moderator");
    const { id } = z.object({ id: z.string().max(40) }).parse(req.params);
    const b = z.object({ status: z.enum(["REVIEWING", "RESOLVED", "DISMISSED"]), resolution: text(1000).optional() }).strict().parse(req.body);
    const r = await db.report.findUnique({ where: { id } });
    if (!r) throw notFound("Report");
    const done = b.status !== "REVIEWING";
    return db.$transaction(async (t) => {
      const u = await t.report.update({ where: { id }, data: { status: b.status, resolution: b.resolution, resolvedBy: done ? p.wallet : null, resolvedAt: done ? new Date() : null } });
      await audit(t, p, req, "report.update", id, { from: r.status, to: b.status, resolution: b.resolution });
      return u;
    });
  });

  app.get("/api/admin/users", async (req) => {
    await ctx.auth.require(req, "moderator");
    const q = pagination.extend({ q: z.string().max(64).optional(), banned: z.enum(["true", "false"]).optional() }).parse(req.query);
    const where = { ...(q.banned ? { banned: q.banned === "true" } : {}), ...(q.q ? { OR: [{ wallet: { startsWith: q.q } }, { profile: { username: { contains: q.q, mode: "insensitive" as const } } }] } : {}) };
    const [rows, total] = await Promise.all([
      db.user.findMany({ where, orderBy: { createdAt: "desc" }, skip: skip(q), take: q.limit, include: { profile: { select: { username: true } }, _count: { select: { tokens: true, trades: true, reportsAgainst: true } } } }),
      db.user.count({ where }),
    ]);
    return page(rows.map((u) => ({ wallet: u.wallet, username: u.profile?.username ?? null, role: ctx.auth.roleOf(u.wallet), banned: u.banned, banReason: u.banReason,
      firstSeenAt: u.firstSeenAt, lastSeenAt: u.lastSeenAt, tokens: u._count.tokens, trades: u._count.trades, reports: u._count.reportsAgainst })), total, q);
  });

  app.patch("/api/admin/users/:wallet", async (req) => {
    const p = await ctx.auth.require(req, "moderator");
    const { wallet } = z.object({ wallet: pubkey }).parse(req.params);
    const b = z.object({ banned: z.boolean(), reason: text(300).optional() }).strict().parse(req.body);
    if (ctx.auth.roleOf(wallet) !== "user") throw new HttpError(403, "forbidden", "Staff wallets cannot be moderated here");
    const u = await db.user.findUnique({ where: { wallet } });
    if (!u) throw notFound("User");
    return db.$transaction(async (t) => {
      const r = await t.user.update({ where: { id: u.id }, data: { banned: b.banned, banReason: b.banned ? b.reason ?? null : null } });
      if (b.banned) await t.session.deleteMany({ where: { userId: u.id } });
      await audit(t, p, req, b.banned ? "user.ban" : "user.unban", wallet, { reason: b.reason });
      return { wallet, banned: r.banned, banReason: r.banReason };
    });
  });

  app.patch("/api/admin/tokens/:mint", async (req) => {
    const p = await ctx.auth.require(req, "moderator");
    const { mint } = z.object({ mint: pubkey }).parse(req.params);
    const b = z.object({ hidden: z.boolean(), reason: text(300).optional() }).strict().parse(req.body);
    const tok = await db.token.findUnique({ where: { mint } });
    if (!tok) throw notFound("Token");
    return db.$transaction(async (t) => {
      const r = await t.token.update({ where: { id: tok.id }, data: { hidden: b.hidden, hiddenReason: b.hidden ? b.reason ?? null : null } });
      await audit(t, p, req, b.hidden ? "token.hide" : "token.unhide", mint, { reason: b.reason });
      return { mint, hidden: r.hidden, hiddenReason: r.hiddenReason };
    });
  });

  app.get("/api/admin/fees", async (req) => {
    await ctx.auth.require(req, "admin");
    const cfg = await client.fetchConfig();
    if (!cfg) throw new HttpError(503, "protocol_unavailable", "Launchpad config is not initialized on chain");
    return { config: cfg, limits: { maxPlatformFeeBps: MAX_PLATFORM_FEE_BPS, maxCreatorFeeBps: MAX_CREATOR_FEE_BPS, minGraduationThreshold: MIN_GRADUATION_THRESHOLD, maxGraduationThreshold: MAX_GRADUATION_THRESHOLD } };
  });

  app.post("/api/admin/fees/transaction", async (req) => {
    const p = await ctx.auth.require(req, "admin");
    const b = z.object({
      platformFeeBps: z.number().int().min(0).max(Number(MAX_PLATFORM_FEE_BPS)).optional(),
      creatorFeeBps: z.number().int().min(0).max(Number(MAX_CREATOR_FEE_BPS)).optional(),
      graduationThreshold: amount.refine((v) => v >= MIN_GRADUATION_THRESHOLD && v <= MAX_GRADUATION_THRESHOLD, "Out of range").optional(),
      feeRecipient: pubkey.optional(),
      paused: z.boolean().optional(),
    }).strict().refine((v) => Object.keys(v).length > 0, "Nothing to change").parse(req.body);
    const cfg = await client.fetchConfig();
    if (!cfg) throw new HttpError(503, "protocol_unavailable", "Launchpad config is not initialized on chain");
    if (cfg.admin !== p.wallet) throw new HttpError(403, "not_onchain_admin", "Only the on-chain admin wallet can sign fee changes");
    const next = { feeRecipient: b.feeRecipient ?? cfg.feeRecipient, platformFeeBps: b.platformFeeBps ?? cfg.platformFeeBps, creatorFeeBps: b.creatorFeeBps ?? cfg.creatorFeeBps,
      graduationThreshold: b.graduationThreshold ?? cfg.graduationThreshold, paused: b.paused ?? cfg.paused };
    const { tx, blockhash, lastValidBlockHeight } = await client.unsignedTx(p.wallet, [await client.updateConfigIx(p.wallet, next)]);
    await db.$transaction((t) => audit(t, p, req, "fees.transaction_built", client.config.toBase58(), { previous: cfg, next }));
    return { transaction: serializeTx(tx), encoding: "base64", version: 0, blockhash, lastValidBlockHeight, requiredSigners: [p.wallet], previous: cfg, next };
  });

  app.get("/api/admin/health", async (req) => {
    await ctx.auth.require(req, "moderator");
    const [state, cfg, slot, indexed, stuck, metaErrors] = await Promise.all([
      db.indexerState.findUnique({ where: { id: INDEXER_ID } }), client.fetchConfig().catch(() => null), client.rpc.getSlot(client.commitment).catch(() => null),
      db.token.count(), // updatedAt moves whenever the worker locks a record, so measure from when the curve became ready.
      db.graduationRecord.count({ where: { status: { in: ["MigrationPending", "Graduating"] }, OR: [
        { readyAt: { lt: new Date(Date.now() - 10 * 60_000) } },
        { readyAt: null, updatedAt: { lt: new Date(Date.now() - 10 * 60_000) } },
      ] } }),
      db.tokenMetadata.count({ where: { fetchError: { not: null } } }),
    ]);
    const feeVault = await client.rpc.getBalance(client.feeVault, client.commitment).catch(() => null);
    return {
      rpc: { ok: slot !== null, slot }, programId: client.id.toBase58(), network: ctx.env.SOLANA_NETWORK,
      protocol: cfg && { paused: cfg.paused, admin: cfg.admin, onChainLaunches: cfg.totalLaunches, indexedLaunches: indexed, launchDrift: Number(cfg.totalLaunches) - indexed,
        raydiumConfigured: !!cfg.raydiumAmmConfig, meteoraFallbackConfigured: !!cfg.meteoraFallbackConfig, feeVaultBalance: feeVault === null ? null : toBig(feeVault) },
      indexer: state, stuckMigrations: stuck, metadataErrors: metaErrors,
    };
  });

  app.get("/api/admin/logs", async (req) => {
    await ctx.auth.require(req, "admin");
    const q = pagination.extend({ action: z.string().max(60).optional() }).parse(req.query);
    const where = q.action ? { action: q.action } : {};
    const [rows, total] = await Promise.all([
      db.adminLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: skip(q), take: q.limit, include: { admin: { select: { wallet: true } } } }),
      db.adminLog.count({ where }),
    ]);
    return page(rows.map(({ admin, adminId, ...r }) => ({ ...r, admin: admin.wallet })), total, q);
  });
}
