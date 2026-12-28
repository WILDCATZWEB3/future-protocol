import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { Keypair, type Connection } from "@solana/web3.js";
import bs58 from "bs58";
import { errMsg, type Env, type Indexer, type Logger } from "@future/core";
import type { GraduationWorker } from "./graduation";

/** Parses a crank key without letting parser errors echo any of the secret. */
function parseCrank(raw: string, source: string): Keypair {
  const s = raw.trim();
  try {
    const bytes = s.startsWith("[") ? Uint8Array.from(JSON.parse(s) as number[]) : bs58.decode(s);
    return Keypair.fromSecretKey(bytes);
  } catch {
    throw new Error(`${source} is not a valid base58 or JSON keypair`);
  }
}

export function loadCrank(env: Env): Keypair | null {
  let crank: Keypair | null = null;
  if (env.GRADUATION_CRANK_SECRET) crank = parseCrank(env.GRADUATION_CRANK_SECRET, "GRADUATION_CRANK_SECRET");
  else if (env.GRADUATION_CRANK_KEYPAIR_PATH) {
    for (const p of [resolve(env.GRADUATION_CRANK_KEYPAIR_PATH), resolve("..", env.GRADUATION_CRANK_KEYPAIR_PATH)]) {
      if (existsSync(p)) { crank = parseCrank(readFileSync(p, "utf8"), "GRADUATION_CRANK_KEYPAIR_PATH"); break; }
    }
  }
  if (crank && env.SOLANA_NETWORK === "mainnet-beta" && env.ADMIN_WALLETS.includes(crank.publicKey.toBase58())) {
    throw new Error("The graduation crank must be a separate wallet from every ADMIN_WALLETS entry on mainnet-beta");
  }
  return crank;
}

export interface Loop { name: string; every: number; fn: () => Promise<unknown> }

export class IndexerService {
  private timers: NodeJS.Timeout[] = [];
  private subs: { kind: "logs" | "program"; id: number }[] = [];
  private running = new Set<string>();
  private stopped = false;
  lastEventAt: Date | null = null;
  readonly loops: Record<string, { lastRun: string | null; lastError: string | null }> = {};

  constructor(readonly connection: Connection, readonly indexer: Indexer, readonly log: Logger, readonly env: Env, readonly graduation: GraduationWorker | null) {}

  subscribe() {
    const id = this.indexer.client.id;
    const commitment = this.indexer.client.commitment;
    this.subs.push({ kind: "logs", id: this.connection.onLogs(id, (l) => {
      this.lastEventAt = new Date();
      this.indexer.indexSignature(l.signature).catch((e) => this.log.error({ signature: l.signature, err: errMsg(e) }, "live indexing failed; reconcile will retry"));
    }, commitment) });
    // Account changes are a second signal: if a log notification was missed, reconcile sooner.
    let pending: NodeJS.Timeout | null = null;
    this.subs.push({ kind: "program", id: this.connection.onProgramAccountChange(id, () => {
      if (pending || this.stopped) return;
      pending = setTimeout(() => { pending = null; void this.run({ name: "reconcile", every: 0, fn: () => this.indexer.reconcile() }); }, 2000);
    }, { commitment }) });
  }

  async run(l: Loop) {
    if (this.stopped || this.running.has(l.name)) return;
    this.running.add(l.name);
    const st = (this.loops[l.name] ??= { lastRun: null, lastError: null });
    try { await l.fn(); st.lastError = null; }
    catch (e) { st.lastError = errMsg(e); this.log.error({ loop: l.name, err: st.lastError }, "loop failed"); }
    finally { st.lastRun = new Date().toISOString(); this.running.delete(l.name); }
  }

  async refreshHolders() {
    const tokens = await this.indexer.db.token.findMany({ orderBy: { holdersSyncedAt: { sort: "asc", nulls: "first" } }, take: 50, select: { mint: true, status: true } });
    for (const t of tokens) {
      if (this.stopped) return;
      try {
        await this.indexer.syncHolders(t.mint);
        if (t.status === "Graduated") await this.indexer.syncCurve(t.mint);
      } catch (e) { this.log.warn({ mint: t.mint, err: errMsg(e) }, "refresh failed"); }
    }
    const missing = await this.indexer.db.tokenMetadata.findMany({ where: { fetchedAt: null, fetchError: null }, take: 20, select: { token: { select: { mint: true } } } });
    for (const m of missing) await this.indexer.syncMetadata(m.token.mint);
  }

  async start() {
    this.subscribe();
    await this.run({ name: "reconcile", every: 0, fn: () => this.indexer.reconcile() });
    const loops: Loop[] = [
      { name: "reconcile", every: this.env.INDEXER_RECONCILE_INTERVAL_MS, fn: () => this.indexer.reconcile() },
      { name: "holders", every: this.env.INDEXER_HOLDER_REFRESH_MS, fn: () => this.refreshHolders() },
      { name: "stats", every: this.env.INDEXER_STATS_INTERVAL_MS, fn: async () => { await this.indexer.refreshTrending(); await this.indexer.heartbeat(); } },
    ];
    if (this.graduation) {
      loops.push({ name: "graduation", every: this.env.GRADUATION_INTERVAL_MS, fn: () => this.graduation!.tick() });
      loops.push({ name: "lookup-cleanup", every: 10 * 60_000, fn: async () => this.graduation!.sender.cleanup?.() });
    }
    for (const l of loops) {
      void this.run(l);
      this.timers.push(setInterval(() => void this.run(l), l.every));
    }
  }

  async stop() {
    this.stopped = true;
    this.timers.forEach(clearInterval);
    for (const s of this.subs) {
      await (s.kind === "logs" ? this.connection.removeOnLogsListener(s.id) : this.connection.removeProgramAccountChangeListener(s.id)).catch(() => undefined);
    }
  }
}
