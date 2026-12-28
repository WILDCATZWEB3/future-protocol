import { test, before } from "node:test";
import assert from "node:assert/strict";
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { getAccount, getMint, getAssociatedTokenAddressSync, NATIVE_MINT } from "@solana/spl-token";
import { DEFAULTS, initialCurve, quoteBuy, quoteSell, migrationTokens } from "@future/shared";
import { Client, loadKeypair, big, status, RAYDIUM, METEORA, RAYDIUM_CONFIG, METEORA_CONFIG, type ConfigInput } from "./client";

const conn = new Connection(process.env.TEST_RPC!, "confirmed");
const admin = loadKeypair(process.env.TEST_ADMIN!);
const c = new Client(conn, admin);
const SOL = BigInt(LAMPORTS_PER_SOL);
const THRESHOLD = 2n * SOL;
const fees = { platformBps: 50n, creatorBps: 25n };
const treasury = Keypair.generate().publicKey;
const base: ConfigInput = { feeRecipient: treasury, platformFeeBps: 50, creatorFeeBps: 25, graduationThresholdLamports: THRESHOLD, paused: false };

async function fund(k: PublicKey, sol: number) {
  await sendAndConfirmTransaction(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: k, lamports: sol * LAMPORTS_PER_SOL })), [admin]);
}
async function user(sol = 20) { const k = Keypair.generate(); await fund(k.publicKey, sol); return k; }
async function rejects(p: Promise<unknown>, code?: string) {
  await assert.rejects(p, (e: any) => {
    if (!code) return true;
    const text = [e?.message, e?.error?.errorCode?.code, ...(e?.logs ?? e?.transactionLogs ?? [])].join("\n");
    assert.ok(text.includes(code), `expected ${code}, got ${text.slice(0, 600)}`);
    return true;
  });
}
const bal = async (k: PublicKey) => BigInt(await conn.getBalance(k));
const tokens = async (mint: PublicKey, owner: PublicKey) => (await getAccount(conn, getAssociatedTokenAddressSync(mint, owner))).amount;

let creator: Keypair, alice: Keypair, bob: Keypair;
const mint = Keypair.generate();

before(async () => {
  [creator, alice, bob] = await Promise.all([user(), user(), user()]);
  await fund(treasury, 1);
});

test("only the upgrade authority can initialize config", async () => {
  await rejects(c.initConfig(alice, base), "Unauthorized");
  await rejects(c.initConfig(admin, { ...base, platformFeeBps: 201 }), "FeeTooHigh");
  await rejects(c.initConfig(admin, { ...base, creatorFeeBps: 101 }), "FeeTooHigh");
  await rejects(c.initConfig(admin, { ...base, graduationThresholdLamports: 1n }), "InvalidGraduationThreshold");
  await c.initConfig(admin, base);
  const cfg = await c.accounts.globalConfig.fetch(c.config);
  assert.ok(cfg.admin.equals(admin.publicKey));
  assert.equal(cfg.platformFeeBps, 50);
  assert.equal(big(cfg.graduationThresholdLamports), THRESHOLD);
  await rejects(c.initConfig(admin, base));
});

test("config updates are admin-only and validated", async () => {
  await rejects(c.updateConfig(alice, { ...base, platformFeeBps: 10 }), "Unauthorized");
  await rejects(c.updateConfig(admin, { ...base, platformFeeBps: 500 }), "FeeTooHigh");
  await rejects(c.updateConfig(admin, base, { raydium: METEORA_CONFIG }), "InvalidDexConfig");
  await rejects(c.updateConfig(admin, base, { meteora: RAYDIUM_CONFIG }), "InvalidDexConfig");
  await c.updateConfig(admin, { ...base, platformFeeBps: 40 });
  assert.equal((await c.accounts.globalConfig.fetch(c.config)).platformFeeBps, 40);
  await c.updateConfig(admin, base, { raydium: RAYDIUM_CONFIG, meteora: METEORA_CONFIG });
  const cfg = await c.accounts.globalConfig.fetch(c.config);
  assert.equal(cfg.platformFeeBps, 50);
  assert.ok(cfg.raydiumAmmConfig.equals(RAYDIUM_CONFIG));
  assert.ok(cfg.meteoraFallbackConfig.equals(METEORA_CONFIG));
});

test("creates a launch with TURE in on-chain metadata and revoked mint authority", async () => {
  const sig = await c.createLaunch(creator, mint, { name: "Catz Coin", baseTicker: "CATZ" });
  const meta = await c.readMetadata(mint.publicKey);
  assert.equal(meta.symbol, "CATZTURE");
  assert.equal(meta.name, "Catz Coin");
  const m = await getMint(conn, mint.publicKey);
  assert.equal(m.mintAuthority, null);
  assert.equal(m.freezeAuthority, null);
  assert.equal(m.supply, DEFAULTS.totalSupply);
  assert.equal((await getAccount(conn, c.curveVault(mint.publicKey))).amount, DEFAULTS.totalSupply);
  const reg = await c.accounts.tickerRegistry.fetch(c.registry("CATZTURE"));
  assert.equal(reg.finalTicker, "CATZTURE");
  assert.ok(reg.mint.equals(mint.publicKey));
  const curve = await c.fetchCurve(mint.publicKey);
  assert.equal(curve.finalTicker, "CATZTURE");
  assert.equal(status(curve), "active");
  assert.ok("raydium" in curve.graduationDestination);
  assert.deepEqual(await c.reserves(mint.publicKey), initialCurve(DEFAULTS.totalSupply, DEFAULTS.curveAllocation, THRESHOLD));
  const ev = await c.events(sig);
  assert.equal(ev[0].name, "launchCreatedEvent");
});

test("rejects empty, invalid and duplicate tickers", async () => {
  const try_ = (t: string, reg?: PublicKey) => c.createLaunch(creator, Keypair.generate(), { baseTicker: t }, reg);
  await rejects(try_(""), "EmptyTicker");
  await rejects(try_("catz"), "InvalidTickerCharacter");
  await rejects(try_("CA-T"), "InvalidTickerCharacter");
  await rejects(try_("TOOLONG", Keypair.generate().publicKey), "TickerTooLong");
  await rejects(try_("CATZ"), "TickerTaken");
  await rejects(try_("MOON", c.registry("MOON")), "ConstraintSeeds");
});

test("rejects invalid tokenomics", async () => {
  const try_ = (o: object) => c.createLaunch(creator, Keypair.generate(), { baseTicker: "BAD", ...o });
  await rejects(try_({ decimals: 2 }), "InvalidDecimals");
  await rejects(try_({ totalSupply: 1000n, curveAllocation: 800n }), "InvalidSupply");
  await rejects(try_({ curveAllocation: DEFAULTS.totalSupply }), "InvalidCurveAllocation");
  await rejects(try_({ name: "" }), "InvalidName");
});

test("buy matches the curve math and splits fees", async () => {
  const before = await c.reserves(mint.publicKey);
  const q = quoteBuy(before, fees, THRESHOLD, SOL / 2n);
  await rejects(c.buy(alice, mint.publicKey, SOL / 2n, q.tokenAmount + 1n), "SlippageExceeded");
  const fv = await bal(c.feeVault), sv = await bal(c.solVault(mint.publicKey));
  const sig = await c.buy(alice, mint.publicKey, SOL / 2n, q.tokenAmount);
  assert.equal(await tokens(mint.publicKey, alice.publicKey), q.tokenAmount);
  assert.deepEqual(await c.reserves(mint.publicKey), q.after);
  assert.equal((await bal(c.feeVault)) - fv, q.platformFee);
  assert.equal((await bal(c.solVault(mint.publicKey))) - sv, q.netSol + q.creatorFee);
  const curve = await c.fetchCurve(mint.publicKey);
  assert.equal(big(curve.feesCollected), q.platformFee + q.creatorFee);
  assert.equal(big(curve.creatorFeesAccrued), q.creatorFee);
  const [ev] = await c.events(sig);
  assert.equal(ev.name, "tradeEvent");
  assert.equal(ev.data.isBuy, true);
  assert.equal(big(ev.data.tokenAmount), q.tokenAmount);
});

test("sell matches the curve math and enforces ownership and slippage", async () => {
  const held = await tokens(mint.publicKey, alice.publicKey);
  await rejects(c.sell(bob, mint.publicKey, 1_000_000n), "InsufficientTokenBalance");
  await rejects(c.sell(alice, mint.publicKey, held + 1n), "InsufficientTokenBalance");
  await rejects(c.sell(alice, mint.publicKey, 0n), "ZeroAmount");
  const amt = held / 2n;
  const q = quoteSell(await c.reserves(mint.publicKey), fees, amt);
  await rejects(c.sell(alice, mint.publicKey, amt, q.netSol + 1n), "SlippageExceeded");
  const ab = await bal(alice.publicKey), fv = await bal(c.feeVault);
  await c.sell(alice, mint.publicKey, amt, q.netSol);
  assert.equal((await bal(alice.publicKey)) - ab, q.netSol);
  assert.equal((await bal(c.feeVault)) - fv, q.platformFee);
  assert.equal(await tokens(mint.publicKey, alice.publicKey), held - amt);
  assert.deepEqual(await c.reserves(mint.publicKey), q.after);
});

test("fees can only be claimed to their owners", async () => {
  await rejects(c.claimPlatform(alice.publicKey), "InvalidFeeRecipient");
  await rejects(c.claimCreator(mint.publicKey, alice.publicKey), "ConstraintHasOne");
  const t0 = await bal(treasury);
  await c.claimPlatform(treasury);
  assert.ok((await bal(treasury)) > t0);
  const accrued = big((await c.fetchCurve(mint.publicKey)).creatorFeesAccrued);
  const c0 = await bal(creator.publicKey);
  await c.claimCreator(mint.publicKey, creator.publicKey);
  assert.equal((await bal(creator.publicKey)) - c0, accrued);
  await rejects(c.claimCreator(mint.publicKey, creator.publicKey), "NothingToClaim");
});

test("pause blocks launches and buys but allows sells", async () => {
  await c.updateConfig(admin, { ...base, paused: true });
  await rejects(c.createLaunch(creator, Keypair.generate(), { baseTicker: "PAUSE" }), "Paused");
  await rejects(c.buy(bob, mint.publicKey, SOL / 10n), "Paused");
  await c.sell(alice, mint.publicKey, (await tokens(mint.publicKey, alice.publicKey)) / 2n);
  await c.updateConfig(admin, base);
});

test("existing launches keep their fee snapshot", async () => {
  await c.updateConfig(admin, { ...base, platformFeeBps: 100 });
  const q = quoteBuy(await c.reserves(mint.publicKey), fees, THRESHOLD, SOL / 10n);
  await c.buy(bob, mint.publicKey, SOL / 10n, q.tokenAmount);
  await c.updateConfig(admin, base);
});

test("graduation cannot start before the threshold", async () => {
  await rejects(c.step("beginGraduation", bob, mint.publicKey), "InvalidStatus");
  await rejects(c.completeGraduation(bob, mint.publicKey, "raydium"), "InvalidStatus");
});

test("reaching the threshold caps the buy and locks trading", async () => {
  const q = quoteBuy(await c.reserves(mint.publicKey), fees, THRESHOLD, 5n * SOL);
  assert.ok(q.graduated);
  const b0 = await bal(bob.publicKey);
  const sig = await c.buy(bob, mint.publicKey, 5n * SOL, q.tokenAmount);
  assert.equal(b0 - (await bal(bob.publicKey)), q.grossSol);
  const curve = await c.fetchCurve(mint.publicKey);
  assert.equal(status(curve), "migrationPending");
  assert.equal(big(curve.realSolReserves), THRESHOLD);
  const names = (await c.events(sig)).map((e) => e.name);
  assert.deepEqual(names, ["tradeEvent", "graduationReadyEvent"]);
  await rejects(c.buy(alice, mint.publicKey, SOL / 10n), "CurveNotActive");
  await rejects(c.sell(bob, mint.publicKey, 1_000_000_000n), "CurveNotActive");
});

test("migration state machine recovers from failure and graduates to Raydium", async () => {
  const m = mint.publicKey;
  await rejects(c.step("retryGraduation", bob, m), "InvalidStatus");
  await c.step("beginGraduation", bob, m);
  assert.equal(status(await c.fetchCurve(m)), "graduating");
  await rejects(c.step("beginGraduation", bob, m), "InvalidStatus");
  await rejects(c.completeGraduation(bob, m, "raydium", { dexOverride: METEORA }), "InvalidDexProgram");
  await rejects(c.completeGraduation(bob, m, "raydium", { poolOverride: Keypair.generate().publicKey }), "InvalidDexAccount");
  await rejects(c.step("markMigrationFailed", alice, m), "Unauthorized");
  await c.step("markMigrationFailed", bob, m);
  assert.equal(status(await c.fetchCurve(m)), "migrationFailed");
  await rejects(c.buy(alice, m, SOL / 10n), "CurveNotActive");
  await c.step("retryGraduation", alice, m);
  assert.equal((await c.fetchCurve(m)).migrationAttempts, 2);

  const r = await c.reserves(m);
  const vault = (await getAccount(conn, c.curveVault(m))).amount;
  const expected = migrationTokens(r, vault);
  const { sig, pool, rest } = await c.completeGraduation(alice, m, "raydium");
  const curve = await c.fetchCurve(m);
  assert.equal(status(curve), "graduated");
  assert.ok(curve.migratedPoolAddress.equals(pool));
  assert.equal(big(curve.realSolReserves), 0n);
  const info = await conn.getAccountInfo(pool);
  assert.ok(info!.owner.equals(RAYDIUM));
  const v0 = await getAccount(conn, rest[4].pubkey), v1 = await getAccount(conn, rest[5].pubkey);
  const [tok, wsol] = v0.mint.equals(m) ? [v0, v1] : [v1, v0];
  assert.equal(tok.amount, expected);
  assert.equal(wsol.amount, THRESHOLD);
  assert.equal((await getAccount(conn, rest[3].pubkey)).amount, 0n, "LP burned");
  assert.equal((await getAccount(conn, c.curveVault(m))).amount, 0n);
  assert.equal(await bal(c.migrationAuthority(m)), 0n);
  const done = (await c.events(sig)).find((e) => e.name === "graduationCompletedEvent")!;
  assert.ok(done.data.pool.equals(pool));
  await rejects(c.step("retryGraduation", alice, m), "InvalidStatus");
});

async function graduateMeteora(ticker: string, fallback?: PublicKey) {
  const mk = Keypair.generate();
  await c.createLaunch(creator, mk, { baseTicker: ticker, destination: "meteora", creatorFeeEnabled: false });
  assert.equal((await c.fetchCurve(mk.publicKey)).creatorFeeBps, 0);
  await c.buy(bob, mk.publicKey, 3n * SOL);
  await c.step("beginGraduation", bob, mk.publicKey);
  const { pool, rest } = await c.completeGraduation(bob, mk.publicKey, "meteora", { fallback });
  const curve = await c.fetchCurve(mk.publicKey);
  assert.equal(status(curve), "graduated");
  assert.ok(curve.migratedPoolAddress.equals(pool));
  assert.ok((await conn.getAccountInfo(pool))!.owner.equals(METEORA));
  const vb = await getAccount(conn, rest[5].pubkey);
  assert.ok(vb.mint.equals(NATIVE_MINT));
  assert.ok(THRESHOLD - vb.amount < 1_000n);
  const pos = (await conn.getAccountInfo(rest[3].pubkey))!.data;
  assert.ok(pos.subarray(152, 168).every((b) => b === 0), "no unlocked liquidity");
  assert.ok(pos.subarray(184, 200).some((b) => b !== 0), "liquidity permanently locked");
}

test("graduates to a Meteora DAMM v2 pool with locked liquidity", () => graduateMeteora("MET"));
test("graduates to Meteora through the fallback config", () => graduateMeteora("MET2", METEORA_CONFIG));
