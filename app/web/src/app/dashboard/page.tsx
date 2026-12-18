"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { apiFetch, explorerTxUrl, formatUnits, shortAddr } from "@/lib/api";
import { useNetwork } from "@/components/WalletContextProvider";

export default function DashboardPage() {
  const { network } = useNetwork();
  const [stats, setStats] = useState<any>(null);
  const [activity, setActivity] = useState<any[]>([]);

  useEffect(() => {
    Promise.all([
      apiFetch<{ data: any }>("/activity/stats"),
      apiFetch<{ data: any[] }>("/activity?limit=20"),
    ])
      .then(([s, a]) => {
        setStats(s.data);
        setActivity(a.data);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-white">Protocol Dashboard</h1>
        <p className="mt-1 text-sm text-silver/70">
          Live metrics computed strictly from indexed onchain accounts and transactions.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        {[
          { label: "Total Asset Series", value: stats?.totalSeries ?? "—" },
          { label: "Total Claims Issued", value: stats?.totalClaims ?? "—" },
          { label: "Total Backed Collateral", value: stats ? formatUnits(stats.totalBackedCollateral) : "—" },
          { label: "Total Redeemed Claims", value: stats?.redeemedClaims ?? "—" },
          { label: "Active Claims", value: stats?.activeClaims ?? "—" },
          { label: "Active Series", value: stats?.activeSeries ?? "—" },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-white/10 bg-surface p-5">
            <p className="text-xs text-silver/60">{card.label}</p>
            <p className="mt-2 font-mono text-2xl text-white">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-white/10 bg-surface p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Recent Indexed Onchain Activity</h2>
        {activity.length === 0 ? (
          <p className="text-xs text-silver/60">No onchain events indexed yet.</p>
        ) : (
          <div className="space-y-2 text-xs font-mono">
            {activity.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between rounded-lg bg-panel p-3">
                <div>
                  <span className="text-lavender">{ev.eventType}</span>
                  <span className="ml-3 text-silver/70">{shortAddr(ev.actorWallet)}</span>
                  <span className="ml-3 text-silver/50">slot {ev.slot}</span>
                </div>
                <a
                  href={explorerTxUrl(ev.txSignature, network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-silver hover:text-white"
                >
                  Explorer <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
