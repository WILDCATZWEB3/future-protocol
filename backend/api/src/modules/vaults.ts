import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.js";
import { serializeBigInts } from "../lib/auth.js";

function computeBackingRatioBps(reservedStr: string, liabilityStr: string): number {
  const reserved = BigInt(reservedStr || "0");
  const liability = BigInt(liabilityStr || "0");
  if (liability === 0n) return 10000;
  return Number((reserved * 10000n) / liability);
}

export async function vaultsRoutes(app: FastifyInstance) {
  app.get("/vaults", async () => {
    const vaults = await prisma.vault.findMany({
      include: {
        series: {
          select: {
            seriesPda: true,
            seriesId: true,
            name: true,
            symbol: true,
            status: true,
            totalSupply: true,
            outstandingSupply: true,
          },
        },
        _count: { select: { deposits: true, withdrawals: true } },
      },
      orderBy: { updatedAt: "desc" },
    });

    return serializeBigInts({
      data: vaults.map((v) => ({
        ...v,
        backingRatioBps: computeBackingRatioBps(v.reservedAmount, v.series.outstandingSupply),
      })),
    });
  });

  app.get("/vaults/:seriesPda", async (req, reply) => {
    const { seriesPda } = req.params as { seriesPda: string };
    const vault = await prisma.vault.findFirst({
      where: { OR: [{ vaultPda: seriesPda }, { series: { seriesPda } }] },
      include: {
        series: true,
        deposits: { orderBy: { createdAt: "desc" } },
        withdrawals: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!vault) return reply.code(404).send({ error: "Vault not found" });

    return serializeBigInts({
      data: {
        ...vault,
        backingRatioBps: computeBackingRatioBps(vault.reservedAmount, vault.series.outstandingSupply),
      },
    });
  });
}
