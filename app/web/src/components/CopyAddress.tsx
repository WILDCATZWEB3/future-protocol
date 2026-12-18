"use client";

import React, { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { explorerAccountUrl, shortAddr } from "@/lib/api";
import { useNetwork } from "./WalletContextProvider";

export function CopyAddress({
  value,
  label,
  full = false,
  responsive = false,
  explorer = true,
  className = "",
}: {
  value: string;
  label?: string;
  full?: boolean;
  responsive?: boolean;
  explorer?: boolean;
  className?: string;
}) {
  const { network } = useNetwork();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div
      className={`flex min-w-0 items-center gap-2 rounded-xl border border-white/[0.07] bg-obsidian/60 px-3 py-2 ${className}`}
    >
      {label && (
        <span className="shrink-0 font-mono text-[11px] uppercase tracking-wider text-slate">{label}</span>
      )}
      <span
        className={`min-w-0 flex-1 font-mono text-xs text-silver ${full ? "break-all" : "truncate"}`}
        title={value}
      >
        {responsive ? (
          <>
            <span className="sm:hidden">{shortAddr(value)}</span>
            <span className="hidden break-all sm:inline">{value}</span>
          </>
        ) : full ? (
          value
        ) : (
          shortAddr(value)
        )}
      </span>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy address"}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate transition hover:bg-white/[0.06] hover:text-white"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
      {explorer && (
        <a
          href={explorerAccountUrl(value, network)}
          target="_blank"
          rel="noreferrer"
          aria-label="View on Solana Explorer"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate transition hover:bg-white/[0.06] hover:text-white"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      )}
    </div>
  );
}
