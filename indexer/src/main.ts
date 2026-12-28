import { createServer } from "node:http";
import { assertCluster, connect, createDb, createLogger, dexAddresses, errMsg, Indexer, LaunchpadClient, loadEnv } from "@future/core";
import { GraduationWorker, RpcCrankSender } from "./graduation";
import { IndexerService, loadCrank } from "./service";

const env = loadEnv();
const log = createLogger("indexer", env.LOG_LEVEL);
const db = createDb(env.DATABASE_URL);
const connection = connect(env.SOLANA_RPC_URL, env.SOLANA_WS_URL, env.SOLANA_COMMITMENT);
await assertCluster(connection, env.SOLANA_NETWORK);
const client = new LaunchpadClient(connection, dexAddresses(env), env.SOLANA_COMMITMENT);
const indexer = new Indexer(db, client, log, { retries: env.INDEXER_MAX_RETRIES, retryBaseMs: env.INDEXER_RETRY_BASE_MS, fetchMetadata: env.INDEXER_FETCH_METADATA });

let graduation: GraduationWorker | null = null;
const crank = env.GRADUATION_WORKER_ENABLED ? loadCrank(env) : null;
if (crank) {
  if (env.SOLANA_NETWORK === "mainnet-beta") {
    const cfg = await client.fetchConfig().catch((e) => { log.fatal({ err: errMsg(e) }, "could not read GlobalConfig"); process.exit(1); });
    const op = crank.publicKey.toBase58();
    if (cfg && (cfg.admin === op || cfg.feeRecipient === op)) {
      log.fatal({ operator: op }, "the graduation crank must not be the on-chain admin or fee recipient on mainnet-beta");
      process.exit(1);
    }
  }
  graduation = new GraduationWorker(db, client, indexer, new RpcCrankSender(connection, crank, log), log, {
    maxAttempts: env.GRADUATION_MAX_ATTEMPTS, retryBaseMs: env.GRADUATION_RETRY_BASE_MS,
    rentBudget: BigInt(env.GRADUATION_RENT_BUDGET_LAMPORTS), priorityFee: env.GRADUATION_PRIORITY_FEE_MICROLAMPORTS, takeoverMs: env.GRADUATION_TAKEOVER_MS,
  });
  log.info({ operator: crank.publicKey.toBase58() }, "graduation worker enabled");
} else {
  log.warn("graduation worker disabled: set GRADUATION_CRANK_KEYPAIR_PATH or GRADUATION_CRANK_SECRET");
}

const service = new IndexerService(connection, indexer, log, env, graduation);
const health = createServer((_req, res) => {
  const ok = !service.loops.reconcile?.lastError;
  res.writeHead(ok ? 200 : 503, { "content-type": "application/json" });
  res.end(JSON.stringify({ status: ok ? "ok" : "degraded", programId: client.id.toBase58(), lastEventAt: service.lastEventAt, graduation: !!graduation, loops: service.loops }));
}).listen(Number(process.env.PORT ?? env.INDEXER_HEALTH_PORT), env.INDEXER_HEALTH_HOST);

const shutdown = async () => {
  health.close();
  await service.stop();
  await db.$disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

service.start().then(() => log.info({ programId: client.id.toBase58(), network: env.SOLANA_NETWORK }, "indexer started"))
  .catch((e) => { log.fatal({ err: errMsg(e) }, "indexer failed to start"); process.exit(1); });
