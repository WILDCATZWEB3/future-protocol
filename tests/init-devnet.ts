import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair } from "@solana/web3.js";
import { FutureProtocolClient } from "@future-protocol/sdk";

async function main() {
  const kpPath = path.join(os.homedir(), ".config/solana/id.json");
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(kpPath, "utf8"))));
  const conn = new Connection("https://api.devnet.solana.com", "confirmed");
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = new FutureProtocolClient(provider);

  const tx1 = await client.initializeProtocol(kp.publicKey, 50);
  console.log("INIT_PROTOCOL_TX=" + tx1);

  const tx2 = await client.initializeRegistry(1);
  console.log("INIT_REGISTRY_TX=" + tx2);

  const tx3 = await client.registerStandard(
    "FSA-1",
    1,
    "https://github.com/WILDCATZWEB3/future-protocol/blob/main/docs/standard/fsa-1.schema.json"
  );
  console.log("REGISTER_FSA1_TX=" + tx3);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
