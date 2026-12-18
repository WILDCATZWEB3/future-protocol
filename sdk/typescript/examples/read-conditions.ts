import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { FutureProtocolClient } from "../src/index.js";

export async function readConditionsExample(seriesPda: PublicKey) {
  const connection = new Connection(process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899", "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(Keypair.generate()), { commitment: "confirmed" });
  const client = new FutureProtocolClient(provider);

  const graph = await client.getConditions(seriesPda);
  const evaluation = await client.evaluateCondition(seriesPda, 0);
  console.log("ConditionGraph:", graph.conditionCount, "node 0 eval:", evaluation);
}
