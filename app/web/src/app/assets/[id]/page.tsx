"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  ArrowLeft,
  GitBranch,
  ListChecks,
  History,
  SearchX,
} from "lucide-react";
import { apiFetch, explorerTxUrl, formatUnits, shortAddr } from "@/lib/api";
import { useNetwork } from "@/components/WalletContextProvider";
import { CopyAddress } from "@/components/CopyAddress";
import { StatusBadge } from "@/components/StatusBadge";
import { StatCard } from "@/components/StatCard";
import { EmptyState, Skeleton } from "@/components/EmptyState";
import { SeriesActions } from "@/components/SeriesActions";

export default function AssetDetailPage() {
  const params = useParams<{ id: string }>();
  const { network } = useNetwork();
  const [series, setSeries] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!params?.id) return;
    let cancelled = false;
    const load = (initial: boolean) =>
      apiFetch<{ data: any }>("/series/" + params.id)
        .then((res) => {
          if (!cancelled) {
            setSeries(res.data);
            setError(null);
          }
        })
        .catch((e) => {
          if (!cancelled && initial) setError(e.message);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    load(true);
    // The indexer syncs every 30s, so re-read a few times after a wallet action.
    const timers = reloadKey > 0 ? [4000, 12000, 32000].map((ms) => setTimeout(() => load(false), ms)) : [];
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [params?.id, reloadKey]);

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-44" />
        <div className="grid gap-4 sm:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      </div>
    );
  }
  if (error || !series) {
    return (
      <EmptyState
        icon={SearchX}
        title="Series not found"
        description={error ?? "No indexed series matches this address."}
        actionLabel="Back to explore"
        actionHref="/explore"
      />
    );
  }

  const backed = series.assetType === "BACKED";
  const unsatisfied = (series.conditions ?? []).filter((c: any) => !c.verified);
  const canRedeem = series.status === "SETTLED";

  return (
    <div className="space-y-6">
      <Link href="/explore" className="inline-flex items-center gap-1.5 text-sm text-slate transition hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Explore
      </Link>

      <div className="card relative overflow-hidden p-5 sm:p-7">
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-lavender">{series.symbol}</span>
              <StatusBadge dot>{series.status}</StatusBadge>
              <span
                className={
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[10.5px] uppercase tracking-[0.12em] " +
                  (backed
                    ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
                    : "border-amber-400/25 bg-amber-400/10 text-amber-300")
                }
              >
                {backed ? <ShieldCheck className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3" />}
                {series.riskClassification}
              </span>
            </div>
            <h1 className="mt-3 text-[26px] font-semibold leading-tight text-white sm:text-4xl">{series.name}</h1>
            <div className="mt-4 max-w-xl space-y-2">
              <CopyAddress label="Series PDA" value={series.seriesPda} />
              {series.claimMint && <CopyAddress label="Claim mint" value={series.claimMint} />}
              {series.txSignature && (
                <a
                  href={explorerTxUrl(series.txSignature, network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[12.5px] text-slate underline hover:text-white"
                >
                  Creation transaction <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2 lg:items-end">
            <StatusBadge tone={canRedeem ? "emerald" : "amber"} dot>
              {canRedeem ? "Settled" : series.status === "DRAFT" ? "Draft" : "Awaiting settlement"}
            </StatusBadge>
            {!canRedeem && unsatisfied.length > 0 && (
              <span className="text-xs text-amber-300">
                Pending condition #{unsatisfied[0].conditionIndex} ({unsatisfied[0].operator})
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Total supply" value={formatUnits(series.totalSupply)} />
        <StatCard label="Outstanding claims" value={formatUnits(series.outstandingSupply)} />
        <StatCard label="Redeemed supply" value={formatUnits(series.redeemedSupply)} />
        <StatCard
          label="Vault reserved"
          value={series.vault ? formatUnits(series.vault.reservedAmount) : "Uncollateralized"}
        />
      </div>

      <SeriesActions series={series} onChanged={() => setReloadKey((k) => k + 1)} />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <ListChecks className="h-4 w-4 text-lavender" /> Settlement conditions
          </h2>
          <div className="mt-4 space-y-2">
            {(series.conditions ?? []).length === 0 ? (
              <p className="text-[13px] text-slate">No conditions indexed yet.</p>
            ) : (
              series.conditions.map((c: any) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-3 rounded-md border border-line bg-panel/50 px-4 py-3 text-[13px]"
                >
                  <span className="font-mono text-white">
                    #{c.conditionIndex} · {c.operator}
                  </span>
                  <StatusBadge tone={c.verified ? "emerald" : "amber"} dot>
                    {c.verified ? "Verified" : "Pending"}
                  </StatusBadge>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <GitBranch className="h-4 w-4 text-lavender" /> Outcome branches
          </h2>
          <div className="mt-4 space-y-2">
            {(series.branches ?? []).length === 0 ? (
              <p className="text-[13px] text-slate">No branches indexed yet.</p>
            ) : (
              series.branches.map((b: any) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-panel/50 px-4 py-3 text-[13px]"
                >
                  <span className="font-mono text-white">
                    Branch #{b.branchId} · {b.outcomeType} ({b.settlementPolicy})
                  </span>
                  <span className="font-mono tabular-nums text-lavender">
                    {b.payoutBps / 100}% · {b.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-white">
          <History className="h-4 w-4 text-lavender" /> Settlement and transfer history
        </h2>
        <div className="mt-4">
          {(series.receipts ?? []).length === 0 && (series.transfers ?? []).length === 0 ? (
            <p className="text-[13px] text-slate">No settlements or transfers indexed yet.</p>
          ) : (
            <div className="space-y-2 font-mono text-xs">
              {(series.receipts ?? []).map((r: any) => (
                <div key={r.id} className="flex items-center justify-between gap-3 rounded-md bg-panel/60 px-4 py-3">
                  <span className="min-w-0 truncate">
                    {r.status} · {shortAddr(r.claimant)} · {formatUnits(r.amount)}
                  </span>
                  <a
                    href={explorerTxUrl(r.txSignature, network)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 text-lavender hover:underline"
                  >
                    Tx <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
