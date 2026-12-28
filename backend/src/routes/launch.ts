import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Keypair } from "@solana/web3.js";
import {
  CurveError, DEFAULTS, finalTicker, initialCurve, MAX_CURVE_ALLOCATION_BPS, MAX_DECIMALS, MAX_TOTAL_SUPPLY, MIN_CURVE_ALLOCATION_BPS,
  METADATA_ACCOUNT_SIZE, METADATA_CREATE_FEE_LAMPORTS, MIN_DECIMALS, MIN_TOTAL_SUPPLY, normalizeBaseTicker, TickerError, TICKER_SUFFIX, MAX_BASE_TICKER_LEN,
} from "@future/shared";
import { ensureUser, errMsg, marketCap, priceString, serializeTx, SOCIAL_HOSTS, TxVerificationError, type ConfigAccount } from "@future/core";
import { explorer, type Ctx } from "../context";
import { amount, badRequest, HttpError, pubkey, signature, text, toJson, url } from "../http";
import { findToken, tokenDetail } from "../tokens";

// 8-byte discriminator plus InitSpace of each account.
const LAUNCH_CURVE_SIZE = 8 + 32 + 32 + 36 + 14 + 204 + 1 + 8 + 1 + 8 * 6 + 1 + 32 + 8 + 8 + 2 + 2 + 8 + 32 + 2 + 3;
const TICKER_REGISTRY_SIZE = 8 + 14 + 32 + 32 + 8 + 1;

export function resolveTicker(input: string) {
  const base = normalizeBaseTicker(input);
  try { return { base, final: finalTicker(base) }; }
  catch (e) { if (e instanceof TickerError) throw badRequest("invalid_ticker", e.message); throw e; }
}

const socialLink = z.object({ label: text(30, 1), url: url().refine((v) => !!v, "Required") }).strict();

export const prepareSchema = z.object({
  creator: pubkey,
  mint: pubkey.optional(),
  name: text(32, 1).refine((v) => Buffer.byteLength(v) <= 32, "Name must be at most 32 bytes"),
  baseTicker: z.string().max(20),
  description: text(1000).default(""),
  logo: z.string().min(16).optional(),
  logoId: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  website: url().optional(),
  twitter: url(SOCIAL_HOSTS.twitter).optional(),
  telegram: url(SOCIAL_HOSTS.telegram).optional(),
  socialLinks: z.array(socialLink).max(5).default([]),
  graduationDestination: z.enum(["Meteora", "Raydium", "meteora", "raydium"]).transform((v) => (v.toLowerCase() === "meteora" ? "Meteora" : "Raydium") as "Meteora" | "Raydium"),
  tokenomics: z.object({
    decimals: z.number().int().min(MIN_DECIMALS).max(MAX_DECIMALS).default(DEFAULTS.decimals),
    totalSupply: amount.optional(),
    curveAllocation: amount.optional(),
    creatorFeeEnabled: z.boolean().default(true),
  }).strict().default({}),
}).strict();

export function destinations(cfg: ConfigAccount) {
  return [
    { id: "Meteora", name: "Meteora DAMM v2", available: true, description: "Compounding constant-product pool with a 0.25% fee. The liquidity position is permanently locked." },
    { id: "Raydium", name: "Raydium CPMM", available: !!cfg.raydiumAmmConfig, description: "Constant-product pool. LP tokens are burned so the liquidity stays locked." },
  ];
}

export function launchRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, client, env } = ctx;
  const limit = { rateLimit: { max: env.LAUNCH_RATE_LIMIT_MAX, timeWindow: env.RATE_LIMIT_WINDOW } };

  const config = async () => {
    const cfg = await client.fetchConfig();
    if (!cfg) throw new HttpError(503, "protocol_unavailable", "Launchpad config is not initialized on chain");
    return cfg;
  };
  const checkTicker = async (final: string) => {
    if (await db.token.findUnique({ where: { ticker: final }, select: { id: true } })) throw new HttpError(409, "ticker_taken", `${final} is already taken`);
    if (await client.tickerTaken(final)) throw new HttpError(409, "ticker_taken", `${final} is already registered on chain`);
  };

  app.get("/api/launch/config", async () => {
    const cfg = await config();
    return {
      ticker: { suffix: TICKER_SUFFIX, maxBaseLength: MAX_BASE_TICKER_LEN, pattern: "^[A-Z0-9]+$" },
      defaults: { decimals: DEFAULTS.decimals, totalSupply: DEFAULTS.totalSupply, curveAllocation: DEFAULTS.curveAllocation, creatorFeeEnabled: true },
      limits: { minDecimals: MIN_DECIMALS, maxDecimals: MAX_DECIMALS, minTotalSupply: MIN_TOTAL_SUPPLY, maxTotalSupply: MAX_TOTAL_SUPPLY,
        minCurveAllocationBps: MIN_CURVE_ALLOCATION_BPS, maxCurveAllocationBps: MAX_CURVE_ALLOCATION_BPS, creatorAllocationSupported: false },
      fees: { platformFeeBps: cfg.platformFeeBps, creatorFeeBps: cfg.creatorFeeBps, launchFee: 0n },
      graduationThreshold: cfg.graduationThreshold, paused: cfg.paused, destinations: destinations(cfg),
    };
  });

  app.get("/api/launch/ticker", async (req) => {
    const { base } = z.object({ base: z.string().max(20) }).parse(req.query);
    const t = resolveTicker(base);
    try { await checkTicker(t.final); return { baseTicker: t.base, finalTicker: t.final, available: true }; }
    catch (e) { if (e instanceof HttpError && e.status === 409) return { baseTicker: t.base, finalTicker: t.final, available: false }; throw e; }
  });

  app.post("/api/uploads/image", { config: limit }, async (req) => {
    const { data } = z.object({ data: z.string().min(16) }).strict().parse(req.body);
    return ctx.storage.image(data);
  });

  app.post("/api/launch/prepare", { config: limit }, async (req) => {
    const b = prepareSchema.parse(req.body);
    const ticker = resolveTicker(b.baseTicker);
    const tk = b.tokenomics;
    const supply = tk.totalSupply ?? 1_000_000_000n * 10n ** BigInt(tk.decimals);
    const alloc = tk.curveAllocation ?? (supply * 8_000n) / 10_000n;
    const cfg = await config();
    if (cfg.paused) throw new HttpError(409, "paused", "Launches are paused");
    const d = destinations(cfg).find((x) => x.id === b.graduationDestination)!;
    if (!d.available) throw badRequest("destination_unavailable", `${d.name} graduation is not configured on chain`);
    let curve;
    try { curve = initialCurve(supply, alloc, cfg.graduationThreshold); }
    catch (e) { if (e instanceof CurveError) throw badRequest("invalid_tokenomics", e.message); throw e; }
    await checkTicker(ticker.final);

    const creator = await ensureUser(db, b.creator);
    if (creator.banned) throw new HttpError(403, "banned", "This wallet is banned");

    const ephemeral = b.mint ? null : Keypair.generate();
    const mint = b.mint ?? ephemeral!.publicKey.toBase58();
    if (mint === b.creator || (await client.accountExists(mint))) throw badRequest("invalid_mint", "Mint address is already in use");
    const prior = await db.launchDraft.findUnique({ where: { mint } });
    if (prior && prior.creatorId !== creator.id) throw badRequest("invalid_mint", "Mint address is already in use");

    let image: string | null = null;
    if (b.logo) image = (await ctx.storage.image(b.logo)).url;
    else if (b.logoId) {
      const a = await db.asset.findUnique({ where: { id: b.logoId } });
      if (!a || !a.contentType.startsWith("image/")) throw badRequest("invalid_image", "Unknown logoId");
      image = a.externalUrl ?? ctx.storage.localUrl(a.id, a.contentType);
    }
    const metadata = {
      name: b.name, symbol: ticker.final, description: b.description, image,
      website: b.website ?? null, twitter: b.twitter ?? null, telegram: b.telegram ?? null, socialLinks: b.socialLinks,
      external_url: b.website ?? `${env.FRONTEND_URL.replace(/\/$/, "")}/token/${mint}`, createdOn: "FUTURE",
    };
    const { url: uri } = await ctx.storage.json(metadata);
    if (Buffer.byteLength(uri) > 200) throw new HttpError(500, "uri_too_long", "Metadata URI exceeds 200 bytes");

    const params = { name: b.name, baseTicker: ticker.base, uri, destination: b.graduationDestination, totalSupply: supply, decimals: tk.decimals, curveAllocation: alloc, creatorFeeEnabled: tk.creatorFeeEnabled };
    const { tx, blockhash, lastValidBlockHeight } = await client.unsignedTx(b.creator, await client.launchInstructions(b.creator, mint, params));
    if (ephemeral) tx.sign([ephemeral]);

    // mint, curve vault, LaunchCurve, TickerRegistry, Metaplex metadata, SOL vault
    const sizes = [82, 165, LAUNCH_CURVE_SIZE, TICKER_REGISTRY_SIZE, METADATA_ACCOUNT_SIZE, 0];
    const rent = (await Promise.all(sizes.map((s) => client.rpc.getMinimumBalanceForRentExemption(s)))).reduce((a, x) => a + x, 0);
    const fee = (await client.rpc.getFeeForMessage(tx.message).catch(() => null))?.value ?? 10_000;

    const draft = { creatorId: creator.id, ticker: ticker.final, metadataUri: uri, params: toJson(params) as any, expiresAt: new Date(Date.now() + 10 * 60_000) };
    await db.launchDraft.upsert({ where: { mint }, create: { mint, ...draft }, update: draft });

    const creatorFeeBps = tk.creatorFeeEnabled ? cfg.creatorFeeBps : 0;
    return {
      mint, finalTicker: ticker.final, metadataUri: uri, metadata,
      transaction: serializeTx(tx), encoding: "base64", version: 0, blockhash, lastValidBlockHeight,
      requiredSigners: ephemeral ? [b.creator] : [b.creator, mint], mintPresigned: !!ephemeral,
      accounts: { curve: client.curve(mint).toBase58(), curveVault: client.curveVault(mint).toBase58(), solVault: client.solVault(mint).toBase58(),
        tickerRegistry: client.registry(ticker.final).toBase58(), metadata: client.metadata(mint).toBase58() },
      preview: {
        name: b.name, ticker: ticker.final, image, creator: b.creator, totalSupply: supply, decimals: tk.decimals,
        curveAllocation: alloc, migrationAllocation: supply - alloc, graduationDestination: b.graduationDestination,
        graduationThreshold: cfg.graduationThreshold, initialPrice: priceString(curve.virtualSol, curve.virtualToken, tk.decimals),
        initialMarketCap: marketCap(curve.virtualSol, curve.virtualToken, supply),
        platformFeeBps: cfg.platformFeeBps, creatorFeeBps,
        estimatedCost: { launchFee: 0n, rentLamports: BigInt(rent), metadataFeeLamports: METADATA_CREATE_FEE_LAMPORTS, networkFeeLamports: BigInt(fee),
          totalLamports: BigInt(rent + fee) + METADATA_CREATE_FEE_LAMPORTS },
      },
    };
  });

  app.post("/api/launch/verify", { config: limit }, async (req, reply) => {
    const b = z.object({ signature, mint: pubkey.optional() }).strict().parse(req.body);
    const raw = await client.getTransaction(b.signature);
    if (!raw) {
      const st = (await client.rpc.getSignatureStatuses([b.signature], { searchTransactionHistory: true })).value[0];
      if (st?.err) throw badRequest("transaction_failed", "Launch transaction failed on chain", st.err);
      reply.code(202);
      return { status: "pending", signature: b.signature };
    }
    let tx;
    try { tx = client.decodeTransaction(b.signature, raw); }
    catch (e) { if (e instanceof TxVerificationError) throw badRequest("invalid_transaction", e.message); throw e; }
    if (tx.failed) {
      await ctx.indexer.indexSignature(b.signature).catch(() => undefined);
      throw badRequest("transaction_failed", "Launch transaction failed on chain", tx.error);
    }
    const ix = tx.instructions.find((i) => i.name === "create_launch" && (!b.mint || client.instructionMint(i) === b.mint));
    if (!ix) throw badRequest("not_a_launch", "Transaction does not contain a FUTURE create_launch instruction");
    const mint = client.instructionMint(ix)!;
    const curve = await client.fetchCurve(mint);
    if (!curve) throw new HttpError(503, "curve_unavailable", "Launch curve is not visible yet; retry shortly");
    try { await ctx.indexer.indexSignature(b.signature); }
    catch (e) { req.log.warn({ signature: b.signature, err: errMsg(e) }, "immediate indexing failed"); }
    if (!(await db.token.findUnique({ where: { mint }, select: { id: true } }))) {
      await ctx.indexer.syncCurve(mint, curve);
      await ctx.indexer.syncMetadata(mint);
    }
    return { status: "confirmed", signature: b.signature, slot: tx.slot, mint, explorerUrl: explorer(env, "tx", b.signature), token: tokenDetail(ctx, await findToken(ctx, mint)) };
  });
}
