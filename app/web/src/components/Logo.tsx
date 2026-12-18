import React from "react";
import Link from "next/link";

export function LogoMark({ className = "h-9 w-auto" }: { className?: string }) {
  return (
    <img
      src="/future-mark.png"
      alt=""
      aria-hidden="true"
      width={640}
      height={441}
      className={`logo-glow select-none object-contain ${className}`}
      draggable={false}
    />
  );
}

export function Logo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const mark = size === "lg" ? "h-12" : size === "sm" ? "h-7" : "h-9";
  const text = size === "lg" ? "text-lg" : "text-[15px]";
  return (
    <Link href="/" className="group inline-flex shrink-0 items-center gap-2.5" aria-label="FUTURE Protocol home">
      <LogoMark className={`${mark} w-auto transition group-hover:brightness-110`} />
      <span className="flex flex-col leading-none">
        <span className={`font-display font-semibold tracking-[0.2em] text-white ${text}`}>FUTURE</span>
        {size !== "sm" && (
          <span className="mt-1 hidden font-mono text-[9px] uppercase tracking-[0.24em] text-slate sm:block">
            Protocol
          </span>
        )}
      </span>
    </Link>
  );
}
