"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, formatUnits, shortAddr } from "@/lib/api";

export default function VaultsPage() {
  const [vaults, setVaults] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ data: any[] }>("/vaults")
      .then((res) => setVaults(res.data))
      .catch(() => setVaults([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Collateral Vaults</h1>
        <p className="mt-1 text-sm text-silver/70">
          Program-controlled SPL Token vaults backing Type A FSA-1 series.
        </p>
      </div>

      {loading ? (
        <div className="h-48 animate-pulse rounded-xl border border-white/10 bg-surface" />
      ) : vaults.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-surface p-10 text-center text-sm text-silver/70">
          No indexed collateral vaults yet.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/10 bg-surface">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-silver/60">
              <tr>
                <th className="p-4">Series</th>
                <th className="p-4">Vault PDA</th>
                <th className="p-4">Deposited</th>
                <th className="p-4">Reserved</th>
                <th className="p-4">Redeemed</th>
                <th className="p-4">Refunded</th>
                <th className="p-4">Backing Ratio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 font-mono">
              {vaults.map((v) => (
                <tr key={v.vaultPda} className="hover:bg-white/[0.02]">
                  <td className="p-4 font-sans">
                    <Link href={`/assets/${v.series?.seriesPda}`} className="text-white hover:text-lavender">
                      {v.series?.name}
                    </Link>
                  </td>
                  <td className="p-4 text-silver">{shortAddr(v.vaultPda)}</td>
                  <td className="p-4 text-white">{formatUnits(v.depositedAmount)}</td>
                  <td className="p-4 text-emerald-400">{formatUnits(v.reservedAmount)}</td>
                  <td className="p-4 text-silver">{formatUnits(v.redeemedAmount)}</td>
                  <td className="p-4 text-silver">{formatUnits(v.refundedAmount)}</td>
                  <td className="p-4 text-lavender">{(v.backingRatioBps / 100).toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
