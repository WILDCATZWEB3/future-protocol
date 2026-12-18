import React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { formatUnits, shortAddr } from "@/lib/api";
import { StatusBadge } from "./StatusBadge";

export function SeriesCard({ s }: { s: any }) {
  const backed = s.assetType === "BACKED";
  return (
    <Link
      href={`/assets/${s.seriesPda}`}
      className="card card-hover group flex min-w-0 flex-col p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[11.5px] uppercase tracking-[0.08em] text-slate">{s.symbol}</p>
          <h3 className="mt-1 truncate text-[16px] font-semibold text-white">{s.name}</h3>
        </div>
        <StatusBadge dot>{s.status}</StatusBadge>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 text-xs">
        <div>
          <p className="text-slate">Class</p>
          <p className="mt-1 font-medium text-silver">{backed ? "Backed" : "Conditional"}</p>
        </div>
        <div>
          <p className="text-slate">Supply</p>
          <p className="mt-1 font-mono tabular-nums text-white">
            {formatUnits(s.outstandingSupply ?? s.totalSupply)}
            {s.outstandingSupply !== undefined && s.totalSupply !== undefined && (
              <span className="text-slate"> / {formatUnits(s.totalSupply)}</span>
            )}
          </p>
        </div>
        <div>
          <p className="text-slate">Issuer</p>
          <p className="mt-1 font-mono text-silver">{shortAddr(s.issuer)}</p>
        </div>
        <div>
          <p className="text-slate">Expiry slot</p>
          <p className="mt-1 font-mono tabular-nums text-silver">{s.expirySlot ?? "—"}</p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-end text-xs font-medium text-slate transition group-hover:text-white">
        View series <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
      </div>
    </Link>
  );
}
