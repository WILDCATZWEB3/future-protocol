"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { apiFetch, formatUnits, shortAddr } from "@/lib/api";

export default function ExplorePage() {
  const [series, setSeries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assetType, setAssetType] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("newest");

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (assetType) params.set("assetType", assetType);
    if (status) params.set("status", status);
    if (q.trim()) params.set("q", q.trim());
    params.set("sort", sort);

    apiFetch<{ data: any[] }>(`/series?${params.toString()}`)
      .then((res) => {
        setSeries(res.data);
        setError(null);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [assetType, status, q, sort]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold text-white">Explore Future Assets</h1>
          <p className="mt-1 text-sm text-silver/70">
            Browse indexed FSA-1 backed and conditional future asset series on Solana.
          </p>
        </div>
        <Link
          href="/create"
          className="inline-flex items-center justify-center rounded-lg bg-white px-4 py-2 text-xs font-medium text-obsidian hover:bg-silver"
        >
          Create Series
        </Link>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-white/10 bg-surface p-4 sm:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-silver/50" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, symbol, issuer..."
            className="w-full rounded-lg border border-white/10 bg-panel py-2 pl-9 pr-3 text-xs text-white placeholder:text-silver/40 focus:border-lavender focus:outline-none"
          />
        </div>
        <select
          value={assetType}
          onChange={(e) => setAssetType(e.target.value)}
          className="rounded-lg border border-white/10 bg-panel px-3 py-2 text-xs text-white focus:border-lavender focus:outline-none"
        >
          <option value="">All Asset Classes</option>
          <option value="BACKED">Backed (Collateralized)</option>
          <option value="CONDITIONAL">Conditional (Issuer-Dependent)</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-white/10 bg-panel px-3 py-2 text-xs text-white focus:border-lavender focus:outline-none"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="DRAFT">Draft</option>
          <option value="SETTLED">Settled</option>
          <option value="EXPIRED">Expired</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="rounded-lg border border-white/10 bg-panel px-3 py-2 text-xs text-white focus:border-lavender focus:outline-none"
        >
          <option value="newest">Sort: Newest</option>
          <option value="expiry">Sort: Earliest Expiry</option>
          <option value="supply">Sort: Total Supply</option>
        </select>
      </div>

      {error && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-300">
          Could not reach the FUTURE indexer API: {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl border border-white/10 bg-surface" />
          ))}
        </div>
      ) : series.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-surface p-12 text-center text-sm text-silver/70">
          No matching FSA-1 series found.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {series.map((s) => (
            <Link
              key={s.seriesPda}
              href={`/assets/${s.seriesPda}`}
              className="flex flex-col justify-between rounded-xl border border-white/10 bg-surface p-5 transition hover:border-lavender/45"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-lavender">{s.symbol}</span>
                  <span className="rounded border border-white/10 bg-panel px-2 py-0.5 font-mono text-[10px] text-silver">
                    {s.status}
                  </span>
                </div>
                <h2 className="mt-2 text-base font-medium text-white">{s.name}</h2>
                <p className="mt-1 font-mono text-xs text-silver/60">
                  Issuer: {shortAddr(s.issuer)}
                </p>
              </div>
              <div className="mt-5 space-y-2 border-t border-white/10 pt-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-silver/60">Class</span>
                  <span
                    className={
                      s.assetType === "BACKED" ? "text-emerald-400" : "text-amber-300"
                    }
                  >
                    {s.assetType === "BACKED" ? "Fully Collateralized" : s.riskClassification}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-silver/60">Supply</span>
                  <span className="font-mono text-white">
                    {formatUnits(s.outstandingSupply)} / {formatUnits(s.totalSupply)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-silver/60">Expiry Slot</span>
                  <span className="font-mono text-silver">{s.expirySlot}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
