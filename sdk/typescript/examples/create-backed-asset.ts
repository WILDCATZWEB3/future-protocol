import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { FutureProtocolClient } from "../src/index.js";

/**
 * Example: Create a 100% collateralized FSA-1 Backed Future Asset series,
 * initialize its vault, deposit collateral, add SUCCESS/FAILURE branches, and activate it.
 */
async function main() {
  const rpcUrl = process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899";
  const connection = new Connection(rpcUrl, "confirmed");
  const wallet = new Wallet(Keypair.generate());
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
  const client = new FutureProtocolClient(provider);

  const collateralMint = new PublicKey(process.env.COLLATERAL_MINT ?? PublicKey.default.toBase58());
  const currentSlot = await connection.getSlot();

  const { seriesPda, signature } = await client.createSeries({
    seriesId: "usdc-backed-q1-2027",
    name: "Q1 2027 USDC Settlement Claim",
    symbol: "fUSDC27",
    assetType: "backed",
    riskClassification: "fullyCollateralized",
    transferable: true,
    collateralMint,
    totalSupply: 1_000_000_000n, // 1,000 USDC (6 decimals)
    expirySlot: BigInt(currentSlot + 50_000),
    expirationPolicy: "refund",
    combinator: "and",
    conditions: [{ operator: "slotReached", targetSlot: BigInt(currentSlot + 100) }],
  });

  console.log("Created Backed Series:", seriesPda.toBase58(), "tx:", signature);
}

if (process.argv[1]?.endsWith("create-backed-asset.ts")) {
  main().catch(console.error);
}
