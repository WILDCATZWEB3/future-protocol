import type { PublicKey } from "@solana/web3.js";
import type BN from "bn.js";

export type AssetTypeName = "backed" | "conditional";
export type RiskClassificationName =
  | "fullyCollateralized"
  | "issuerDependent"
  | "uncollateralizedRight";
export type ConditionCombinatorName = "and" | "or" | "threshold";
export type ConditionOperatorName =
  | "before"
  | "after"
  | "slotReached"
  | "timestampReached"
  | "accountState"
  | "oracleVerified";
export type OutcomeTypeName = "success" | "delay" | "failure" | "fallback";
export type SettlementPolicyName =
  | "redeemCollateral"
  | "refundCollateral"
  | "extendExpiry"
  | "redeemRight"
  | "expireVoid";
export type ExpirationPolicyName = "refund" | "expireVoid" | "fallbackBranch";

export interface ConditionNodeInput {
  id?: number;
  operator: ConditionOperatorName;
  targetSlot?: bigint | number;
  targetTimestamp?: bigint | number;
  targetAccount?: PublicKey;
  expectedHash?: Uint8Array;
  oracleAuthority?: PublicKey;
}

export interface CreateSeriesInput {
  seriesId: string;
  name: string;
  symbol: string;
  assetType: AssetTypeName;
  riskClassification: RiskClassificationName;
  transferable: boolean;
  collateralMint: PublicKey;
  collateralVault?: PublicKey;
  totalSupply: bigint | number;
  expirySlot: bigint | number;
  expirationPolicy: ExpirationPolicyName;
  combinator: ConditionCombinatorName;
  threshold?: number;
  conditions: ConditionNodeInput[];
  tokenProgramId?: PublicKey;
}

export interface AddBranchInput {
  seriesPda: PublicKey;
  branchId: number;
  outcomeType: OutcomeTypeName;
  conditionReference: number;
  settlementPolicy: SettlementPolicyName;
  payoutBps: number;
  extensionSlots?: bigint | number;
}

export interface DepositCollateralInput {
  seriesPda: PublicKey;
  collateralMint: PublicKey;
  depositorTokenAccount: PublicKey;
  amount: bigint | number;
  tokenProgramId?: PublicKey;
}

export interface MintClaimInput {
  seriesPda: PublicKey;
  claimId: bigint | number;
  recipientTokenAccount: PublicKey;
  amount: bigint | number;
  vaultState?: PublicKey;
  tokenProgramId?: PublicKey;
}

export interface TransferClaimInput {
  seriesPda: PublicKey;
  fromTokenAccount: PublicKey;
  toTokenAccount: PublicKey;
  amount: bigint | number;
  claimPda?: PublicKey;
  tokenProgramId?: PublicKey;
}

export interface RedeemClaimInput {
  seriesPda: PublicKey;
  amount: bigint | number;
  transactionNonce: bigint | number;
  claimantClaimTokenAccount: PublicKey;
  collateralMint?: PublicKey;
  claimantCollateralAccount?: PublicKey;
  tokenProgramId?: PublicKey;
  collateralTokenProgramId?: PublicKey;
}

export interface RefundClaimInput {
  seriesPda: PublicKey;
  amount: bigint | number;
  transactionNonce: bigint | number;
  claimantClaimTokenAccount: PublicKey;
  collateralMint: PublicKey;
  claimantCollateralAccount: PublicKey;
  outcomeBranchPda?: PublicKey;
  tokenProgramId?: PublicKey;
  collateralTokenProgramId?: PublicKey;
}

export interface ConditionEvaluationResult {
  satisfied: boolean;
  conditionIndex: number;
  operator: string;
  currentSlot: number;
  currentTimestamp: number;
  reason: string;
}

export interface SettlementHistoryEntry {
  receiptPda: PublicKey;
  series: PublicKey;
  claimant: PublicKey;
  amount: BN;
  branchId: number;
  transactionNonce: BN;
  executedAt: BN;
  status: Record<string, unknown>;
}

export interface FutureProgramIds {
  coreProgramId: PublicKey;
  vaultProgramId: PublicKey;
  registryProgramId: PublicKey;
}
