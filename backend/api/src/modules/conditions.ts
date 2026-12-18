import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.js";
import { serializeBigInts } from "../lib/auth.js";

export async function conditionsRoutes(app: FastifyInstance) {
  app.get("/conditions/:seriesPda", async (req, reply) => {
    const { seriesPda } = req.params as { seriesPda: string };
    const series = await prisma.series.findFirst({
      where: { OR: [{ seriesPda }, { seriesId: seriesPda }, { id: seriesPda }] },
      include: {
        conditions: { orderBy: { conditionIndex: "asc" } },
        branches: { orderBy: { branchId: "asc" } },
        oracleResults: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!series) return reply.code(404).send({ error: "Series not found" });

    const verificationHistory = await prisma.activity.findMany({
      where: {
        seriesPda: series.seriesPda,
        eventType: { in: ["ConditionVerified", "OracleResultRegistered", "SettlementBranchSelected"] },
      },
      orderBy: { createdAt: "desc" },
    });

    return serializeBigInts({
      data: {
        seriesPda: series.seriesPda,
        status: series.status,
        activeBranch: series.activeBranch,
        conditions: series.conditions,
        branches: series.branches,
        oracleResults: series.oracleResults,
        verificationHistory,
      },
    });
  });
}
