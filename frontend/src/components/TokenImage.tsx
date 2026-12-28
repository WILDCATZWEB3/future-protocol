"use client";
import { useState } from "react";
import { safeUrl } from "@/lib/format";

export function TokenImage({ src, ticker, size = 32, round }: { src: string | null | undefined; ticker: string; size?: number; round?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const url = src && (src.startsWith("data:image/") || src.startsWith("blob:")) ? src : safeUrl(src);
  const style = { width: size, height: size };
  const radius = round ? "rounded-full" : "rounded-[4px]";
  if (url && failed !== url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt={ticker} style={style} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(url)} className={radius + " shrink-0 border border-line bg-surface object-cover"} />;
  }
  return (
    <span aria-hidden style={{ ...style, fontSize: Math.max(9, size * 0.34) }} className={radius + " inline-flex shrink-0 items-center justify-center border border-line-strong bg-raised font-mono font-semibold text-silver"}>
      {ticker.replace(/TURE$/, "").slice(0, 2) || "F"}
    </span>
  );
}
