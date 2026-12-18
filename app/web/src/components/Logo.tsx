import React from "react";
import Link from "next/link";

/** Orbital Portal mark: two opposing tapered arcs. Pure symbol, no text. */
export const ORBITAL_PATH =
  "M 24 76 C 52 20, 138 12, 176 48 C 186 60, 188 84, 176 106 C 172 74, 130 42, 84 52 C 58 58, 38 68, 24 76 Z";

export function LogoMark({
  className = "h-7 w-7",
  title,
}: {
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox="0 0 200 200"
      className={`shrink-0 select-none ${className}`}
      fill="currentColor"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
    >
      <path d={ORBITAL_PATH} />
      <path d={ORBITAL_PATH} transform="rotate(180 100 100)" />
    </svg>
  );
}

export function Logo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const mark = size === "lg" ? "h-9 w-9" : size === "sm" ? "h-7 w-7" : "h-8 w-8";
  const text = size === "lg" ? "text-[17px]" : "text-[15px]";
  return (
    <Link href="/" className="inline-flex shrink-0 items-center gap-2.5 text-white" aria-label="FUTURE Protocol home">
      <LogoMark className={`${mark} text-white`} />
      <span className={`font-display font-semibold tracking-[0.14em] ${text}`}>FUTURE</span>
    </Link>
  );
}
