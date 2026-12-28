// End-to-end check against a local validator running the real program and DEX binaries.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { Connection, Keypair, VersionedTransaction } from "@solana/web3.js";
import { Indexer, LaunchpadClient, loadEnv, sleep, toBig } from "@future/core";
import { testDb, testLogger } from "@future/core/testing";
import { Client, loadKeypair, METEORA_CONFIG, RAYDIUM_CONFIG } from "../../../tests/client";
import { buildApp } from "../../../backend/src/app";
import { GraduationWorker, RpcCrankSender } from "../../src/graduation";
import { IndexerService } from "../../src/service";

const SOL = 1_000_000_000n;
const rpc = process.env.TEST_RPC!;
const admin = loadKeypair(process.env.TEST_ADMIN!);
const conn = new Connection(rpc, "confirmed");
const tc = new Client(conn, admin);
const db = testDb();
const client = new LaunchpadClient(conn);
const ix = new Indexer(db, client, testLogger, { retries: 8, retryBaseMs: 300, fetchMetadata: false });
const env = loadEnv({ NODE_ENV: "test", DATABASE_URL: process.env.TEST_DATABASE_URL, SOLANA_NETWORK: "localnet", SOLANA_RPC_URL: rpc, INDEXER_FETCH_METADATA: "false", ADMIN_WALLETS: admin.publicKey.toBase58() });
const sender = new RpcCrankSender(conn, admin, testLogger);
const worker = new GraduationWorker(db, client, ix, sender, testLogger, { maxAttempts: 3, retryBaseMs: 100, rentBudget: SOL / 2n });
const service = new IndexerService(conn, ix, testLogger, env, null);
after(async () => { await service.stop(); await db.$disconnect(); });

async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await sleep(300);
  }
}

test("live indexing, API launch and both graduations on a local validator", async () => {
  const cfg = { feeRecipient: admin.publicKey, platformFeeBps: 50, creatorFeeBps: 25, graduationThresholdLamports: SOL, paused: false };
  await tc.initConfig(admin, cfg);
  await tc.updateConfig(admin, cfg, { raydium: RAYDIUM_CONFIG, meteora: METEORA_CONFIG });
  await ix.reconcile();
  service.subscribe();
  const { app } = await buildApp({ env, db, client, indexer: ix, logger: testLogger });

  const creator = Keypair.generate();
  await conn.confirmTransaction(await conn.requestAirdrop(creator.publicKey, 50 * Number(SOL)), "confirmed");
  for (const [base, dest] of [["RAY", "Raydium"], ["MET", "Meteora"]] as const) {
    const mint = Keypair.generate();
    const prep = await app.inject({ method: "POST", url: "/api/launch/prepare", payload: { creator: creator.publicKey.toBase58(), mint: mint.publicKey.toBase58(), name: base + " Token", baseTicker: base, description: "local", graduationDestination: dest } });
    assert.equal(prep.statusCode, 200, prep.body);
    const tx = VersionedTransaction.deserialize(Buffer.from(prep.json().transaction, "base64"));
    tx.sign([creator, mint]);
    const sig = await conn.sendTransaction(tx);
    await conn.confirmTransaction(sig, "confirmed");
    const ver = await app.inject({ method: "POST", url: "/api/launch/verify", payload: { signature: sig } });
    assert.equal(ver.statusCode, 200, ver.body);
    assert.equal(ver.json().token.ticker, base + "TURE");
    assert.equal(ver.json().token.description, "local");

    const m = mint.publicKey.toBase58();
    const buySig = await tc.buy(creator, mint.publicKey, SOL / 5n);
    await waitFor(() => db.trade.findFirst({ where: { signature: buySig } }));
    const t = await db.trade.findFirstOrThrow({ where: { signature: buySig } });
    const sellSig = await tc.sell(creator, mint.publicKey, toBig(t.tokenAmount) / 2n);
    await waitFor(() => db.trade.findFirst({ where: { signature: sellSig } }));
    await waitFor(async () => (await db.token.findUnique({ where: { mint: m } }))?.holderCount === 1);
    const pf = (await app.inject({ url: `/api/portfolio/${creator.publicKey.toBase58()}` })).json();
    assert.ok(pf.holdings.find((h: any) => h.mint === m).pnl.reliable);

    await tc.buy(creator, mint.publicKey, 2n * SOL);
    await waitFor(async () => (await db.token.findUnique({ where: { mint: m } }))?.status === "MigrationPending");
    const res = await worker.tick();
    const g = await db.graduationRecord.findFirstOrThrow({ where: { token: { mint: m } } });
    assert.equal(res[m], "graduated", g.lastError ?? "");
    const pool = await db.liquidityPool.findFirstOrThrow({ where: { token: { mint: m } } });
    assert.ok(pool.verified);
    assert.equal(pool.destination, dest);
    const holders = (await app.inject({ url: `/api/tokens/${m}/holders` })).json();
    assert.equal(holders.holderCount, 1);
    assert.ok(holders.excluded.some((e: any) => e.reason.endsWith("pool_vault")));
    console.log(dest, "pool", pool.address, "tx", pool.signature);
  }
  const before = await db.trade.count();
  await ix.rebuild();
  assert.equal(await db.trade.count(), before);
  assert.equal(await db.liquidityPool.count(), 2);
  await app.close();
});
