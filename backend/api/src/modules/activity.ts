import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { serializeBigInts } from "../lib/auth.js";

const activityQuery = z.object({
  seriesPda: z.string().optional(),
  wallet: z.string().optional(),
  eventType: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export async function activityRoutes(app: FastifyInstance) {
  app.get("/activity", async (req, reply) => {
    const parsed = activityQuery.safeParse(req.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid query", details: parsed.error.flatten() });
    }
    const { seriesPda, wallet, eventType, page, limit } = parsed.data;
    const where: any = {};
    if (seriesPda) where.seriesPda = seriesPda;
    if (wallet) where.actorWallet = wallet;
    if (eventType) where.eventType = eventType;

    const [items, total] = await Promise.all([
      prisma.activity.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.activity.count({ where }),
    ]);

    return serializeBigInts({
      data: items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  });

  app.get("/activity/stats", async () => {
    const [totalSeries, activeSeries, totalClaims, activeClaims, redeemedReceipts, vaults] =
      await Promise.all([
        prisma.series.count(),
        prisma.series.count({ where: { status: "ACTIVE" } }),
        prisma.claim.count(),
        prisma.claim.count({ where: { status: "ACTIVE" } }),
        prisma.settlementReceipt.count({ where: { status: "EXECUTED" } }),
        prisma.vault.findMany({ select: { reservedAmount: true, depositedAmount: true } }),
      ]);

    const totalBackedCollateral = vaults
      .reduce((acc, v) => acc + BigInt(v.reservedAmount || "0"), 0n)
      .toString();
    const totalDepositedCollateral = vaults
      .reduce((acc, v) => acc + BigInt(v.depositedAmount || "0"), 0n)
      .toString();

    return {
      data: {
        totalSeries,
        activeSeries,
        totalClaims,
        activeClaims,
        redeemedClaims: redeemedReceipts,
        totalBackedCollateral,
        totalDepositedCollateral,
      },
    };
  });
}
