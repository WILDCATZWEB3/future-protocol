import React from "react";
import { BookOpen, Github, Terminal } from "lucide-react";
import { API_URL, PROGRAM_IDS } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { CopyAddress } from "@/components/CopyAddress";
import { StatusBadge } from "@/components/StatusBadge";

const ERROR_CODES = [
  ["6000", "ProtocolPaused", "Protocol circuit breaker is active."],
  ["6006", "InvalidRiskClassification", "Conditional assets cannot claim FULLY_COLLATERALIZED."],
  ["6009", "SeriesNotDraft", "Active series terms are immutable."],
  ["6015", "InsufficientCollateral", "Vault reserved balance is below required liability."],
  ["6019", "ClaimAlreadyConsumed", "Claim has already been redeemed, refunded, or expired."],
  ["6023", "OracleReplayDetected", "Oracle attestation nonce must strictly increase."],
  ["6026", "BranchAlreadySelected", "A terminal settlement branch is already locked."],
];

const PROGRAMS = [
  { name: "future_core", id: PROGRAM_IDS.core, desc: "Series, claims, conditions, settlement" },
  { name: "future_vault", id: PROGRAM_IDS.vault, desc: "Collateral custody and release" },
  { name: "future_registry", id: PROGRAM_IDS.registry, desc: "FSA-1 standard registry" },
];

const ENDPOINTS: [string, string][] = [
  ["POST", "/auth/nonce"],
  ["POST", "/auth/verify"],
  ["GET", "/series"],
  ["GET", "/series/:id"],
  ["GET", "/claims"],
  ["GET", "/vaults"],
  ["GET", "/conditions/:seriesPda"],
  ["GET", "/marketplace/listings"],
  ["GET", "/activity"],
  ["GET", "/activity/stats"],
  ["GET", "/health"],
];

const SDK_SNIPPET = [
  'import { FutureProtocolClient } from "@future-protocol/sdk";',
  "",
  "const client = new FutureProtocolClient(anchorProvider);",
  "const { seriesPda } = await client.createSeries({",
  '  seriesId: "usdc-q2-2027",',
  '  name: "Q2 2027 USDC Claim",',
  '  symbol: "fUSDC",',
  '  assetType: "backed",',
  '  riskClassification: "fullyCollateralized",',
  "  transferable: true,",
  "  collateralMint,",
  "  totalSupply: 1_000_000_000n,",
  "  expirySlot: BigInt(currentSlot + 50_000),",
  '  expirationPolicy: "refund",',
  '  combinator: "and",',
  '  conditions: [{ operator: "slotReached", targetSlot: BigInt(currentSlot + 500) }],',
  "});",
].join("\n");

export default function DevelopersPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Build on FSA-1"
        title="Developer Portal"
        description={
          <>
            Integrate FSA-1 into wallets, launchpads, games, and DeFi protocols with{" "}
            <code className="rounded-md border border-lavender/20 bg-lavender/10 px-1.5 py-0.5 font-mono text-[13px] text-lavender">
              @future-protocol/sdk
            </code>{" "}
            or the Anchor IDLs.
          </>
        }
        actions={
          <>
            <a href="https://future-protocol-api.onrender.com/docs" target="_blank" rel="noreferrer" className="btn-primary btn-sm">
              <BookOpen className="h-4 w-4" /> OpenAPI docs
            </a>
            <a href="https://github.com/WILDCATZWEB3/future-protocol" target="_blank" rel="noreferrer" className="btn-secondary btn-sm">
              <Github className="h-4 w-4" /> GitHub
            </a>
          </>
        }
      />

      <section className="card p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-white">Program addresses</h2>
          <StatusBadge tone="emerald" dot>Solana Devnet</StatusBadge>
        </div>
        <div className="mt-5 grid gap-3 lg:grid-cols-3">
          {PROGRAMS.map((p) => (
            <div key={p.name} className="rounded-2xl border border-white/[0.07] bg-panel/50 p-4">
              <p className="font-mono text-sm font-medium text-white">{p.name}</p>
              <p className="mb-3 mt-1 text-[12.5px] text-slate">{p.desc}</p>
              <CopyAddress value={p.id} responsive />
            </div>
          ))}
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-5 py-4 sm:px-7">
          <Terminal className="h-4 w-4 text-lavender" />
          <h2 className="text-base font-semibold text-white">TypeScript SDK quickstart</h2>
        </div>
        <pre className="overflow-x-auto bg-obsidian/70 p-5 font-mono text-[12.5px] leading-relaxed text-silver sm:px-7">
          {SDK_SNIPPET}
        </pre>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="card p-5 sm:p-7 lg:col-span-5">
          <h2 className="text-base font-semibold text-white">REST indexer API</h2>
          <p className="mt-1 break-all font-mono text-xs text-slate">{API_URL}</p>
          <ul className="mt-4 divide-y divide-white/[0.05] overflow-hidden rounded-xl border border-white/[0.07]">
            {ENDPOINTS.map(([m, p]) => (
              <li key={m + p} className="flex items-center gap-3 bg-panel/40 px-3.5 py-2.5 font-mono text-xs">
                <span
                  className={
                    "w-11 shrink-0 rounded-md px-1.5 py-0.5 text-center text-[10.5px] font-semibold " +
                    (m === "GET" ? "bg-emerald-400/10 text-emerald-300" : "bg-lavender/10 text-lavender")
                  }
                >
                  {m}
                </span>
                <span className="truncate text-silver">{p}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5 sm:p-7 lg:col-span-7">
          <h2 className="text-base font-semibold text-white">Onchain error codes</h2>
          <p className="mt-1 text-xs text-slate">Returned by future_core.</p>
          <ul className="mt-4 space-y-2">
            {ERROR_CODES.map(([code, name, desc]) => (
              <li
                key={code}
                className="flex flex-col gap-1 rounded-xl border border-white/[0.06] bg-panel/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <span className="font-mono text-xs text-lavender">
                  <span className="text-slate">{code}</span> · {name}
                </span>
                <span className="text-[12.5px] text-slate sm:text-right">{desc}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
