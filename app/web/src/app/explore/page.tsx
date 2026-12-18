"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Search, Plus, Boxes, SearchX } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, Skeleton, Notice } from "@/components/EmptyState";
import { SeriesCard } from "@/components/SeriesCard";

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

    const t = setTimeout(() => {
      apiFetch<{ data: any[] }>("/series?" + params.toString())
        .then((res) => {
          setSeries(res.data);
          setError(null);
        })
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false));
    }, 200);
    return () => clearTimeout(t);
  }, [assetType, status, q, sort]);

  const filtered = Boolean(assetType || status || q.trim());

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="FSA-1 Registry"
        title="Explore Future Assets"
        description="Browse indexed FSA-1 backed and conditional asset series on Solana Devnet."
        actions={
          <Link href="/create" className="btn-accent btn-sm">
            <Plus className="h-4 w-4" /> Create series
          </Link>
        }
      />

      <div className="card p-3 sm:p-4">
        <div className="grid gap-2.5 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, symbol, or issuer"
              className="field pl-10"
            />
          </div>
          <select value={assetType} onChange={(e) => setAssetType(e.target.value)} className="field md:col-span-3">
            <option value="">All asset classes</option>
            <option value="BACKED">Backed (collateralized)</option>
            <option value="CONDITIONAL">Conditional (issuer-dependent)</option>
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="field md:col-span-2">
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="DRAFT">Draft</option>
            <option value="SETTLED">Settled</option>
            <option value="EXPIRED">Expired</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="field md:col-span-2">
            <option value="newest">Newest</option>
            <option value="expiry">Earliest expiry</option>
            <option value="supply">Total supply</option>
          </select>
        </div>
      </div>

      {error && <Notice tone="amber">Couldn&apos;t reach the FUTURE indexer API: {error}</Notice>}

      {!loading && !error && series.length > 0 && (
        <p className="font-mono text-xs tabular-nums text-slate">{series.length} series found</p>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-56" />
          ))}
        </div>
      ) : series.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={SearchX}
            title="No series match these filters"
            description="Try a different search term, or clear the class and status filters."
          />
        ) : (
          <EmptyState
            icon={Boxes}
            title="No asset series yet"
            description="Nothing has been indexed on Devnet so far. Issue the first FSA-1 series and it will show up here once the indexer picks it up."
            actionLabel="Create a series"
            actionHref="/create"
            secondaryLabel="Developer docs"
            secondaryHref="/developers"
          />
        )
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {series.map((s) => (
            <SeriesCard key={s.seriesPda} s={s} />
          ))}
        </div>
      )}
    </div>
  );
}
