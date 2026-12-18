"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ExternalLink, ShieldAlert, ShieldCheck } from "lucide-react";
import { apiFetch, explorerAccountUrl, explorerTxUrl, formatUnits, shortAddr } from "@/lib/api";
import { useNetwork } from "@/components/WalletContextProvider";

export default function AssetDetailPage() {
  const params = useParams<{ id: string }>();
  const { network } = useNetwork();
  const [series, setSeries] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    apiFetch<{ data: any }>(`/series/${params.id}`)
      .then((res) => setSeries(res.data))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [params?.id]);

  if (loading) {
    return <div className="h-64 animate-pulse rounded-xl border border-white/10 bg-surface" />;
  }
  if (error || !series) {
    return (
      <div className="rounded-xl border border-white/10 bg-surface p-8 text-sm text-silver">
        {error ?? "Series not found."}
      </div>
    );
  }

  const unsatisfied = (series.conditions ?? []).filter((c: any) => !c.verified);
  const canRedeem = series.status === "SETTLED";

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-white/10 bg-surface p-6 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-lavender">{series.symbol}</span>
            <span className="rounded border border-white/10 px-2 py-0.5 font-mono text-[10px] text-silver">
              {series.status}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium ${
                series.assetType === "BACKED"
                  ? "bg-emerald-500/10 text-emerald-300"
                  : "bg-amber-500/10 text-amber-300"
              }`}
            >
              {series.assetType === "BACKED" ? (
                <ShieldCheck className="h-3 w-3" />
              ) : (
                <ShieldAlert className="h-3 w-3" />
              )}
              {series.riskClassification}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-semibold text-white">{series.name}</h1>
          <p className="mt-1 font-mono text-xs text-silver/60">
            Series PDA:{" "}
            <a
              href={explorerAccountUrl(series.seriesPda, network)}
              target="_blank"
              rel="noreferrer"
              className="text-silver underline"
            >
              {series.seriesPda}
            </a>
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:items-end">
          <button
            type="button"
            disabled={!canRedeem}
            className="rounded-lg bg-white px-4 py-2 text-xs font-medium text-obsidian disabled:cursor-not-allowed disabled:opacity-40"
          >
            {canRedeem ? "Redeem Claim" : "Not Yet Redeemable"}
          </button>
          {!canRedeem && unsatisfied.length > 0 && (
            <span className="text-[11px] text-amber-300">
              Pending condition: #{unsatisfied[0].conditionIndex} ({unsatisfied[0].operator})
            </span>
          )}
        </div>
      </div>

      {/* Supply & Vault */}
      <div className="grid gap-4 sm:grid-cols-4">
        {[
          { label: "Total Supply", value: formatUnits(series.totalSupply) },
          { label: "Outstanding Claims", value: formatUnits(series.outstandingSupply) },
          { label: "Redeemed Supply", value: formatUnits(series.redeemedSupply) },
          {
            label: "Vault Reserved",
            value: series.vault ? formatUnits(series.vault.reservedAmount) : "Uncollateralized",
          },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-white/10 bg-surface p-4">
            <p className="text-xs text-silver/60">{item.label}</p>
            <p className="mt-1.5 font-mono text-lg text-white">{item.value}</p>
          </div>
        ))}
      </div>

      {/* Conditions & Branches */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-surface p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Settlement Conditions</h2>
          {(series.conditions ?? []).length === 0 ? (
            <p className="text-xs text-silver/60">No indexed conditions yet.</p>
          ) : (
            series.conditions.map((c: any) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-lg border border-white/10 bg-panel p-3 text-xs"
              >
                <span className="font-mono text-white">
                  #{c.conditionIndex} · {c.operator}
                </span>
                <span className={c.verified ? "text-emerald-400" : "text-amber-300"}>
                  {c.verified ? "VERIFIED" : "PENDING"}
                </span>
              </div>
            ))
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-surface p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Outcome Branches</h2>
          {(series.branches ?? []).length === 0 ? (
            <p className="text-xs text-silver/60">No indexed branches yet.</p>
          ) : (
            series.branches.map((b: any) => (
              <div
                key={b.id}
                className="flex items-center justify-between rounded-lg border border-white/10 bg-panel p-3 text-xs"
              >
                <span className="font-mono text-white">
                  Branch #{b.branchId} · {b.outcomeType} ({b.settlementPolicy})
                </span>
                <span className="font-mono text-lavender">{b.payoutBps / 100}% · {b.status}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Receipts & Transfers */}
      <div className="rounded-xl border border-white/10 bg-surface p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Settlement & Transfer History</h2>
        {(series.receipts ?? []).length === 0 && (series.transfers ?? []).length === 0 ? (
          <p className="text-xs text-silver/60">No indexed settlements or transfers yet.</p>
        ) : (
          <div className="space-y-2 text-xs font-mono">
            {(series.receipts ?? []).map((r: any) => (
              <div key={r.id} className="flex items-center justify-between rounded bg-panel p-3">
                <span>
                  {r.status} · {shortAddr(r.claimant)} · {formatUnits(r.amount)}
                </span>
                <a
                  href={explorerTxUrl(r.txSignature, network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-lavender hover:underline"
                >
                  Tx <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
