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
    <div className="rounded-md border border-dashed border-line px-6 py-12 sm:px-10 sm:py-14">
      <div className="flex max-w-lg flex-col items-start">
        <Icon className="h-5 w-5 text-slate" strokeWidth={1.5} />
        <h3 className="mt-4 text-lg font-semibold text-white">{title}</h3>
        {description && <p className="mt-2 text-sm leading-relaxed text-slate">{description}</p>}
        {(actionHref || secondaryHref) && (
          <div className="mt-6 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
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
  return <div className={`animate-pulse rounded-md border border-line bg-surface ${className}`} />;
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
    violet: "border-line bg-surface text-silver",
    amber: "border-amber-400/25 bg-amber-400/[0.05] text-amber-100",
    red: "border-red-400/25 bg-red-400/[0.05] text-red-100",
    emerald: "border-emerald-400/25 bg-emerald-400/[0.05] text-emerald-100",
  };
  const iconTones = { violet: "text-slate", amber: "text-amber-300", red: "text-red-300", emerald: "text-emerald-300" };
  return (
    <div className={`flex items-start gap-3 rounded-md border p-4 text-[13px] leading-relaxed ${tones[tone]}`}>
      {Icon && <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconTones[tone]}`} />}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
