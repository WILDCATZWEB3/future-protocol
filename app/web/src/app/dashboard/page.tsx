"use client";

import React, { useEffect, useState } from "react";
import { Boxes, Layers, Landmark, CheckCircle2, Activity, Zap, ExternalLink, Radio } from "lucide-react";
import { apiFetch, explorerTxUrl, formatUnits, shortAddr } from "@/lib/api";
import { useNetwork } from "@/components/WalletContextProvider";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { EmptyState, Skeleton } from "@/components/EmptyState";

export default function DashboardPage() {
  const { network } = useNetwork();
  const [stats, setStats] = useState<any>(null);
  const [activity, setActivity] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiFetch<{ data: any }>("/activity/stats"),
      apiFetch<{ data: any[] }>("/activity?limit=20"),
    ])
      .then(([s, a]) => {
        setStats(s.data);
        setActivity(a.data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const cards = [
    { label: "Total asset series", value: stats?.totalSeries ?? "—", icon: Boxes },
    { label: "Active series", value: stats?.activeSeries ?? "—", icon: Zap },
    { label: "Total claims issued", value: stats?.totalClaims ?? "—", icon: Layers },
    { label: "Active claims", value: stats?.activeClaims ?? "—", icon: Activity },
    { label: "Redeemed claims", value: stats?.redeemedClaims ?? "—", icon: CheckCircle2 },
    {
      label: "Total backed collateral",
      value: stats ? formatUnits(stats.totalBackedCollateral) : "—",
      icon: Landmark,
    },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Analytics"
        title="Protocol Dashboard"
        description="Live metrics computed only from indexed onchain accounts and transactions."
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {cards.map((c) => (
          <StatCard key={c.label} label={c.label} value={c.value} icon={c.icon} loading={loading} />
        ))}
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <h2 className="text-base font-semibold text-white">Recent onchain activity</h2>
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate">Last 20 events</span>
        </div>
        {loading ? (
          <div className="p-5">
            <Skeleton className="h-32" />
          </div>
        ) : activity.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={Radio}
              title="No onchain events indexed yet"
              description="Series creation, funding, transfers, and settlements will stream in here as they happen on Devnet."
              actionLabel="Create a series"
              actionHref="/create"
            />
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {activity.map((ev) => (
              <li key={ev.id} className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 font-mono">
                  <span className="rounded-md border border-lavender/20 bg-lavender/10 px-2 py-0.5 text-lavender">
                    {ev.eventType}
                  </span>
                  <span className="text-silver/80">{shortAddr(ev.actorWallet)}</span>
                  <span className="tabular-nums text-slate">slot {ev.slot}</span>
                </div>
                <a
                  href={explorerTxUrl(ev.txSignature, network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 text-slate transition hover:text-white"
                >
                  Explorer <ExternalLink className="h-3 w-3" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
