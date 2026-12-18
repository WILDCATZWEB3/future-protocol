import { FutureIndexer } from "./index.js";

const indexer = new FutureIndexer();
const intervalMs = Number(process.env.INDEXER_POLL_MS ?? 5000);

async function loop() {
  console.log(`[FUTURE Indexer] Polling Solana RPC every ${intervalMs}ms...`);
  while (true) {
    try {
      const res = await indexer.syncOnce();
      if (res.coreProcessed > 0 || res.vaultProcessed > 0) {
        console.log("[FUTURE Indexer] Synced:", res);
      }
    } catch (err) {
      console.error("[FUTURE Indexer] Error:", err);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

loop();
