"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Boxes } from "lucide-react";
import { apiFetch, formatUnits, PROGRAM_IDS, SOLANA_NETWORK, explorerAccountUrl } from "@/lib/api";
import { CopyAddress } from "@/components/CopyAddress";
import { StatusBadge } from "@/components/StatusBadge";
import { StatCard } from "@/components/StatCard";
import { SectionHeading } from "@/components/PageHeader";
import { EmptyState, Skeleton } from "@/components/EmptyState";
import { SeriesCard } from "@/components/SeriesCard";
import { TokenCA } from "@/components/TokenCA";

interface ProtocolStats {
  totalSeries: number;
  activeSeries: number;
  totalClaims: number;
  activeClaims: number;
  redeemedClaims: number;
  totalBackedCollateral: string;
  totalDepositedCollateral?: string;
}

interface Health {
  status: string;
  database?: { status: string };
  rpc?: { status: string; slot?: number };
  indexer?: { status: string };
}

const PROGRAMS = [
  { name: "future_core", id: PROGRAM_IDS.core, desc: "Series accounts, claims, conditions, and settlement" },
  { name: "future_vault", id: PROGRAM_IDS.vault, desc: "Holds collateral for backed series in program-derived accounts" },
  { name: "future_registry", id: PROGRAM_IDS.registry, desc: "Records the FSA-1 standard and its versions" },
];

const PARTS = [
  {
    title: "FSA-1 claims",
    body: "A series issues claims as tokens. Each claim carries the series' settlement terms, and holders can transfer it until the series resolves.",
  },
  {
    title: "Collateral vaults",
    body: "A backed series has to be fully collateralized before it activates. The collateral sits in a vault owned by a program-derived address, so no wallet holds the keys.",
  },
  {
    title: "Conditions",
    body: "A series can settle on a slot, a timestamp, the state of an account, or a signed oracle update. The program checks the condition and picks the outcome.",
  },
  {
    title: "Token standards",
    body: "Collateral and claim mints use SPL Token or Token-2022, so claims show up in existing Solana wallets and explorers.",
  },
];

const LIFECYCLE = [
  { name: "Draft", body: "The issuer sets the terms, supply, and outcome branches." },
  { name: "Funded", body: "Collateral is deposited into the series vault." },
  { name: "Active", body: "Terms lock and claims are issued to holders." },
  { name: "Verified", body: "The program checks the conditions against onchain state." },
  { name: "Settled", body: "Holders redeem, get a refund, or receive a receipt." },
];

const SDK_SNIPPET = [
  'import { FutureProtocolClient } from',
  '  "@future-protocol/sdk";',
  "",
  "const client = new FutureProtocolClient(provider);",
  "const { seriesPda } =",
  "  await client.createSeries({ ... });",
].join("\n");

function HealthRow({
  label,
  value,
  ok,
  pending,
}: {
  label: string;
  value: string;
  ok: boolean;
  pending: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="text-[13px] text-silver/85">{label}</span>
      <span className="flex items-center gap-2 font-mono text-xs tabular-nums text-white">
        {value}
        <span
          className={"h-1.5 w-1.5 rounded-[1px] " + (pending ? "bg-slate" : ok ? "bg-emerald-400" : "bg-amber-400")}
        />
      </span>
    </div>
  );
}

export default function HomePage() {
  const [stats, setStats] = useState<ProtocolStats | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [featured, setFeatured] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      apiFetch<{ data: ProtocolStats }>("/activity/stats"),
      apiFetch<{ data: any[] }>("/series?limit=3&sort=newest"),
      apiFetch<Health>("/health"),
    ]).then(([s, f, h]) => {
      if (cancelled) return;
      if (s.status === "fulfilled") setStats(s.value.data);
      else setApiError(s.reason?.message ?? "unreachable");
      if (f.status === "fulfilled") setFeatured(f.value.data ?? []);
      if (h.status === "fulfilled") setHealth(h.value);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const apiOk = health?.status === "ok";

  return (
    <div className="space-y-16 sm:space-y-24">
      {/* Hero */}
      <section className="grid gap-10 border-b border-line pb-12 pt-2 lg:grid-cols-12 lg:gap-12 lg:pb-16 lg:pt-6">
        <div className="lg:col-span-7">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-[0.14em] text-slate">
            <span className="inline-flex items-center gap-2 text-silver">
              <span className="h-1.5 w-1.5 rounded-[1px] bg-emerald-400" />
              Live on Solana {SOLANA_NETWORK}
            </span>
            <span className="text-line">/</span>
            <span>FSA-1 standard</span>
          </p>

          <h1 className="mt-6 max-w-2xl text-[40px] font-semibold leading-[1.04] tracking-[-0.035em] text-white sm:text-[56px] lg:text-[64px]">
            Claims that settle by their own conditions.
          </h1>

          <p className="mt-6 max-w-xl text-base leading-relaxed text-slate sm:text-[17px]">
            FUTURE lets you issue claims on Solana that pay out when a set condition is met.
            Backed series lock their collateral in a program vault until settlement.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link href="/create" className="btn-primary w-full sm:w-auto">
              Create a series
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/explore" className="btn-secondary w-full sm:w-auto">
              Browse the registry
            </Link>
            <Link href="/developers" className="btn-ghost hidden sm:inline-flex">
              Developer docs
            </Link>
          </div>

          <TokenCA className="mt-8" />

          <dl className="mt-10 grid max-w-lg grid-cols-3 border-t border-line pt-6">
            {[
              ["3", "Anchor programs"],
              ["2", "Series classes"],
              ["100%", "Collateral on backed series"],
            ].map(([v, l], i) => (
              <div key={l} className={i === 0 ? "pr-4" : "border-l border-line px-4"}>
                <dt className="font-mono text-xl font-medium tabular-nums text-white sm:text-2xl">{v}</dt>
                <dd className="mt-1 text-[12px] leading-snug text-slate">{l}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Telemetry */}
        <div className="lg:col-span-5">
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
              <div>
                <p className="text-sm font-medium text-white">Protocol status</p>
                <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-slate">Indexer and RPC</p>
              </div>
              <StatusBadge tone={loading ? "slate" : apiOk ? "emerald" : "amber"} dot>
                {loading ? "Checking" : apiOk ? "Operational" : "Degraded"}
              </StatusBadge>
            </div>

            <div className="divide-y divide-line px-5 py-1">
              <HealthRow
                label="Indexer API"
                value={loading ? "…" : apiOk ? "Online" : "Offline"}
                ok={apiOk}
                pending={loading}
              />
              <HealthRow
                label="PostgreSQL"
                value={health?.database?.status === "ok" ? "Healthy" : loading ? "…" : "Unknown"}
                ok={health?.database?.status === "ok"}
                pending={loading}
              />
              <HealthRow
                label={`${SOLANA_NETWORK === "devnet" ? "Devnet" : SOLANA_NETWORK} RPC slot`}
                value={health?.rpc?.slot ? health.rpc.slot.toLocaleString("en-US") : loading ? "…" : "—"}
                ok={health?.rpc?.status === "ok"}
                pending={loading}
              />
            </div>

            <div className="grid grid-cols-3 gap-px border-y border-line bg-line">
              {[
                ["Series", stats ? stats.totalSeries.toLocaleString("en-US") : "—"],
                ["Claims", stats ? stats.totalClaims.toLocaleString("en-US") : "—"],
                ["Reserved", stats ? formatUnits(stats.totalBackedCollateral) : "—"],
              ].map(([l, v]) => (
                <div key={String(l)} className="bg-surface px-4 py-3.5">
                  <p className="text-[11px] text-slate">{l}</p>
                  <p className="mt-1 truncate font-mono text-lg font-medium tabular-nums text-white">{v}</p>
                </div>
              ))}
            </div>

            <div className="space-y-2 p-4">
              <p className="px-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-slate">
                Programs
              </p>
              {PROGRAMS.map((p) => (
                <CopyAddress key={p.name} label={p.name.replace("future_", "")} value={p.id} />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Metrics */}
      <section>
        <SectionHeading
          eyebrow="Indexed state"
          title="Protocol totals"
          description="Counts come from the FUTURE indexer, which reads onchain accounts and transactions."
          action={
            apiError ? (
              <StatusBadge tone="amber" dot>Indexer unreachable</StatusBadge>
            ) : (
              <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm text-silver hover:text-white">
                Open dashboard <ArrowUpRight className="h-4 w-4" />
              </Link>
            )
          }
        />
        <div className="grid grid-cols-2 gap-y-8 lg:grid-cols-4">
          <StatCard label="Total series" value={stats ? stats.totalSeries.toLocaleString("en-US") : "—"} loading={loading} />
          <StatCard label="Active series" value={stats ? stats.activeSeries.toLocaleString("en-US") : "—"} loading={loading} />
          <StatCard label="Claims issued" value={stats ? stats.totalClaims.toLocaleString("en-US") : "—"} loading={loading} />
          <StatCard
            label="Reserved vault collateral"
            value={stats ? formatUnits(stats.totalBackedCollateral) : "—"}
            loading={loading}
            hint="Normalized to 6 decimals"
          />
        </div>
      </section>

      {/* Architecture */}
      <section>
        <SectionHeading
          eyebrow="Design"
          title="How a series is put together"
          description="Four parts handle a claim from issuance through settlement. Funds stay in program accounts the whole time."
        />
        <div className="grid gap-x-12 md:grid-cols-2">
          {PARTS.map((b, i) => (
            <div key={b.title} className="grid grid-cols-[2.5rem_1fr] gap-2 border-t border-line py-6">
              <span className="pt-1 font-mono text-xs tabular-nums text-slate">0{i + 1}</span>
              <div>
                <h3 className="text-[17px] font-semibold text-white">{b.title}</h3>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate">{b.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Lifecycle */}
      <section>
        <SectionHeading
          eyebrow="Lifecycle"
          title="From draft to settlement"
          description="Every series moves through the same states. The program enforces each transition."
        />
        <ol className="divide-y divide-line border-y border-line md:grid md:grid-cols-5 md:divide-x md:divide-y-0">
          {LIFECYCLE.map((s, i) => (
            <li key={s.name} className="grid grid-cols-[2.5rem_1fr] gap-2 py-5 md:block md:px-5 md:py-6 md:first:pl-0">
              <span className="pt-1 font-mono text-xs tabular-nums text-slate md:pt-0">0{i + 1}</span>
              <div className="md:mt-4">
                <h3 className="text-base font-semibold text-white">{s.name}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-slate md:pr-2">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Recent series */}
      <section>
        <SectionHeading
          eyebrow="Registry"
          title="Recent series"
          action={
            <Link href="/explore" className="inline-flex items-center gap-1 text-sm text-silver hover:text-white">
              View all series <ArrowUpRight className="h-4 w-4" />
            </Link>
          }
        />
        {loading ? (
          <div className="grid gap-4 md:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-52" />
            ))}
          </div>
        ) : featured.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title="No series indexed yet"
            description="The registry is live on Devnet and has no FSA-1 series so far. Connect a wallet and issue one to see it here."
            actionLabel="Create the first series"
            actionHref="/create"
            secondaryLabel="Read the FSA-1 docs"
            secondaryHref="/developers"
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {featured.map((s) => (
              <SeriesCard key={s.seriesPda} s={s} />
            ))}
          </div>
        )}
      </section>

      {/* Developers */}
      <section>
        <SectionHeading
          eyebrow="Developers"
          title="Programs on Devnet"
          description="All three programs are deployed and initialized on Solana Devnet. You can integrate through the TypeScript SDK, the Anchor IDLs, or the REST indexer API."
        />
        <div className="grid gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="min-w-0 lg:col-span-5">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
              <Link href="/developers" className="btn-secondary btn-sm">
                SDK quickstart
              </Link>
              <a
                href="https://api.futurelaunch.live/docs"
                target="_blank"
                rel="noreferrer"
                className="btn-secondary btn-sm"
              >
                OpenAPI docs
              </a>
            </div>
            <pre className="mt-5 overflow-x-auto rounded-md border border-line bg-surface p-4 font-mono text-[12px] leading-relaxed text-silver">
              {SDK_SNIPPET}
            </pre>
          </div>
          <div className="min-w-0 lg:col-span-7">
            <div className="divide-y divide-line border-y border-line">
              {PROGRAMS.map((p) => (
                <div key={p.name} className="py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <a
                      href={explorerAccountUrl(p.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-sm font-medium text-white hover:underline"
                    >
                      {p.name}
                    </a>
                    <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-emerald-300">Deployed</span>
                  </div>
                  <p className="mt-1 text-[13px] text-slate">{p.desc}</p>
                  <CopyAddress value={p.id} responsive className="mt-3" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="flex flex-col gap-6 border-y border-line py-10 sm:flex-row sm:items-center sm:justify-between sm:py-12">
        <div className="max-w-xl">
          <h2 className="text-2xl font-semibold text-white sm:text-3xl">Issue a series on Devnet</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate sm:text-[15px]">
            Set the terms, fund the vault, and let the conditions decide the outcome. Devnet assets have no real-world value.
          </p>
        </div>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <Link href="/create" className="btn-primary">
            Create a series <ArrowRight className="h-4 w-4" />
          </Link>
          <Link href="/explore" className="btn-secondary">Browse the registry</Link>
        </div>
      </section>
    </div>
  );
}
