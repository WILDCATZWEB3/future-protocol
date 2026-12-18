"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { apiFetch, formatUnits } from "@/lib/api";

export default function MyAssetsPage() {
  const { publicKey } = useWallet();
  const [claims, setClaims] = useState<any[]>([]);
  const [tab, setTab] = useState<"ALL" | "ACTIVE" | "REDEEMED" | "EXPIRED">("ALL");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!publicKey) {
      setClaims([]);
      return;
    }
    setLoading(true);
    const statusParam = tab === "ALL" ? "" : `&status=${tab}`;
    apiFetch<{ data: any[] }>(`/claims?owner=${publicKey.toBase58()}${statusParam}`)
      .then((res) => setClaims(res.data))
      .catch(() => setClaims([]))
      .finally(() => setLoading(false));
  }, [publicKey, tab]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">My Assets</h1>
        <p className="mt-1 text-sm text-silver/70">
          Your indexed FSA-1 claims across active, redeemable, and expired series.
        </p>
      </div>

      {!publicKey ? (
        <div className="rounded-xl border border-white/10 bg-surface p-10 text-center text-sm text-silver">
          Connect Phantom or Solflare to view your FSA-1 claims.
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            {(["ALL", "ACTIVE", "REDEEMED", "EXPIRED"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === t
                    ? "bg-white text-obsidian"
                    : "border border-white/10 bg-surface text-silver hover:text-white"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="h-40 animate-pulse rounded-xl border border-white/10 bg-surface" />
          ) : claims.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-surface p-10 text-center text-sm text-silver/70">
              No claims found for this wallet.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {claims.map((c) => (
                <Link
                  key={c.claimPda}
                  href={`/assets/${c.series?.seriesPda}`}
                  className="rounded-xl border border-white/10 bg-surface p-5 hover:border-lavender/40"
                >
                  <div className="flex justify-between text-xs">
                    <span className="font-mono text-lavender">{c.series?.symbol}</span>
                    <span className="text-silver">{c.status}</span>
                  </div>
                  <p className="mt-2 font-medium text-white">{c.series?.name}</p>
                  <p className="mt-3 font-mono text-sm text-white">
                    Amount: {formatUnits(c.amount)}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
