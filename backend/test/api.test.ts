import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import nacl from "tweetnacl";
import bs58 from "bs58";
import type { FastifyInstance } from "fastify";
import { Indexer, loadEnv, TIMEFRAME_KEYS } from "@future/core";
import { FakeChain, randKey, randSig, resetDb, testDb, testLogger } from "@future/core/testing";
import { buildApp } from "../src/app";
import { FILTERS } from "../src/tokens";
import { ROUTES } from "../src/openapi";

const db = testDb();
const SOL = 1_000_000_000n;
const admin = Keypair.generate(), mod = Keypair.generate();
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
let chain: FakeChain, app: FastifyInstance, ix: Indexer;

const env = (o: Record<string, string> = {}) => loadEnv({
  NODE_ENV: "test", DATABASE_URL: process.env.TEST_DATABASE_URL, SESSION_SECRET: "x".repeat(40),
  ADMIN_WALLETS: admin.publicKey.toBase58(), MODERATOR_WALLETS: mod.publicKey.toBase58(),
  RATE_LIMIT_MAX: "10000", AUTH_RATE_LIMIT_MAX: "10000", LAUNCH_RATE_LIMIT_MAX: "10000", INDEXER_FETCH_METADATA: "false", ...o,
});

beforeEach(async () => {
  await app?.close();
  await resetDb(db);
  chain = new FakeChain();
  chain.admin = admin.publicKey.toBase58();
  chain.setConfig();
  await chain.ready();
  chain.now = Math.floor(Date.now() / 1000) - 1800;
  ix = new Indexer(db, chain.client, testLogger, { retries: 1, retryBaseMs: 1, fetchMetadata: false });
  ({ app } = await buildApp({ env: env(), db, client: chain.client, indexer: ix, logger: testLogger }));
});
after(async () => { await app.close(); await db.$disconnect(); });

const call = async (method: any, url: string, payload?: any, token?: string) => {
  const r = await app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: r.statusCode, body: r.headers["content-type"]?.toString().includes("json") ? r.json() : r.body, raw: r };
};
const get = (u: string, t?: string) => call("GET", u, undefined, t);
async function login(k: Keypair) {
  const wallet = k.publicKey.toBase58();
  const n = await call("POST", "/api/auth/nonce", { wallet });
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(n.body.message), k.secretKey));
  const v = await call("POST", "/api/auth/verify", { wallet, nonce: n.body.nonce, signature });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  return v.body.token as string;
}
const launchBody = (o: any = {}) => ({ creator: randKey(), name: "Catz Coin", baseTicker: "catz", description: "meow", logo: PNG, graduationDestination: "Meteora", ...o });

async function seed() {
  const a = await chain.launch({ base: "AAA", name: "Alpha" });
  chain.now += 10;
  const b = await chain.launch({ base: "BBB", name: "Beta" });
  chain.now += 10;
  const c = await chain.launch({ base: "CCC", name: "Gamma" });
  const traders = Array.from({ length: 6 }, randKey);
  for (const t of traders) { chain.now += 60; await chain.trade(a.mint, t, "buy", SOL); }
  const bb = await chain.trade(b.mint, traders[0], "buy", 70n * SOL);
  chain.now += 60;
  await chain.trade(b.mint, traders[0], "sell", bb.quote.tokenAmount / 20n);
  await chain.trade(c.mint, traders[1], "buy", 100n * SOL);
  await chain.step(c.mint, "beginGraduation");
  await chain.complete(c.mint);
  await ix.reconcile();
  await ix.refreshTrending();
  return { a, b, c, traders };
}

describe("tokens", () => {
  test("all filters, search and pagination", async () => {
    const { a, b, c } = await seed();
    for (const f of FILTERS) assert.equal((await get(`/api/tokens?filter=${f}`)).status, 200, f);
    const first = async (f: string) => (await get(`/api/tokens?filter=${f}`)).body.items[0]?.mint;
    assert.equal(await first("new"), c.mint);
    assert.equal(await first("trending"), a.mint);
    assert.equal(await first("most_sold"), b.mint);
    assert.equal(await first("almost_graduating"), b.mint);
    assert.equal(await first("graduated"), c.mint);
    assert.equal(await first("highest_volume"), b.mint);
    assert.equal((await get("/api/tokens/trending")).body.items[0].mint, a.mint);
    assert.equal((await get("/api/tokens/new")).body.items[0].mint, c.mint);
    assert.equal((await get("/api/tokens/graduated")).body.pagination.total, 1);
    assert.equal((await get("/api/tokens?q=alph")).body.items[0].mint, a.mint);
    assert.equal((await get("/api/tokens?search=bbbture")).body.items[0].mint, b.mint);
    assert.equal((await get(`/api/tokens?q=${c.mint}`)).body.items[0].mint, c.mint);
    const p = (await get("/api/tokens?limit=2&page=2")).body;
    assert.equal(p.items.length, 1);
    assert.equal(p.pagination.pages, 2);
    assert.equal((await get("/api/tokens?filter=bogus")).status, 400);
    assert.equal((await get("/api/tokens?limit=1000")).status, 400);
  });

  test("detail, trades, holders, chart and quote", async () => {
    const { a, c } = await seed();
    const d = (await get(`/api/tokens/${a.mint}`)).body;
    assert.equal(d.ticker, "AAATURE");
    assert.equal(d.curve.status, "Active");
    assert.ok((await get(`/api/tokens/${c.mint}`)).body.pool.verified);
    assert.equal((await get(`/api/tokens/${randKey()}`)).status, 404);
    assert.equal((await get("/api/tokens/nope")).status, 400);
    const tr = (await get(`/api/tokens/${a.mint}/trades?limit=4`)).body;
    assert.equal(tr.items.length, 4);
    assert.equal(tr.pagination.total, 6);
    const h = (await get(`/api/tokens/${a.mint}/holders`)).body;
    assert.equal(h.holderCount, 6);
    assert.equal(h.excluded[0].reason, "bonding_curve_vault");
    assert.ok(h.methodology.includes("owner"));
    for (const tf of TIMEFRAME_KEYS) assert.equal((await get(`/api/tokens/${a.mint}/chart?timeframe=${tf}`)).status, 200);
    const ch = (await get(`/api/tokens/${a.mint}/chart?timeframe=1h`)).body;
    assert.equal(ch.state, "ok");
    assert.equal(ch.tradeCount, 6);
    assert.equal((await get(`/api/tokens/${a.mint}/chart?timeframe=5m`)).body.state, "empty");
    const q = (await get(`/api/tokens/${a.mint}/quote?side=buy&amount=1000000000`)).body;
    assert.equal(q.platformFee, "5000000");
    assert.equal((await get(`/api/tokens/${c.mint}/quote?side=buy&amount=1000000000`)).status, 400);
  });

  test("limited chart data", async () => {
    const l = await chain.launch();
    chain.now = Math.floor(Date.now() / 1000) - 30;
    await chain.trade(l.mint, randKey(), "buy", SOL);
    await ix.reconcile();
    assert.equal((await get(`/api/tokens/${l.mint}/chart?timeframe=5m`)).body.state, "limited");
  });
});

describe("launch", () => {
  test("prepare builds a TURE launch transaction and stores metadata", async () => {
    const mint = randKey();
    const body = launchBody({ mint, twitter: "https://x.com/catz" });
    const r = await call("POST", "/api/launch/prepare", body);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.finalTicker, "CATZTURE");
    assert.equal(r.body.metadata.symbol, "CATZTURE");
    assert.deepEqual(r.body.requiredSigners, [body.creator, mint]);
    const tx = VersionedTransaction.deserialize(Buffer.from(r.body.transaction, "base64"));
    assert.ok(tx.signatures.every((s) => s.every((b) => b === 0)));
    const ci = tx.message.compiledInstructions.at(-1)!;
    const dec: any = chain.client.coder.instruction.decode(Buffer.from(ci.data));
    assert.equal(dec.name, "create_launch");
    assert.equal(dec.data.params.base_ticker, "CATZ");
    assert.equal(dec.data.params.uri, r.body.metadataUri);
    const meta = await get(new URL(r.body.metadataUri).pathname);
    assert.equal(meta.body.symbol, "CATZTURE");
    const img = await get(new URL(r.body.metadata.image).pathname);
    assert.equal(img.raw.headers["content-type"], "image/png");
    assert.equal((await get("/api/tokens")).body.items.length, 0);

    const l = await chain.launch({ base: "CATZ", mint, creator: body.creator, uri: r.body.metadataUri });
    const v = await call("POST", "/api/launch/verify", { signature: l.sig, mint });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.equal(v.body.status, "confirmed");
    assert.equal(v.body.token.image, r.body.metadata.image);
    assert.equal(v.body.token.links.twitter, "https://x.com/catz");
    assert.ok((await db.launchDraft.findUniqueOrThrow({ where: { mint } })).verifiedAt);
  });

  test("prepare without a mint presigns only the mint", async () => {
    const r = await call("POST", "/api/launch/prepare", launchBody());
    assert.equal(r.status, 200);
    const tx = VersionedTransaction.deserialize(Buffer.from(r.body.transaction, "base64"));
    assert.ok(tx.signatures[0].every((b) => b === 0));
    assert.ok(tx.signatures[1].some((b) => b !== 0));
  });

  test("prepare rejects invalid input", async () => {
    const bad = async (o: any, code?: string) => {
      const r = await call("POST", "/api/launch/prepare", launchBody(o));
      assert.ok(r.status >= 400 && r.status < 500, JSON.stringify(o));
      if (code) assert.equal(r.body.error.code, code);
    };
    await bad({ baseTicker: "" }, "invalid_ticker");
    await bad({ baseTicker: "ABCDEFG" }, "invalid_ticker");
    await bad({ symbol: "CATZ" }, "validation_error");
    await bad({ ticker: "CATZ" }, "validation_error");
    await bad({ graduationDestination: "Orca" });
    await bad({ tokenomics: { decimals: 2 } });
    await bad({ tokenomics: { totalSupply: "1000000000000000", curveAllocation: "990000000000000" } }, "invalid_tokenomics");
    await bad({ tokenomics: { creatorAllocation: "1" } });
    await bad({ logo: Buffer.from("<svg>not an image</svg>").toString("base64") }, "invalid_image");
    await bad({ twitter: "https://evil.example/x" });
    await bad({ website: "javascript:alert(1)" });
    await bad({ name: "   " });
  });

  test("ticker uniqueness against chain and database", async () => {
    await chain.launch({ base: "CATZ" });
    assert.equal((await call("POST", "/api/launch/prepare", launchBody())).body.error.code, "ticker_taken");
    assert.equal((await get("/api/launch/ticker?base=catz")).body.available, false);
    await ix.reconcile();
    chain.accounts.delete(chain.client.registry("CATZTURE").toBase58());
    assert.equal((await call("POST", "/api/launch/prepare", launchBody())).status, 409);
  });

  test("paused protocol and unconfigured Raydium", async () => {
    chain.setConfig({ raydium: null }); await chain.ready();
    assert.equal((await call("POST", "/api/launch/prepare", launchBody({ graduationDestination: "Raydium" }))).body.error.code, "destination_unavailable");
    assert.equal((await get("/api/launch/config")).body.destinations[1].available, false);
    chain.setConfig({ paused: true }); await chain.ready();
    assert.equal((await call("POST", "/api/launch/prepare", launchBody())).body.error.code, "paused");
  });

  test("verify trusts only the chain", async () => {
    assert.equal((await call("POST", "/api/launch/verify", { signature: randSig() })).status, 202);
    assert.equal((await call("POST", "/api/launch/verify", { signature: "abc" })).status, 400);
    assert.equal((await call("POST", "/api/launch/verify", { signature: randSig(), confirmed: true })).status, 400);
    const l = await chain.launch();
    const t = await chain.trade(l.mint, randKey(), "buy", SOL);
    assert.equal((await call("POST", "/api/launch/verify", { signature: t.sig })).body.error.code, "not_a_launch");
    const f = await chain.failedTrade(l.mint, randKey());
    assert.equal((await call("POST", "/api/launch/verify", { signature: f })).body.error.code, "transaction_failed");
    assert.equal((await call("POST", "/api/launch/verify", { signature: l.sig, mint: randKey() })).body.error.code, "not_a_launch");
  });
});

describe("auth and users", () => {
  test("nonce is single use and bound to the wallet", async () => {
    const k = Keypair.generate(), other = Keypair.generate();
    const wallet = k.publicKey.toBase58();
    const n = (await call("POST", "/api/auth/nonce", { wallet })).body;
    const sign = (kp: Keypair) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(n.message), kp.secretKey));
    assert.equal((await call("POST", "/api/auth/verify", { wallet, nonce: n.nonce, signature: sign(other) })).status, 401);
    const ok = await call("POST", "/api/auth/verify", { wallet, nonce: n.nonce, signature: sign(k) });
    assert.equal(ok.status, 200);
    assert.equal((await call("POST", "/api/auth/verify", { wallet, nonce: n.nonce, signature: sign(k) })).status, 401);
    assert.equal((await get("/api/auth/me", ok.body.token)).body.role, "user");
    await call("POST", "/api/auth/logout", {}, ok.body.token);
    assert.equal((await get("/api/auth/me", ok.body.token)).status, 401);
  });

  test("creator profile editing requires the owner", async () => {
    const k = Keypair.generate();
    const wallet = k.publicKey.toBase58();
    await chain.launch({ creator: wallet });
    await ix.reconcile();
    assert.equal((await call("PUT", `/api/creator/${wallet}`, { username: "maker" })).status, 401);
    const stranger = await login(Keypair.generate());
    assert.equal((await call("PUT", `/api/creator/${wallet}`, { username: "maker" }, stranger)).status, 403);
    const t = await login(k);
    const r = await call("PUT", `/api/creator/${wallet}`, { username: "maker", bio: "<i>hello</i>" }, t);
    assert.equal(r.status, 200);
    assert.equal(r.body.bio, "hello");
    const p = (await get(`/api/creator/${wallet}`)).body;
    assert.equal(p.username, "maker");
    assert.equal(p.stats.tokensLaunched, 1);
    assert.equal(p.activity[0].kind, "LAUNCH");
  });

  test("portfolio uses on-chain balances and reliable PnL", async () => {
    const w = randKey();
    const l = await chain.launch({ creator: w });
    const b = await chain.trade(l.mint, w, "buy", 2n * SOL);
    const s = await chain.trade(l.mint, w, "sell", b.quote.tokenAmount / 2n);
    await ix.reconcile();
    chain.accounts.set(w, { owner: chain.client.id, data: Buffer.alloc(0), lamports: 5e9 });
    const p = (await get(`/api/portfolio/${w}`)).body;
    assert.equal(p.solBalance, "5000000000");
    assert.equal(p.holdings[0].balance, (b.quote.tokenAmount - s.quote.tokenAmount).toString());
    assert.ok(p.holdings[0].pnl.reliable);
    assert.equal(p.trades.pagination.total, 2);
    assert.equal(p.launched.length, 1);
    chain.hold(l.mint, w, 1n);
    assert.equal((await get(`/api/portfolio/${w}`)).body.holdings[0].pnl.realized, null);
  });

  test("leaderboard, stats and health", async () => {
    await seed();
    const lb = (await get("/api/leaderboard?period=24h")).body;
    assert.equal(lb.periodLabel, "Last 24 hours");
    assert.ok(lb.disclaimer);
    for (const k of ["topTokens", "topCreators", "highestVolume", "mostActive", "recentlyGraduated"]) assert.ok(lb[k].length > 0, k);
    assert.equal((await get("/api/leaderboard?period=all")).status, 200);
    const s = (await get("/api/platform/stats")).body;
    assert.equal(s.totalLaunches, 3);
    assert.equal(s.graduatedTokens, 1);
    assert.equal(s.totalTrades, 9);
    assert.ok(BigInt(s.platformFees) > 0n);
    assert.equal((await get("/api/health")).body.status, "ok");
  });
});

describe("admin", () => {
  test("rejects anonymous and non-admin callers", async () => {
    const user = await login(Keypair.generate());
    for (const [m, p] of ROUTES) {
      if (!p.startsWith("/api/admin")) continue;
      const url = p.replace(/\{\w+\}/g, randKey());
      const method = m.toUpperCase();
      const payload = method === "GET" ? undefined : {};
      assert.equal((await call(method, url, payload)).status, 401, url);
      assert.equal((await call(method, url, payload, user)).status, 403, url);
    }
    const m = await login(mod);
    assert.equal((await get("/api/admin/metrics", m)).status, 200);
    assert.equal((await call("POST", "/api/admin/fees/transaction", { platformFeeBps: 10 }, m)).status, 403);
    assert.equal((await get("/api/admin/logs", m)).status, 403);
  });

  test("moderation, monitoring and immutable audit log", async () => {
    const { a } = await seed();
    await ix.indexSignature(await chain.failedTrade(a.mint, randKey()));
    const reporter = Keypair.generate();
    const rt = await login(reporter);
    const rep = await call("POST", "/api/reports", { mint: a.mint, reason: "scam" }, rt);
    assert.equal(rep.status, 201);
    assert.equal((await call("POST", "/api/reports", { mint: a.mint, reason: "scam" }, rt)).status, 409);
    const at = await login(admin);
    assert.equal((await get("/api/admin/metrics", at)).body.openReports, 1);
    assert.equal((await get("/api/admin/transactions?status=FAILED", at)).body.pagination.total, 1);
    assert.equal((await get("/api/admin/reports?status=OPEN", at)).body.items[0].token.mint, a.mint);
    assert.equal((await call("PATCH", `/api/admin/reports/${rep.body.id}`, { status: "RESOLVED", resolution: "hidden" }, at)).status, 200);
    assert.equal((await call("PATCH", `/api/admin/tokens/${a.mint}`, { hidden: true, reason: "scam" }, at)).status, 200);
    assert.equal((await get(`/api/tokens/${a.mint}`)).status, 404);
    const rw = reporter.publicKey.toBase58();
    assert.equal((await call("PATCH", `/api/admin/users/${rw}`, { banned: true }, at)).status, 200);
    assert.equal((await get("/api/auth/me", rt)).status, 401);
    assert.equal((await get("/api/admin/users?banned=true", at)).body.pagination.total, 1);
    assert.equal((await get("/api/admin/health", at)).body.rpc.ok, true);
    const logs = (await get("/api/admin/logs", at)).body;
    assert.equal(logs.pagination.total, 3);
    await assert.rejects(db.adminLog.updateMany({ data: { action: "x" } }), /append-only/);
    await assert.rejects(db.adminLog.deleteMany(), /append-only/);
  });

  test("fee transaction builder and migration retry", async () => {
    const at = await login(admin);
    assert.equal((await get("/api/admin/fees", at)).body.config.platformFeeBps, 50);
    assert.equal((await call("POST", "/api/admin/fees/transaction", { platformFeeBps: 500 }, at)).status, 400);
    assert.equal((await call("POST", "/api/admin/fees/transaction", { newAdmin: randKey() }, at)).status, 400);
    const r = await call("POST", "/api/admin/fees/transaction", { platformFeeBps: 40 }, at);
    assert.equal(r.status, 200);
    const tx = VersionedTransaction.deserialize(Buffer.from(r.body.transaction, "base64"));
    assert.ok(tx.signatures.every((s) => s.every((b) => b === 0)));
    const d: any = chain.client.coder.instruction.decode(Buffer.from(tx.message.compiledInstructions[0].data));
    assert.equal(d.name, "update_config");
    assert.equal(d.data.params.platform_fee_bps, 40);
    assert.equal(d.data.new_admin, null);

    const l = await chain.launch();
    await chain.trade(l.mint, randKey(), "buy", 100n * SOL);
    await chain.step(l.mint, "beginGraduation");
    await chain.step(l.mint, "markMigrationFailed");
    await ix.reconcile();
    await db.graduationRecord.updateMany({ data: { workerFailures: 5, lastError: "boom" } });
    assert.equal((await get("/api/admin/migrations", at)).body.items[0].token.mint, l.mint);
    assert.equal((await call("POST", `/api/admin/migrations/${l.mint}/retry`, {}, at)).status, 200);
    assert.equal((await db.graduationRecord.findFirstOrThrow()).workerFailures, 0);

    chain.admin = randKey(); chain.setConfig(); await chain.ready();
    assert.equal((await call("POST", "/api/admin/fees/transaction", { platformFeeBps: 40 }, at)).body.error.code, "not_onchain_admin");
  });
});

describe("platform plumbing", () => {
  test("every documented route exists", async () => {
    for (const [m, p] of ROUTES) assert.ok(app.hasRoute({ method: m.toUpperCase() as any, url: p.replace(/\{(\w+)\}/g, ":$1") }), p);
    assert.equal((await get("/api/openapi.json")).body.openapi, "3.0.3");
  });

  test("rate limiting and CORS", async () => {
    const { app: small } = await buildApp({ env: env({ RATE_LIMIT_MAX: "2", CORS_ORIGINS: "https://futurelaunch.live" }), db, client: chain.client, indexer: ix, logger: testLogger });
    const r1 = await small.inject({ url: "/api/health", headers: { origin: "https://futurelaunch.live" } });
    assert.equal(r1.headers["access-control-allow-origin"], "https://futurelaunch.live");
    await small.inject({ url: "/api/health" });
    const r3 = await small.inject({ url: "/api/health" });
    assert.equal(r3.statusCode, 429);
    assert.equal(r3.json().error.code, "rate_limited");
    await small.close();
  });
});
