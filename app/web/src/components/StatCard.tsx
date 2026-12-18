import React from "react";
import type { LucideIcon } from "lucide-react";

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  loading = false,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: LucideIcon;
  loading?: boolean;
}) {
  return (
    <div className="card relative overflow-hidden p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12px] font-medium leading-snug text-slate sm:text-[13px]">{label}</p>
        {Icon && (
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/[0.07] bg-panel text-lavender">
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      {loading ? (
        <div className="mt-3 h-8 w-20 animate-pulse rounded-md bg-white/[0.06]" />
      ) : (
        <p className="mt-3 truncate font-mono text-2xl font-semibold tabular-nums text-white sm:text-[28px]">
          {value}
        </p>
      )}
      {hint && <p className="mt-1.5 text-[11.5px] text-slate/80">{hint}</p>}
    </div>
  );
}
