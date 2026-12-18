import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";

export const DEFAULT_CORE_PROGRAM_ID = new PublicKey("3r5AajVLvu82sjEMCbqa96ZFZS2p7EZPuk33PrTTMFgR");
export const DEFAULT_VAULT_PROGRAM_ID = new PublicKey("Efg3mSuzrYvzNwVtFK82pNi4K69XuHSVMERT2T1EYVrb");
export const DEFAULT_REGISTRY_PROGRAM_ID = new PublicKey("82hGPm8XhBur7nYKAGkw4aNeUayKsutAKLGEz4k3xoC9");

export function findConfigPda(coreProgramId = DEFAULT_CORE_PROGRAM_ID): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([Buffer.from("config")], coreProgramId);
}

export function findVaultAuthorityPda(coreProgramId = DEFAULT_CORE_PROGRAM_ID): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([Buffer.from("vault_authority")], coreProgramId);
}

export function findSeriesPda(
  issuer: PublicKey,
  seriesId: string,
  coreProgramId = DEFAULT_CORE_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("series"), issuer.toBuffer(), Buffer.from(seriesId)],
    coreProgramId
  );
}

export function findClaimMintPda(
  seriesPda: PublicKey,
  coreProgramId = DEFAULT_CORE_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("claim_mint"), seriesPda.toBuffer()],
    coreProgramId
  );
}

export function findConditionGraphPda(
  seriesPda: PublicKey,
  coreProgramId = DEFAULT_CORE_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("conditions"), seriesPda.toBuffer()],
    coreProgramId
  );
}

export function findOutcomeBranchPda(
  seriesPda: PublicKey,
  branchId: number,
  coreProgramId = DEFAULT_CORE_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("branch"), seriesPda.toBuffer(), Buffer.from([branchId])],
    coreProgramId
  );
}

export function findClaimPda(
  seriesPda: PublicKey,
  claimId: bigint | number,
  coreProgramId = DEFAULT_CORE_PROGRAM_ID
): [PublicKey, number] {
  const buf = new BN(claimId.toString()).toArrayLike(Buffer, "le", 8);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("claim"), seriesPda.toBuffer(), buf],
    coreProgramId
  );
}

export function findOracleAttestationPda(
  seriesPda: PublicKey,
  conditionIndex: number,
  coreProgramId = DEFAULT_CORE_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("oracle"), seriesPda.toBuffer(), Buffer.from([conditionIndex])],
    coreProgramId
  );
}

export function findSettlementReceiptPda(
  seriesPda: PublicKey,
  claimant: PublicKey,
  nonce: bigint | number,
  coreProgramId = DEFAULT_CORE_PROGRAM_ID
): [PublicKey, number] {
  const buf = new BN(nonce.toString()).toArrayLike(Buffer, "le", 8);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("receipt"), seriesPda.toBuffer(), claimant.toBuffer(), buf],
    coreProgramId
  );
}

export function findVaultStatePda(
  seriesPda: PublicKey,
  vaultProgramId = DEFAULT_VAULT_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), seriesPda.toBuffer()],
    vaultProgramId
  );
}

export function findVaultTokenAccountPda(
  seriesPda: PublicKey,
  vaultProgramId = DEFAULT_VAULT_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault_token"), seriesPda.toBuffer()],
    vaultProgramId
  );
}

export function findRegistryConfigPda(
  registryProgramId = DEFAULT_REGISTRY_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([Buffer.from("registry_config")], registryProgramId);
}

export function findStandardRecordPda(
  code: string,
  registryProgramId = DEFAULT_REGISTRY_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("standard"), Buffer.from(code)],
    registryProgramId
  );
}

export function findSeriesMetadataPda(
  seriesPda: PublicKey,
  registryProgramId = DEFAULT_REGISTRY_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("series_meta"), seriesPda.toBuffer()],
    registryProgramId
  );
}
