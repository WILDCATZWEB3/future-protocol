import React from "react";
import Link from "next/link";
import { ArrowUpRight, ShieldCheck, ShieldAlert } from "lucide-react";
import { formatUnits, shortAddr } from "@/lib/api";
import { StatusBadge } from "./StatusBadge";

export function SeriesCard({ s }: { s: any }) {
  const backed = s.assetType === "BACKED";
  return (
    <Link
      href={`/assets/${s.seriesPda}`}
      className="card card-hover group flex flex-col p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-lavender/20 bg-lavender/10 font-mono text-[11px] font-semibold text-lavender">
            {(s.symbol ?? "FSA").slice(0, 4)}
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-[15px] font-semibold text-white">{s.name}</h3>
            <p className="font-mono text-[11.5px] text-slate">{s.symbol}</p>
          </div>
        </div>
        <StatusBadge dot>{s.status}</StatusBadge>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-4 text-xs">
        <div>
          <p className="text-slate">Class</p>
          <p className={`mt-1 inline-flex items-center gap-1 font-medium ${backed ? "text-emerald-300" : "text-amber-300"}`}>
            {backed ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
            {backed ? "Backed" : "Conditional"}
          </p>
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

      <div className="mt-4 flex items-center justify-end text-xs font-medium text-lavender opacity-80 transition group-hover:opacity-100">
        View series <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
      </div>
    </Link>
  );
}
