import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair } from "@solana/web3.js";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { initialCurve, quoteBuy, quoteSell } from "@future/shared";
import { dexAddresses, loadEnv, withSchema, aggregateHolders, buildChart, cleanText, priceString, realizedPnl, trendingScore, type ChartTrade, type TrendTrade } from "@future/core";
import { resolveTicker } from "../src/routes/launch";
import { verifyWalletSignature } from "../src/auth";
import { sniffImage } from "../src/storage";

test("ticker validation appends TURE", () => {
  assert.deepEqual(resolveTicker(" catz "), { base: "CATZ", final: "CATZTURE" });
  for (const bad of ["", "   ", "TOOLONG", "A B", "$CAT", "CÄT"]) assert.throws(() => resolveTicker(bad));
});

test("curve quotes match Rust vectors", () => {
  const csv = readFileSync(new URL("../../packages/shared/fixtures/curve-vectors.csv", import.meta.url), "utf8").trim().split("\n");
  assert.ok(csv.length >= 8);
  for (const line of csv) {
    const v = line.split(",").map(BigInt);
    const r = initialCurve(v[0], v[1], v[2]);
    assert.deepEqual([r.virtualSol, r.virtualToken], [v[6], v[7]]);
    const f = { platformBps: v[3], creatorBps: v[4] };
    const b = quoteBuy(r, f, v[2], v[5]);
    assert.deepEqual([b.grossSol, b.netSol, b.tokenAmount, b.platformFee, b.creatorFee, b.after.virtualSol, b.after.virtualToken], v.slice(8, 15));
    const s = quoteSell(b.after, f, v[15]);
    assert.deepEqual([s.grossSol, s.netSol, s.after.virtualToken], v.slice(16, 19));
  }
});

test("wallet signatures verify only for the signer and message", () => {
  const k = Keypair.generate();
  const sig = bs58.encode(nacl.sign.detached(new TextEncoder().encode("hello"), k.secretKey));
  assert.ok(verifyWalletSignature(k.publicKey.toBase58(), "hello", sig));
  assert.ok(!verifyWalletSignature(k.publicKey.toBase58(), "hellO", sig));
  assert.ok(!verifyWalletSignature(Keypair.generate().publicKey.toBase58(), "hello", sig));
  assert.ok(!verifyWalletSignature(k.publicKey.toBase58(), "hello", "garbage"));
});

test("holders are deduplicated by owner", () => {
  const h = aggregateHolders([
    { address: "1", owner: "a", amount: 10n }, { address: "2", owner: "a", amount: 5n },
    { address: "3", owner: "b", amount: 20n }, { address: "4", owner: "c", amount: 0n }, { address: "5", owner: "vault", amount: 100n },
  ], new Map([["vault", "bonding_curve_vault"]]));
  assert.equal(h.length, 3);
  assert.deepEqual(h.find((x) => x.owner === "a"), { owner: "a", balance: 15n, accountCount: 2, excluded: false, excludeReason: null });
  assert.ok(h.find((x) => x.owner === "vault")!.excluded);
});

const now = new Date("2026-12-28T12:00:00Z");
const tt = (trader: string, sol: number, minsAgo: number, side: "BUY" | "SELL" = "BUY"): TrendTrade =>
  ({ trader, side, sol: BigInt(Math.round(sol * 1e9)), timestamp: new Date(now.getTime() - minsAgo * 60_000), price: 1 });

test("trending resists single-wallet and wash manipulation", () => {
  const score = (trades: TrendTrade[], creator?: string) => trendingScore({ trades, liquidity: 10_000_000_000n, newHolders: 10, now, creator }).score;
  assert.equal(score(Array.from({ length: 100 }, (_, i) => tt("whale", 50, i))), 0);
  const organic = Array.from({ length: 20 }, (_, i) => tt("w" + i, 0.5, i * 30));
  const wash = Array.from({ length: 200 }, (_, i) => tt(i % 4 < 2 ? "x" : "y", 20, i % 60, i % 2 ? "SELL" : "BUY"));
  assert.ok(score(organic) > score(wash) * 3);
  assert.equal(score(Array.from({ length: 50 }, (_, i) => tt("d" + i, 0.0001, i))), 0);
  assert.equal(score([tt("creator", 5, 1), tt("a", 1, 2)], "creator"), 0);
  assert.equal(score(organic.map((t) => ({ ...t, timestamp: new Date(now.getTime() - 2 * 86_400_000) }))), 0);
});

const ct = (secsAgo: number, price: number, side: "BUY" | "SELL" = "BUY"): ChartTrade =>
  ({ timestamp: new Date(now.getTime() - secsAgo * 1000), price, marketCap: 1n, grossSol: 10n, side, signature: "s" + secsAgo, trader: "t", tokenAmount: 1n });

test("chart states and no fabricated candles", () => {
  const empty = buildChart([], "1h", now);
  assert.equal(empty.state, "empty");
  assert.equal(empty.candles.length, 0);
  assert.equal(buildChart([ct(10, 1)], "1h", now).state, "limited");
  assert.equal(buildChart([ct(7200, 1), ct(7300, 1), ct(7400, 1)], "1h", now).state, "empty");
  const c = buildChart([ct(1800, 1), ct(1790, 3), ct(1780, 2, "SELL"), ct(60, 4)], "1h", now);
  assert.equal(c.state, "ok");
  assert.equal(c.candles.length, 2);
  assert.deepEqual([c.candles[0].open, c.candles[0].high, c.candles[0].low, c.candles[0].close], [1, 3, 1, 2]);
  assert.equal(c.candles[0].volume, "30");
  assert.equal(c.priceChangePct, 300);
  assert.equal(buildChart([ct(86400 * 30, 1), ct(86400 * 10, 2), ct(10, 3)], "all", now).state, "ok");
});

test("realized PnL only when reliable", () => {
  const trades = [{ side: "BUY" as const, grossSol: 100n, netSol: 99n, tokenAmount: 10n }, { side: "SELL" as const, grossSol: 61n, netSol: 60n, tokenAmount: 5n }];
  const p = realizedPnl(trades, 5n);
  assert.equal(p.realized, 10n);
  assert.equal(p.costBasis, 50n);
  assert.equal(realizedPnl(trades, 7n).realized, null);
  assert.equal(realizedPnl(trades, 5n, true).realized, null);
  assert.equal(realizedPnl([trades[1]], 0n).reliable, false);
});

test("sanitization, price formatting and image sniffing", () => {
  assert.equal(cleanText("  <b>Hi</b>\u0000 there "), "Hi there");
  assert.equal(priceString(1_000_000_000n, 1_000_000n, 6), "1");
  assert.equal(priceString(1n, 1_000_000n, 6), "0.000000001");
  assert.equal(sniffImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")), null);
});

test("deployment environment aliases and dedicated schema", () => {
  const id = "7YdDo785SoGKoEp6KkAwdgVD4zq6dH7RY5BNdVVhK7oC";
  const env = loadEnv({ DATABASE_URL: "postgresql://u:p%40ss@db/app?sslmode=require", DATABASE_SCHEMA: "future_launchpad", FUTURE_PROGRAM_ID: id });
  assert.equal(env.DATABASE_URL, "postgresql://u:p%40ss@db/app?sslmode=require&schema=future_launchpad");
  assert.equal(withSchema(env.DATABASE_URL, "future_launchpad"), env.DATABASE_URL);
  assert.equal(env.FUTURE_LAUNCHPAD_PROGRAM_ID, id);
  assert.throws(() => loadEnv({ DATABASE_URL: "postgresql://u@db/app", FUTURE_PROGRAM_ID: "other" }));
  assert.throws(() => loadEnv({ DATABASE_URL: "postgresql://u@db/app", DATABASE_SCHEMA: "bad;schema" }));
  assert.throws(() => loadEnv({ DATABASE_URL: "postgresql://u@db/app", FUTURE_LAUNCHPAD_PROGRAM_ID: id, FUTURE_PROGRAM_ID: "other" }), /different values/);
});

test("mainnet environment refuses test-cluster settings", () => {
  const m = (o: Record<string, string> = {}) => loadEnv({ DATABASE_URL: "postgresql://u@db/app", SOLANA_NETWORK: "mainnet-beta", ...o });
  assert.throws(() => m(), /SOLANA_RPC_URL must be set/);
  assert.throws(() => m({ SOLANA_RPC_URL: "https://api.devnet.solana.com" }), /test cluster/);
  assert.throws(() => m({ SOLANA_RPC_URL: "https://rpc.example.com", SOLANA_WS_URL: "wss://api.devnet.solana.com" }), /test cluster/);
  assert.throws(() => m({ SOLANA_RPC_URL: "https://rpc.example.com", RAYDIUM_CPMM_PROGRAM_ID: "DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb" }), /mainnet Raydium/);
  assert.throws(() => m({ SOLANA_RPC_URL: "https://rpc.example.com", RAYDIUM_CREATE_POOL_FEE: "3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy" }), /mainnet Raydium/);
  const env = m({ SOLANA_NETWORK: "mainnet", SOLANA_RPC_URL: "https://rpc.example.com", SOLANA_WS_URL: "wss://rpc.example.com" });
  assert.equal(env.SOLANA_NETWORK, "mainnet-beta");
  const dex = dexAddresses(env);
  assert.equal(dex.raydium, "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C");
  assert.equal(dex.raydiumFee, "DNXgeM9EiiaAbaWvwjHj9fQQLAX5ZsfHyvmYUNRAdNC8");
});
