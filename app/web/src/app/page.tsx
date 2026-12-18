"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Landmark,
  GitBranch,
  Coins,
  Layers,
  Activity,
  Database,
  Radio,
  Boxes,
  FileEdit,
  CircleDollarSign,
  Zap,
  BadgeCheck,
  CheckCircle2,
  Code2,
  BookOpen,
  Terminal,
} from "lucide-react";
import { apiFetch, formatUnits, PROGRAM_IDS, SOLANA_NETWORK } from "@/lib/api";
import { LogoMark } from "@/components/Logo";
import { CopyAddress } from "@/components/CopyAddress";
import { StatusBadge } from "@/components/StatusBadge";
import { StatCard } from "@/components/StatCard";
import { SectionHeading } from "@/components/PageHeader";
import { EmptyState, Skeleton } from "@/components/EmptyState";
import { SeriesCard } from "@/components/SeriesCard";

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
  { name: "future_core", id: PROGRAM_IDS.core, desc: "Series, claims, conditions, and settlement" },
  { name: "future_vault", id: PROGRAM_IDS.vault, desc: "PDA collateral custody and release" },
  { name: "future_registry", id: PROGRAM_IDS.registry, desc: "FSA-1 standard and version registry" },
];

const BENTO = [
  {
    icon: Layers,
    title: "FSA-1 Programmable Claims",
    body: "Each series issues claims as tokens that carry their own settlement terms. Holders can transfer them freely before the outcome resolves.",
    span: "lg:col-span-7",
  },
  {
    icon: Landmark,
    title: "PDA Collateral Vaults",
    body: "Backed series lock 100% of collateral in a program-derived vault before activation. Nobody holds the keys.",
    span: "lg:col-span-5",
  },
  {
    icon: GitBranch,
    title: "Deterministic Condition Engine",
    body: "Slot, timestamp, account-state, and authenticated oracle conditions decide which outcome branch settles.",
    span: "lg:col-span-5",
  },
  {
    icon: Coins,
    title: "SPL and Token-2022 Ready",
    body: "Collateral and claim mints use the Solana token standards, so assets work with existing wallets and explorers.",
    span: "lg:col-span-7",
  },
];

const LIFECYCLE = [
  { icon: FileEdit, name: "Draft", body: "Issuer defines terms, supply, and branches." },
  { icon: CircleDollarSign, name: "Funded", body: "Collateral is deposited into the series vault." },
  { icon: Zap, name: "Active", body: "Terms lock and claims are issued to holders." },
  { icon: BadgeCheck, name: "Verified", body: "Conditions are checked against onchain state." },
  { icon: CheckCircle2, name: "Settled", body: "Holders redeem, refund, or receive a receipt." },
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
  icon: Icon,
  label,
  value,
  ok,
  pending,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  ok: boolean;
  pending: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="flex items-center gap-2.5 text-[13px] text-silver/85">
        <Icon className="h-4 w-4 text-slate" />
        {label}
      </span>
      <span className="flex items-center gap-2 font-mono text-xs tabular-nums text-white">
        {value}
        <span
          className={"h-1.5 w-1.5 rounded-full " + (pending ? "bg-slate" : ok ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" : "bg-amber-400")}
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
    <div className="space-y-20 sm:space-y-28">
      {/* Hero */}
      <section className="relative grid items-center gap-10 pt-2 lg:grid-cols-12 lg:gap-12 lg:pt-8">
        <div className="lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.03] py-1 pl-1.5 pr-3.5 backdrop-blur">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-emerald-300">
              <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-emerald-400" />
              Live
            </span>
            <span className="whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.16em] text-silver">
              Solana {SOLANA_NETWORK} · FSA-1
            </span>
          </div>

          <h1 className="mt-6 text-[44px] font-semibold leading-[1.02] tracking-[-0.035em] text-white sm:text-6xl lg:text-[68px]">
            Own What
            <br className="hidden sm:block" />{" "}
            <span className="bg-gradient-to-r from-white via-[#D9CCFF] to-lavender bg-clip-text text-transparent">
              Comes Next.
            </span>
          </h1>

          <p className="mt-6 max-w-xl text-base leading-relaxed text-slate sm:text-lg">
            FUTURE is programmable settlement infrastructure on Solana for issuing, holding, and
            settling claims that resolve through onchain conditions and collateralized vaults.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link href="/create" className="btn-accent w-full sm:w-auto">
              Create Future Asset
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/explore" className="btn-secondary w-full sm:w-auto">
              Explore Series
            </Link>
            <Link href="/developers" className="btn-ghost hidden sm:inline-flex">
              <Code2 className="h-4 w-4" />
              Developer Docs
            </Link>
          </div>

          <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-white/[0.07] pt-6">
            {[
              ["3", "Anchor programs"],
              ["2", "Asset classes"],
              ["100%", "Vault backing, Type A"],
            ].map(([v, l]) => (
              <div key={l}>
                <dt className="font-mono text-xl font-semibold tabular-nums text-white sm:text-2xl">{v}</dt>
                <dd className="mt-1 text-[12px] leading-snug text-slate">{l}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Telemetry card */}
        <div className="relative lg:col-span-5">
          <div
            className="pointer-events-none absolute -inset-y-8 inset-x-0 -z-10"
            style={{ background: "radial-gradient(closest-side, rgba(139,92,246,0.22), transparent 75%)" }}
            aria-hidden="true"
          />
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
              <div className="flex items-center gap-3">
                <LogoMark className="h-8 w-auto" />
                <div>
                  <p className="whitespace-nowrap text-sm font-semibold text-white">Protocol Telemetry</p>
                  <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-slate">FSA-1 · Live</p>
                </div>
              </div>
              <StatusBadge tone={loading ? "slate" : apiOk ? "emerald" : "amber"} dot pulse={!loading && apiOk}>
                {loading ? "Checking" : apiOk ? "Operational" : "Degraded"}
              </StatusBadge>
            </div>

            <div className="divide-y divide-white/[0.05] px-5 py-1.5">
              <HealthRow
                icon={Activity}
                label="Indexer API"
                value={loading ? "…" : apiOk ? "Online" : "Offline"}
                ok={apiOk}
                pending={loading}
              />
              <HealthRow
                icon={Database}
                label="PostgreSQL"
                value={health?.database?.status === "ok" ? "Healthy" : loading ? "…" : "Unknown"}
                ok={health?.database?.status === "ok"}
                pending={loading}
              />
              <HealthRow
                icon={Radio}
                label="Devnet RPC slot"
                value={health?.rpc?.slot ? health.rpc.slot.toLocaleString("en-US") : loading ? "…" : "—"}
                ok={health?.rpc?.status === "ok"}
                pending={loading}
              />
            </div>

            <div className="grid grid-cols-3 gap-px border-y border-white/[0.07] bg-white/[0.05]">
              {[
                ["Series", stats ? stats.totalSeries : "—"],
                ["Claims", stats ? stats.totalClaims : "—"],
                ["Reserved", stats ? formatUnits(stats.totalBackedCollateral) : "—"],
              ].map(([l, v]) => (
                <div key={String(l)} className="bg-surface px-4 py-3.5">
                  <p className="text-[11px] text-slate">{l}</p>
                  <p className="mt-1 truncate font-mono text-lg font-semibold tabular-nums text-white">{v}</p>
                </div>
              ))}
            </div>

            <div className="space-y-2 p-4">
              <p className="px-1 font-mono text-[10.5px] uppercase tracking-[0.18em] text-slate">
                Devnet programs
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
          eyebrow="Indexed protocol state"
          title="Live metrics"
          description="Counts come straight from the FUTURE indexer, which reads onchain accounts and transactions."
          action={
            apiError ? (
              <StatusBadge tone="amber" dot>Indexer unreachable</StatusBadge>
            ) : (
              <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm text-lavender hover:text-white">
                Open dashboard <ArrowUpRight className="h-4 w-4" />
              </Link>
            )
          }
        />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total asset series" value={stats ? stats.totalSeries.toLocaleString("en-US") : "—"} icon={Boxes} loading={loading} />
          <StatCard label="Active series" value={stats ? stats.activeSeries.toLocaleString("en-US") : "—"} icon={Zap} loading={loading} />
          <StatCard label="Claims issued" value={stats ? stats.totalClaims.toLocaleString("en-US") : "—"} icon={Layers} loading={loading} />
          <StatCard
            label="Reserved vault collateral"
            value={stats ? formatUnits(stats.totalBackedCollateral) : "—"}
            icon={Landmark}
            loading={loading}
            hint="Normalized to 6 decimals"
          />
        </div>
      </section>

      {/* Bento */}
      <section>
        <SectionHeading
          eyebrow="Core architecture"
          title="Built for claims that settle themselves"
          description="Four pieces work together so a future claim can be issued, traded, and resolved without a trusted middleman holding the funds."
        />
        <div className="grid gap-4 lg:grid-cols-12">
          {BENTO.map((b, i) => {
            const Icon = b.icon;
            return (
              <div key={b.title} className={"card relative overflow-hidden p-6 sm:p-7 " + b.span}>
                <div
                  className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full"
                  style={{ background: "radial-gradient(closest-side, rgba(139,92,246,0.16), transparent)" }}
                  aria-hidden="true"
                />
                <div className="relative flex items-center justify-between">
                  <span className="grid h-11 w-11 place-items-center rounded-xl border border-lavender/20 bg-lavender/10 text-lavender">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="font-mono text-xs text-slate/70">0{i + 1}</span>
                </div>
                <h3 className="relative mt-6 text-lg font-semibold text-white">{b.title}</h3>
                <p className="relative mt-2 max-w-xl text-sm leading-relaxed text-slate">{b.body}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Lifecycle */}
      <section>
        <SectionHeading
          eyebrow="Asset lifecycle"
          title="From draft to settlement"
          description="Every series moves through the same states, and each transition is enforced by the program."
        />
        <div className="card p-6 sm:p-8">
          <ol className="relative grid gap-8 md:grid-cols-5 md:gap-4">
            <span
              className="absolute left-[21px] top-3 h-[calc(100%-2rem)] w-px bg-gradient-to-b from-lavender/60 via-lavender/30 to-emerald-400/50 md:left-0 md:top-[21px] md:h-px md:w-full md:bg-gradient-to-r"
              aria-hidden="true"
            />
            {LIFECYCLE.map((s, i) => {
              const Icon = s.icon;
              const last = i === LIFECYCLE.length - 1;
              return (
                <li key={s.name} className="relative flex gap-4 md:flex-col md:gap-5">
                  <span
                    className={
                      "relative z-10 grid h-11 w-11 shrink-0 place-items-center rounded-full border bg-surface " +
                      (last ? "border-emerald-400/40 text-emerald-300" : "border-lavender/35 text-lavender")
                    }
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <div className="pt-1 md:pt-0">
                    <p className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-slate">Step 0{i + 1}</p>
                    <h3 className="mt-1 text-base font-semibold text-white">{s.name}</h3>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-slate md:pr-4">{s.body}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Recent series */}
      <section>
        <SectionHeading
          eyebrow="Registry"
          title="Recent asset series"
          action={
            <Link href="/explore" className="inline-flex items-center gap-1 text-sm text-lavender hover:text-white">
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
            description="The registry is live on Devnet and waiting for its first FSA-1 series. Connect a wallet and issue one to see it here."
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
        <div className="card relative overflow-hidden">
          <div
            className="pointer-events-none absolute -left-20 top-0 h-72 w-72"
            style={{ background: "radial-gradient(closest-side, rgba(139,92,246,0.18), transparent)" }}
            aria-hidden="true"
          />
          <div className="relative grid gap-8 p-6 sm:p-10 lg:grid-cols-12 lg:gap-12">
            <div className="min-w-0 lg:col-span-5">
              <p className="eyebrow">Developers</p>
              <h2 className="mt-3 text-2xl font-semibold text-white sm:text-3xl">Verified Devnet programs</h2>
              <p className="mt-3 text-sm leading-relaxed text-slate sm:text-[15px]">
                All three programs are deployed and initialized on Solana Devnet. Integrate with the
                TypeScript SDK, the Anchor IDLs, or the REST indexer API.
              </p>
              <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
                <Link href="/developers" className="btn-primary btn-sm">
                  <Terminal className="h-4 w-4" /> SDK quickstart
                </Link>
                <a
                  href="https://future-protocol-api.onrender.com/docs"
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary btn-sm"
                >
                  <BookOpen className="h-4 w-4" /> OpenAPI docs
                </a>
              </div>
              <pre className="mt-6 overflow-x-auto rounded-xl border border-white/[0.07] bg-obsidian/80 p-4 font-mono text-[12px] leading-relaxed text-silver">
                {SDK_SNIPPET}
              </pre>
            </div>
            <div className="min-w-0 space-y-3 lg:col-span-7">
              {PROGRAMS.map((p) => (
                <div key={p.name} className="rounded-2xl border border-white/[0.07] bg-panel/60 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <span className="font-mono text-sm font-medium text-white">{p.name}</span>
                    <StatusBadge tone="emerald" dot>Deployed</StatusBadge>
                  </div>
                  <p className="mb-3 text-[13px] text-slate">{p.desc}</p>
                  <CopyAddress value={p.id} responsive className="bg-obsidian/70" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="card relative overflow-hidden px-6 py-12 text-center sm:py-16">
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(40rem 18rem at 50% 120%, rgba(139,92,246,0.28), transparent 70%)" }}
          aria-hidden="true"
        />
        <div className="relative mx-auto flex max-w-xl flex-col items-center">
          <LogoMark className="h-16 w-auto" />
          <h2 className="mt-6 text-2xl font-semibold text-white sm:text-4xl">Issue your first Future Asset</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate sm:text-base">
            Define the terms, fund the vault, and let the conditions decide the outcome.
          </p>
          <div className="mt-7 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link href="/create" className="btn-accent">
              Create Future Asset <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/explore" className="btn-secondary">Explore Series</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
