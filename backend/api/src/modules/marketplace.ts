import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { serializeBigInts, verifySessionToken } from "../lib/auth.js";

const createListingSchema = z.object({
  seriesPda: z.string().min(32).max(44),
  claimId: z.string().optional(),
  amount: z.string().regex(/^[0-9]+$/),
  priceAmount: z.string().regex(/^[0-9]+$/),
  priceMint: z.string().min(32).max(44),
});

export async function marketplaceRoutes(app: FastifyInstance) {
  app.get("/marketplace/listings", async (req) => {
    const { seriesPda, status = "ACTIVE" } = req.query as { seriesPda?: string; status?: string };
    const where: any = { status };
    if (seriesPda) where.series = { seriesPda };

    const listings = await prisma.marketplaceListing.findMany({
      where,
      include: { series: { include: { vault: true } }, claim: true },
      orderBy: { createdAt: "desc" },
    });

    return serializeBigInts({
      data: listings,
      settlementSupportedOnchain: false,
      note: "Listings are indexed records of transferable FSA-1 claims. Atomic onchain order-book escrow is scheduled for v2; peer-to-peer transfers execute directly via future_core::transfer_claim.",
    });
  });

  app.post("/marketplace/listings", async (req, reply) => {
    const authHeader = req.headers.authorization;
    const session = authHeader?.startsWith("Bearer ")
      ? verifySessionToken(authHeader.slice(7))
      : null;
    if (!session) return reply.code(401).send({ error: "Wallet authentication required" });

    const parsed = createListingSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid listing", details: parsed.error.flatten() });
    }

    const series = await prisma.series.findUnique({ where: { seriesPda: parsed.data.seriesPda } });
    if (!series) return reply.code(404).send({ error: "Series not found" });
    if (!series.transferable || series.status !== "ACTIVE") {
      return reply.code(400).send({ error: "Only ACTIVE transferable series claims may be listed" });
    }

    const listing = await prisma.marketplaceListing.create({
      data: {
        seriesId: series.id,
        claimId: parsed.data.claimId,
        seller: session.wallet,
        amount: parsed.data.amount,
        priceAmount: parsed.data.priceAmount,
        priceMint: parsed.data.priceMint,
        status: "ACTIVE",
      },
    });

    return reply.code(201).send(serializeBigInts({ data: listing }));
  });

  app.get("/marketplace/history", async () => {
    const transfers = await prisma.transfer.findMany({
      include: { series: { select: { seriesPda: true, name: true, symbol: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return serializeBigInts({ data: transfers });
  });
}
