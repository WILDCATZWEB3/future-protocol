import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  FutureProtocolClient,
  findSeriesPda,
  findVaultStatePda,
  findClaimMintPda,
} from "../sdk/typescript/dist/index.js";

const RPC_URL = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const KEYPAIR_PATH =
  process.env.SOLANA_KEYPAIR ?? path.join(os.homedir(), ".config/solana/id.json");

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const secret = JSON.parse(fs.readFileSync(KEYPAIR_PATH, "utf8"));
  const payer = Keypair.fromSecretKey(Uint8Array.from(secret));
  const connection = new Connection(RPC_URL, "confirmed");
  const wallet = new Wallet(payer);
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
  const client = new FutureProtocolClient(provider);

  const balance = await connection.getBalance(payer.publicKey);
  const currentSlot = await connection.getSlot("confirmed");
  console.log(`Wallet: ${payer.publicKey.toBase58()} (${(balance / 1e9).toFixed(4)} SOL) | Slot: ${currentSlot}`);

  // Create a 6-decimal SPL settlement collateral mint on Devnet (representing Devnet USDC)
  console.log("Creating 6-decimal Devnet settlement collateral mint...");
  const collateralMint = await createMint(
    connection,
    payer,
    payer.publicKey,
    null,
    6,
    undefined,
    { commitment: "confirmed" },
    TOKEN_PROGRAM_ID
  );
  console.log("Collateral Mint:", collateralMint.toBase58());

  const issuerCollateralAta = await getOrCreateAssociatedTokenAccount(
    connection,
    payer,
    collateralMint,
    payer.publicKey,
    false,
    "confirmed"
  );

  // Mint 1,000,000.000000 collateral tokens to issuer ATA
  const mintSig = await mintTo(
    connection,
    payer,
    collateralMint,
    issuerCollateralAta.address,
    payer,
    1_000_000_000_000n,
    [],
    { commitment: "confirmed" }
  );
  console.log("Minted 1,000,000 collateral tokens | tx:", mintSig);
  await sleep(1000);

  const q3_2027_ts = BigInt(Math.floor(Date.parse("2027-09-30T00:00:00Z") / 1000));

  const specs = [
    {
      seriesId: "q3-2027-treasury-usdc",
      name: "Q3 2027 Treasury Settlement Claim",
      symbol: "fUSDC-Q3",
      assetType: "backed" as const,
      riskClassification: "fullyCollateralized" as const,
      transferable: true,
      collateralMint,
      totalSupply: 250_000_000_000n,
      depositAmount: 250_000_000_000n,
      expirySlot: BigInt(currentSlot + 8_000_000),
      expirationPolicy: "refund" as const,
      combinator: "and" as const,
      conditions: [{ operator: "timestampReached" as const, targetTimestamp: q3_2027_ts }],
      branches: [
        { branchId: 0, outcomeType: "success" as const, conditionReference: 0, settlementPolicy: "redeemCollateral" as const, payoutBps: 10000, extensionSlots: 0n },
        { branchId: 1, outcomeType: "failure" as const, conditionReference: 0, settlementPolicy: "refundCollateral" as const, payoutBps: 10000, extensionSlots: 0n },
      ],
      claims: [
        { claimId: 1n, amount: 50_000_000_000n },
        { claimId: 2n, amount: 25_000_000_000n },
      ],
    },
    {
      seriesId: "sol-validator-yield-q2",
      name: "Q2 2027 Validator Yield Note",
      symbol: "fSOL-Y2",
      assetType: "backed" as const,
      riskClassification: "fullyCollateralized" as const,
      transferable: true,
      collateralMint,
      totalSupply: 100_000_000_000n,
      depositAmount: 100_000_000_000n,
      expirySlot: BigInt(currentSlot + 5_000_000),
      expirationPolicy: "refund" as const,
      combinator: "and" as const,
      conditions: [{ operator: "slotReached" as const, targetSlot: BigInt(currentSlot + 2_500_000) }],
      branches: [
        { branchId: 0, outcomeType: "success" as const, conditionReference: 0, settlementPolicy: "redeemCollateral" as const, payoutBps: 10000, extensionSlots: 0n },
        { branchId: 1, outcomeType: "delay" as const, conditionReference: 0, settlementPolicy: "extendExpiry" as const, payoutBps: 10000, extensionSlots: 500_000n },
      ],
      claims: [{ claimId: 1n, amount: 40_000_000_000n }],
    },
    {
      seriesId: "mainnet-tvl-milestone-50m",
      name: "Protocol TVL Milestone Right",
      symbol: "fTVL-50M",
      assetType: "conditional" as const,
      riskClassification: "issuerDependent" as const,
      transferable: true,
      collateralMint: PublicKey.default,
      totalSupply: 500_000_000_000n,
      depositAmount: 0n,
      expirySlot: BigInt(currentSlot + 10_000_000),
      expirationPolicy: "expireVoid" as const,
      combinator: "and" as const,
      conditions: [{ operator: "oracleVerified" as const, oracleAuthority: payer.publicKey }],
      branches: [
        { branchId: 0, outcomeType: "success" as const, conditionReference: 0, settlementPolicy: "redeemRight" as const, payoutBps: 10000, extensionSlots: 0n },
        { branchId: 1, outcomeType: "failure" as const, conditionReference: 0, settlementPolicy: "expireVoid" as const, payoutBps: 0, extensionSlots: 0n },
      ],
      claims: [{ claimId: 1n, amount: 100_000_000_000n }],
    },
    {
      seriesId: "dao-grant-tranche-2",
      name: "Ecosystem Grant Tranche II",
      symbol: "fGRT-02",
      assetType: "backed" as const,
      riskClassification: "fullyCollateralized" as const,
      transferable: true,
      collateralMint,
      totalSupply: 75_000_000_000n,
      depositAmount: 75_000_000_000n,
      expirySlot: BigInt(currentSlot + 4_000_000),
      expirationPolicy: "refund" as const,
      combinator: "and" as const,
      conditions: [
        { operator: "slotReached" as const, targetSlot: BigInt(currentSlot + 1_200_000) },
        { operator: "oracleVerified" as const, oracleAuthority: payer.publicKey },
      ],
      branches: [
        { branchId: 0, outcomeType: "success" as const, conditionReference: 0, settlementPolicy: "redeemCollateral" as const, payoutBps: 10000, extensionSlots: 0n },
        { branchId: 1, outcomeType: "failure" as const, conditionReference: 0, settlementPolicy: "refundCollateral" as const, payoutBps: 10000, extensionSlots: 0n },
      ],
      claims: [{ claimId: 1n, amount: 15_000_000_000n }],
    },
  ];

  const summary: any[] = [];

  for (const spec of specs) {
    const [expectedSeriesPda] = findSeriesPda(payer.publicKey, spec.seriesId);
    const existing = await connection.getAccountInfo(expectedSeriesPda);
    if (existing) {
      console.log(`Skipping ${spec.seriesId} (already exists at ${expectedSeriesPda.toBase58()})`);
      continue;
    }

    console.log(`\n--- Creating ${spec.name} (${spec.symbol}) ---`);
    const created = await client.createSeries({
      seriesId: spec.seriesId,
      name: spec.name,
      symbol: spec.symbol,
      assetType: spec.assetType,
      riskClassification: spec.riskClassification,
      transferable: spec.transferable,
      collateralMint: spec.collateralMint,
      totalSupply: spec.totalSupply,
      expirySlot: spec.expirySlot,
      expirationPolicy: spec.expirationPolicy,
      combinator: spec.combinator,
      conditions: spec.conditions,
    });
    console.log("  createSeries:", created.seriesPda.toBase58(), "tx:", created.signature);
    await sleep(800);

    let vaultPda: PublicKey | null = null;
    let vaultInitTx: string | null = null;
    let depositTx: string | null = null;

    if (spec.assetType === "backed") {
      const vaultInit = await client.initializeVault(created.seriesPda, spec.collateralMint);
      vaultPda = vaultInit.vaultState;
      vaultInitTx = vaultInit.signature;
      console.log("  initializeVault:", vaultPda.toBase58(), "tx:", vaultInitTx);
      await sleep(800);

      depositTx = await client.depositCollateral({
        seriesPda: created.seriesPda,
        collateralMint: spec.collateralMint,
        depositorTokenAccount: issuerCollateralAta.address,
        amount: spec.depositAmount,
      });
      console.log("  depositCollateral:", spec.depositAmount.toString(), "tx:", depositTx);
      await sleep(800);
    }

    for (const b of spec.branches) {
      const br = await client.addOutcomeBranch({
        seriesPda: created.seriesPda,
        ...b,
      });
      console.log(`  addOutcomeBranch #${b.branchId}: ${br.branchPda.toBase58()} tx: ${br.signature}`);
      await sleep(600);
    }

    const activateTx = await client.activateSeries(created.seriesPda, vaultPda);
    console.log("  activateSeries tx:", activateTx);
    await sleep(800);

    const [claimMintPda] = findClaimMintPda(created.seriesPda);
    const claimAta = await getOrCreateAssociatedTokenAccount(
      connection,
      payer,
      claimMintPda,
      payer.publicKey,
      false,
      "confirmed"
    );

    const mintedClaims: any[] = [];
    for (const c of spec.claims) {
      const minted = await client.mintClaim({
        seriesPda: created.seriesPda,
        claimId: c.claimId,
        amount: c.amount,
        recipientTokenAccount: claimAta.address,
        vaultState: vaultPda,
      });
      console.log(`  mintClaim #${c.claimId}: ${minted.claimPda.toBase58()} tx: ${minted.signature}`);
      mintedClaims.push({
        claimId: c.claimId.toString(),
        claimPda: minted.claimPda.toBase58(),
        amount: c.amount.toString(),
        tx: minted.signature,
      });
      await sleep(800);
    }

    summary.push({
      seriesId: spec.seriesId,
      name: spec.name,
      symbol: spec.symbol,
      assetType: spec.assetType,
      seriesPda: created.seriesPda.toBase58(),
      createTx: created.signature,
      vaultPda: vaultPda?.toBase58() ?? null,
      vaultInitTx,
      depositTx,
      activateTx,
      claims: mintedClaims,
    });
  }

  console.log("\n=== SEED SUMMARY JSON ===");
  console.log(JSON.stringify({ collateralMint: collateralMint.toBase58(), series: summary }, null, 2));
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
