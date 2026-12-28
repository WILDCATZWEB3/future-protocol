import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { z, ZodError } from "zod";
import { errMsg, Indexer, loggerOptions, type Db, type Env, type LaunchpadClient, type Logger } from "@future/core";
import { Auth } from "./auth";
import type { Ctx } from "./context";
import { HttpError, pubkey, signature, toJson } from "./http";
import { openapi } from "./openapi";
import { adminRoutes } from "./routes/admin";
import { launchRoutes } from "./routes/launch";
import { platformRoutes } from "./routes/platform";
import { tokenRoutes } from "./routes/tokens";
import { userRoutes } from "./routes/users";
import { Storage } from "./storage";

export async function buildApp(o: { env: Env; db: Db; client: LaunchpadClient; indexer?: Indexer; logger?: Logger }) {
  const { env, db, client } = o;
  const app = Fastify({
    logger: o.logger ? false : loggerOptions(env.LOG_LEVEL, "backend"),
    trustProxy: env.TRUST_PROXY,
    bodyLimit: Math.ceil(env.MAX_LOGO_BYTES * 1.4) + 64 * 1024,
  });
  const indexer = o.indexer ?? new Indexer(db, client, app.log as unknown as Logger, { retries: 2, retryBaseMs: env.INDEXER_RETRY_BASE_MS, fetchMetadata: env.INDEXER_FETCH_METADATA });
  const ctx: Ctx = { db, env, client, indexer, auth: new Auth(db, env), storage: new Storage(db, env) };

  await app.register(helmet, { crossOriginResourcePolicy: { policy: "cross-origin" } });
  await app.register(cors, { origin: env.CORS_ORIGINS.length ? env.CORS_ORIGINS : [env.FRONTEND_URL], methods: ["GET", "POST", "PUT", "PATCH", "OPTIONS"] });
  await app.register(rateLimit, { max: env.RATE_LIMIT_MAX, timeWindow: env.RATE_LIMIT_WINDOW,
    errorResponseBuilder: (_r, c) => new HttpError(429, "rate_limited", `Too many requests, retry in ${c.after}`) });

  app.addHook("preSerialization", async (_req, _reply, payload) => toJson(payload));
  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: { code: "validation_error", message: "Invalid request", details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } });
    if (err instanceof HttpError) return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: { code: err.code ?? "bad_request", message: err.message } });
    req.log.error({ err: errMsg(err), stack: err.stack }, "unhandled error");
    return reply.code(500).send({ error: { code: "internal_error", message: "Internal server error" } });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: "not_found", message: "Route not found" } }));

  const authLimit = { rateLimit: { max: env.AUTH_RATE_LIMIT_MAX, timeWindow: env.RATE_LIMIT_WINDOW } };
  app.post("/api/auth/nonce", { config: authLimit }, async (req) => ctx.auth.nonce(z.object({ wallet: pubkey }).strict().parse(req.body).wallet));
  app.post("/api/auth/verify", { config: authLimit }, async (req) => {
    const b = z.object({ wallet: pubkey, nonce: z.string().regex(/^[a-f0-9]{32}$/), signature }).strict().parse(req.body);
    return ctx.auth.login(b.wallet, b.nonce, b.signature);
  });
  app.get("/api/auth/me", async (req) => { const p = await ctx.auth.require(req); return { wallet: p.wallet, role: p.role }; });
  app.post("/api/auth/logout", async (req) => { await ctx.auth.logout(await ctx.auth.require(req)); return { ok: true }; });
  app.get("/api/openapi.json", async () => openapi(env.BACKEND_URL));

  tokenRoutes(app, ctx);
  launchRoutes(app, ctx);
  userRoutes(app, ctx);
  platformRoutes(app, ctx);
  adminRoutes(app, ctx);
  await app.ready();
  return { app, ctx };
}
