import { BorshCoder, EventParser, type Idl } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/config.js";
import coreIdl from "../../../../sdk/typescript/src/idl/future_core.json" with { type: "json" };
import vaultIdl from "../../../../sdk/typescript/src/idl/future_vault.json" with { type: "json" };

export class FutureIndexer {
  private readonly connection: Connection;
  private readonly coreProgramId: PublicKey;
  private readonly vaultProgramId: PublicKey;
  private readonly coreParser: EventParser;
  private readonly vaultParser: EventParser;

  constructor(rpcUrl = env.solanaRpcUrl) {
    this.connection = new Connection(rpcUrl, "confirmed");
    this.coreProgramId = new PublicKey(env.coreProgramId);
    this.vaultProgramId = new PublicKey(env.vaultProgramId);
    this.coreParser = new EventParser(this.coreProgramId, new BorshCoder(coreIdl as Idl));
    this.vaultParser = new EventParser(this.vaultProgramId, new BorshCoder(vaultIdl as Idl));
  }

  async syncOnce(): Promise<{ coreProcessed: number; vaultProcessed: number }> {
    const coreProcessed = await this.syncProgram("future_core", this.coreProgramId, this.coreParser);
    const vaultProcessed = await this.syncProgram("future_vault", this.vaultProgramId, this.vaultParser);
    return { coreProcessed, vaultProcessed };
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
        limit: 50,
      });

      // Process oldest-first so state transitions apply in chronological order
      const chronological = [...sigs].reverse();
      let processed = 0;

      for (const sigInfo of chronological) {
        if (sigInfo.err) continue;
        const tx = await this.connection.getTransaction(sigInfo.signature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        });
        if (!tx?.meta?.logMessages) continue;

        const events = Array.from(parser.parseLogs(tx.meta.logMessages));
        for (const ev of events) {
          await this.handleEvent(ev.name, ev.data as Record<string, any>, sigInfo.signature, BigInt(sigInfo.slot));
        }
        processed++;
      }

      const newestSig = sigs[0]?.signature ?? checkpoint.lastSignature;
      const newestSlot = sigs[0]?.slot ? BigInt(sigs[0].slot) : checkpoint.lastSlot;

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

    // Idempotent Activity log upsert
    await prisma.activity.upsert({
      where: { txSignature_eventType: { txSignature, eventType: eventName } },
      update: {},
      create: {
        eventType: eventName,
        seriesPda,
        actorWallet,
        summary: `${eventName} on slot ${slot.toString()}`,
        payload: JSON.parse(JSON.stringify(data, (_k, v) => (v?.toBase58 ? v.toBase58() : v?.toString?.() ?? v))),
        txSignature,
        slot,
      },
    });
  }
}
