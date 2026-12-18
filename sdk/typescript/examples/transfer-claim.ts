import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { FutureProtocolClient } from "../src/index.js";

export async function transferExample(
  seriesPda: PublicKey,
  fromTokenAccount: PublicKey,
  toTokenAccount: PublicKey,
  amount: bigint
) {
  const connection = new Connection(process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899", "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(Keypair.generate()), { commitment: "confirmed" });
  const client = new FutureProtocolClient(provider);

  const sig = await client.transferClaim({
    seriesPda,
    fromTokenAccount,
    toTokenAccount,
    amount,
  });
  console.log("Claim transferred, tx:", sig);
}
