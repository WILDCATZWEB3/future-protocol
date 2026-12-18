import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { serializeBigInts, verifySessionToken } from "../lib/auth.js";

const listQuerySchema = z.object({
  status: z.enum(["DRAFT", "ACTIVE", "SETTLED", "EXPIRED", "CLOSED"]).optional(),
  assetType: z.enum(["BACKED", "CONDITIONAL"]).optional(),
  issuer: z.string().min(32).max(44).optional(),
  q: z.string().max(100).optional(),
  sort: z.enum(["newest", "supply", "expiry"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const createDraftSchema = z.object({
  seriesPda: z.string().min(32).max(44),
  seriesId: z.string().regex(/^[a-z0-9][a-z0-9-]{2,63}$/),
  name: z.string().min(1).max(64),
  symbol: z.string().min(1).max(16),
  description: z.string().max(512).optional(),
  metadataUri: z.string().url().max(256).optional(),
  assetType: z.enum(["BACKED", "CONDITIONAL"]),
  riskClassification: z.enum(["FULLY_COLLATERALIZED", "ISSUER_DEPENDENT", "UNCOLLATERALIZED_RIGHT"]),
  transferable: z.boolean().default(true),
  claimMint: z.string().min(32).max(44),
  collateralMint: z.string().min(32).max(44),
  collateralVault: z.string().min(32).max(44),
  totalSupply: z.string().regex(/^[0-9]+$/),
  expirySlot: z.coerce.bigint(),
  expirationPolicy: z.enum(["REFUND", "EXPIRE_VOID", "FALLBACK_BRANCH"]),
  txSignature: z.string().optional(),
});

export async function seriesRoutes(app: FastifyInstance) {
  app.get("/series", async (req, reply) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid query parameters", details: parsed.error.flatten() });
    }
    const { status, assetType, issuer, q, sort, page, limit } = parsed.data;
    const where: any = {};
    if (status) where.status = status;
    if (assetType) where.assetType = assetType;
    if (issuer) where.issuer = issuer;
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { symbol: { contains: q, mode: "insensitive" } },
        { seriesId: { contains: q, mode: "insensitive" } },
        { issuer: { contains: q, mode: "insensitive" } },
      ];
    }

    const orderBy =
      sort === "expiry"
        ? { expirySlot: "asc" as const }
        : sort === "supply"
          ? { totalSupply: "desc" as const }
          : { createdAt: "desc" as const };

    const [items, total] = await Promise.all([
      prisma.series.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: { vault: true, conditions: true, branches: true },
      }),
      prisma.series.count({ where }),
    ]);

    return serializeBigInts({
      data: items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  });

  app.get("/series/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const item = await prisma.series.findFirst({
      where: { OR: [{ id }, { seriesPda: id }, { seriesId: id }] },
      include: {
        vault: { include: { deposits: true, withdrawals: true } },
        conditions: { orderBy: { conditionIndex: "asc" } },
        branches: { orderBy: { branchId: "asc" } },
        settlements: { orderBy: { createdAt: "desc" } },
        receipts: { orderBy: { createdAt: "desc" }, take: 50 },
        transfers: { orderBy: { createdAt: "desc" }, take: 50 },
        oracleResults: { orderBy: { createdAt: "desc" }, take: 20 },
      },
    });
    if (!item) return reply.code(404).send({ error: "Series not found" });
    return serializeBigInts({ data: item });
  });

  app.post("/series/draft", async (req, reply) => {
    const authHeader = req.headers.authorization;
    const session = authHeader?.startsWith("Bearer ")
      ? verifySessionToken(authHeader.slice(7))
      : null;
    if (!session) {
      return reply.code(401).send({ error: "Wallet authentication required" });
    }

    const parsed = createDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid series draft", details: parsed.error.flatten() });
    }
    const d = parsed.data;
    if (d.assetType === "CONDITIONAL" && d.riskClassification === "FULLY_COLLATERALIZED") {
      return reply.code(400).send({ error: "Conditional assets cannot be classified as FULLY_COLLATERALIZED" });
    }

    const created = await prisma.series.upsert({
      where: { seriesPda: d.seriesPda },
      update: {
        name: d.name,
        symbol: d.symbol,
        description: d.description,
        metadataUri: d.metadataUri,
      },
      create: {
        ...d,
        issuer: session.wallet,
        status: "DRAFT",
      },
    });

    return reply.code(201).send(serializeBigInts({ data: created }));
  });
}
