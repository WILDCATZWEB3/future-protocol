"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ShieldCheck, GitBranch, Layers, Code2 } from "lucide-react";
import { apiFetch, formatUnits, shortAddr } from "@/lib/api";

interface ProtocolStats {
  totalSeries: number;
  activeSeries: number;
  totalClaims: number;
  activeClaims: number;
  redeemedClaims: number;
  totalBackedCollateral: string;
}

export default function HomePage() {
  const [stats, setStats] = useState<ProtocolStats | null>(null);
  const [featured, setFeatured] = useState<any[]>([]);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ data: ProtocolStats }>("/activity/stats"),
      apiFetch<{ data: any[] }>("/series?limit=3"),
    ])
      .then(([s, f]) => {
        setStats(s.data);
        setFeatured(f.data);
      })
      .catch((e) => setApiError(e.message));
  }, []);

  return (
    <div className="space-y-16">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-white/10 bg-surface p-8 sm:p-14">
        <div className="grid items-center gap-10 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-lavender/30 bg-lavender/10 px-3 py-1 font-mono text-xs text-lavender">
              <span>FSA-1</span>
              <span className="text-white/30">|</span>
              <span>SOLANA FUTURE STATE ASSET STANDARD</span>
            </div>
            <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-6xl">
              Own What Comes Next.
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-silver/80 sm:text-lg">
              FUTURE is programmable settlement infrastructure on Solana. Issue, hold,
              transfer, and settle digital claims whose outcomes resolve deterministically
              through onchain conditions, branching timelines, and program-controlled vaults.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/create"
                className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-medium text-obsidian transition hover:bg-silver"
              >
                Create Future Asset
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/explore"
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-panel px-5 py-2.5 text-sm font-medium text-white transition hover:border-lavender/50"
              >
                Explore Future Assets
              </Link>
              <Link
                href="/developers"
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2.5 text-sm font-medium text-silver transition hover:text-white"
              >
                <Code2 className="h-4 w-4" />
                Developer Docs
              </Link>
            </div>
          </div>
          <div className="flex justify-center lg:col-span-4">
            <img
              src="/future-logo.png"
              alt="FUTURE geometric emblem"
              className="h-44 w-44 rounded-2xl border border-white/10 object-contain p-3 sm:h-56 sm:w-56"
            />
          </div>
        </div>
      </section>

      {/* Live Indexed Protocol Statistics */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-silver/60">
            Indexed Protocol State
          </h2>
          {apiError && (
            <span className="font-mono text-xs text-amber-400">
              Indexer API offline ({apiError})
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            { label: "Total Asset Series", value: stats ? String(stats.totalSeries) : "—" },
            { label: "Active Series", value: stats ? String(stats.activeSeries) : "—" },
            { label: "Claims Issued", value: stats ? String(stats.totalClaims) : "—" },
            {
              label: "Reserved Vault Collateral",
              value: stats ? formatUnits(stats.totalBackedCollateral) : "—",
            },
          ].map((m) => (
            <div
              key={m.label}
              className="rounded-xl border border-white/10 bg-surface p-5"
            >
              <p className="text-xs text-silver/60">{m.label}</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-white">{m.value}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How It Works */}
      <section className="space-y-6">
        <h2 className="text-xl font-semibold text-white">How FUTURE Works</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-surface p-6 space-y-3">
            <ShieldCheck className="h-5 w-5 text-lavender" />
            <h3 className="text-base font-medium text-white">1. Define & Collateralize</h3>
            <p className="text-sm leading-relaxed text-silver/75">
              Issuers define an FSA-1 series as either Backed (100% locked in a PDA vault
              before activation) or Conditional (explicitly marked issuer-dependent).
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-surface p-6 space-y-3">
            <GitBranch className="h-5 w-5 text-lavender" />
            <h3 className="text-base font-medium text-white">2. Branching Timelines</h3>
            <p className="text-sm leading-relaxed text-silver/75">
              Predefined outcome branches — Success, Delay, Failure, or Fallback — bind to
              deterministic slot, timestamp, account-state, or authenticated oracle conditions.
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-surface p-6 space-y-3">
            <Layers className="h-5 w-5 text-lavender" />
            <h3 className="text-base font-medium text-white">3. Transfer & Settle Onchain</h3>
            <p className="text-sm leading-relaxed text-silver/75">
              Claims transfer atomically as SPL tokens before settlement. Once a branch
              resolves, holders burn claims to receive collateral or an immutable receipt.
            </p>
          </div>
        </div>
      </section>

      {/* Featured Indexed Series */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-white">Recent Asset Series</h2>
          <Link href="/explore" className="text-xs text-lavender hover:underline">
            View all series →
          </Link>
        </div>
        {featured.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-surface p-8 text-center text-sm text-silver/70">
            No indexed asset series yet. Connect a wallet and{" "}
            <Link href="/create" className="text-lavender underline">
              create the first FSA-1 series
            </Link>
            .
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {featured.map((s) => (
              <Link
                key={s.seriesPda}
                href={`/assets/${s.seriesPda}`}
                className="rounded-xl border border-white/10 bg-surface p-5 transition hover:border-lavender/40"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-lavender">{s.symbol}</span>
                  <span className="rounded border border-white/10 px-2 py-0.5 font-mono text-[10px] text-silver">
                    {s.status}
                  </span>
                </div>
                <h3 className="mt-2 font-medium text-white">{s.name}</h3>
                <p className="mt-1 font-mono text-xs text-silver/60">
                  Issuer: {shortAddr(s.issuer)}
                </p>
                <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-xs">
                  <span className="text-silver/70">{s.assetType}</span>
                  <span className="font-mono text-white">
                    Supply: {formatUnits(s.totalSupply)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
