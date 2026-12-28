import { initialCurve, type CurveStatus, type GraduationDestination } from "@future/shared";
import { enumOf, TxVerificationError, type CurveAccount, type DecodedEvent, type DecodedTx, type LaunchpadClient, type SignatureInfo } from "./chain";
import { dec, ensureUser, Prisma, toBig, type Db, type Tx } from "./db";
import { aggregateHolders } from "./holders";
import type { Logger } from "./log";
import { loadMetadata } from "./metadata";
import { marketCap, priceString, progress } from "./pricing";
import { errMsg, withRetry } from "./retry";
import { parseMetadata } from "./sanitize";
import { trendingScore, TRENDING_WINDOW_MS } from "./trending";

export const INDEXER_ID = "future_launchpad";
export const INDEXED_INSTRUCTIONS = ["create_launch", "buy", "sell", "begin_graduation", "complete_graduation", "mark_migration_failed", "retry_graduation"] as const;

export interface IndexerOptions { retries?: number; retryBaseMs?: number; fetchMetadata?: boolean; refreshHolders?: boolean; pageSize?: number }
export type IndexResult = { status: "indexed" | "duplicate" | "failed_tx" | "skipped"; tx?: DecodedTx; mints: string[] };

class NotYetAvailable extends Error {}
const ts = (v: bigint | number) => new Date(Number(v) * 1000);
const dest = (v: object) => enumOf<GraduationDestination>(v);
const stat = (v: object) => enumOf<CurveStatus>(v);

interface LaunchSeed {
  mint: string; curve: string; creator: string; name: string; ticker: string; uri: string; destination: GraduationDestination;
  totalSupply: bigint; decimals: number; curveAllocation: bigint; threshold: bigint; platformFeeBps: number; creatorFeeBps: number;
  createdAt: Date; signature: string | null; slot: bigint;
}

export class Indexer {
  private queue: Promise<unknown> = Promise.resolve();
  private inflight = new Map<string, Promise<IndexResult>>();
  readonly opts: Required<IndexerOptions>;

  constructor(readonly db: Db, readonly client: LaunchpadClient, readonly log: Logger, opts: IndexerOptions = {}) {
    this.opts = { retries: 5, retryBaseMs: 500, fetchMetadata: true, refreshHolders: true, pageSize: 1000, ...opts };
  }

  retry<T>(fn: () => Promise<T>, label: string) {
    return withRetry(fn, {
      retries: this.opts.retries, baseMs: this.opts.retryBaseMs,
      shouldRetry: (e) => !(e instanceof TxVerificationError) && !(label === "getSignaturesForAddress" && /Transaction \S+ not found/.test(errMsg(e))),
      onRetry: (e, n) => this.log.warn({ label, attempt: n, err: errMsg(e) }, "retrying"),
    });
  }

  /** Indexes one signature. Calls are serialized and deduplicated. */
  indexSignature(signature: string): Promise<IndexResult> {
    const existing = this.inflight.get(signature);
    if (existing) return existing;
    const run = this.queue.then(() => this.process(signature));
    this.queue = run.catch(() => undefined);
    const p = run.finally(() => this.inflight.delete(signature));
    this.inflight.set(signature, p);
    return p;
  }

  private async process(signature: string): Promise<IndexResult> {
    const seen = await this.db.transaction.findUnique({ where: { signature }, select: { mint: true } });
    if (seen) return { status: "duplicate", mints: seen.mint ? [seen.mint] : [] };
    const raw = await this.retry(async () => {
      const t = await this.client.getTransaction(signature);
      if (!t) throw new NotYetAvailable(`Transaction ${signature} not available`);
      return t;
    }, "getTransaction");
    let tx: DecodedTx;
    try { tx = this.client.decodeTransaction(signature, raw); } catch (e) {
      if (e instanceof TxVerificationError) { this.log.debug({ signature, err: e.message }, "skipped"); return { status: "skipped", mints: [] }; }
      throw e;
    }
    return this.apply(tx);
  }

  async apply(tx: DecodedTx): Promise<IndexResult> {
    // Make sure every referenced token exists before writing.
    const known = new Set<string>();
    const prefetched = new Map<string, CurveAccount>();
    for (const e of tx.events) {
      const mint = e.data.mint as string | undefined;
      if (e.name === "LaunchCreatedEvent") { known.add(mint!); continue; }
      if (!mint || known.has(mint) || (e.name === "FeesClaimedEvent" && e.data.isPlatform)) continue;
      known.add(mint);
      if (!(await this.db.token.findUnique({ where: { mint }, select: { id: true } }))) {
        const c = await this.retry(() => this.client.fetchCurve(mint), "fetchCurve");
        if (!c) throw new Error(`Curve for ${mint} not found`);
        prefetched.set(mint, c);
      }
    }
    const pools = new Map<string, Awaited<ReturnType<LaunchpadClient["verifyPool"]>>>();
    for (const e of tx.events) {
      if (e.name === "GraduationCompletedEvent") pools.set(e.data.mint, await this.retry(() => this.client.verifyPool(dest(e.data.graduationDestination), e.data.mint, e.data.pool), "verifyPool"));
    }
    const ixMint = tx.instructions.map((i) => this.client.instructionMint(i)).find(Boolean) ?? null;
    const firstMint = tx.events.find((e) => e.data.mint && !(e.name === "FeesClaimedEvent" && e.data.isPlatform))?.data.mint ?? ixMint;

    const mints = new Set<string>();
    const launched: string[] = [];
    try {
      await this.db.$transaction(async (db) => {
        await db.transaction.create({ data: {
          signature: tx.signature, slot: BigInt(tx.slot), blockTime: tx.blockTime, status: tx.failed ? "FAILED" : "CONFIRMED",
          feePayer: tx.feePayer, networkFee: dec(tx.networkFee), instructions: tx.instructions.map((i) => i.name),
          mint: firstMint, error: tx.error, eventCount: tx.events.length,
        } });
        for (const c of prefetched.values()) await this.upsertFromCurve(db, c);
        for (const e of tx.events) {
          const m = await this.applyEvent(db, tx, e, pools);
          if (m) mints.add(m);
          if (e.name === "LaunchCreatedEvent") launched.push(e.data.mint);
        }
      }, { timeout: 30_000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && (await this.db.transaction.findUnique({ where: { signature: tx.signature } }))) {
        return { status: "duplicate", mints: firstMint ? [firstMint] : [] };
      }
      throw e;
    }
    if (tx.failed) return { status: "failed_tx", tx, mints: [] };

    if (tx.logsTruncated) {
      for (const i of tx.instructions) { const m = this.client.instructionMint(i); if (m) mints.add(m); }
      for (const m of mints) await this.syncCurve(m).catch((e) => this.log.warn({ m, err: errMsg(e) }, "curve sync failed"));
    }
    for (const m of [...launched, ...prefetched.keys()]) await this.syncMetadata(m);
    if (this.opts.refreshHolders) {
      for (const m of mints) await this.syncHolders(m).catch((e) => this.log.warn({ mint: m, err: errMsg(e) }, "holder sync failed"));
    }
    this.log.info({ signature: tx.signature, slot: tx.slot, events: tx.events.map((e) => e.name) }, "indexed");
    return { status: "indexed", tx, mints: [...mints] };
  }

  private async seedToken(db: Tx, s: LaunchSeed) {
    const creator = await ensureUser(db, s.creator);
    const init = initialCurve(s.totalSupply, s.curveAllocation, s.threshold);
    const existing = await db.token.findUnique({ where: { mint: s.mint } });
    if (existing) {
      if (s.signature && !existing.launchSignature) return db.token.update({ where: { id: existing.id }, data: { launchSignature: s.signature, launchSlot: s.slot } });
      return existing;
    }
    return db.token.create({ data: {
      mint: s.mint, name: s.name, ticker: s.ticker, creatorId: creator.id, destination: s.destination, decimals: s.decimals,
      totalSupply: dec(s.totalSupply), circulatingSupply: dec(s.totalSupply), launchSignature: s.signature, launchSlot: s.slot, launchedAt: s.createdAt,
      price: priceString(init.virtualSol, init.virtualToken, s.decimals), marketCap: dec(marketCap(init.virtualSol, init.virtualToken, s.totalSupply)),
      metadata: { create: { uri: s.uri } },
      launchConfig: { create: {
        destination: s.destination, totalSupply: dec(s.totalSupply), decimals: s.decimals, curveAllocation: dec(s.curveAllocation),
        migrationAllocation: dec(s.totalSupply - s.curveAllocation), graduationThreshold: dec(s.threshold),
        initialVirtualSol: dec(init.virtualSol), initialVirtualToken: dec(init.virtualToken),
        platformFeeBps: s.platformFeeBps, creatorFeeBps: s.creatorFeeBps, tickerRegistry: this.client.registry(s.ticker).toBase58(),
      } },
      curve: { create: {
        address: s.curve, curveVault: this.client.curveVault(s.mint).toBase58(), solVault: this.client.solVault(s.mint).toBase58(),
        virtualSol: dec(init.virtualSol), virtualToken: dec(init.virtualToken), realSol: "0", realToken: dec(s.curveAllocation),
        graduationThreshold: dec(s.threshold), lastSlot: s.slot,
      } },
    } });
  }

  private upsertFromCurve(db: Tx, c: CurveAccount) {
    return this.seedToken(db, {
      mint: c.mint, curve: c.address, creator: c.creator, name: c.name, ticker: c.finalTicker, uri: c.uri, destination: c.destination,
      totalSupply: c.totalSupply, decimals: c.decimals, curveAllocation: c.curveAllocation, threshold: c.graduationThreshold,
      platformFeeBps: c.platformFeeBps, creatorFeeBps: c.creatorFeeBps, createdAt: c.createdAt, signature: null, slot: 0n,
    });
  }

  private async setStatus(db: Tx, tokenId: string, status: CurveStatus, slot: bigint, extra: Prisma.TokenUpdateInput = {}) {
    const curve = await db.bondingCurve.findUniqueOrThrow({ where: { tokenId } });
    if (slot < curve.lastSlot) return false;
    await db.bondingCurve.update({ where: { tokenId }, data: { status, lastSlot: slot, syncedAt: new Date() } });
    await db.token.update({ where: { id: tokenId }, data: { status, ...extra } });
    return true;
  }

  private async graduation(db: Tx, token: { id: string; destination: GraduationDestination }, status: CurveStatus, data: Partial<Prisma.GraduationRecordUncheckedCreateInput>, entry: object) {
    const g = await db.graduationRecord.findUnique({ where: { tokenId: token.id } });
    const history = [...((g?.history as any[]) ?? []), entry];
    return db.graduationRecord.upsert({
      where: { tokenId: token.id },
      create: { tokenId: token.id, destination: token.destination, status, ...data, history },
      update: { status, ...data, history },
    });
  }

  private async applyEvent(db: Tx, tx: DecodedTx, e: DecodedEvent, pools: Map<string, Awaited<ReturnType<LaunchpadClient["verifyPool"]>>>): Promise<string | null> {
    const d = e.data;
    const slot = BigInt(tx.slot);
    const at = d.timestamp !== undefined ? ts(d.timestamp) : tx.blockTime;
    const ref = { signature: tx.signature, eventIndex: e.index };
    const activity = (token: { id: string; creatorId: string }, kind: Prisma.CreatorActivityUncheckedCreateInput["kind"], amount?: bigint) =>
      db.creatorActivity.create({ data: { creatorId: token.creatorId, tokenId: token.id, kind, ...ref, amount: amount === undefined ? null : dec(amount), timestamp: at } });

    switch (e.name) {
      case "ConfigUpdatedEvent": {
        const data = { admin: d.admin, feeRecipient: d.feeRecipient, platformFeeBps: d.platformFeeBps, creatorFeeBps: d.creatorFeeBps,
          graduationThreshold: dec(d.graduationThresholdLamports), paused: d.paused, syncedAt: new Date() };
        await db.protocolConfig.upsert({ where: { id: INDEXER_ID }, create: { id: INDEXER_ID, ...data }, update: data });
        return null;
      }
      case "LaunchCreatedEvent": {
        const token = await this.seedToken(db, {
          mint: d.mint, curve: d.curve, creator: d.creator, name: d.name, ticker: d.finalTicker, uri: d.uri, destination: dest(d.graduationDestination),
          totalSupply: d.totalSupply, decimals: d.decimals, curveAllocation: d.curveTokenAllocation, threshold: d.graduationThresholdLamports,
          platformFeeBps: d.platformFeeBps, creatorFeeBps: d.creatorFeeBps, createdAt: at, signature: tx.signature, slot,
        });
        await activity(token, "LAUNCH");
        await db.launchDraft.updateMany({ where: { mint: d.mint }, data: { verifiedAt: new Date(), signature: tx.signature } });
        await db.user.update({ where: { id: token.creatorId }, data: { lastSeenAt: at } });
        return d.mint;
      }
      case "TradeEvent": {
        const token = await db.token.findUniqueOrThrow({ where: { mint: d.mint }, include: { curve: true } });
        const trader = await ensureUser(db, d.trader);
        const supply = toBig(token.totalSupply);
        const price = priceString(d.virtualSolReserves, d.virtualTokenReserves, token.decimals);
        const mcap = marketCap(d.virtualSolReserves, d.virtualTokenReserves, supply);
        const side = d.isBuy ? "BUY" : "SELL";
        await db.trade.create({ data: {
          ...ref, tokenId: token.id, traderId: trader.id, side, grossSol: dec(d.grossSol), netSol: dec(d.netSol), tokenAmount: dec(d.tokenAmount),
          platformFee: dec(d.platformFee), creatorFee: dec(d.creatorFee), virtualSol: dec(d.virtualSolReserves), virtualToken: dec(d.virtualTokenReserves),
          realSol: dec(d.realSolReserves), realToken: dec(d.realTokenReserves), price, marketCap: dec(mcap), slot, timestamp: at,
        } });
        const fees = ([["PLATFORM", d.platformFee], ["CREATOR", d.creatorFee]] as const).filter(([, a]) => a > 0n)
          .map(([kind, a]) => ({ ...ref, tokenId: token.id, kind, amount: dec(a), timestamp: at }));
        if (fees.length) await db.platformFee.createMany({ data: fees });
        const curve = token.curve!;
        const upd: Prisma.TokenUpdateInput = {
          volume: { increment: dec(d.grossSol) }, tradeCount: { increment: 1 },
          ...(d.isBuy ? { buyVolume: { increment: dec(d.grossSol) }, buyCount: { increment: 1 } } : { sellVolume: { increment: dec(d.grossSol) }, sellCount: { increment: 1 } }),
          lastTradeAt: token.lastTradeAt && token.lastTradeAt > at ? token.lastTradeAt : at,
        };
        const feeUpd = { feesCollected: { increment: dec(d.platformFee + d.creatorFee) }, creatorFeesAccrued: { increment: dec(d.creatorFee) } };
        if (slot >= curve.lastSlot) {
          const p = progress(d.realSolReserves, toBig(curve.graduationThreshold));
          await db.bondingCurve.update({ where: { tokenId: token.id }, data: {
            virtualSol: dec(d.virtualSolReserves), virtualToken: dec(d.virtualTokenReserves), realSol: dec(d.realSolReserves), realToken: dec(d.realTokenReserves),
            progressBps: p, lastSlot: slot, syncedAt: new Date(), ...feeUpd,
          } });
          Object.assign(upd, { price, marketCap: dec(mcap), liquidity: dec(d.realSolReserves), progressBps: p });
        }
        await db.token.update({ where: { id: token.id }, data: upd });
        await db.user.update({ where: { id: trader.id }, data: { lastSeenAt: at } });
        await this.rebuildCandle(db, token.id, at);
        return d.mint;
      }
      case "GraduationReadyEvent": {
        const token = await db.token.findUniqueOrThrow({ where: { mint: d.mint } });
        await this.setStatus(db, token.id, "MigrationPending", slot);
        await this.graduation(db, token, "MigrationPending", { solToMigrate: dec(d.realSolReserves), tokensToMigrate: dec(d.migrationTokenAmount), readySignature: tx.signature, readyAt: at },
          { status: "MigrationPending", signature: tx.signature, at: at.toISOString() });
        await activity(token, "GRADUATION_READY", d.realSolReserves);
        return d.mint;
      }
      case "GraduationStatusEvent": {
        const token = await db.token.findUniqueOrThrow({ where: { mint: d.mint } });
        const next = stat(d.status), prev = stat(d.previous);
        await this.setStatus(db, token.id, next, slot);
        await this.graduation(db, token, next, { attempts: d.attempts, ...(next === "Graduating" ? { operator: d.actor } : {}) },
          { previous: prev, status: next, actor: d.actor, attempts: d.attempts, signature: tx.signature, at: at.toISOString() });
        if (next === "MigrationFailed") await activity(token, "MIGRATION_FAILED");
        return d.mint;
      }
      case "GraduationCompletedEvent": {
        const token = await db.token.findUniqueOrThrow({ where: { mint: d.mint } });
        const pool = pools.get(d.mint)!;
        const supply = toBig(token.totalSupply) - d.tokensBurned;
        const vSol = pool.verified && pool.tokenReserve > 0n ? pool.solReserve : d.solMigrated;
        const vTok = pool.verified && pool.tokenReserve > 0n ? pool.tokenReserve : d.tokensMigrated;
        await this.setStatus(db, token.id, "Graduated", slot, {
          graduatedAt: at, progressBps: 10_000, circulatingSupply: dec(supply), liquidity: dec(vSol),
          price: priceString(vSol, vTok, token.decimals), marketCap: dec(marketCap(vSol, vTok, supply)),
        });
        await db.bondingCurve.update({ where: { tokenId: token.id }, data: { realSol: "0", realToken: "0", progressBps: 10_000 } });
        const data = {
          address: d.pool, destination: dest(d.graduationDestination), programId: pool.programId, tokenVault: pool.tokenVault, solVault: pool.solVault,
          vaultAuthority: pool.authority, solMigrated: dec(d.solMigrated), tokensMigrated: dec(d.tokensMigrated),
          tokenReserve: dec(pool.tokenReserve), solReserve: dec(pool.solReserve), verified: pool.verified, signature: tx.signature, createdAt: at, syncedAt: new Date(),
        };
        await db.liquidityPool.upsert({ where: { tokenId: token.id }, create: { tokenId: token.id, ...data }, update: data });
        await this.graduation(db, token, "Graduated", {
          poolAddress: d.pool, completedSignature: tx.signature, completedAt: at, tokensBurned: dec(d.tokensBurned),
          solToMigrate: dec(d.solMigrated), tokensToMigrate: dec(d.tokensMigrated), lastError: null, nextRetryAt: null, lockedUntil: null,
        }, { status: "Graduated", pool: d.pool, signature: tx.signature, at: at.toISOString() });
        await activity(token, "GRADUATED", d.solMigrated);
        return d.mint;
      }
      case "FeesClaimedEvent": {
        if (d.isPlatform) {
          await db.platformFee.create({ data: { ...ref, kind: "PLATFORM_CLAIM", amount: dec(d.amount), recipient: d.recipient, timestamp: at } });
          return null;
        }
        const token = await db.token.findUniqueOrThrow({ where: { mint: d.mint }, include: { curve: true } });
        await db.platformFee.create({ data: { ...ref, tokenId: token.id, kind: "CREATOR_CLAIM", amount: dec(d.amount), recipient: d.recipient, timestamp: at } });
        const left = toBig(token.curve!.creatorFeesAccrued) - d.amount;
        await db.bondingCurve.update({ where: { tokenId: token.id }, data: { creatorFeesAccrued: dec(left > 0n ? left : 0n) } });
        await activity(token, "FEES_CLAIMED", d.amount);
        return d.mint;
      }
      default:
        return null;
    }
  }

  async rebuildCandle(db: Tx, tokenId: string, at: Date) {
    const bucket = new Date(Math.floor(at.getTime() / 60_000) * 60_000);
    const rows = await db.trade.findMany({ where: { tokenId, timestamp: { gte: bucket, lt: new Date(bucket.getTime() + 60_000) } }, orderBy: [{ slot: "asc" }, { eventIndex: "asc" }] });
    if (!rows.length) return;
    const prices = rows.map((r) => r.price);
    let bv = 0n, sv = 0n, buys = 0, sells = 0;
    for (const r of rows) if (r.side === "BUY") { bv += toBig(r.grossSol); buys++; } else { sv += toBig(r.grossSol); sells++; }
    const data = { open: prices[0], close: prices[prices.length - 1], high: Prisma.Decimal.max(...prices), low: Prisma.Decimal.min(...prices),
      volume: dec(bv + sv), buyVolume: dec(bv), sellVolume: dec(sv), buys, sells };
    await db.candle.upsert({ where: { tokenId_bucket: { tokenId, bucket } }, create: { tokenId, bucket, ...data }, update: data });
  }

  async syncMetadata(mint: string) {
    const meta = await this.db.tokenMetadata.findFirst({ where: { token: { mint } } });
    if (!meta || meta.fetchedAt) return;
    try {
      const raw = await loadMetadata(this.db, meta.uri, this.opts.fetchMetadata);
      if (raw === null) return;
      const f = parseMetadata(raw);
      await this.db.tokenMetadata.update({ where: { id: meta.id }, data: { ...f, socialLinks: f.socialLinks as any, raw: raw as any, fetchedAt: new Date(), fetchError: null } });
    } catch (e) {
      await this.db.tokenMetadata.update({ where: { id: meta.id }, data: { fetchError: errMsg(e) } });
    }
  }

  async syncHolders(mint: string) {
    const token = await this.db.token.findUnique({ where: { mint }, select: { id: true } });
    if (!token) return 0;
    const accounts = await this.retry(() => this.client.tokenAccounts(mint), "tokenAccounts");
    const holders = aggregateHolders(accounts, this.client.excludedOwners(mint));
    const count = holders.filter((h) => !h.excluded).length;
    await this.db.$transaction(async (db) => {
      const prev = new Map((await db.holder.findMany({ where: { tokenId: token.id } })).map((h) => [h.owner, h]));
      const owners = new Set(holders.map((h) => h.owner));
      const gone = [...prev.keys()].filter((o) => !owners.has(o));
      if (gone.length) await db.holder.deleteMany({ where: { tokenId: token.id, owner: { in: gone } } });
      const fresh = holders.filter((h) => !prev.has(h.owner));
      if (fresh.length) await db.holder.createMany({ data: fresh.map((h) => ({ tokenId: token.id, ...h, balance: dec(h.balance) })), skipDuplicates: true });
      for (const h of holders) {
        const p = prev.get(h.owner);
        if (p && (toBig(p.balance) !== h.balance || p.accountCount !== h.accountCount || p.excluded !== h.excluded)) {
          await db.holder.update({ where: { id: p.id }, data: { balance: dec(h.balance), accountCount: h.accountCount, excluded: h.excluded, excludeReason: h.excludeReason } });
        }
      }
      await db.token.update({ where: { id: token.id }, data: { holderCount: count, holdersSyncedAt: new Date() } });
    }, { timeout: 60_000 });
    return count;
  }

  /** Overwrites indexed curve state with the on-chain account. */
  async syncCurve(mint: string, account?: CurveAccount, slot?: number) {
    const c = account ?? (await this.retry(() => this.client.fetchCurve(mint), "fetchCurve"));
    if (!c) return null;
    const at = BigInt(slot ?? (await this.retry(() => this.client.rpc.getSlot(this.client.commitment), "getSlot")));
    const pool = c.status === "Graduated" && c.migratedPool ? await this.retry(() => this.client.verifyPool(c.destination, c.mint, c.migratedPool!), "verifyPool") : null;
    return this.db.$transaction(async (db) => {
      const token = await this.upsertFromCurve(db, c);
      const curve = await db.bondingCurve.findUniqueOrThrow({ where: { tokenId: token.id } });
      if (at < curve.lastSlot) return token;
      const graduated = c.status === "Graduated";
      const p = graduated ? 10_000 : progress(c.realSol, c.graduationThreshold);
      await db.bondingCurve.update({ where: { tokenId: token.id }, data: {
        status: c.status, virtualSol: dec(c.virtualSol), virtualToken: dec(c.virtualToken), realSol: dec(c.realSol), realToken: dec(c.realToken),
        progressBps: p, feesCollected: dec(c.feesCollected), creatorFeesAccrued: dec(c.creatorFeesAccrued), lastSlot: at, syncedAt: new Date(),
      } });
      const usePool = pool?.verified && pool.tokenReserve > 0n;
      const vS = usePool ? pool!.solReserve : c.virtualSol, vT = usePool ? pool!.tokenReserve : c.virtualToken;
      const updated = await db.token.update({ where: { id: token.id }, data: {
        status: c.status, progressBps: p, price: priceString(vS, vT, c.decimals), marketCap: dec(marketCap(vS, vT, toBig(token.circulatingSupply))),
        liquidity: dec(graduated ? (usePool ? pool!.solReserve : toBig(token.liquidity)) : c.realSol),
      } });
      if (c.status !== "Active") {
        const g = { status: c.status, attempts: c.migrationAttempts, operator: c.migrationOperator, ...(c.migratedPool ? { poolAddress: c.migratedPool } : {}) };
        await db.graduationRecord.upsert({ where: { tokenId: token.id }, create: { tokenId: token.id, destination: c.destination, ...g }, update: g });
      }
      if (pool && c.migratedPool) {
        const live = { tokenReserve: dec(pool.tokenReserve), solReserve: dec(pool.solReserve), verified: pool.verified, syncedAt: new Date() };
        await db.liquidityPool.upsert({ where: { tokenId: token.id }, update: live, create: {
          tokenId: token.id, address: c.migratedPool, destination: c.destination, programId: pool.programId, tokenVault: pool.tokenVault,
          solVault: pool.solVault, vaultAuthority: pool.authority, solMigrated: "0", tokensMigrated: "0", createdAt: token.graduatedAt ?? new Date(), ...live,
        } });
      }
      return updated;
    });
  }

  async syncConfig() {
    const c = await this.retry(() => this.client.fetchConfig(), "fetchConfig");
    if (!c) return null;
    const data = { ...c, graduationThreshold: dec(c.graduationThreshold), syncedAt: new Date() };
    await this.db.protocolConfig.upsert({ where: { id: INDEXER_ID }, create: { id: INDEXER_ID, ...data }, update: data });
    return c;
  }

  /**
   * Walks program signatures back to the stored cursor (or the beginning),
   * indexes anything missing in chronological order, then advances the cursor.
   */
  async reconcile(o: { full?: boolean; syncAccounts?: boolean } = {}) {
    const state = await this.db.indexerState.findUnique({ where: { id: INDEXER_ID } });
    let until = o.full ? undefined : state?.lastSignature ?? undefined;
    let floor: bigint | null = null;
    const all: SignatureInfo[] = [];
    let before: string | undefined;
    for (;;) {
      let page: SignatureInfo[];
      try {
        page = await this.retry(() => this.client.signatures({ before, until, limit: this.opts.pageSize }), "getSignaturesForAddress");
      } catch (e) {
        // The RPC may have pruned the cursor; fall back to scanning down to its slot.
        if (!until || !/not found/i.test(errMsg(e))) throw e;
        until = undefined; floor = state!.lastSlot; all.length = 0; before = undefined;
        continue;
      }
      all.push(...(floor === null ? page : page.filter((s) => BigInt(s.slot) >= floor!)));
      if (page.length < this.opts.pageSize) break;
      if (floor !== null && BigInt(page[page.length - 1].slot) < floor) break;
      before = page[page.length - 1].signature;
    }
    all.reverse();
    const known = new Set<string>();
    for (let i = 0; i < all.length; i += 500) {
      const rows = await this.db.transaction.findMany({ where: { signature: { in: all.slice(i, i + 500).map((s) => s.signature) } }, select: { signature: true } });
      rows.forEach((r) => known.add(r.signature));
    }
    let indexed = 0, failed = 0;
    let cursor: SignatureInfo | null = null;
    let blocked = false;
    for (const s of all) {
      if (!known.has(s.signature)) {
        try {
          const r = await this.indexSignature(s.signature);
          if (r.status === "indexed" || r.status === "failed_tx") indexed++;
        } catch (e) {
          failed++; blocked = true;
          this.log.error({ signature: s.signature, err: errMsg(e) }, "reconcile failed for signature");
          await this.db.indexerState.upsert({ where: { id: INDEXER_ID }, create: { id: INDEXER_ID, lastError: errMsg(e) }, update: { lastError: errMsg(e) } });
          continue;
        }
      }
      if (!blocked) cursor = s;
    }
    if (o.syncAccounts ?? true) {
      await this.syncConfig();
      if (o.full || !state?.lastSignature) {
        const slot = await this.retry(() => this.client.rpc.getSlot(this.client.commitment), "getSlot");
        for (const c of await this.retry(() => this.client.fetchAllCurves(), "fetchAllCurves")) {
          await this.syncCurve(c.mint, c, slot);
          await this.syncMetadata(c.mint);
          if (this.opts.refreshHolders) await this.syncHolders(c.mint).catch((e) => this.log.warn({ mint: c.mint, err: errMsg(e) }, "holder sync failed"));
        }
      }
    }
    const advance = cursor && (!state || BigInt(cursor.slot) >= state.lastSlot) ? { lastSignature: cursor.signature, lastSlot: BigInt(cursor.slot) } : {};
    const data = { ...advance, reconciledAt: new Date(), heartbeatAt: new Date(), ...(failed ? {} : { lastError: null }) };
    await this.db.indexerState.upsert({ where: { id: INDEXER_ID }, create: { id: INDEXER_ID, ...data }, update: data });
    return { scanned: all.length, indexed, failed };
  }

  /** Clears chain-derived rows and replays history. Off-chain data and moderation flags are kept. */
  async rebuild() {
    await this.db.$transaction(async (db) => {
      await db.trade.deleteMany(); await db.platformFee.deleteMany(); await db.creatorActivity.deleteMany();
      await db.candle.deleteMany(); await db.holder.deleteMany(); await db.liquidityPool.deleteMany();
      await db.graduationRecord.deleteMany(); await db.transaction.deleteMany(); await db.indexerState.deleteMany();
      await db.protocolConfig.deleteMany();
      const tokens = await db.token.findMany({ include: { launchConfig: true } });
      for (const t of tokens) {
        const lc = t.launchConfig!;
        const vs = toBig(lc.initialVirtualSol), vt = toBig(lc.initialVirtualToken);
        await db.token.update({ where: { id: t.id }, data: {
          status: "Active", circulatingSupply: t.totalSupply, price: priceString(vs, vt, t.decimals), marketCap: dec(marketCap(vs, vt, toBig(t.totalSupply))),
          liquidity: "0", progressBps: 0, volume: "0", buyVolume: "0", sellVolume: "0", buyCount: 0, sellCount: 0, tradeCount: 0,
          holderCount: 0, holdersSyncedAt: null, lastTradeAt: null, graduatedAt: null, trendingScore: 0,
        } });
        await db.bondingCurve.update({ where: { tokenId: t.id }, data: {
          status: "Active", virtualSol: lc.initialVirtualSol, virtualToken: lc.initialVirtualToken, realSol: "0", realToken: lc.curveAllocation,
          progressBps: 0, feesCollected: "0", creatorFeesAccrued: "0", lastSlot: 0n,
        } });
      }
    }, { timeout: 120_000 });
    const r = await this.reconcile({ full: true });
    await this.refreshTrending();
    return r;
  }

  async refreshTrending(now = new Date()) {
    const since = new Date(now.getTime() - TRENDING_WINDOW_MS);
    const trades = await this.db.trade.findMany({ where: { timestamp: { gte: since } }, select: { tokenId: true, side: true, grossSol: true, timestamp: true, price: true, trader: { select: { wallet: true } } } });
    const by = new Map<string, typeof trades>();
    for (const t of trades) { const l = by.get(t.tokenId); if (l) l.push(t); else by.set(t.tokenId, [t]); }
    const ids = [...by.keys()];
    const tokens = await this.db.token.findMany({ where: { id: { in: ids } }, select: { id: true, liquidity: true, creator: { select: { wallet: true } } } });
    const growth = new Map((await this.db.holder.groupBy({ by: ["tokenId"], where: { tokenId: { in: ids }, excluded: false, firstSeenAt: { gte: since } }, _count: true })).map((g) => [g.tokenId, g._count]));
    for (const t of tokens) {
      const { score } = trendingScore({
        trades: by.get(t.id)!.map((x) => ({ trader: x.trader.wallet, side: x.side, sol: toBig(x.grossSol), timestamp: x.timestamp, price: Number(x.price) })),
        liquidity: toBig(t.liquidity), newHolders: growth.get(t.id) ?? 0, creator: t.creator.wallet, now,
      });
      await this.db.token.update({ where: { id: t.id }, data: { trendingScore: score, trendingUpdatedAt: now } });
    }
    await this.db.token.updateMany({ where: { id: { notIn: ids }, trendingScore: { gt: 0 } }, data: { trendingScore: 0, trendingUpdatedAt: now } });
    return tokens.length;
  }

  async heartbeat() {
    await this.db.indexerState.upsert({ where: { id: INDEXER_ID }, create: { id: INDEXER_ID, heartbeatAt: new Date() }, update: { heartbeatAt: new Date() } });
  }
}
