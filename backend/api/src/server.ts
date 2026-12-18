import { buildApp } from "./app.js";
import { env } from "./lib/config.js";
import { FutureIndexer } from "./indexer/index.js";

const app = await buildApp();
await app.listen({ host: env.host, port: env.port });
app.log.info(`FUTURE Protocol API listening on http://${env.host}:${env.port}`);

if (process.env.INDEXER_ENABLED !== "false") {
  const indexer = new FutureIndexer();
  const pollMs = Number(process.env.INDEXER_POLL_MS ?? 30000);

  const runSync = async () => {
    try {
      const res = await indexer.syncOnce();
      if (res.coreAccounts > 0 || res.coreProcessed > 0 || res.vaultProcessed > 0) {
        app.log.info({ indexer: res }, "FUTURE Indexer synced on-chain state");
      }
    } catch (err) {
      app.log.error({ err }, "FUTURE Indexer sync error");
    }
  };

  setTimeout(() => {
    void runSync();
    setInterval(() => void runSync(), pollMs);
  }, 1500);
}
