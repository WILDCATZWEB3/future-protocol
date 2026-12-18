import React from "react";

type Tone = "emerald" | "violet" | "amber" | "slate" | "red";

const TONES: Record<Tone, string> = {
  emerald: "border-emerald-400/20 text-emerald-300",
  violet: "border-line text-silver",
  amber: "border-amber-400/20 text-amber-300",
  slate: "border-line text-silver",
  red: "border-red-400/25 text-red-300",
};

const DOTS: Record<Tone, string> = {
  emerald: "bg-emerald-400",
  violet: "bg-silver",
  amber: "bg-amber-400",
  slate: "bg-slate",
  red: "bg-red-400",
};

export function toneForStatus(status?: string | null): Tone {
  const s = (status ?? "").toUpperCase();
  if (["ACTIVE", "VERIFIED", "SETTLED", "REDEEMED", "OK", "LIVE"].includes(s)) return "emerald";
  if (["DRAFT", "FUNDED", "PENDING", "IDLE"].includes(s)) return "violet";
  if (["EXPIRED", "PAUSED", "DEGRADED"].includes(s)) return "amber";
  if (["FAILED", "ERROR", "VOID"].includes(s)) return "red";
  return "slate";
}

export function StatusBadge({
  children,
  tone,
  dot = false,
  className = "",
}: {
  children: React.ReactNode;
  tone?: Tone;
  dot?: boolean;
  pulse?: boolean;
  className?: string;
}) {
  const t = tone ?? toneForStatus(typeof children === "string" ? children : undefined);
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[3px] border px-2 py-0.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.1em] ${TONES[t]} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-[1px] ${DOTS[t]}`} />}
      {children}
    </span>
  );
}
