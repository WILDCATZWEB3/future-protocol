import React from "react";
import Link from "next/link";
import { Inbox, type LucideIcon } from "lucide-react";

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  actionLabel,
  actionHref,
  secondaryLabel,
  secondaryHref,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  actionLabel?: string;
  actionHref?: string;
  secondaryLabel?: string;
  secondaryHref?: string;
}) {
  return (
    <div className="card relative overflow-hidden px-6 py-12 text-center sm:py-16">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-40"
        style={{ background: "radial-gradient(24rem 10rem at 50% 0%, rgba(139,92,246,0.14), transparent 70%)" }}
        aria-hidden="true"
      />
      <div className="relative mx-auto flex max-w-md flex-col items-center">
        <span className="grid h-14 w-14 place-items-center rounded-2xl border border-lavender/20 bg-lavender/10 text-lavender shadow-glow">
          <Icon className="h-6 w-6" />
        </span>
        <h3 className="mt-5 text-lg font-semibold text-white">{title}</h3>
        {description && <p className="mt-2 text-sm leading-relaxed text-slate">{description}</p>}
        {(actionHref || secondaryHref) && (
          <div className="mt-6 flex w-full flex-col justify-center gap-2.5 sm:w-auto sm:flex-row">
            {actionHref && actionLabel && (
              <Link href={actionHref} className="btn-primary btn-sm">
                {actionLabel}
              </Link>
            )}
            {secondaryHref && secondaryLabel && (
              <Link href={secondaryHref} className="btn-secondary btn-sm">
                {secondaryLabel}
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function Skeleton({ className = "h-40" }: { className?: string }) {
  return <div className={`animate-pulse rounded-2xl border border-white/[0.06] bg-surface ${className}`} />;
}

export function Notice({
  tone = "violet",
  icon: Icon,
  children,
}: {
  tone?: "violet" | "amber" | "red" | "emerald";
  icon?: LucideIcon;
  children: React.ReactNode;
}) {
  const tones = {
    violet: "border-lavender/25 bg-lavender/[0.08] text-silver",
    amber: "border-amber-400/25 bg-amber-400/[0.08] text-amber-100",
    red: "border-red-400/25 bg-red-400/[0.08] text-red-100",
    emerald: "border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-100",
  };
  const iconTones = { violet: "text-lavender", amber: "text-amber-300", red: "text-red-300", emerald: "text-emerald-300" };
  return (
    <div className={`flex items-start gap-3 rounded-2xl border p-4 text-[13px] leading-relaxed ${tones[tone]}`}>
      {Icon && <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconTones[tone]}`} />}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
