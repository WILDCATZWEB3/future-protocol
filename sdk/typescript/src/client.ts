import { AnchorProvider, Program, type Idl } from "@coral-xyz/anchor";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import BN from "bn.js";
import coreIdlJson from "./idl/future_core.json" with { type: "json" };
import vaultIdlJson from "./idl/future_vault.json" with { type: "json" };
import registryIdlJson from "./idl/future_registry.json" with { type: "json" };
import {
  DEFAULT_CORE_PROGRAM_ID,
  DEFAULT_REGISTRY_PROGRAM_ID,
  DEFAULT_VAULT_PROGRAM_ID,
  findClaimMintPda,
  findClaimPda,
  findConditionGraphPda,
  findConfigPda,
  findOracleAttestationPda,
  findOutcomeBranchPda,
  findRegistryConfigPda,
  findSeriesPda,
  findSettlementReceiptPda,
  findStandardRecordPda,
  findVaultAuthorityPda,
  findVaultStatePda,
  findVaultTokenAccountPda,
} from "./pda.js";
import type {
  AddBranchInput,
  ConditionEvaluationResult,
  ConditionNodeInput,
  CreateSeriesInput,
  DepositCollateralInput,
  FutureProgramIds,
  MintClaimInput,
  RedeemClaimInput,
  RefundClaimInput,
  SettlementHistoryEntry,
  TransferClaimInput,
} from "./types.js";

function toEnum(name: string): Record<string, Record<string, never>> {
  return { [name]: {} };
}

function toBn(val: bigint | number | undefined): BN {
  return new BN((val ?? 0).toString());
}

function encodeConditionNode(node: ConditionNodeInput, idx: number) {
  return {
    id: node.id ?? idx,
    operator: toEnum(node.operator),
    targetSlot: toBn(node.targetSlot),
    targetTimestamp: toBn(node.targetTimestamp),
    targetAccount: node.targetAccount ?? PublicKey.default,
    expectedHash: Array.from(node.expectedHash ?? new Uint8Array(32)),
    oracleAuthority: node.oracleAuthority ?? PublicKey.default,
    verified: false,
    verifiedAtSlot: new BN(0),
  };
}

export class FutureProtocolClient {
  public readonly provider: AnchorProvider;
  public readonly coreProgram: Program;
  public readonly vaultProgram: Program;
  public readonly registryProgram: Program;
  public readonly programIds: FutureProgramIds;

  constructor(provider: AnchorProvider, ids?: Partial<FutureProgramIds>) {
    this.provider = provider;
    this.programIds = {
      coreProgramId: ids?.coreProgramId ?? DEFAULT_CORE_PROGRAM_ID,
      vaultProgramId: ids?.vaultProgramId ?? DEFAULT_VAULT_PROGRAM_ID,
      registryProgramId: ids?.registryProgramId ?? DEFAULT_REGISTRY_PROGRAM_ID,
    };

    const coreIdl = { ...coreIdlJson, address: this.programIds.coreProgramId.toBase58() } as Idl;
    const vaultIdl = { ...vaultIdlJson, address: this.programIds.vaultProgramId.toBase58() } as Idl;
    const regIdl = { ...registryIdlJson, address: this.programIds.registryProgramId.toBase58() } as Idl;

    this.coreProgram = new Program(coreIdl, provider);
    this.vaultProgram = new Program(vaultIdl, provider);
    this.registryProgram = new Program(regIdl, provider);
  }

  async initializeProtocol(treasury: PublicKey, protocolFeeBps: number): Promise<string> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [vaultAuthority] = findVaultAuthorityPda(this.programIds.coreProgramId);

    return this.coreProgram.methods
      .initializeProtocol(treasury, protocolFeeBps)
      .accountsPartial({
        authority: this.provider.wallet.publicKey,
        config,
        vaultAuthority,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
  }

  async initializeRegistry(protocolVersion = 1): Promise<string> {
    const [registryConfig] = findRegistryConfigPda(this.programIds.registryProgramId);
    return this.registryProgram.methods
      .initializeRegistry(protocolVersion)
      .accountsPartial({
        governanceAuthority: this.provider.wallet.publicKey,
        registryConfig,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
  }

  async registerStandard(code: string, version: number, schemaUri: string): Promise<string> {
    const [registryConfig] = findRegistryConfigPda(this.programIds.registryProgramId);
    const [standardRecord] = findStandardRecordPda(code, this.programIds.registryProgramId);
    return this.registryProgram.methods
      .registerStandard(code, version, schemaUri)
      .accountsPartial({
        governanceAuthority: this.provider.wallet.publicKey,
        registryConfig,
        standardRecord,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
  }

  async initializeVault(
    seriesPda: PublicKey,
    collateralMint: PublicKey,
    tokenProgramId = TOKEN_PROGRAM_ID
  ): Promise<{ signature: string; vaultState: PublicKey; vaultTokenAccount: PublicKey }> {
    const [vaultAuthority] = findVaultAuthorityPda(this.programIds.coreProgramId);
    const [vaultState] = findVaultStatePda(seriesPda, this.programIds.vaultProgramId);
    const [vaultTokenAccount] = findVaultTokenAccountPda(seriesPda, this.programIds.vaultProgramId);

    const signature = await this.vaultProgram.methods
      .initializeVault(seriesPda, vaultAuthority)
      .accountsPartial({
        issuer: this.provider.wallet.publicKey,
        collateralMint,
        vaultState,
        vaultTokenAccount,
        tokenProgram: tokenProgramId,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    return { signature, vaultState, vaultTokenAccount };
  }

  async createSeries(
    input: CreateSeriesInput
  ): Promise<{
    signature: string;
    seriesPda: PublicKey;
    claimMintPda: PublicKey;
    conditionGraphPda: PublicKey;
  }> {
    const issuer = this.provider.wallet.publicKey;
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [seriesPda] = findSeriesPda(issuer, input.seriesId, this.programIds.coreProgramId);
    const [claimMintPda] = findClaimMintPda(seriesPda, this.programIds.coreProgramId);
    const [conditionGraphPda] = findConditionGraphPda(seriesPda, this.programIds.coreProgramId);
    const [defaultVaultPda] = findVaultStatePda(seriesPda, this.programIds.vaultProgramId);

    const params = {
      seriesId: input.seriesId,
      name: input.name,
      symbol: input.symbol,
      assetType: toEnum(input.assetType),
      riskClassification: toEnum(input.riskClassification),
      transferable: input.transferable,
      collateralMint: input.collateralMint,
      collateralVault:
        input.collateralVault ??
        (input.assetType === "backed" ? defaultVaultPda : PublicKey.default),
      totalSupply: toBn(input.totalSupply),
      expirySlot: toBn(input.expirySlot),
      expirationPolicy: toEnum(input.expirationPolicy),
      combinator: toEnum(input.combinator),
      threshold: input.threshold ?? 0,
      conditions: input.conditions.map((c, i) => encodeConditionNode(c, i)),
    };

    const signature = await this.coreProgram.methods
      .createSeries(params)
      .accountsPartial({
        issuer,
        config,
        series: seriesPda,
        claimMint: claimMintPda,
        conditionGraph: conditionGraphPda,
        tokenProgram: input.tokenProgramId ?? TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    return { signature, seriesPda, claimMintPda, conditionGraphPda };
  }

  async addOutcomeBranch(input: AddBranchInput): Promise<{ signature: string; branchPda: PublicKey }> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [conditionGraph] = findConditionGraphPda(input.seriesPda, this.programIds.coreProgramId);
    const [branchPda] = findOutcomeBranchPda(
      input.seriesPda,
      input.branchId,
      this.programIds.coreProgramId
    );

    const signature = await this.coreProgram.methods
      .addOutcomeBranch({
        branchId: input.branchId,
        outcomeType: toEnum(input.outcomeType),
        conditionReference: input.conditionReference,
        settlementPolicy: toEnum(input.settlementPolicy),
        payoutBps: input.payoutBps,
        extensionSlots: toBn(input.extensionSlots),
      })
      .accountsPartial({
        issuer: this.provider.wallet.publicKey,
        config,
        series: input.seriesPda,
        conditionGraph,
        outcomeBranch: branchPda,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    return { signature, branchPda };
  }

  async depositCollateral(input: DepositCollateralInput): Promise<string> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [vaultState] = findVaultStatePda(input.seriesPda, this.programIds.vaultProgramId);
    const [vaultTokenAccount] = findVaultTokenAccountPda(
      input.seriesPda,
      this.programIds.vaultProgramId
    );

    return this.coreProgram.methods
      .depositCollateral(toBn(input.amount))
      .accountsPartial({
        depositor: this.provider.wallet.publicKey,
        config,
        series: input.seriesPda,
        vaultState,
        collateralMint: input.collateralMint,
        depositorTokenAccount: input.depositorTokenAccount,
        vaultTokenAccount,
        tokenProgram: input.tokenProgramId ?? TOKEN_PROGRAM_ID,
        vaultProgram: this.programIds.vaultProgramId,
      })
      .rpc();
  }

  async mintClaim(input: MintClaimInput): Promise<{ signature: string; claimPda: PublicKey }> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [claimMint] = findClaimMintPda(input.seriesPda, this.programIds.coreProgramId);
    const [claimPda] = findClaimPda(
      input.seriesPda,
      input.claimId,
      this.programIds.coreProgramId
    );

    const signature = await this.coreProgram.methods
      .mintClaim(toBn(input.claimId), toBn(input.amount))
      .accountsPartial({
        issuer: this.provider.wallet.publicKey,
        config,
        series: input.seriesPda,
        claimMint,
        recipientTokenAccount: input.recipientTokenAccount,
        claim: claimPda,
        vaultState: (input.vaultState ?? null) as any,
        tokenProgram: input.tokenProgramId ?? TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    return { signature, claimPda };
  }

  async activateSeries(seriesPda: PublicKey, vaultState?: PublicKey | null): Promise<string> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [conditionGraph] = findConditionGraphPda(seriesPda, this.programIds.coreProgramId);

    return this.coreProgram.methods
      .activateSeries()
      .accountsPartial({
        issuer: this.provider.wallet.publicKey,
        config,
        series: seriesPda,
        conditionGraph,
        vaultState: (vaultState ?? null) as any,
      })
      .rpc();
  }

  async transferClaim(input: TransferClaimInput): Promise<string> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [claimMint] = findClaimMintPda(input.seriesPda, this.programIds.coreProgramId);

    return this.coreProgram.methods
      .transferClaim(toBn(input.amount))
      .accountsPartial({
        holder: this.provider.wallet.publicKey,
        config,
        series: input.seriesPda,
        claimMint,
        fromTokenAccount: input.fromTokenAccount,
        toTokenAccount: input.toTokenAccount,
        claim: (input.claimPda ?? null) as any,
        tokenProgram: input.tokenProgramId ?? TOKEN_PROGRAM_ID,
      })
      .rpc();
  }

  async registerOracleResult(
    seriesPda: PublicKey,
    conditionIndex: number,
    nonce: bigint | number,
    outcome: boolean
  ): Promise<string> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [conditionGraph] = findConditionGraphPda(seriesPda, this.programIds.coreProgramId);
    const [oracleAttestation] = findOracleAttestationPda(
      seriesPda,
      conditionIndex,
      this.programIds.coreProgramId
    );

    return this.coreProgram.methods
      .registerOracleResult(conditionIndex, toBn(nonce), outcome)
      .accountsPartial({
        oracleAuthority: this.provider.wallet.publicKey,
        config,
        series: seriesPda,
        conditionGraph,
        oracleAttestation,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
  }

  async verifyCondition(
    seriesPda: PublicKey,
    conditionIndex: number,
    opts?: { targetStateAccount?: PublicKey; oracleAttestation?: PublicKey }
  ): Promise<string> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [conditionGraph] = findConditionGraphPda(seriesPda, this.programIds.coreProgramId);

    return this.coreProgram.methods
      .verifyCondition(conditionIndex)
      .accountsPartial({
        verifier: this.provider.wallet.publicKey,
        config,
        series: seriesPda,
        conditionGraph,
        targetStateAccount: (opts?.targetStateAccount ?? null) as any,
        oracleAttestation: (opts?.oracleAttestation ?? null) as any,
      })
      .rpc();
  }

  async selectSettlementBranch(seriesPda: PublicKey, branchId: number): Promise<string> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [conditionGraph] = findConditionGraphPda(seriesPda, this.programIds.coreProgramId);
    const [outcomeBranch] = findOutcomeBranchPda(
      seriesPda,
      branchId,
      this.programIds.coreProgramId
    );

    return this.coreProgram.methods
      .selectSettlementBranch(branchId)
      .accountsPartial({
        caller: this.provider.wallet.publicKey,
        config,
        series: seriesPda,
        conditionGraph,
        outcomeBranch,
      })
      .rpc();
  }

  async redeemClaim(input: RedeemClaimInput): Promise<{ signature: string; receiptPda: PublicKey }> {
    const claimant = this.provider.wallet.publicKey;
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [vaultAuthority] = findVaultAuthorityPda(this.programIds.coreProgramId);
    const [claimMint] = findClaimMintPda(input.seriesPda, this.programIds.coreProgramId);
    const series = await this.getSeries(input.seriesPda);
    const [outcomeBranch] = findOutcomeBranchPda(
      input.seriesPda,
      series.activeBranch,
      this.programIds.coreProgramId
    );
    const [settlementReceipt] = findSettlementReceiptPda(
      input.seriesPda,
      claimant,
      input.transactionNonce,
      this.programIds.coreProgramId
    );

    const isBacked = "backed" in series.assetType;
    const [vaultState] = findVaultStatePda(input.seriesPda, this.programIds.vaultProgramId);
    const [vaultTokenAccount] = findVaultTokenAccountPda(
      input.seriesPda,
      this.programIds.vaultProgramId
    );

    const signature = await this.coreProgram.methods
      .redeemClaim(toBn(input.amount), toBn(input.transactionNonce))
      .accountsPartial({
        claimant,
        config,
        vaultAuthority,
        series: input.seriesPda,
        outcomeBranch,
        claimMint,
        claimantClaimTokenAccount: input.claimantClaimTokenAccount,
        settlementReceipt,
        vaultState: (isBacked ? vaultState : null) as any,
        collateralMint: (isBacked ? (input.collateralMint ?? series.collateralMint) : null) as any,
        vaultTokenAccount: (isBacked ? vaultTokenAccount : null) as any,
        claimantCollateralAccount: (isBacked ? (input.claimantCollateralAccount ?? null) : null) as any,
        tokenProgram: input.tokenProgramId ?? TOKEN_PROGRAM_ID,
        collateralTokenProgram: input.collateralTokenProgramId ?? TOKEN_PROGRAM_ID,
        vaultProgram: this.programIds.vaultProgramId,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    return { signature, receiptPda: settlementReceipt };
  }

  async refundClaim(input: RefundClaimInput): Promise<{ signature: string; receiptPda: PublicKey }> {
    const claimant = this.provider.wallet.publicKey;
    const [config] = findConfigPda(this.programIds.coreProgramId);
    const [vaultAuthority] = findVaultAuthorityPda(this.programIds.coreProgramId);
    const [claimMint] = findClaimMintPda(input.seriesPda, this.programIds.coreProgramId);
    const [vaultState] = findVaultStatePda(input.seriesPda, this.programIds.vaultProgramId);
    const [vaultTokenAccount] = findVaultTokenAccountPda(
      input.seriesPda,
      this.programIds.vaultProgramId
    );
    const [settlementReceipt] = findSettlementReceiptPda(
      input.seriesPda,
      claimant,
      input.transactionNonce,
      this.programIds.coreProgramId
    );

    const signature = await this.coreProgram.methods
      .refundClaim(toBn(input.amount), toBn(input.transactionNonce))
      .accountsPartial({
        claimant,
        config,
        vaultAuthority,
        series: input.seriesPda,
        outcomeBranch: (input.outcomeBranchPda ?? null) as any,
        claimMint,
        claimantClaimTokenAccount: input.claimantClaimTokenAccount,
        settlementReceipt,
        vaultState,
        collateralMint: input.collateralMint,
        vaultTokenAccount,
        claimantCollateralAccount: input.claimantCollateralAccount,
        tokenProgram: input.tokenProgramId ?? TOKEN_PROGRAM_ID,
        collateralTokenProgram: input.collateralTokenProgramId ?? TOKEN_PROGRAM_ID,
        vaultProgram: this.programIds.vaultProgramId,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    return { signature, receiptPda: settlementReceipt };
  }

  async expireSeries(seriesPda: PublicKey): Promise<string> {
    const [conditionGraph] = findConditionGraphPda(seriesPda, this.programIds.coreProgramId);
    return this.coreProgram.methods
      .expireSeries()
      .accountsPartial({
        series: seriesPda,
        conditionGraph,
      })
      .rpc();
  }

  async pauseProtocol(): Promise<string> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    return this.coreProgram.methods
      .pauseProtocol()
      .accountsPartial({
        authority: this.provider.wallet.publicKey,
        config,
      })
      .rpc();
  }

  async unpauseProtocol(): Promise<string> {
    const [config] = findConfigPda(this.programIds.coreProgramId);
    return this.coreProgram.methods
      .unpauseProtocol()
      .accountsPartial({
        authority: this.provider.wallet.publicKey,
        config,
      })
      .rpc();
  }

  async getSeries(seriesPda: PublicKey): Promise<any> {
    return (this.coreProgram.account as any).futureSeries.fetch(seriesPda);
  }

  async getClaim(claimPda: PublicKey): Promise<any> {
    return (this.coreProgram.account as any).futureClaim.fetch(claimPda);
  }

  async getConditions(seriesPda: PublicKey): Promise<any> {
    const [conditionGraph] = findConditionGraphPda(seriesPda, this.programIds.coreProgramId);
    return (this.coreProgram.account as any).conditionGraph.fetch(conditionGraph);
  }

  async evaluateCondition(
    seriesPda: PublicKey,
    conditionIndex: number
  ): Promise<ConditionEvaluationResult> {
    const graph = await this.getConditions(seriesPda);
    const slot = await this.provider.connection.getSlot();
    const blockTime = (await this.provider.connection.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000);

    if (conditionIndex < 0 || conditionIndex >= graph.conditionCount) {
      throw new Error(`Condition index ${conditionIndex} out of bounds (count=${graph.conditionCount})`);
    }

    const node = graph.conditions[conditionIndex];
    const opKey = Object.keys(node.operator)[0] ?? "unknown";
    let satisfied = Boolean(node.verified);
    let reason = satisfied ? "Already verified onchain" : "Pending verification";

    if (!satisfied) {
      if (opKey === "slotReached") {
        const target = Number(node.targetSlot.toString());
        satisfied = slot >= target;
        reason = satisfied
          ? `Current slot ${slot} reached target slot ${target}`
          : `Waiting for slot ${target} (current: ${slot})`;
      } else if (opKey === "timestampReached") {
        const target = Number(node.targetTimestamp.toString());
        satisfied = blockTime >= target;
        reason = satisfied
          ? `Current timestamp ${blockTime} reached target ${target}`
          : `Waiting for timestamp ${target} (current: ${blockTime})`;
      } else if (opKey === "before") {
        const target = Number(node.targetTimestamp.toString());
        satisfied = blockTime < target;
        reason = satisfied
          ? `Current timestamp ${blockTime} is before ${target}`
          : `Deadline ${target} has passed (current: ${blockTime})`;
      } else if (opKey === "after") {
        const target = Number(node.targetTimestamp.toString());
        satisfied = blockTime > target;
        reason = satisfied
          ? `Current timestamp ${blockTime} is after ${target}`
          : `Not yet after ${target} (current: ${blockTime})`;
      } else if (opKey === "oracleVerified") {
        const [attPda] = findOracleAttestationPda(
          seriesPda,
          conditionIndex,
          this.programIds.coreProgramId
        );
        try {
          const att = await (this.coreProgram.account as any).oracleAttestation.fetch(attPda);
          satisfied = Boolean(att.outcome);
          reason = satisfied
            ? `Oracle attested true (nonce ${att.lastNonce.toString()})`
            : `Oracle attested false (nonce ${att.lastNonce.toString()})`;
        } catch {
          satisfied = false;
          reason = "Awaiting authenticated oracle attestation";
        }
      } else if (opKey === "accountState") {
        reason = "Requires onchain SHA-256 verification via verifyCondition()";
      }
    }

    return {
      satisfied,
      conditionIndex,
      operator: opKey,
      currentSlot: slot,
      currentTimestamp: blockTime,
      reason,
    };
  }

  async getVaultState(seriesPda: PublicKey): Promise<any> {
    const [vaultState] = findVaultStatePda(seriesPda, this.programIds.vaultProgramId);
    return (this.vaultProgram.account as any).vaultState.fetch(vaultState);
  }

  async getSettlementHistory(seriesPda: PublicKey): Promise<SettlementHistoryEntry[]> {
    const records = await (this.coreProgram.account as any).settlementReceipt.all([
      {
        memcmp: {
          offset: 8, // 8-byte Anchor discriminator, followed by series: Pubkey
          bytes: seriesPda.toBase58(),
        },
      },
    ]);

    return records.map((r: any) => ({
      receiptPda: r.publicKey,
      series: r.account.series,
      claimant: r.account.claimant,
      amount: r.account.amount,
      branchId: r.account.branchId,
      transactionNonce: r.account.transactionNonce,
      executedAt: r.account.executedAt,
      status: r.account.status,
    }));
  }
}
