import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { FutureProtocolClient } from "../src/index.js";

/**
 * Example: Create an uncollateralized Conditional Future Asset (future token allocation right).
 */
async function main() {
  const rpcUrl = process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899";
  const connection = new Connection(rpcUrl, "confirmed");
  const wallet = new Wallet(Keypair.generate());
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
  const client = new FutureProtocolClient(provider);

  const currentSlot = await connection.getSlot();
  const oracleAuthority = Keypair.generate().publicKey;

  const { seriesPda, signature } = await client.createSeries({
    seriesId: "tge-allocation-2027",
    name: "Protocol TGE Allocation Right",
    symbol: "fTGE",
    assetType: "conditional",
    riskClassification: "issuerDependent",
    transferable: true,
    collateralMint: PublicKey.default,
    totalSupply: 500_000_000n,
    expirySlot: BigInt(currentSlot + 100_000),
    expirationPolicy: "expireVoid",
    combinator: "and",
    conditions: [{ operator: "oracleVerified", oracleAuthority }],
  });

  console.log("Created Conditional Series:", seriesPda.toBase58(), "tx:", signature);
}

if (process.argv[1]?.endsWith("create-conditional-asset.ts")) {
  main().catch(console.error);
}
