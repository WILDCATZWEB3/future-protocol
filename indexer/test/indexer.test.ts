import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import { assertCluster, MAINNET_GENESIS, loadEnv, aggregateHolders, INDEXED_INSTRUCTIONS, INDEXER_ID, Indexer, isPrivateIp, parseMetadata, toBig, TxVerificationError, withRetry } from "@future/core";
import { FakeChain, randKey, randSig, resetDb, testDb, testLogger } from "@future/core/testing";
import { GraduationWorker, type CrankSender } from "../src/graduation";
import { loadCrank } from "../src/service";

const db = testDb();
const SOL = 1_000_000_000n;
let chain: FakeChain;
let ix: Indexer;
beforeEach(async () => {
  await resetDb(db);
  chain = await new FakeChain().ready();
  ix = new Indexer(db, chain.client, testLogger, { retries: 3, retryBaseMs: 1, fetchMetadata: false, pageSize: 3 });
});
after(() => db.$disconnect());

describe("decoding", () => {
  test("mainnet services check the RPC genesis hash", async () => {
    const on = (h: string) => ({ getGenesisHash: async () => h });
    await assertCluster(on(MAINNET_GENESIS), "mainnet-beta");
    await assert.rejects(assertCluster(on("EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"), "mainnet-beta"), /not mainnet-beta/);
    await assertCluster({ getGenesisHash: async () => { throw new Error("unused"); } }, "devnet");
  });

  test("requests v1 transactions from the RPC", async () => {
    let asked: unknown;
    (chain.rpc as any).getTransaction = async (_s: string, o: any) => { asked = o.maxSupportedTransactionVersion; return null; };
    await chain.client.getTransaction(randSig());
    assert.equal(asked, 1);
  });

  test("decodes launch, trade and graduation instructions and events", async () => {
    const l = await chain.launch({ base: "CATZ" });
    const d = chain.client.decodeTransaction(l.sig, chain.txs.get(l.sig)!);
    assert.equal(d.instructions[0].name, "create_launch");
    assert.equal(chain.client.instructionMint(d.instructions[0]), l.mint);
    assert.equal(d.events[0].name, "LaunchCreatedEvent");
    assert.equal(d.events[0].data.finalTicker, "CATZTURE");
    const t = await chain.trade(l.mint, randKey(), "buy", 100n * SOL);
    const td = chain.client.decodeTransaction(t.sig, chain.txs.get(t.sig)!);
    assert.deepEqual(td.events.map((e) => [e.name, e.index]), [["TradeEvent", 0], ["GraduationReadyEvent", 1]]);
    const seen = new Set(["create_launch", "buy"]);
    for (const k of ["beginGraduation", "markMigrationFailed", "retryGraduation"] as const) {
      const s = await chain.step(l.mint, k);
      seen.add(chain.client.decodeTransaction(s, chain.txs.get(s)!).instructions[0].name);
    }
    const c = await chain.complete(l.mint);
    seen.add(chain.client.decodeTransaction(c.sig, chain.txs.get(c.sig)!).instructions[0].name);
    const l2 = await chain.launch();
    const w = randKey();
    const b = await chain.trade(l2.mint, w, "buy", SOL);
    const s = await chain.trade(l2.mint, w, "sell", b.quote.tokenAmount / 2n);
    seen.add(chain.client.decodeTransaction(s.sig, chain.txs.get(s.sig)!).instructions[0].name);
    assert.deepEqual([...seen].sort(), [...INDEXED_INSTRUCTIONS].sort());
  });

  test("ignores event logs emitted by other programs", async () => {
    const l = await chain.launch();
    const log = chain.txs.get(l.sig)!.meta!.logMessages![1];
    const other = randKey();
    assert.equal(chain.client.decodeEvents([`Program ${other} invoke [1]`, log, `Program ${other} success`]).length, 0);
  });

  test("rejects mismatched signatures and unrelated transactions", async () => {
    const l = await chain.launch();
    assert.throws(() => chain.client.decodeTransaction(randSig(), chain.txs.get(l.sig)!), TxVerificationError);
    const payer = Keypair.generate().publicKey;
    const sig = chain.record(payer.toBase58(), [SystemProgram.transfer({ fromPubkey: payer, toPubkey: payer, lamports: 1 })], []);
    assert.equal((await ix.indexSignature(sig)).status, "skipped");
  });
});

describe("indexing", () => {
  test("writes token, curve, trades, fees, candles and holders", async () => {
    const l = await chain.launch({ base: "MOON" });
    const a = randKey(), b = randKey();
    const t1 = await chain.trade(l.mint, a, "buy", 2n * SOL);
    chain.now += 30;
    const t2 = await chain.trade(l.mint, b, "buy", SOL);
    const t3 = await chain.trade(l.mint, a, "sell", t1.quote.tokenAmount / 2n);
    for (const s of [l.sig, t1.sig, t2.sig, t3.sig]) assert.equal((await ix.indexSignature(s)).status, "indexed");
    const tok = await db.token.findUniqueOrThrow({ where: { mint: l.mint }, include: { curve: true, launchConfig: true, metadata: true } });
    assert.equal(tok.ticker, "MOONTURE");
    assert.equal(tok.tradeCount, 3);
    assert.equal(tok.buyCount, 2);
    assert.equal(toBig(tok.volume), t1.quote.grossSol + t2.quote.grossSol + t3.quote.grossSol);
    assert.equal(toBig(tok.curve!.realSol), t3.quote.after.realSol);
    assert.equal(tok.holderCount, 2);
    assert.equal(await db.platformFee.count(), 6);
    assert.ok((await db.candle.count()) >= 1);
    assert.equal(await db.creatorActivity.count({ where: { kind: "LAUNCH" } }), 1);
  });

  test("deduplicates repeated and concurrent signatures", async () => {
    const l = await chain.launch();
    const t = await chain.trade(l.mint, randKey(), "buy", SOL);
    await ix.indexSignature(l.sig);
    const res = await Promise.all([ix.indexSignature(t.sig), ix.indexSignature(t.sig), ix.indexSignature(t.sig)]);
    assert.ok(res.every((r) => r.status === "indexed"));
    assert.equal((await ix.indexSignature(t.sig)).status, "duplicate");
    const other = new Indexer(db, chain.client, testLogger, { retries: 1, retryBaseMs: 1, fetchMetadata: false });
    const d = chain.client.decodeTransaction(t.sig, chain.txs.get(t.sig)!);
    assert.equal((await other.apply(d)).status, "duplicate");
    assert.equal(await db.trade.count(), 1);
    assert.equal((await db.token.findUniqueOrThrow({ where: { mint: l.mint } })).tradeCount, 1);
  });

  test("records failed transactions without trades", async () => {
    const l = await chain.launch();
    await ix.indexSignature(l.sig);
    const f = await chain.failedTrade(l.mint, randKey());
    assert.equal((await ix.indexSignature(f)).status, "failed_tx");
    assert.equal((await db.transaction.findUniqueOrThrow({ where: { signature: f } })).status, "FAILED");
    assert.equal(await db.trade.count(), 0);
  });

  test("retries transient RPC errors", async () => {
    const l = await chain.launch();
    chain.failures = 2;
    assert.equal((await ix.indexSignature(l.sig)).status, "indexed");
    let n = 0;
    await assert.rejects(withRetry(async () => { n++; throw new Error("x"); }, { retries: 2, baseMs: 1 }));
    assert.equal(n, 3);
  });

  test("out-of-order trade creates the token from chain state", async () => {
    const l = await chain.launch();
    const t = await chain.trade(l.mint, randKey(), "buy", SOL);
    await ix.indexSignature(t.sig);
    await ix.indexSignature(l.sig);
    const tok = await db.token.findUniqueOrThrow({ where: { mint: l.mint }, include: { curve: true } });
    assert.equal(tok.launchSignature, l.sig);
    assert.equal(toBig(tok.curve!.realSol), t.quote.after.realSol);
  });

  test("older trades do not roll back newer curve state", async () => {
    const l = await chain.launch();
    await ix.indexSignature(l.sig);
    const t1 = await chain.trade(l.mint, randKey(), "buy", SOL);
    const t2 = await chain.trade(l.mint, randKey(), "buy", SOL);
    await ix.indexSignature(t2.sig);
    await ix.indexSignature(t1.sig);
    const c = await db.bondingCurve.findFirstOrThrow();
    assert.equal(toBig(c.realSol), t2.quote.after.realSol);
  });

  test("tracks graduation through to a verified pool", async () => {
    const l = await chain.launch({ dest: "Meteora" });
    await chain.trade(l.mint, randKey(), "buy", 100n * SOL);
    await ix.reconcile();
    assert.equal((await db.token.findFirstOrThrow()).status, "MigrationPending");
    await chain.step(l.mint, "beginGraduation");
    await chain.step(l.mint, "markMigrationFailed");
    await ix.reconcile();
    assert.equal((await db.graduationRecord.findFirstOrThrow()).status, "MigrationFailed");
    await chain.step(l.mint, "retryGraduation");
    const c = await chain.complete(l.mint);
    await ix.reconcile();
    const tok = await db.token.findFirstOrThrow({ include: { pool: true, graduation: true } });
    assert.equal(tok.status, "Graduated");
    assert.equal(tok.pool!.address, c.pool);
    assert.ok(tok.pool!.verified);
    assert.equal(tok.graduation!.attempts, 2);
    assert.equal(tok.holderCount, 1);
  });
});

describe("reconciliation", () => {
  test("backfills missed signatures across pages and advances the cursor", async () => {
    const l = await chain.launch();
    for (let i = 0; i < 7; i++) await chain.trade(l.mint, randKey(), "buy", SOL / 10n);
    const r = await ix.reconcile();
    assert.equal(r.indexed, 8);
    assert.equal(await db.trade.count(), 7);
    const st = await db.indexerState.findUniqueOrThrow({ where: { id: INDEXER_ID } });
    assert.equal(st.lastSignature, chain.order.at(-1));
    await chain.trade(l.mint, randKey(), "buy", SOL / 10n);
    const r2 = await ix.reconcile();
    assert.equal(r2.scanned, 1);
    assert.equal(r2.indexed, 1);
  });

  test("does not advance the cursor past a failure", async () => {
    const l = await chain.launch();
    const t1 = await chain.trade(l.mint, randKey(), "buy", SOL);
    await chain.trade(l.mint, randKey(), "buy", SOL);
    const orig = chain.rpc.getTransaction;
    (chain.rpc as any).getTransaction = async (s: string) => (s === t1.sig ? null : orig(s));
    const r = await ix.reconcile({ syncAccounts: false });
    assert.equal(r.failed, 1);
    assert.equal((await db.indexerState.findUniqueOrThrow({ where: { id: INDEXER_ID } })).lastSignature, l.sig);
    (chain.rpc as any).getTransaction = orig;
    const r2 = await ix.reconcile({ syncAccounts: false });
    assert.equal(r2.indexed, 1);
    assert.equal(await db.trade.count(), 2);
  });

  test("falls back to the cursor slot when the cursor signature was pruned", async () => {
    const l = await chain.launch();
    await ix.reconcile({ syncAccounts: false });
    await chain.trade(l.mint, randKey(), "buy", SOL);
    const orig = chain.rpc.getSignaturesForAddress;
    (chain.rpc as any).getSignaturesForAddress = async (k: PublicKey, o: any) => {
      if (o.until) throw new Error(`failed to get signatures for address: Transaction ${o.until} not found`);
      return orig(k, o);
    };
    assert.equal((await ix.reconcile({ syncAccounts: false })).indexed, 1);
  });

  test("rebuild reproduces chain data and keeps app data", async () => {
    const l = await chain.launch();
    await chain.trade(l.mint, randKey(), "buy", SOL);
    await ix.reconcile();
    const before = await db.token.findFirstOrThrow();
    await db.token.update({ where: { id: before.id }, data: { hidden: true } });
    await db.profile.create({ data: { userId: before.creatorId, username: "maker" } });
    await ix.rebuild();
    const afterT = await db.token.findFirstOrThrow();
    assert.equal(toBig(afterT.volume), toBig(before.volume));
    assert.equal(afterT.tradeCount, 1);
    assert.ok(afterT.hidden);
    assert.equal(await db.profile.count(), 1);
  });

  test("refreshTrending scores active tokens", async () => {
    chain.now = Math.floor(Date.now() / 1000) - 600;
    const l = await chain.launch();
    for (let i = 0; i < 6; i++) { chain.now += 30; await chain.trade(l.mint, randKey(), "buy", SOL / 2n); }
    await ix.reconcile();
    await ix.refreshTrending();
    assert.ok((await db.token.findFirstOrThrow()).trendingScore > 0);
  });
});

describe("holders and metadata", () => {
  test("aggregates by owner and excludes program vaults", async () => {
    const l = await chain.launch();
    const w = randKey();
    chain.hold(l.mint, w, 100n); chain.hold(l.mint, w, 50n); chain.hold(l.mint, randKey(), 0n);
    chain.hold(l.mint, chain.client.raydiumAuthority.toBase58(), 999n);
    await ix.indexSignature(l.sig);
    const hs = await db.holder.findMany({ where: { excluded: false } });
    assert.equal(hs.length, 1);
    assert.equal(toBig(hs[0].balance), 150n);
    assert.equal(hs[0].accountCount, 2);
    assert.equal(await db.holder.count({ where: { excluded: true } }), 2);
    const agg = aggregateHolders([{ address: "a", owner: "o", amount: 5n }, { address: "a", owner: "o", amount: 5n }], new Map());
    assert.equal(agg[0].balance, 5n);
  });

  test("sanitizes metadata and blocks private hosts", () => {
    const m = parseMetadata({ description: "<script>x</script>hi", image: "javascript:alert(1)", twitter: "https://evil.com/x", telegram: "https://t.me/future" });
    assert.equal(m.description, "xhi");
    assert.equal(m.imageUrl, null);
    assert.equal(m.twitter, null);
    assert.equal(m.telegram, "https://t.me/future");
    for (const ip of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "192.168.1.1", "::1", "fd00::1"]) assert.ok(isPrivateIp(ip));
    assert.ok(!isPrivateIp("1.1.1.1"));
  });
});

describe("graduation worker", () => {
  class FakeSender implements CrankSender {
    operator = Keypair.generate().publicKey;
    failComplete = 0;
    sent: string[] = [];
    constructor(readonly mint: string) {}
    async send(ixs: TransactionInstruction[], extra: Keypair[] = []) {
      const name = chain.client.coder.instruction.decode(ixs.at(-1)!.data)!.name;
      this.sent.push(name);
      const op = this.operator.toBase58();
      if (name === "complete_graduation") {
        if (this.failComplete-- > 0) throw new Error("dex failure");
        if (chain.tokens.get(this.mint)!.dest === "Meteora") assert.equal(extra.length, 1);
        return (await chain.complete(this.mint, op)).sig;
      }
      const kind = ({ begin_graduation: "beginGraduation", retry_graduation: "retryGraduation", mark_migration_failed: "markMigrationFailed" } as const)[name as "begin_graduation"];
      return chain.step(this.mint, kind, op);
    }
  }
  const setup = async (dest: "Raydium" | "Meteora") => {
    const l = await chain.launch({ dest });
    await chain.trade(l.mint, randKey(), "buy", 100n * SOL);
    await ix.reconcile();
    const s = new FakeSender(l.mint);
    const w = new GraduationWorker(db, chain.client, ix, s, testLogger, { maxAttempts: 3, retryBaseMs: 0, rentBudget: SOL / 2n });
    return { l, s, w };
  };

  for (const dest of ["Raydium", "Meteora"] as const) {
    test(`graduates to ${dest}`, async () => {
      const { l, s, w } = await setup(dest);
      assert.equal((await w.tick())[l.mint], "graduated");
      assert.deepEqual(s.sent, ["begin_graduation", "complete_graduation"]);
      assert.equal((await db.token.findFirstOrThrow()).status, "Graduated");
      assert.deepEqual(await w.tick(), {});
    });
  }

  test("marks failures and retries", async () => {
    const { l, s, w } = await setup("Raydium");
    s.failComplete = 1;
    assert.equal((await w.tick())[l.mint], "failed");
    let g = await db.graduationRecord.findFirstOrThrow();
    assert.equal(g.status, "MigrationFailed");
    assert.equal(g.lastError, "dex failure");
    assert.equal((await w.tick())[l.mint], "graduated");
    assert.ok(s.sent.includes("retry_graduation"));
    g = await db.graduationRecord.findFirstOrThrow();
    assert.equal(g.status, "Graduated");
    assert.equal(g.lastError, null);
  });

  test("stops after max attempts", async () => {
    const { l, s, w } = await setup("Raydium");
    s.failComplete = 10;
    await w.tick(); await w.tick();
    assert.equal((await w.tick())[l.mint], "exhausted");
    assert.deepEqual(await w.tick(), {});
  });

  test("uses the Meteora fallback config when the primary pool is taken", async () => {
    const { l, w } = await setup("Meteora");
    const c = (await chain.client.fetchCurve(l.mint))!;
    chain.accounts.set(chain.client.meteoraPool(l.mint).toBase58(), { owner: chain.client.meteora, data: Buffer.alloc(8), lamports: 1 });
    await assert.rejects(w.build(c), /fallback/);
    const fb = randKey();
    chain.setConfig({ meteora: fb }); await chain.ready();
    assert.equal((await w.build(c)).pool, chain.client.meteoraPool(l.mint, new PublicKey(fb)).toBase58());
  });

  test("leaves another operator's fresh attempt alone", async () => {
    const { l, s, w } = await setup("Raydium");
    chain.now = Math.floor(Date.now() / 1000);
    await ix.indexSignature(await chain.step(l.mint, "beginGraduation", randKey()));
    assert.equal((await w.tick())[l.mint], "skipped");
    assert.deepEqual(s.sent, []);
  });

  test("completes an abandoned attempt from another operator", async () => {
    const { l, s, w } = await setup("Raydium");
    await ix.indexSignature(await chain.step(l.mint, "beginGraduation", randKey()));
    assert.equal((await w.tick())[l.mint], "graduated");
    assert.deepEqual(s.sent, ["complete_graduation"]);
  });

  test("retries a failed takeover without marking it failed", async () => {
    const { l, s, w } = await setup("Raydium");
    await ix.indexSignature(await chain.step(l.mint, "beginGraduation", randKey()));
    s.failComplete = 1;
    assert.equal((await w.tick())[l.mint], "failed");
    assert.equal((await w.tick())[l.mint], "graduated");
    assert.deepEqual(s.sent, ["complete_graduation", "complete_graduation"]);
  });

  test("loads the crank key without leaking it", () => {
    const k = Keypair.generate();
    const secret = JSON.stringify(Array.from(k.secretKey));
    const e = (o: Record<string, string>) => loadEnv({ DATABASE_URL: "postgresql://u@db/app", ...o });
    assert.ok(loadCrank(e({ GRADUATION_CRANK_SECRET: secret }))!.publicKey.equals(k.publicKey));
    assert.throws(() => loadCrank(e({ GRADUATION_CRANK_SECRET: "[12,34,secret" })), (err: Error) => err.message === "GRADUATION_CRANK_SECRET is not a valid base58 or JSON keypair");
    const main = { SOLANA_NETWORK: "mainnet-beta", SOLANA_RPC_URL: "https://rpc.example.com", GRADUATION_CRANK_SECRET: secret };
    assert.ok(loadCrank(e(main)));
    assert.throws(() => loadCrank(e({ ...main, ADMIN_WALLETS: k.publicKey.toBase58() })), /separate wallet/);
  });
});
