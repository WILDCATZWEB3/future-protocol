import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/config.js";
import {
  buildSignInMessage,
  signSessionToken,
  verifySessionToken,
  verifySolanaSignature,
} from "../lib/auth.js";

const nonceSchema = z.object({
  wallet: z.string().min(32).max(44),
});

const verifySchema = z.object({
  wallet: z.string().min(32).max(44),
  signature: z.string().min(64).max(128),
});

export async function authRoutes(app: FastifyInstance) {
  app.post("/auth/nonce", async (req, reply) => {
    const parsed = nonceSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid wallet address", details: parsed.error.flatten() });
    }
    const { wallet } = parsed.data;
    const nonce = crypto.randomBytes(16).toString("hex");
    const expiresAt = new Date(Date.now() + env.nonceTtlSeconds * 1000);

    let walletRec = await prisma.wallet.findUnique({ where: { address: wallet } });
    if (!walletRec) {
      const user = await prisma.user.create({ data: {} });
      walletRec = await prisma.wallet.create({
        data: { address: wallet, userId: user.id, lastNonce: nonce, nonceExpAt: expiresAt },
      });
    } else {
      await prisma.wallet.update({
        where: { address: wallet },
        data: { lastNonce: nonce, nonceExpAt: expiresAt },
      });
    }

    return {
      wallet,
      nonce,
      expiresAt: expiresAt.toISOString(),
      message: buildSignInMessage(wallet, nonce),
    };
  });

  app.post("/auth/verify", async (req, reply) => {
    const parsed = verifySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid verification payload", details: parsed.error.flatten() });
    }
    const { wallet, signature } = parsed.data;
    const walletRec = await prisma.wallet.findUnique({ where: { address: wallet } });
    if (!walletRec || !walletRec.lastNonce || !walletRec.nonceExpAt) {
      return reply.code(401).send({ error: "No active sign-in challenge for this wallet" });
    }
    if (walletRec.nonceExpAt.getTime() < Date.now()) {
      return reply.code(401).send({ error: "Sign-in nonce has expired; request a new nonce" });
    }

    const message = buildSignInMessage(wallet, walletRec.lastNonce);
    if (!verifySolanaSignature(wallet, message, signature)) {
      return reply.code(401).send({ error: "Invalid ed25519 wallet signature" });
    }

    // Consume nonce (replay prevention)
    await prisma.wallet.update({
      where: { address: wallet },
      data: { lastNonce: null, nonceExpAt: null, verifiedAt: new Date() },
    });

    const exp = Math.floor(Date.now() / 1000) + env.sessionTtlSeconds;
    const token = signSessionToken({ wallet, userId: walletRec.userId, exp });

    return {
      token,
      wallet,
      userId: walletRec.userId,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  });

  app.get("/auth/session", async (req, reply) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return reply.code(401).send({ authenticated: false });
    }
    const session = verifySessionToken(authHeader.slice(7));
    if (!session) {
      return reply.code(401).send({ authenticated: false });
    }
    return { authenticated: true, ...session };
  });

  app.post("/auth/logout", async () => {
    return { ok: true };
  });
}
