import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { serializeBigInts } from "../lib/auth.js";

const claimsQuery = z.object({
  owner: z.string().min(32).max(44).optional(),
  seriesPda: z.string().min(32).max(44).optional(),
  status: z.enum(["ACTIVE", "REDEEMED", "REFUNDED", "EXPIRED"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export async function claimsRoutes(app: FastifyInstance) {
  app.get("/claims", async (req, reply) => {
    const parsed = claimsQuery.safeParse(req.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid query", details: parsed.error.flatten() });
    }
    const { owner, seriesPda, status, page, limit } = parsed.data;
    const where: any = {};
    if (owner) where.owner = owner;
    if (status) where.status = status;
    if (seriesPda) where.series = { seriesPda };

    const [items, total] = await Promise.all([
      prisma.claim.findMany({
        where,
        include: { series: { include: { vault: true, branches: true } } },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.claim.count({ where }),
    ]);

    return serializeBigInts({
      data: items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  });

  app.get("/claims/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const claim = await prisma.claim.findFirst({
      where: { OR: [{ id }, { claimPda: id }] },
      include: { series: { include: { conditions: true, branches: true, vault: true } } },
    });
    if (!claim) return reply.code(404).send({ error: "Claim not found" });
    return serializeBigInts({ data: claim });
  });

  app.get("/claims/:id/history", async (req, reply) => {
    const { id } = req.params as { id: string };
    const claim = await prisma.claim.findFirst({
      where: { OR: [{ id }, { claimPda: id }] },
    });
    if (!claim) return reply.code(404).send({ error: "Claim not found" });

    const [transfers, receipts] = await Promise.all([
      prisma.transfer.findMany({
        where: { seriesId: claim.seriesId, OR: [{ fromWallet: claim.owner }, { toWallet: claim.owner }] },
        orderBy: { createdAt: "desc" },
      }),
      prisma.settlementReceipt.findMany({
        where: { seriesId: claim.seriesId, claimant: claim.owner },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return serializeBigInts({ data: { claim, transfers, receipts } });
  });
}
