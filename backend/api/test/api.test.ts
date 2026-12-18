import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { buildApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

let app: Awaited<ReturnType<typeof buildApp>>;

before(async () => {
  app = await buildApp();
  await app.ready();
});

after(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("FUTURE Protocol API (real PostgreSQL + Fastify)", () => {
  it("GET /api/v1/health reports database ok", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/health" });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.database.status, "ok");
  });

  it("authenticates a Solana wallet via ed25519 challenge-response and creates a draft series", async () => {
    const kp = Keypair.generate();
    const wallet = kp.publicKey.toBase58();

    const nonceRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/nonce",
      payload: { wallet },
    });
    assert.equal(nonceRes.statusCode, 200);
    const { message } = nonceRes.json();

    const sig = nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey);
    const verifyRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/verify",
      payload: { wallet, signature: bs58.encode(sig) },
    });
    assert.equal(verifyRes.statusCode, 200);
    const { token } = verifyRes.json();
    assert.ok(token);

    // Rejects conditional asset claiming FULLY_COLLATERALIZED
    const badDraft = await app.inject({
      method: "POST",
      url: "/api/v1/series/draft",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        seriesPda: Keypair.generate().publicKey.toBase58(),
        seriesId: "bad-cond-test",
        name: "Invalid Conditional",
        symbol: "BAD",
        assetType: "CONDITIONAL",
        riskClassification: "FULLY_COLLATERALIZED",
        claimMint: Keypair.generate().publicKey.toBase58(),
        collateralMint: Keypair.generate().publicKey.toBase58(),
        collateralVault: Keypair.generate().publicKey.toBase58(),
        totalSupply: "1000000",
        expirySlot: 999999,
        expirationPolicy: "EXPIRE_VOID",
      },
    });
    assert.equal(badDraft.statusCode, 400);

    // Accepts valid backed draft
    const seriesPda = Keypair.generate().publicKey.toBase58();
    const goodDraft = await app.inject({
      method: "POST",
      url: "/api/v1/series/draft",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        seriesPda,
        seriesId: `test-series-${Date.now().toString(36)}`,
        name: "Test Backed Series",
        symbol: "fTST",
        assetType: "BACKED",
        riskClassification: "FULLY_COLLATERALIZED",
        claimMint: Keypair.generate().publicKey.toBase58(),
        collateralMint: Keypair.generate().publicKey.toBase58(),
        collateralVault: Keypair.generate().publicKey.toBase58(),
        totalSupply: "1000000",
        expirySlot: 999999,
        expirationPolicy: "REFUND",
      },
    });
    assert.equal(goodDraft.statusCode, 201);

    // Cleanup test records
    await prisma.series.delete({ where: { seriesPda } });
    await prisma.wallet.delete({ where: { address: wallet } });
  });

  it("returns OpenAPI documentation at /docs/json", async () => {
    const res = await app.inject({ method: "GET", url: "/docs/json" });
    assert.equal(res.statusCode, 200);
    const spec = res.json();
    assert.equal(spec.info.title, "FUTURE Protocol API");
  });
});
