import {
  AddressLookupTableProgram, ComputeBudgetProgram, Keypair, PublicKey, TransactionMessage, VersionedTransaction,
  type AddressLookupTableAccount, type Connection, type TransactionInstruction,
} from "@solana/web3.js";
import { errMsg, sleep, type CurveAccount, type Db, type Indexer, type LaunchpadClient, type Logger } from "@future/core";

export interface CrankSender {
  operator: PublicKey;
  send(ixs: TransactionInstruction[], extraSigners?: Keypair[], useLookup?: boolean): Promise<string>;
  cleanup?(): Promise<void>;
}

export interface GraduationOptions { maxAttempts: number; retryBaseMs: number; rentBudget: bigint; priorityFee?: number; lockMs?: number; takeoverMs?: number }

/** Sends crank transactions, using a temporary lookup table for the large migration instruction. */
export class RpcCrankSender implements CrankSender {
  readonly operator: PublicKey;
  private retired: PublicKey[] = [];
  constructor(readonly connection: Connection, readonly crank: Keypair, readonly log: Logger) { this.operator = crank.publicKey; }

  private async raw(ixs: TransactionInstruction[], signers: Keypair[], luts: AddressLookupTableAccount[] = []) {
    const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({ payerKey: this.operator, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(luts);
    const tx = new VersionedTransaction(msg);
    tx.sign(signers);
    const wire = tx.serialize();
    const sig = await this.connection.sendRawTransaction(wire, { preflightCommitment: "confirmed", maxRetries: 0 });
    for (;;) {
      const st = (await this.connection.getSignatureStatuses([sig])).value[0];
      if (st?.err) throw new Error(`Transaction ${sig} failed: ${JSON.stringify(st.err)}`);
      if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return sig;
      if ((await this.connection.getBlockHeight("confirmed")) > lastValidBlockHeight) {
        const last = (await this.connection.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
        if (last && !last.err) return sig;
        throw new Error(`Transaction ${sig} expired before confirmation`);
      }
      await sleep(1500);
      await this.connection.sendRawTransaction(wire, { skipPreflight: true, maxRetries: 0 }).catch(() => undefined);
    }
  }

  async send(ixs: TransactionInstruction[], extra: Keypair[] = [], useLookup = false) {
    if (!useLookup) return this.raw(ixs, [this.crank, ...extra]);
    const slot = await this.connection.getSlot("finalized");
    const [create, lut] = AddressLookupTableProgram.createLookupTable({ authority: this.operator, payer: this.operator, recentSlot: slot });
    const keys = new Map<string, PublicKey>();
    for (const ix of ixs) for (const k of ix.keys) if (!k.isSigner) keys.set(k.pubkey.toBase58(), k.pubkey);
    const all = [...keys.values()];
    const extend = (addresses: PublicKey[]) => AddressLookupTableProgram.extendLookupTable({ lookupTable: lut, authority: this.operator, payer: this.operator, addresses });
    await this.raw([create, extend(all.slice(0, 20))], [this.crank]);
    try {
      for (let i = 20; i < all.length; i += 20) await this.raw([extend(all.slice(i, i + 20))], [this.crank]);
      const table = (await this.connection.getAddressLookupTable(lut, { commitment: "confirmed" })).value;
      if (!table) throw new Error("Lookup table not found");
      for (let i = 0; (await this.connection.getSlot("confirmed")) <= table.state.lastExtendedSlot; i++) {
        if (i > 60) throw new Error("Lookup table did not activate");
        await sleep(400);
      }
      return await this.raw(ixs, [this.crank, ...extra], [table]);
    } finally {
      try {
        await this.raw([AddressLookupTableProgram.deactivateLookupTable({ lookupTable: lut, authority: this.operator })], [this.crank]);
        this.retired.push(lut);
      } catch (e) { this.log.warn({ lut: lut.toBase58(), err: errMsg(e) }, "could not deactivate lookup table"); }
    }
  }

  /** Reclaims rent from deactivated lookup tables once their cooldown has passed. */
  async cleanup() {
    const keep: PublicKey[] = [];
    const slot = await this.connection.getSlot("confirmed");
    for (const lut of this.retired) {
      const t = (await this.connection.getAddressLookupTable(lut)).value;
      if (!t) continue;
      if (BigInt(slot) <= t.state.deactivationSlot + 600n) { keep.push(lut); continue; }
      try { await this.raw([AddressLookupTableProgram.closeLookupTable({ lookupTable: lut, authority: this.operator, recipient: this.operator })], [this.crank]); }
      catch { keep.push(lut); }
    }
    this.retired = keep;
  }
}

export type GraduationOutcome = "graduated" | "failed" | "skipped" | "exhausted";

export class GraduationWorker {
  constructor(readonly db: Db, readonly client: LaunchpadClient, readonly indexer: Indexer, readonly sender: CrankSender, readonly log: Logger, readonly opts: GraduationOptions) {}

  private budget(units: number) {
    const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units })];
    if (this.opts.priorityFee) ixs.push(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: this.opts.priorityFee }));
    return ixs;
  }
  private async index(sig: string) {
    try { await this.indexer.indexSignature(sig); } catch (e) { this.log.warn({ signature: sig, err: errMsg(e) }, "index after crank failed"); }
  }

  async tick() {
    const now = new Date();
    const due = await this.db.graduationRecord.findMany({
      where: {
        status: { in: ["MigrationPending", "Graduating", "MigrationFailed"] },
        workerFailures: { lt: this.opts.maxAttempts },
        AND: [{ OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] }, { OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] }],
      },
      include: { token: { select: { mint: true } } }, orderBy: { updatedAt: "asc" }, take: 10,
    });
    const results: Record<string, GraduationOutcome> = {};
    for (const g of due) {
      const lock = await this.db.graduationRecord.updateMany({
        where: { id: g.id, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
        data: { lockedUntil: new Date(Date.now() + (this.opts.lockMs ?? 5 * 60_000)) },
      });
      if (!lock.count) continue;
      try { results[g.token.mint] = await this.process(g.token.mint); }
      catch (e) { results[g.token.mint] = await this.fail(g.token.mint, e); }
      finally { await this.db.graduationRecord.updateMany({ where: { id: g.id }, data: { lockedUntil: null } }); }
    }
    return results;
  }

  async build(c: CurveAccount) {
    const cfg = await this.client.fetchConfig();
    if (!cfg) throw new Error("GlobalConfig not found");
    let fallback: string | null = null;
    let nft: Keypair | undefined;
    if (c.destination === "Meteora") {
      nft = Keypair.generate();
      const primary = await this.client.rpc.getAccountInfo(this.client.meteoraPool(c.mint), this.client.commitment);
      if (primary && primary.data.length > 0) {
        if (!cfg.meteoraFallbackConfig) throw new Error("Meteora pool address is taken and no fallback config is set");
        fallback = cfg.meteoraFallbackConfig;
      }
    }
    const { ix, pool } = await this.client.completeGraduationIx({
      operator: this.sender.operator, mint: c.mint, dest: c.destination, rentBudget: this.opts.rentBudget,
      raydiumConfig: cfg.raydiumAmmConfig, meteoraFallback: fallback, nftMint: nft?.publicKey,
    });
    return { ixs: [...this.budget(1_400_000), ix], signers: nft ? [nft] : [], pool: pool.toBase58() };
  }

  async process(mint: string): Promise<GraduationOutcome> {
    let c = await this.client.fetchCurve(mint);
    if (!c) return "skipped";
    if (c.status === "Graduated" || c.status === "Active") { await this.indexer.syncCurve(mint, c); return "skipped"; }
    const op = this.sender.operator;
    if (c.status === "MigrationPending" || c.status === "MigrationFailed") {
      // Validate the migration plan before moving the curve into Graduating.
      await this.build(c);
      const kind = c.status === "MigrationPending" ? "beginGraduation" : "retryGraduation";
      await this.index(await this.sender.send([...this.budget(100_000), await this.client.graduationStepIx(kind, op, mint)]));
      c = (await this.client.fetchCurve(mint))!;
    } else if (c.migrationOperator !== op.toBase58()) {
      // Give another operator time to finish, then take over. complete_graduation
      // is permissionless, so an abandoned attempt can't stall the migration.
      if (!(await this.abandoned(mint, c))) return "skipped";
      this.log.warn({ mint, operator: c.migrationOperator }, "taking over an abandoned graduation attempt");
    }
    if (c.status !== "Graduating") return "skipped";
    try {
      const plan = await this.build(c);
      const sig = await this.sender.send(plan.ixs, plan.signers, true);
      const after = await this.client.fetchCurve(mint);
      if (!after || after.status !== "Graduated" || after.migratedPool !== plan.pool) throw new Error("Graduation was not recorded on chain");
      const pool = await this.client.verifyPool(c.destination, mint, plan.pool);
      if (!pool.verified) throw new Error("Migrated pool could not be verified");
      await this.index(sig);
      this.log.info({ mint, pool: plan.pool, signature: sig, destination: c.destination }, "graduated");
      return "graduated";
    } catch (e) {
      const now = await this.client.fetchCurve(mint).catch(() => null);
      if (now?.status === "Graduated") {
        // The transaction landed even though confirmation errored.
        await this.indexer.reconcile({ syncAccounts: false }).catch(() => undefined);
        await this.indexer.syncCurve(mint, now);
        return "graduated";
      }
      if (now?.status === "Graduating" && now.migrationOperator === op.toBase58()) {
        try { await this.index(await this.sender.send([...this.budget(100_000), await this.client.graduationStepIx("markMigrationFailed", op, mint)])); }
        catch (m) { this.log.error({ mint, err: errMsg(m) }, "could not mark migration failed"); }
      }
      return this.fail(mint, e);
    }
  }

  private async abandoned(mint: string, c: CurveAccount) {
    const g = await this.db.graduationRecord.findFirst({ where: { token: { mint } }, select: { history: true, readyAt: true } });
    if (!g) return false;
    const history = Array.isArray(g.history) ? (g.history as any[]) : [];
    const start = [...history].reverse().find((h) => h?.status === "Graduating" && h.actor === c.migrationOperator);
    const since = start?.at ? Date.parse(start.at) : g.readyAt?.getTime();
    if (!since || Number.isNaN(since)) return false;
    return Date.now() - since >= (this.opts.takeoverMs ?? 120_000);
  }

  private async fail(mint: string, e: unknown): Promise<GraduationOutcome> {
    const g = await this.db.graduationRecord.findFirst({ where: { token: { mint } } });
    if (!g) return "failed";
    const n = g.workerFailures + 1;
    const delay = Math.min(this.opts.retryBaseMs * 2 ** (n - 1), 3600_000);
    await this.db.graduationRecord.update({ where: { id: g.id }, data: { workerFailures: n, lastError: errMsg(e), nextRetryAt: new Date(Date.now() + delay) } });
    this.log.error({ mint, attempt: n, err: errMsg(e) }, "graduation failed");
    return n >= this.opts.maxAttempts ? "exhausted" : "failed";
  }
}
