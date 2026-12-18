"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Landmark, ShieldCheck } from "lucide-react";
import { apiFetch, formatUnits, shortAddr } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { CopyAddress } from "@/components/CopyAddress";
import { EmptyState, Skeleton, Notice } from "@/components/EmptyState";
import { StatCard } from "@/components/StatCard";

export default function VaultsPage() {
  const [vaults, setVaults] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ data: any[] }>("/vaults")
      .then((res) => setVaults(res.data))
      .catch(() => setError("Couldn't load vaults from the API. It may be waking up; try again in a few seconds."))
      .finally(() => setLoading(false));
  }, []);

  const sum = (k: string) => vaults.reduce((acc, v) => acc + BigInt(String(v[k] ?? "0").replace(/[^0-9]/g, "") || "0"), 0n);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Collateral"
        title="Collateral Vaults"
        description="Program-controlled SPL token vaults that back Type A FSA-1 series. Each vault is a PDA, so only the program can release funds."
      />

      <Notice icon={ShieldCheck} tone="emerald">
        Backing invariant: a backed series can&apos;t activate until its vault holds collateral covering 100% of
        outstanding claims.
      </Notice>

      {!loading && vaults.length > 0 && (
        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          <StatCard label="Vaults" value={vaults.length} icon={Landmark} />
          <StatCard label="Total deposited" value={formatUnits(sum("depositedAmount").toString())} />
          <StatCard label="Total reserved" value={formatUnits(sum("reservedAmount").toString())} />
        </div>
      )}

      {loading ? (
        <Skeleton className="h-56" />
      ) : error ? (
        <EmptyState icon={Landmark} title="Couldn't load vaults" description={error} actionLabel="Explore series" actionHref="/explore" />
      ) : vaults.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No collateral vaults yet"
          description="Vaults appear here once a backed series is created and funded on Devnet."
          actionLabel="Create a backed series"
          actionHref="/create"
          secondaryLabel="Explore series"
          secondaryHref="/explore"
        />
      ) : (
        <>
          {/* Desktop table */}
          <div className="card hidden overflow-hidden md:block">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-line bg-panel/40 font-mono text-[11px] uppercase tracking-[0.12em] text-slate">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Series</th>
                  <th className="px-5 py-3.5 font-medium">Vault PDA</th>
                  <th className="px-5 py-3.5 text-right font-medium">Deposited</th>
                  <th className="px-5 py-3.5 text-right font-medium">Reserved</th>
                  <th className="px-5 py-3.5 text-right font-medium">Redeemed</th>
                  <th className="px-5 py-3.5 text-right font-medium">Refunded</th>
                  <th className="px-5 py-3.5 text-right font-medium">Backing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {vaults.map((v) => (
                  <tr key={v.vaultPda} className="transition hover:bg-white/[0.02]">
                    <td className="px-5 py-4">
                      <Link href={"/assets/" + v.series?.seriesPda} className="font-medium text-white hover:text-lavender">
                        {v.series?.name ?? "—"}
                      </Link>
                    </td>
                    <td className="px-5 py-4"><CopyAddress value={v.vaultPda} /></td>
                    <td className="px-5 py-4 text-right font-mono tabular-nums text-white">{formatUnits(v.depositedAmount)}</td>
                    <td className="px-5 py-4 text-right font-mono tabular-nums text-emerald-300">{formatUnits(v.reservedAmount)}</td>
                    <td className="px-5 py-4 text-right font-mono tabular-nums text-silver">{formatUnits(v.redeemedAmount)}</td>
                    <td className="px-5 py-4 text-right font-mono tabular-nums text-silver">{formatUnits(v.refundedAmount)}</td>
                    <td className="px-5 py-4 text-right font-mono tabular-nums text-lavender">
                      {((v.backingRatioBps ?? 0) / 100).toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="grid gap-3 md:hidden">
            {vaults.map((v) => (
              <Link key={v.vaultPda} href={"/assets/" + v.series?.seriesPda} className="card card-hover block p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold text-white">{v.series?.name ?? "—"}</p>
                    <div className="mt-1"><CopyAddress value={v.vaultPda} /></div>
                  </div>
                  <span className="font-mono text-sm tabular-nums text-lavender">
                    {((v.backingRatioBps ?? 0) / 100).toFixed(2)}%
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3 text-xs">
                  {[
                    ["Deposited", v.depositedAmount, "text-white"],
                    ["Reserved", v.reservedAmount, "text-emerald-300"],
                    ["Redeemed", v.redeemedAmount, "text-silver"],
                    ["Refunded", v.refundedAmount, "text-silver"],
                  ].map(([l, val, cls]) => (
                    <div key={String(l)}>
                      <p className="text-slate">{l}</p>
                      <p className={"mt-0.5 font-mono tabular-nums " + cls}>{formatUnits(val as string)}</p>
                    </div>
                  ))}
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
