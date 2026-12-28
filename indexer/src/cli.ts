import { assertCluster, connect, createDb, createLogger, dexAddresses, Indexer, LaunchpadClient, loadEnv } from "@future/core";

const cmd = process.argv[2];
const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const connection = connect(env.SOLANA_RPC_URL, env.SOLANA_WS_URL, env.SOLANA_COMMITMENT);
await assertCluster(connection, env.SOLANA_NETWORK);
const client = new LaunchpadClient(connection, dexAddresses(env), env.SOLANA_COMMITMENT);
const indexer = new Indexer(db, client, createLogger("indexer-cli", env.LOG_LEVEL), { retries: env.INDEXER_MAX_RETRIES, retryBaseMs: env.INDEXER_RETRY_BASE_MS, fetchMetadata: env.INDEXER_FETCH_METADATA });
try {
  if (cmd === "reconcile") console.log(await indexer.reconcile({ full: true }));
  else if (cmd === "rebuild") console.log(await indexer.rebuild());
  else throw new Error("usage: cli.ts reconcile|rebuild");
} finally { await db.$disconnect(); }
