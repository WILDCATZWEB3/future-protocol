import { connect, createDb, dexAddresses, LaunchpadClient, loadEnv } from "@future/core";
import { buildApp } from "./app";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const client = new LaunchpadClient(connect(env.SOLANA_RPC_URL, env.SOLANA_WS_URL, env.SOLANA_COMMITMENT), dexAddresses(env), env.SOLANA_COMMITMENT);
const { app } = await buildApp({ env, db, client });
const shutdown = async () => { await app.close(); await db.$disconnect(); process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
await app.listen({ host: env.BACKEND_HOST, port: Number(env.PORT ?? env.BACKEND_PORT) });
