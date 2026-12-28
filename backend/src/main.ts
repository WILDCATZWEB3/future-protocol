import { assertCluster, connect, createDb, dexAddresses, LaunchpadClient, loadEnv } from "@future/core";
import { buildApp } from "./app";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const connection = connect(env.SOLANA_RPC_URL, env.SOLANA_WS_URL, env.SOLANA_COMMITMENT);
await assertCluster(connection, env.SOLANA_NETWORK);
const client = new LaunchpadClient(connection, dexAddresses(env), env.SOLANA_COMMITMENT);
const { app } = await buildApp({ env, db, client });
const shutdown = async () => { await app.close(); await db.$disconnect(); process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
await app.listen({ host: env.BACKEND_HOST, port: Number(env.PORT ?? env.BACKEND_PORT) });
