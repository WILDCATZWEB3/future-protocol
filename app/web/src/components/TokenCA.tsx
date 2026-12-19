"use client";

import React, { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";

export const FUTURE_TOKEN_CA = "G5sLtUWSwa5NwRMrU9kXjFcQ4DWRx5uWNB2Eq7ELpump";
export const FUTURE_SOLSCAN_URL = `https://solscan.io/token/${FUTURE_TOKEN_CA}`;
export const FUTURE_PUMPFUN_URL = `https://pump.fun/coin/${FUTURE_TOKEN_CA}`;

export function TokenCA({ className = "" }: { className?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(FUTURE_TOKEN_CA);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = FUTURE_TOKEN_CA;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div
      className={`w-full max-w-xl min-w-0 rounded-[6px] border border-line bg-white/[0.02] px-3.5 py-3 ${className}`}
      data-testid="future-token-ca"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-slate">
          <span className="h-1.5 w-1.5 rounded-[1px] bg-emerald-400" aria-hidden="true" />
          <span className="text-silver">$FUTURE</span> CA
        </p>
        <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] uppercase tracking-[0.1em]">
          <a
            href={FUTURE_SOLSCAN_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View the $FUTURE token on Solscan"
            className="inline-flex items-center gap-1 text-slate transition hover:text-white"
          >
            Solscan <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
          <a
            href={FUTURE_PUMPFUN_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View the $FUTURE token on Pump.fun"
            className="inline-flex items-center gap-1 text-slate transition hover:text-white"
          >
            Pump.fun <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      </div>
      <div className="mt-2 flex min-w-0 items-center gap-2">
        <code className="min-w-0 flex-1 break-all font-mono text-[12px] leading-relaxed text-white sm:text-[13px]">
          {FUTURE_TOKEN_CA}
        </code>
        <button
          type="button"
          onClick={copy}
          aria-label={copied ? "Copied $FUTURE contract address" : "Copy $FUTURE contract address"}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[5px] border px-2.5 font-mono text-[11px] uppercase tracking-[0.1em] transition ${
            copied
              ? "border-emerald-400/40 text-emerald-400"
              : "border-line text-slate hover:border-[#3a3f48] hover:text-white"
          }`}
        >
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
    </div>
  );
}
