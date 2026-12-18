import { BorshCoder, EventParser, type Idl } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/config.js";
import coreIdl from "../../../../sdk/typescript/src/idl/future_core.json" with { type: "json" };
import vaultIdl from "../../../../sdk/typescript/src/idl/future_vault.json" with { type: "json" };

const DEFAULT_PUBKEY = PublicKey.default.toBase58();

function enumToUpperSnake(val: unknown, fallback: string): string {
  if (!val) return fallback;
  if (typeof val === "string") {
    return val
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .toUpperCase();
  }
  if (typeof val === "object") {
    const key = Object.keys(val as Record<string, unknown>)[0];
    if (key) {
      return key
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .toUpperCase();
    }
  }
  return fallback;
}

function pick<T = any>(obj: Record<string, any>, camel: string, snake: string): T {
  return (obj[camel] !== undefined ? obj[camel] : obj[snake]) as T;
}

function toPubkeyStr(val: any): string {
  if (!val) return DEFAULT_PUBKEY;
  if (typeof val === "string") return val;
  if (typeof val.toBase58 === "function") return val.toBase58();
  return String(val);
}

function toBigIntVal(val: any): bigint {
  if (val === null || val === undefined) return 0n;
  if (typeof val === "bigint") return val;
  return BigInt(val.toString());
}

function toStrVal(val: any): string {
  if (val === null || val === undefined) return "0";
  return val.toString();
}

function toDateFromUnix(val: any): Date | null {
  const n = Number(val?.toString?.() ?? val ?? 0);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000);
}

function matchDiscriminator(data: Buffer, disc: number[]): boolean {
  if (data.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (data[i] !== disc[i]) return false;
  }
  return true;
}

function getIdlDiscriminator(idl: any, name: string): number[] | null {
  const acc = (idl.accounts ?? []).find((a: any) => a.name === name);
  return acc?.discriminator ?? null;
}

export class FutureIndexer {
  private readonly connection: Connection;
  private readonly coreProgramId: PublicKey;
  private readonly vaultProgramId: PublicKey;
  private readonly coreCoder: BorshCoder;
  private readonly vaultCoder: BorshCoder;
  private readonly coreParser: EventParser;
  private readonly vaultParser: EventParser;
  private syncing = false;

  constructor(rpcUrl = env.solanaRpcUrl) {
    this.connection = new Connection(rpcUrl, "confirmed");
    this.coreProgramId = new PublicKey(env.coreProgramId);
    this.vaultProgramId = new PublicKey(env.vaultProgramId);
    this.coreCoder = new BorshCoder(coreIdl as Idl);
    this.vaultCoder = new BorshCoder(vaultIdl as Idl);
    this.coreParser = new EventParser(this.coreProgramId, this.coreCoder);
    this.vaultParser = new EventParser(this.vaultProgramId, this.vaultCoder);
  }

  async syncOnce(): Promise<{
    coreAccounts: number;
    vaultAccounts: number;
    coreProcessed: number;
    vaultProcessed: number;
  }> {
    if (this.syncing) {
      return { coreAccounts: 0, vaultAccounts: 0, coreProcessed: 0, vaultProcessed: 0 };
    }
    this.syncing = true;
    try {
      const { coreAccounts, vaultAccounts } = await this.syncAccounts();
      const coreProcessed = await this.syncProgram("future_core", this.coreProgramId, this.coreParser);
      const vaultProcessed = await this.syncProgram("future_vault", this.vaultProgramId, this.vaultParser);
      return { coreAccounts, vaultAccounts, coreProcessed, vaultProcessed };
    } finally {
      this.syncing = false;
    }
  }

  private async syncAccounts(): Promise<{ coreAccounts: number; vaultAccounts: number }> {
    const [coreRaw, vaultRaw] = await Promise.all([
      this.connection.getProgramAccounts(this.coreProgramId),
      this.connection.getProgramAccounts(this.vaultProgramId),
    ]);

    const discSeries = getIdlDiscriminator(coreIdl, "FutureSeries");
    const discCond = getIdlDiscriminator(coreIdl, "ConditionGraph");
    const discBranch = getIdlDiscriminator(coreIdl, "OutcomeBranch");
    const discClaim = getIdlDiscriminator(coreIdl, "FutureClaim");
    const discReceipt = getIdlDiscriminator(coreIdl, "SettlementReceipt");
    const discConfig = getIdlDiscriminator(coreIdl, "FutureConfig");
    const discVault = getIdlDiscriminator(vaultIdl, "VaultState");

    const decodedSeries: { pubkey: string; data: any }[] = [];
    const decodedConds: { pubkey: string; data: any }[] = [];
    const decodedBranches: { pubkey: string; data: any }[] = [];
    const decodedClaims: { pubkey: string; data: any }[] = [];
    const decodedReceipts: { pubkey: string; data: any }[] = [];
    const decodedConfigs: { pubkey: string; data: any }[] = [];

    for (const acc of coreRaw) {
      const buf = Buffer.from(acc.account.data);
      const pubkey = acc.pubkey.toBase58();
      try {
        if (discSeries && matchDiscriminator(buf, discSeries)) {
          decodedSeries.push({ pubkey, data: this.coreCoder.accounts.decode("FutureSeries", buf) });
        } else if (discCond && matchDiscriminator(buf, discCond)) {
          decodedConds.push({ pubkey, data: this.coreCoder.accounts.decode("ConditionGraph", buf) });
        } else if (discBranch && matchDiscriminator(buf, discBranch)) {
          decodedBranches.push({ pubkey, data: this.coreCoder.accounts.decode("OutcomeBranch", buf) });
        } else if (discClaim && matchDiscriminator(buf, discClaim)) {
          decodedClaims.push({ pubkey, data: this.coreCoder.accounts.decode("FutureClaim", buf) });
        } else if (discReceipt && matchDiscriminator(buf, discReceipt)) {
          decodedReceipts.push({ pubkey, data: this.coreCoder.accounts.decode("SettlementReceipt", buf) });
        } else if (discConfig && matchDiscriminator(buf, discConfig)) {
          decodedConfigs.push({ pubkey, data: this.coreCoder.accounts.decode("FutureConfig", buf) });
        }
      } catch {
        // Ignore unrecognized or legacy account layouts
      }
    }

    // 1. Upsert ProtocolConfig
    for (const cfg of decodedConfigs) {
      const d = cfg.data;
      await prisma.protocolConfig.upsert({
        where: { configPda: cfg.pubkey },
        update: {
          authority: toPubkeyStr(pick(d, "authority", "authority")),
          treasury: toPubkeyStr(pick(d, "treasury", "treasury")),
          protocolFeeBps: Number(pick(d, "protocolFeeBps", "protocol_fee_bps") ?? 0),
          paused: Boolean(pick(d, "paused", "paused")),
          version: Number(pick(d, "version", "version") ?? 1),
        },
        create: {
          configPda: cfg.pubkey,
          authority: toPubkeyStr(pick(d, "authority", "authority")),
          treasury: toPubkeyStr(pick(d, "treasury", "treasury")),
          protocolFeeBps: Number(pick(d, "protocolFeeBps", "protocol_fee_bps") ?? 0),
          paused: Boolean(pick(d, "paused", "paused")),
          version: Number(pick(d, "version", "version") ?? 1),
        },
      });
    }

    // 2. Upsert Series
    const seriesIdMap = new Map<string, string>();
    for (const item of decodedSeries) {
      const d = item.data;
      const hasActiveBranch = Boolean(pick(d, "hasActiveBranch", "has_active_branch"));
      const activeBranchVal = hasActiveBranch ? Number(pick(d, "activeBranch", "active_branch")) : null;
      const createdAt = toDateFromUnix(pick(d, "createdAt", "created_at")) ?? new Date();
      const activatedAt = toDateFromUnix(pick(d, "activatedAt", "activated_at"));

      const payload = {
        seriesId: String(pick(d, "seriesId", "series_id")),
        issuer: toPubkeyStr(pick(d, "issuer", "issuer")),
        name: String(pick(d, "name", "name")),
        symbol: String(pick(d, "symbol", "symbol")),
        assetType: enumToUpperSnake(pick(d, "assetType", "asset_type"), "BACKED"),
        riskClassification: enumToUpperSnake(
          pick(d, "riskClassification", "risk_classification"),
          "FULLY_COLLATERALIZED"
        ),
        transferable: Boolean(pick(d, "transferable", "transferable")),
        claimMint: toPubkeyStr(pick(d, "claimMint", "claim_mint")),
        collateralMint: toPubkeyStr(pick(d, "collateralMint", "collateral_mint")),
        collateralVault: toPubkeyStr(pick(d, "collateralVault", "collateral_vault")),
        totalSupply: toStrVal(pick(d, "totalSupply", "total_supply")),
        mintedSupply: toStrVal(pick(d, "mintedSupply", "minted_supply")),
        outstandingSupply: toStrVal(pick(d, "outstandingSupply", "outstanding_supply")),
        redeemedSupply: toStrVal(pick(d, "redeemedSupply", "redeemed_supply")),
        refundedSupply: toStrVal(pick(d, "refundedSupply", "refunded_supply")),
        status: enumToUpperSnake(pick(d, "settlementStatus", "settlement_status"), "DRAFT"),
        expirySlot: toBigIntVal(pick(d, "expirySlot", "expiry_slot")),
        expirationPolicy: enumToUpperSnake(pick(d, "expirationPolicy", "expiration_policy"), "REFUND"),
        activeBranch: activeBranchVal,
        activatedAt,
      };

      const rec = await prisma.series.upsert({
        where: { seriesPda: item.pubkey },
        update: payload,
        create: {
          seriesPda: item.pubkey,
          ...payload,
          createdAt,
        },
      });
      seriesIdMap.set(item.pubkey, rec.id);
    }

    // 3. Upsert Conditions from ConditionGraph
    for (const item of decodedConds) {
      const d = item.data;
      const seriesPda = toPubkeyStr(pick(d, "series", "series"));
      const dbSeriesId = seriesIdMap.get(seriesPda);
      if (!dbSeriesId) continue;

      const combinator = enumToUpperSnake(pick(d, "combinator", "combinator"), "AND");
      const threshold = Number(pick(d, "threshold", "threshold") ?? 0);
      const count = Number(pick(d, "conditionCount", "condition_count") ?? 0);
      const nodes: any[] = pick(d, "conditions", "conditions") ?? [];

      for (let i = 0; i < Math.min(count, nodes.length); i++) {
        const n = nodes[i];
        if (!n) continue;
        const targetSlot = toBigIntVal(pick(n, "targetSlot", "target_slot"));
        const targetTs = toBigIntVal(pick(n, "targetTimestamp", "target_timestamp"));
        const targetAcc = toPubkeyStr(pick(n, "targetAccount", "target_account"));
        const oracleAuth = toPubkeyStr(pick(n, "oracleAuthority", "oracle_authority"));
        const hashBytes: number[] = pick(n, "expectedHash", "expected_hash") ?? [];
        const hashHex = hashBytes.some((b) => b !== 0) ? Buffer.from(hashBytes).toString("hex") : null;
        const verified = Boolean(pick(n, "verified", "verified"));
        const verifiedAtSlot = toBigIntVal(pick(n, "verifiedAtSlot", "verified_at_slot"));

        const condData = {
          combinator,
          threshold,
          operator: enumToUpperSnake(pick(n, "operator", "operator"), "SLOT_REACHED"),
          targetSlot: targetSlot > 0n ? targetSlot : null,
          targetTimestamp: targetTs > 0n ? targetTs : null,
          targetAccount: targetAcc !== DEFAULT_PUBKEY ? targetAcc : null,
          expectedHash: hashHex,
          oracleAuthority: oracleAuth !== DEFAULT_PUBKEY ? oracleAuth : null,
          verified,
          verifiedAtSlot: verified && verifiedAtSlot > 0n ? verifiedAtSlot : null,
        };

        await prisma.condition.upsert({
          where: { seriesId_conditionIndex: { seriesId: dbSeriesId, conditionIndex: i } },
          update: condData,
          create: {
            seriesId: dbSeriesId,
            conditionIndex: i,
            ...condData,
          },
        });
      }
    }

    // 4. Upsert OutcomeBranches
    for (const item of decodedBranches) {
      const d = item.data;
      const seriesPda = toPubkeyStr(pick(d, "series", "series"));
      const dbSeriesId = seriesIdMap.get(seriesPda);
      if (!dbSeriesId) continue;

      const branchData = {
        seriesId: dbSeriesId,
        branchId: Number(pick(d, "branchId", "branch_id") ?? 0),
        outcomeType: enumToUpperSnake(pick(d, "outcomeType", "outcome_type"), "SUCCESS"),
        conditionReference: Number(pick(d, "conditionReference", "condition_reference") ?? 0),
        settlementPolicy: enumToUpperSnake(pick(d, "settlementPolicy", "settlement_policy"), "REDEEM_COLLATERAL"),
        payoutBps: Number(pick(d, "payoutBps", "payout_bps") ?? 0),
        extensionSlots: toBigIntVal(pick(d, "extensionSlots", "extension_slots")),
        status: enumToUpperSnake(pick(d, "status", "status"), "PENDING"),
      };

      await prisma.outcomeBranch.upsert({
        where: { branchPda: item.pubkey },
        update: branchData,
        create: {
          branchPda: item.pubkey,
          ...branchData,
        },
      });
    }

    // 5. Upsert Claims
    for (const item of decodedClaims) {
      const d = item.data;
      const seriesPda = toPubkeyStr(pick(d, "series", "series"));
      const dbSeriesId = seriesIdMap.get(seriesPda);
      if (!dbSeriesId) continue;

      const claimData = {
        seriesId: dbSeriesId,
        claimIndex: toBigIntVal(pick(d, "claimId", "claim_id")),
        owner: toPubkeyStr(pick(d, "owner", "owner")),
        amount: toStrVal(pick(d, "amount", "amount")),
        status: enumToUpperSnake(pick(d, "status", "status"), "ACTIVE"),
      };

      await prisma.claim.upsert({
        where: { claimPda: item.pubkey },
        update: claimData,
        create: {
          claimPda: item.pubkey,
          ...claimData,
          txSignature: "onchain-account-sync",
          createdAt: toDateFromUnix(pick(d, "createdAt", "created_at")) ?? new Date(),
        },
      });
    }

    // 6. Upsert Vaults from future_vault
    let vaultCount = 0;
    for (const acc of vaultRaw) {
      const buf = Buffer.from(acc.account.data);
      const pubkey = acc.pubkey.toBase58();
      if (!discVault || !matchDiscriminator(buf, discVault)) continue;
      try {
        const d = this.vaultCoder.accounts.decode("VaultState", buf);
        const seriesPda = toPubkeyStr(pick(d, "series", "series"));
        const dbSeriesId = seriesIdMap.get(seriesPda);
        if (!dbSeriesId) continue;

        const vaultData = {
          seriesId: dbSeriesId,
          collateralMint: toPubkeyStr(pick(d, "collateralMint", "collateral_mint")),
          vaultTokenAccount: toPubkeyStr(pick(d, "vaultTokenAccount", "vault_token_account")),
          depositedAmount: toStrVal(pick(d, "depositedAmount", "deposited_amount")),
          reservedAmount: toStrVal(pick(d, "reservedAmount", "reserved_amount")),
          redeemedAmount: toStrVal(pick(d, "redeemedAmount", "redeemed_amount")),
          refundedAmount: toStrVal(pick(d, "refundedAmount", "refunded_amount")),
          withdrawnUnusedAmount: toStrVal(pick(d, "withdrawnUnusedAmount", "withdrawn_unused_amount")),
          protocolFeesAccrued: toStrVal(pick(d, "protocolFeesAccrued", "protocol_fees_accrued")),
        };

        await prisma.vault.upsert({
          where: { vaultPda: pubkey },
          update: vaultData,
          create: {
            vaultPda: pubkey,
            ...vaultData,
          },
        });
        vaultCount++;
      } catch {
        // Ignore unrecognized vault accounts
      }
    }

    return { coreAccounts: decodedSeries.length, vaultAccounts: vaultCount };
  }

  private async syncProgram(
    programName: string,
    programId: PublicKey,
    parser: EventParser
  ): Promise<number> {
    const programIdStr = programId.toBase58();
    const checkpoint = await prisma.indexerCheckpoint.upsert({
      where: { programId: programIdStr },
      update: { status: "SYNCING" },
      create: { programId: programIdStr, programName, status: "SYNCING" },
    });

    try {
      const sigs = await this.connection.getSignaturesForAddress(programId, {
        until: checkpoint.lastSignature ?? undefined,
        limit: 40,
      });

      const chronological = [...sigs].reverse();
      let processed = 0;

      for (const sigInfo of chronological) {
        if (sigInfo.err) continue;
        try {
          const tx = await this.connection.getTransaction(sigInfo.signature, {
            commitment: "confirmed",
            maxSupportedTransactionVersion: 0,
          });
          if (tx?.meta?.logMessages) {
            const events = Array.from(parser.parseLogs(tx.meta.logMessages));
            for (const ev of events) {
              await this.handleEvent(
                ev.name,
                ev.data as Record<string, any>,
                sigInfo.signature,
                BigInt(sigInfo.slot)
              );
            }
          }
          processed++;
        } catch {
          // Stop batch on transient RPC rate limit so next poll resumes cleanly
          break;
        }
      }

      const newestSig =
        processed > 0
          ? chronological[processed - 1]?.signature ?? checkpoint.lastSignature
          : checkpoint.lastSignature;
      const newestSlot =
        processed > 0 && chronological[processed - 1]?.slot
          ? BigInt(chronological[processed - 1].slot)
          : checkpoint.lastSlot;

      await prisma.indexerCheckpoint.update({
        where: { programId: programIdStr },
        data: {
          lastSignature: newestSig,
          lastSlot: newestSlot,
          processedCount: { increment: processed },
          status: "HEALTHY",
          lastError: null,
        },
      });
      return processed;
    } catch (err: any) {
      await prisma.indexerCheckpoint.update({
        where: { programId: programIdStr },
        data: { status: "ERROR", lastError: String(err?.message ?? err) },
      });
      return 0;
    }
  }

  private async handleEvent(
    eventName: string,
    data: Record<string, any>,
    txSignature: string,
    slot: bigint
  ) {
    const seriesPda = data.series?.toBase58?.() ?? null;
    const actorWallet =
      data.issuer?.toBase58?.() ??
      data.claimant?.toBase58?.() ??
      data.depositor?.toBase58?.() ??
      data.from?.toBase58?.() ??
      data.authority?.toBase58?.() ??
      "system";

    await prisma.activity.upsert({
      where: { txSignature_eventType: { txSignature, eventType: eventName } },
      update: {},
      create: {
        eventType: eventName,
        seriesPda,
        actorWallet,
        summary: `${eventName} on slot ${slot.toString()}`,
        payload: JSON.parse(
          JSON.stringify(data, (_k, v) => (v?.toBase58 ? v.toBase58() : v?.toString?.() ?? v))
        ),
        txSignature,
        slot,
      },
    });

    // Backfill real txSignatures and event tables
    if (eventName === "SeriesCreated" && seriesPda) {
      await prisma.series
        .updateMany({ where: { seriesPda, txSignature: null }, data: { txSignature } })
        .catch(() => {});
    } else if (eventName === "ClaimMinted" && data.claim?.toBase58) {
      await prisma.claim
        .updateMany({
          where: { claimPda: data.claim.toBase58() },
          data: { txSignature },
        })
        .catch(() => {});
    } else if (eventName === "VaultInitialized" && data.vault?.toBase58) {
      await prisma.vault
        .updateMany({
          where: { vaultPda: data.vault.toBase58(), txSignature: null },
          data: { txSignature },
        })
        .catch(() => {});
    } else if (eventName === "CollateralDeposited" && seriesPda) {
      const series = await prisma.series.findUnique({
        where: { seriesPda },
        include: { vault: true },
      });
      if (series?.vault) {
        await prisma.collateralDeposit
          .upsert({
            where: { txSignature },
            update: {},
            create: {
              vaultId: series.vault.id,
              depositor: actorWallet,
              amount: toStrVal(data.amount),
              txSignature,
              slot,
            },
          })
          .catch(() => {});
      }
    } else if (eventName === "ClaimTransferred" && seriesPda) {
      const series = await prisma.series.findUnique({ where: { seriesPda } });
      if (series) {
        await prisma.transfer
          .upsert({
            where: { txSignature },
            update: {},
            create: {
              seriesId: series.id,
              fromWallet: toPubkeyStr(data.from),
              toWallet: toPubkeyStr(data.to),
              amount: toStrVal(data.amount),
              txSignature,
              slot,
            },
          })
          .catch(() => {});
      }
    }
  }
}
