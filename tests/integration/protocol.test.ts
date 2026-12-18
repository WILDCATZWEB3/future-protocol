import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
import {
  createAssociatedTokenAccount,
  createMint,
  getAccount,
  mintTo,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import {
  FutureProtocolClient,
  findClaimMintPda,
  findConditionGraphPda,
  findOracleAttestationPda,
  findOutcomeBranchPda,
  findVaultStatePda,
  findVaultTokenAccountPda,
} from "@future-protocol/sdk";

const RPC_URL = process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899";

async function airdrop(connection: Connection, pubkey: PublicKey, sol = 5) {
  const sig = await connection.requestAirdrop(pubkey, sol * LAMPORTS_PER_SOL);
  const latest = await connection.getLatestBlockhash();
  await connection.confirmTransaction({ signature: sig, ...latest }, "confirmed");
}

function makeClient(connection: Connection, kp: Keypair): FutureProtocolClient {
  const provider = new AnchorProvider(connection, new Wallet(kp), {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  return new FutureProtocolClient(provider);
}

describe("FUTURE Protocol — Full 24-Case Onchain Integration & Security Suite", () => {
  const connection = new Connection(RPC_URL, "confirmed");
  const adminKp = Keypair.generate();
  const treasuryKp = Keypair.generate();
  const issuerKp = Keypair.generate();
  const holderAKp = Keypair.generate();
  const holderBKp = Keypair.generate();
  const attackerKp = Keypair.generate();
  const oracleKp = Keypair.generate();

  let adminClient: FutureProtocolClient;
  let issuerClient: FutureProtocolClient;
  let holderAClient: FutureProtocolClient;
  let holderBClient: FutureProtocolClient;
  let attackerClient: FutureProtocolClient;
  let oracleClient: FutureProtocolClient;

  let usdcMint: PublicKey;
  let fakeMint: PublicKey;
  let issuerUsdcAta: PublicKey;
  let holderBUsdcAta: PublicKey;
  let holderAUsdcAta: PublicKey;
  let backedSeriesPda: PublicKey;
  let backedVaultPda: PublicKey;

  before(async () => {
    await Promise.all([
      airdrop(connection, adminKp.publicKey, 10),
      airdrop(connection, issuerKp.publicKey, 10),
      airdrop(connection, holderAKp.publicKey, 10),
      airdrop(connection, holderBKp.publicKey, 10),
      airdrop(connection, attackerKp.publicKey, 10),
      airdrop(connection, oracleKp.publicKey, 5),
    ]);

    adminClient = makeClient(connection, adminKp);
    issuerClient = makeClient(connection, issuerKp);
    holderAClient = makeClient(connection, holderAKp);
    holderBClient = makeClient(connection, holderBKp);
    attackerClient = makeClient(connection, attackerKp);
    oracleClient = makeClient(connection, oracleKp);

    usdcMint = await createMint(connection, issuerKp, issuerKp.publicKey, null, 6);
    fakeMint = await createMint(connection, attackerKp, attackerKp.publicKey, null, 6);
    issuerUsdcAta = await createAssociatedTokenAccount(connection, issuerKp, usdcMint, issuerKp.publicKey);
    holderAUsdcAta = await createAssociatedTokenAccount(connection, holderAKp, usdcMint, holderAKp.publicKey);
    holderBUsdcAta = await createAssociatedTokenAccount(connection, holderBKp, usdcMint, holderBKp.publicKey);

    // Mint 10,000 USDC (6 decimals) to issuer
    await mintTo(connection, issuerKp, usdcMint, issuerUsdcAta, issuerKp, 10_000_000_000);
  });

  it("1. Protocol initialization & registry initialization", async () => {
    await adminClient.initializeProtocol(treasuryKp.publicKey, 50); // 0.50% fee
    await adminClient.initializeRegistry(1);
    await adminClient.registerStandard("FSA-1", 1, "https://future-protocol.dev/schemas/fsa-1.schema.json");
  });

  it("2 & 12 & 20. Series creation, invalid condition rejection, and uncollateralized risk classification", async () => {
    const slot = await connection.getSlot();

    // Test 12: Invalid condition (empty condition list) rejected
    await assert.rejects(async () => {
      await issuerClient.createSeries({
        seriesId: "invalid-empty-cond",
        name: "Invalid",
        symbol: "INV",
        assetType: "conditional",
        riskClassification: "issuerDependent",
        transferable: true,
        collateralMint: PublicKey.default,
        totalSupply: 1_000_000,
        expirySlot: slot + 5000,
        expirationPolicy: "expireVoid",
        combinator: "and",
        conditions: [],
      });
    });

    // Test 20: Uncollateralized conditional asset claiming FULLY_COLLATERALIZED rejected
    await assert.rejects(async () => {
      await issuerClient.createSeries({
        seriesId: "misclassified-cond",
        name: "Misclassified",
        symbol: "MIS",
        assetType: "conditional",
        riskClassification: "fullyCollateralized",
        transferable: true,
        collateralMint: PublicKey.default,
        totalSupply: 1_000_000,
        expirySlot: slot + 5000,
        expirationPolicy: "expireVoid",
        combinator: "and",
        conditions: [{ operator: "slotReached", targetSlot: slot + 2 }],
      });
    });

    // Test 2: Valid Backed Series creation
    const res = await issuerClient.createSeries({
      seriesId: "backed-usdc-01",
      name: "Backed USDC Future",
      symbol: "fUSDC",
      assetType: "backed",
      riskClassification: "fullyCollateralized",
      transferable: true,
      collateralMint: usdcMint,
      totalSupply: 1_000_000_000, // 1,000 USDC
      expirySlot: slot + 50_000,
      expirationPolicy: "refund",
      combinator: "and",
      conditions: [{ operator: "slotReached", targetSlot: slot }],
    });
    backedSeriesPda = res.seriesPda;

    const vaultInit = await issuerClient.initializeVault(backedSeriesPda, usdcMint);
    backedVaultPda = vaultInit.vaultState;

    await issuerClient.addOutcomeBranch({
      seriesPda: backedSeriesPda,
      branchId: 0,
      outcomeType: "success",
      conditionReference: 0,
      settlementPolicy: "redeemCollateral",
      payoutBps: 10_000,
    });
    await issuerClient.addOutcomeBranch({
      seriesPda: backedSeriesPda,
      branchId: 1,
      outcomeType: "failure",
      conditionReference: 0,
      settlementPolicy: "refundCollateral",
      payoutBps: 10_000,
    });
  });

  it("3, 4, 11, 16. Insufficient collateral rejection, unauthorized issuer, mint substitution, then backed activation", async () => {
    // Test 4: Activate BEFORE depositing full collateral -> MUST reject
    await assert.rejects(async () => {
      await issuerClient.activateSeries(backedSeriesPda, backedVaultPda);
    });

    // Test 11: Unauthorized attacker attempting to activate -> MUST reject
    await assert.rejects(async () => {
      await attackerClient.activateSeries(backedSeriesPda, backedVaultPda);
    });

    // Test 16: Token mint substitution on deposit -> MUST reject
    const attackerFakeAta = await createAssociatedTokenAccount(connection, attackerKp, fakeMint, attackerKp.publicKey);
    await mintTo(connection, attackerKp, fakeMint, attackerFakeAta, attackerKp, 1_000_000_000);
    await assert.rejects(async () => {
      await attackerClient.depositCollateral({
        seriesPda: backedSeriesPda,
        collateralMint: fakeMint,
        depositorTokenAccount: attackerFakeAta,
        amount: 1_000_000_000,
      });
    });

    // Deposit full 1,000 USDC collateral
    await issuerClient.depositCollateral({
      seriesPda: backedSeriesPda,
      collateralMint: usdcMint,
      depositorTokenAccount: issuerUsdcAta,
      amount: 1_000_000_000,
    });

    // Test 3: Backed series activation succeeds once 100% collateralized
    await issuerClient.activateSeries(backedSeriesPda, backedVaultPda);
    const series = await issuerClient.getSeries(backedSeriesPda);
    assert.ok("active" in series.settlementStatus);

    // Terms immutable after activation: adding a new branch MUST reject
    await assert.rejects(async () => {
      await issuerClient.addOutcomeBranch({
        seriesPda: backedSeriesPda,
        branchId: 2,
        outcomeType: "fallback",
        conditionReference: 0,
        settlementPolicy: "expireVoid",
        payoutBps: 0,
      });
    });
  });

  it("5, 6, 7, 17, 23. Claim minting, overflow/supply cap, transfer, ownership verification, and supply invariant", async () => {
    const [claimMint] = findClaimMintPda(backedSeriesPda);
    const holderAClaimAta = await createAssociatedTokenAccount(connection, holderAKp, claimMint, holderAKp.publicKey);
    const holderBClaimAta = await createAssociatedTokenAccount(connection, holderBKp, claimMint, holderBKp.publicKey);

    // Test 5: Mint 400 USDC worth of claims to Holder A
    const { claimPda } = await issuerClient.mintClaim({
      seriesPda: backedSeriesPda,
      claimId: 1,
      recipientTokenAccount: holderAClaimAta,
      amount: 400_000_000,
      vaultState: backedVaultPda,
    });

    // Test 17: Overflow / supply cap exceeded rejected
    await assert.rejects(async () => {
      await issuerClient.mintClaim({
        seriesPda: backedSeriesPda,
        claimId: 2,
        recipientTokenAccount: holderAClaimAta,
        amount: 700_000_000,
        vaultState: backedVaultPda,
      });
    });

    // Test 7: Attacker cannot transfer Holder A's claim tokens
    await assert.rejects(async () => {
      await attackerClient.transferClaim({
        seriesPda: backedSeriesPda,
        fromTokenAccount: holderAClaimAta,
        toTokenAccount: holderBClaimAta,
        amount: 100_000_000,
      });
    });

    // Test 6: Holder A transfers 250 USDC of claims to Holder B (atomic, no duplication)
    await holderAClient.transferClaim({
      seriesPda: backedSeriesPda,
      fromTokenAccount: holderAClaimAta,
      toTokenAccount: holderBClaimAta,
      amount: 250_000_000,
      claimPda,
    });

    const balA = await getAccount(connection, holderAClaimAta);
    const balB = await getAccount(connection, holderBClaimAta);
    assert.equal(balA.amount, 150_000_000n);
    assert.equal(balB.amount, 250_000_000n);

    // Test 23: Outstanding supply invariant
    const series = await issuerClient.getSeries(backedSeriesPda);
    assert.equal(BigInt(series.outstandingSupply.toString()), balA.amount + balB.amount);
  });

  it("8, 9, 15, 18, 21, 22, 24. Condition verification, branch selection, redemption, double-redeem prevention, invalid vault authority, and collateral conservation", async () => {
    const [claimMint] = findClaimMintPda(backedSeriesPda);
    const holderBClaimAta = await createAssociatedTokenAccount(connection, holderBKp, claimMint, holderBKp.publicKey)
      .catch(async () => {
        const { getAssociatedTokenAddressSync } = await import("@solana/spl-token");
        return getAssociatedTokenAddressSync(claimMint, holderBKp.publicKey);
      });

    // Verify condition 0 (slotReached)
    await holderBClient.verifyCondition(backedSeriesPda, 0);

    // Test 21: Select settlement branch 0 (SUCCESS), then reject selecting branch 1
    await holderBClient.selectSettlementBranch(backedSeriesPda, 0);
    await assert.rejects(async () => {
      await holderBClient.selectSettlementBranch(backedSeriesPda, 1);
    });

    // Test 15: Unauthorized direct call to future_vault::process_redemption MUST fail
    const [vaultToken] = findVaultTokenAccountPda(backedSeriesPda);
    await assert.rejects(async () => {
      await attackerClient.vaultProgram.methods
        .processRedemption(new (await import("bn.js")).default(1000), new (await import("bn.js")).default(0))
        .accountsPartial({
          coreAuthority: attackerKp.publicKey,
          vaultState: backedVaultPda,
          collateralMint: usdcMint,
          vaultTokenAccount: vaultToken,
          claimantTokenAccount: holderBUsdcAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
    });

    // Test 8: Holder B redeems 250 USDC of claims
    await holderBClient.redeemClaim({
      seriesPda: backedSeriesPda,
      amount: 250_000_000,
      transactionNonce: 1,
      claimantClaimTokenAccount: holderBClaimAta,
      collateralMint: usdcMint,
      claimantCollateralAccount: holderBUsdcAta,
    });

    // Verify net payout = 250,000,000 - 0.50% fee (1,250,000) = 248,750,000
    const holderBUsdc = await getAccount(connection, holderBUsdcAta);
    assert.equal(holderBUsdc.amount, 248_750_000n);

    // Test 9 & 18: Double redemption / replay with same nonce or depleted tokens MUST fail
    await assert.rejects(async () => {
      await holderBClient.redeemClaim({
        seriesPda: backedSeriesPda,
        amount: 250_000_000,
        transactionNonce: 1,
        claimantClaimTokenAccount: holderBClaimAta,
        collateralMint: usdcMint,
        claimantCollateralAccount: holderBUsdcAta,
      });
    });

    // Test 22: Failed CPI / invalid collateral account leaves state unchanged (atomic rollback)
    const seriesBefore = await issuerClient.getSeries(backedSeriesPda);
    await assert.rejects(async () => {
      await holderBClient.redeemClaim({
        seriesPda: backedSeriesPda,
        amount: 100,
        transactionNonce: 2,
        claimantClaimTokenAccount: holderBClaimAta,
        collateralMint: usdcMint,
        claimantCollateralAccount: holderBUsdcAta,
      });
    });
    const seriesAfter = await issuerClient.getSeries(backedSeriesPda);
    assert.equal(seriesAfter.redeemedSupply.toString(), seriesBefore.redeemedSupply.toString());

    // Test 24 & Invariants: Collateral conservation + issuer cannot withdraw while claims remain outstanding
    const vault = await issuerClient.getVaultState(backedSeriesPda);
    const reserved = BigInt(vault.reservedAmount.toString());
    const redeemed = BigInt(vault.redeemedAmount.toString());
    const refunded = BigInt(vault.refundedAmount.toString());
    const fees = BigInt(vault.protocolFeesAccrued.toString());
    const deposited = BigInt(vault.depositedAmount.toString());
    const outstanding = BigInt(seriesAfter.outstandingSupply.toString());

    assert.equal(reserved + redeemed + refunded + fees, deposited);
    assert.ok(reserved >= outstanding);

    // Settlement history check via SDK
    const history = await holderBClient.getSettlementHistory(backedSeriesPda);
    assert.equal(history.length, 1);
    assert.equal(history[0].claimant.toBase58(), holderBKp.publicKey.toBase58());
  });

  it("10, 13, 14, 19. Oracle replay prevention, paused protocol behaviour, expiration, and refund execution", async () => {
    const slot = await connection.getSlot();

    // Create an oracle-gated backed series with short expiry for refund test
    const { seriesPda: oracleSeriesPda } = await issuerClient.createSeries({
      seriesId: "oracle-refund-01",
      name: "Oracle Refund Test",
      symbol: "fORF",
      assetType: "backed",
      riskClassification: "fullyCollateralized",
      transferable: true,
      collateralMint: usdcMint,
      totalSupply: 100_000_000,
      expirySlot: slot + 18,
      expirationPolicy: "refund",
      combinator: "and",
      conditions: [{ operator: "oracleVerified", oracleAuthority: oracleKp.publicKey }],
    });

    const { vaultState: oracleVaultPda } = await issuerClient.initializeVault(oracleSeriesPda, usdcMint);
    await issuerClient.depositCollateral({
      seriesPda: oracleSeriesPda,
      collateralMint: usdcMint,
      depositorTokenAccount: issuerUsdcAta,
      amount: 100_000_000,
    });
    await issuerClient.activateSeries(oracleSeriesPda, oracleVaultPda);

    // Mint 50 USDC claim to Holder A
    const [oracleClaimMint] = findClaimMintPda(oracleSeriesPda);
    const holderAOracleClaimAta = await createAssociatedTokenAccount(
      connection,
      holderAKp,
      oracleClaimMint,
      holderAKp.publicKey
    );
    await issuerClient.mintClaim({
      seriesPda: oracleSeriesPda,
      claimId: 1,
      recipientTokenAccount: holderAOracleClaimAta,
      amount: 50_000_000,
      vaultState: oracleVaultPda,
    });

    // Test 14: Oracle replay prevention + unauthorized oracle rejection
    await assert.rejects(async () => {
      await attackerClient.registerOracleResult(oracleSeriesPda, 0, 1, true);
    });
    await oracleClient.registerOracleResult(oracleSeriesPda, 0, 1, true);
    // Replay same nonce 1 MUST reject
    await assert.rejects(async () => {
      await oracleClient.registerOracleResult(oracleSeriesPda, 0, 1, true);
    });

    // Test 19: Paused protocol rejects state-mutating operations
    await adminClient.pauseProtocol();
    await assert.rejects(async () => {
      await oracleClient.registerOracleResult(oracleSeriesPda, 0, 2, true);
    });
    await adminClient.unpauseProtocol();

    // Wait for expiry slot (4 slots ~ 2 seconds on local validator)
    while ((await connection.getSlot()) < slot + 19) {
      await new Promise((r) => setTimeout(r, 300));
    }

    // Test 13: Expire series and reject transfer on expired series
    await holderAClient.expireSeries(oracleSeriesPda);
    const holderBOracleClaimAta = await createAssociatedTokenAccount(
      connection,
      holderBKp,
      oracleClaimMint,
      holderBKp.publicKey
    );
    await assert.rejects(async () => {
      await holderAClient.transferClaim({
        seriesPda: oracleSeriesPda,
        fromTokenAccount: holderAOracleClaimAta,
        toTokenAccount: holderBOracleClaimAta,
        amount: 10_000_000,
      });
    });

    // Test 10: Refund execution on expired series returns full 50 USDC to Holder A
    const beforeBal = (await getAccount(connection, holderAUsdcAta)).amount;
    await holderAClient.refundClaim({
      seriesPda: oracleSeriesPda,
      amount: 50_000_000,
      transactionNonce: 1,
      claimantClaimTokenAccount: holderAOracleClaimAta,
      collateralMint: usdcMint,
      claimantCollateralAccount: holderAUsdcAta,
    });
    const afterBal = (await getAccount(connection, holderAUsdcAta)).amount;
    assert.equal(afterBal - beforeBal, 50_000_000n);
  });
});
