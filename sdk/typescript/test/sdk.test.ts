import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import {
  DEFAULT_CORE_PROGRAM_ID,
  DEFAULT_VAULT_PROGRAM_ID,
  findClaimMintPda,
  findClaimPda,
  findConditionGraphPda,
  findConfigPda,
  findOutcomeBranchPda,
  findSeriesPda,
  findSettlementReceiptPda,
  findVaultAuthorityPda,
  findVaultStatePda,
  findVaultTokenAccountPda,
} from "../src/pda.js";

describe("@future-protocol/sdk PDA derivations", () => {
  it("derives deterministic core and vault PDAs matching onchain seeds", () => {
    const issuer = Keypair.generate().publicKey;
    const claimant = Keypair.generate().publicKey;

    const [config, configBump] = findConfigPda();
    assert.ok(configBump >= 0 && configBump <= 255);
    assert.equal(config.toBase58(), findConfigPda(DEFAULT_CORE_PROGRAM_ID)[0].toBase58());

    const [vaultAuth] = findVaultAuthorityPda();
    assert.ok(vaultAuth.toBase58().length >= 32);

    const [series] = findSeriesPda(issuer, "usdc-future-1");
    const [seriesAgain] = findSeriesPda(issuer, "usdc-future-1");
    assert.equal(series.toBase58(), seriesAgain.toBase58());

    const [claimMint] = findClaimMintPda(series);
    const [graph] = findConditionGraphPda(series);
    const [branch0] = findOutcomeBranchPda(series, 0);
    const [branch1] = findOutcomeBranchPda(series, 1);
    assert.notEqual(branch0.toBase58(), branch1.toBase58());

    const [claim1] = findClaimPda(series, 1n);
    const [claim2] = findClaimPda(series, 2n);
    assert.notEqual(claim1.toBase58(), claim2.toBase58());

    const [receipt1] = findSettlementReceiptPda(series, claimant, 1n);
    const [receipt2] = findSettlementReceiptPda(series, claimant, 2n);
    assert.notEqual(receipt1.toBase58(), receipt2.toBase58());

    const [vaultState] = findVaultStatePda(series, DEFAULT_VAULT_PROGRAM_ID);
    const [vaultToken] = findVaultTokenAccountPda(series, DEFAULT_VAULT_PROGRAM_ID);
    assert.notEqual(vaultState.toBase58(), vaultToken.toBase58());
    assert.notEqual(claimMint.toBase58(), graph.toBase58());
  });
});
