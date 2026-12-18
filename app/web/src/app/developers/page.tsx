import React from "react";
import { API_URL, PROGRAM_IDS } from "@/lib/api";

const ERROR_CODES = [
  ["6000", "ProtocolPaused", "Protocol circuit breaker is active."],
  ["6006", "InvalidRiskClassification", "Conditional assets cannot claim FULLY_COLLATERALIZED."],
  ["6009", "SeriesNotDraft", "Active series terms are immutable."],
  ["6015", "InsufficientCollateral", "Vault reserved balance is below required liability."],
  ["6019", "ClaimAlreadyConsumed", "Claim has already been redeemed, refunded, or expired."],
  ["6023", "OracleReplayDetected", "Oracle attestation nonce must strictly increase."],
  ["6026", "BranchAlreadySelected", "A terminal settlement branch is already locked."],
];

export default function DevelopersPage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-white">Developer Portal</h1>
        <p className="mt-1 text-sm text-silver/70">
          Integrate FSA-1 directly into wallets, launchpads, games, and DeFi protocols using{" "}
          <code className="text-lavender">@future-protocol/sdk</code> or the Anchor IDLs.
        </p>
      </div>

      {/* Program IDs */}
      <section className="rounded-xl border border-white/10 bg-surface p-6 space-y-3">
        <h2 className="text-sm font-semibold text-white">Program Addresses</h2>
        <div className="space-y-2 font-mono text-xs">
          <div className="flex flex-col justify-between rounded bg-panel p-3 sm:flex-row">
            <span className="text-silver/70">future_core</span>
            <span className="text-white break-all">{PROGRAM_IDS.core}</span>
          </div>
          <div className="flex flex-col justify-between rounded bg-panel p-3 sm:flex-row">
            <span className="text-silver/70">future_vault</span>
            <span className="text-white break-all">{PROGRAM_IDS.vault}</span>
          </div>
          <div className="flex flex-col justify-between rounded bg-panel p-3 sm:flex-row">
            <span className="text-silver/70">future_registry</span>
            <span className="text-white break-all">{PROGRAM_IDS.registry}</span>
          </div>
        </div>
      </section>

      {/* SDK Example */}
      <section className="rounded-xl border border-white/10 bg-surface p-6 space-y-3">
        <h2 className="text-sm font-semibold text-white">TypeScript SDK Quickstart</h2>
        <pre className="overflow-x-auto rounded-lg border border-white/10 bg-obsidian p-4 font-mono text-xs text-silver">
{`import { FutureProtocolClient } from "@future-protocol/sdk";

const client = new FutureProtocolClient(anchorProvider);
const { seriesPda } = await client.createSeries({
  seriesId: "usdc-q2-2027",
  name: "Q2 2027 USDC Claim",
  symbol: "fUSDC",
  assetType: "backed",
  riskClassification: "fullyCollateralized",
  transferable: true,
  collateralMint,
  totalSupply: 1_000_000_000n,
  expirySlot: BigInt(currentSlot + 50_000),
  expirationPolicy: "refund",
  combinator: "and",
  conditions: [{ operator: "slotReached", targetSlot: BigInt(currentSlot + 500) }],
});`}
        </pre>
      </section>

      {/* API Endpoints */}
      <section className="rounded-xl border border-white/10 bg-surface p-6 space-y-3">
        <h2 className="text-sm font-semibold text-white">REST Indexer API ({API_URL})</h2>
        <div className="grid gap-2 font-mono text-xs sm:grid-cols-2">
          {[
            "POST /auth/nonce",
            "POST /auth/verify",
            "GET  /series",
            "GET  /series/:id",
            "GET  /claims",
            "GET  /vaults",
            "GET  /conditions/:seriesPda",
            "GET  /marketplace/listings",
            "GET  /activity",
            "GET  /activity/stats",
            "GET  /health",
            "GET  /docs (OpenAPI)",
          ].map((ep) => (
            <div key={ep} className="rounded bg-panel px-3 py-2 text-silver">
              {ep}
            </div>
          ))}
        </div>
      </section>

      {/* Error Codes */}
      <section className="rounded-xl border border-white/10 bg-surface p-6 space-y-3">
        <h2 className="text-sm font-semibold text-white">Onchain Error Codes (future_core)</h2>
        <div className="space-y-2 text-xs">
          {ERROR_CODES.map(([code, name, desc]) => (
            <div key={code} className="flex flex-col justify-between rounded bg-panel p-3 sm:flex-row">
              <span className="font-mono text-lavender">
                {code} · {name}
              </span>
              <span className="text-silver/70">{desc}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
