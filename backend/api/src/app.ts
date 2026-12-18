import Fastify from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { env } from "./lib/config.js";
import { authRoutes } from "./modules/auth.js";
import { seriesRoutes } from "./modules/series.js";
import { claimsRoutes } from "./modules/claims.js";
import { vaultsRoutes } from "./modules/vaults.js";
import { conditionsRoutes } from "./modules/conditions.js";
import { marketplaceRoutes } from "./modules/marketplace.js";
import { activityRoutes } from "./modules/activity.js";
import { healthRoutes } from "./modules/health.js";

export async function buildApp() {
  const app = Fastify({
    logger: { level: env.logLevel },
  });

  await app.register(cors, { origin: env.corsOrigin.includes(',') ? env.corsOrigin.split(',').map((s) => s.trim()) : env.corsOrigin, credentials: true });
  await app.register(rateLimit, { max: 200, timeWindow: "1 minute" });
  await app.register(swagger, {
    openapi: {
      info: {
        title: "FUTURE Protocol API",
        description: "Indexer and query API for FSA-1 Future State Assets on Solana. Onchain programs remain the source of truth.",
        version: "1.0.0",
      },
      servers: [{ url: `http://localhost:${env.port}` }],
    },
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  app.setErrorHandler((err: any, _req, reply) => {
    app.log.error(err);
    reply.code(err.statusCode ?? 500).send({
      error: err.message ?? "Internal server error",
    });
  });

  await app.register(
    async (v1) => {
      await v1.register(authRoutes);
      await v1.register(seriesRoutes);
      await v1.register(claimsRoutes);
      await v1.register(vaultsRoutes);
      await v1.register(conditionsRoutes);
      await v1.register(marketplaceRoutes);
      await v1.register(activityRoutes);
      await v1.register(healthRoutes);
    },
    { prefix: "/api/v1" }
  );

  return app;
}
