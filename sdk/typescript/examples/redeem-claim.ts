import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { FutureProtocolClient } from "../src/index.js";

export async function redeemExample(
  seriesPda: PublicKey,
  claimantClaimTokenAccount: PublicKey,
  claimantCollateralAccount: PublicKey,
  collateralMint: PublicKey,
  amount: bigint,
  nonce: bigint
) {
  const connection = new Connection(process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899", "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(Keypair.generate()), { commitment: "confirmed" });
  const client = new FutureProtocolClient(provider);

  const { signature, receiptPda } = await client.redeemClaim({
    seriesPda,
    amount,
    transactionNonce: nonce,
    claimantClaimTokenAccount,
    claimantCollateralAccount,
    collateralMint,
  });
  console.log("Claim redeemed, receipt:", receiptPda.toBase58(), "tx:", signature);
}
