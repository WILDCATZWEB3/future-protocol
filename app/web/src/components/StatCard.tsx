import React from "react";
import type { LucideIcon } from "lucide-react";

export function StatCard({
  label,
  value,
  hint,
  loading = false,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: LucideIcon;
  loading?: boolean;
}) {
  return (
    <div className="border-l border-line px-4 py-1 sm:px-5">
      <p className="text-[12px] font-medium leading-snug text-slate sm:text-[13px]">{label}</p>
      {loading ? (
        <div className="mt-3 h-8 w-20 animate-pulse rounded-sm bg-white/[0.06]" />
      ) : (
        <p className="mt-2 truncate font-mono text-2xl font-medium tabular-nums text-white sm:text-[28px]">
          {value}
        </p>
      )}
      {hint && <p className="mt-1.5 text-[11.5px] text-slate/80">{hint}</p>}
    </div>
  );
}
