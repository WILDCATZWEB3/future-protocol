import type { FastifyInstance } from "fastify";
import { Connection } from "@solana/web3.js";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/config.js";
import { serializeBigInts } from "../lib/auth.js";
import { FutureIndexer } from "../indexer/index.js";

const startedAt = Date.now();
const manualIndexer = new FutureIndexer();

export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async () => {
    let dbStatus = "ok";
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch (e: any) {
      dbStatus = `error: ${e?.message ?? "unreachable"}`;
    }

    let rpcStatus = "ok";
    let rpcSlot: number | null = null;
    try {
      const conn = new Connection(env.solanaRpcUrl, "confirmed");
      rpcSlot = await conn.getSlot();
    } catch (e: any) {
      rpcStatus = `error: ${e?.message ?? "unreachable"}`;
    }

    const checkpoints = await prisma.indexerCheckpoint.findMany().catch(() => []);
    const indexerStatus = checkpoints.some((c) => c.status === "HEALTHY")
      ? "active"
      : checkpoints.length > 0
        ? "syncing"
        : "idle";

    return serializeBigInts({
      status: dbStatus === "ok" ? "ok" : "degraded",
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      database: { status: dbStatus },
      rpc: { status: rpcStatus, url: env.solanaRpcUrl, slot: rpcSlot },
      indexer: {
        checkpoints,
        status: indexerStatus,
      },
    });
  });

  app.post("/health/sync", async () => {
    const res = await manualIndexer.syncOnce();
    return { status: "ok", synced: res };
  });
}
