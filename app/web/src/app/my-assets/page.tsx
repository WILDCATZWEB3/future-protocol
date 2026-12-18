"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { Wallet, Layers } from "lucide-react";
import { apiFetch, formatUnits, shortAddr } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, Skeleton } from "@/components/EmptyState";
import { StatusBadge } from "@/components/StatusBadge";

const TABS = ["ALL", "ACTIVE", "REDEEMED", "EXPIRED"] as const;

export default function MyAssetsPage() {
  const { publicKey } = useWallet();
  const [claims, setClaims] = useState<any[]>([]);
  const [tab, setTab] = useState<(typeof TABS)[number]>("ALL");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!publicKey) {
      setClaims([]);
      return;
    }
    setLoading(true);
    setError(null);
    let cancelled = false;
    const statusParam = tab === "ALL" ? "" : "&status=" + tab;
    apiFetch<{ data: any[] }>("/claims?owner=" + publicKey.toBase58() + statusParam)
      .then((res) => {
        if (!cancelled) setClaims(res.data);
      })
      .catch(() => {
        if (!cancelled) {
          setClaims([]);
          setError("Couldn't load your claims from the API. It may be waking up; try again in a few seconds.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [publicKey, tab]);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Portfolio"
        title="My Assets"
        description="FSA-1 claims held by your connected wallet, across active, redeemed, and expired series."
      />

      {!publicKey ? (
        <EmptyState
          icon={Wallet}
          title="Connect your wallet"
          description="Connect Phantom or Solflare with the wallet button in the top bar to see the FSA-1 claims you hold."
          actionLabel="Explore series"
          actionHref="/explore"
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex w-full gap-1 overflow-x-auto rounded-md border border-line bg-surface p-1 sm:w-auto">
              {TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={
                    "flex-1 whitespace-nowrap rounded-lg px-3.5 py-2 font-mono text-[11.5px] font-medium tracking-[0.08em] transition sm:flex-none " +
                    (tab === t ? "bg-white text-obsidian" : "text-slate hover:text-white")
                  }
                >
                  {t}
                </button>
              ))}
            </div>
            <p className="font-mono text-xs text-slate">Wallet {shortAddr(publicKey.toBase58())}</p>
          </div>

          {loading ? (
            <Skeleton className="h-44" />
          ) : error ? (
            <EmptyState icon={Layers} title="Couldn't load claims" description={error} actionLabel="Explore series" actionHref="/explore" />
          ) : claims.length === 0 ? (
            <EmptyState
              icon={Layers}
              title={tab === "ALL" ? "No claims in this wallet" : "No " + tab.toLowerCase() + " claims"}
              description="Claims you hold will appear here once they're issued and indexed."
              actionLabel="Explore series"
              actionHref="/explore"
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {claims.map((c) => (
                <Link key={c.claimPda} href={"/assets/" + c.series?.seriesPda} className="card card-hover block p-5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-lavender">{c.series?.symbol}</span>
                    <StatusBadge dot>{c.status}</StatusBadge>
                  </div>
                  <p className="mt-3 text-[15px] font-semibold text-white">{c.series?.name}</p>
                  <div className="mt-4 border-t border-line pt-3">
                    <p className="text-xs text-slate">Amount</p>
                    <p className="mt-0.5 font-mono text-xl tabular-nums text-white">{formatUnits(c.amount)}</p>
                    <p className="mt-2 text-[12px] text-slate">Open the series to transfer, redeem, or refund →</p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
