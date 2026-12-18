"use client";

import React, { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { Check, ChevronDown, Copy, ExternalLink, Loader2 } from "lucide-react";
import { useNetwork } from "./WalletContextProvider";
import { explorerTxUrl, shortAddr } from "@/lib/api";
import { humanTxError } from "@/lib/txErrors";

export const DEVNET_COLLATERAL_MINT = "FHffKpXJAdufb6jbDNa3LSeZveb5Cjr8Miz8uz2LM9tS";
const LOW_BALANCE = 0.5;
const INTERACTIVE = ["/create", "/vaults", "/marketplace", "/my-assets", "/assets"];

type AirdropState = "idle" | "requesting" | "confirming" | "done" | "failed";

function CopyInline({ value, label }: { value: string; label: string }) {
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
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1.5 rounded-[5px] border border-line bg-[#0b0c0f] px-2 py-1 font-mono text-[11.5px] text-silver transition hover:border-[#3a3f48] hover:text-white"
      aria-label={`Copy ${label}`}
    >
      <span className="break-all text-left">{value}</span>
      {copied ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 shrink-0 text-slate" />}
    </button>
  );
}

export function DevnetHelper() {
  const pathname = usePathname();
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();
  const { network } = useNetwork();

  const [balance, setBalance] = useState<number | null>(null);
  const [balanceError, setBalanceError] = useState(false);
  const [open, setOpen] = useState(false);
  const [airdrop, setAirdrop] = useState<AirdropState>("idle");
  const [airdropSig, setAirdropSig] = useState<string | null>(null);
  const [airdropError, setAirdropError] = useState<string | null>(null);

  const show = INTERACTIVE.some((p) => pathname === p || pathname.startsWith(p + "/"));

  const refreshBalance = useCallback(async () => {
    if (!publicKey) {
      setBalance(null);
      return;
    }
    try {
      const lamports = await connection.getBalance(publicKey, "confirmed");
      setBalance(lamports / LAMPORTS_PER_SOL);
      setBalanceError(false);
    } catch {
      setBalanceError(true);
    }
  }, [connection, publicKey]);

  useEffect(() => {
    setAirdrop("idle");
    setAirdropSig(null);
    setAirdropError(null);
    refreshBalance();
    if (!publicKey) return;
    const id = setInterval(refreshBalance, 20000);
    const sub = connection.onAccountChange(publicKey, (info) => setBalance(info.lamports / LAMPORTS_PER_SOL), "confirmed");
    return () => {
      clearInterval(id);
      connection.removeAccountChangeListener(sub).catch(() => {});
    };
  }, [connection, publicKey, refreshBalance]);

  if (!show) return null;

  const low = connected && balance !== null && balance < LOW_BALANCE;
  const busy = airdrop === "requesting" || airdrop === "confirming";
  const expanded = open || low || airdrop === "failed";
  const networkLabel = network === "devnet" ? "Solana Devnet" : network === "localnet" ? "Local validator" : `Solana ${network}`;

  async function requestAirdrop() {
    if (!publicKey) return;
    setAirdropError(null);
    setAirdropSig(null);
    setAirdrop("requesting");
    try {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const sig = await connection.requestAirdrop(publicKey, LAMPORTS_PER_SOL);
      setAirdropSig(sig);
      setAirdrop("confirming");
      const res = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
      if (res.value.err) throw new Error("The airdrop transaction failed onchain.");
      setAirdrop("done");
      await refreshBalance();
    } catch (err) {
      const msg = humanTxError(err);
      const raw = String((err as any)?.message ?? err).toLowerCase();
      const limited =
        raw.includes("429") ||
        raw.includes("rate") ||
        raw.includes("limit") ||
        raw.includes("faucet") ||
        raw.includes("airdrop");
      setAirdropError(
        limited
          ? "The Devnet faucet rate-limited this request. Use faucet.solana.com with your wallet address below, then refresh your balance."
          : msg
      );
      setAirdrop("failed");
    }
  }

  return (
    <div className="border-b border-line bg-obsidian">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex min-h-[40px] flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1.5 text-[12.5px]">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-slate">
              <span className="h-1.5 w-1.5 rounded-[1px] bg-emerald-400" />
              {networkLabel}
            </span>
            <span className="h-3.5 w-px bg-line" aria-hidden="true" />
            {!connected ? (
              <span className="text-slate">Connect a wallet to check your Devnet SOL balance.</span>
            ) : balanceError ? (
              <span className="text-slate">Balance unavailable. Retrying…</span>
            ) : (
              <span className="text-silver">
                Balance{" "}
                <span className="font-mono tabular-nums text-white">
                  {balance === null ? "…" : balance.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 4 })}
                </span>{" "}
                SOL
                {low && <span className="ml-2 text-amber-300">Low for transactions</span>}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 text-[12.5px] text-slate transition hover:text-white"
          >
            Devnet setup
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
          </button>
        </div>

        {expanded && (
          <div className="grid gap-4 border-t border-line py-4 md:grid-cols-3">
            <div className="space-y-2.5">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-slate">01 · Devnet SOL</p>
              {connected && publicKey ? (
                <>
                  <button
                    type="button"
                    onClick={requestAirdrop}
                    disabled={busy || network !== "devnet"}
                    className="btn-secondary btn-sm w-full sm:w-auto"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {airdrop === "requesting"
                      ? "Requesting…"
                      : airdrop === "confirming"
                        ? "Confirming on Devnet…"
                        : "Request 1 Devnet SOL"}
                  </button>
                  {network !== "devnet" && (
                    <p className="text-[12px] text-amber-300">Airdrops are only available on Devnet. Switch the cluster in Settings.</p>
                  )}
                  {airdrop === "done" && (
                    <p className="text-[12px] text-emerald-300">
                      1 Devnet SOL received.{" "}
                      {airdropSig && (
                        <a href={explorerTxUrl(airdropSig, "devnet")} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-white underline">
                          View transaction <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </p>
                  )}
                  {airdrop === "failed" && airdropError && (
                    <div className="space-y-1.5 text-[12px] text-red-200">
                      <p>{airdropError}</p>
                      <p className="text-slate">
                        Your address: <span className="font-mono text-silver">{shortAddr(publicKey.toBase58())}</span>
                      </p>
                      <CopyInline value={publicKey.toBase58()} label="wallet address" />
                      <a
                        href="https://faucet.solana.com/"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-white underline"
                      >
                        Open faucet.solana.com <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-[12.5px] leading-relaxed text-slate">Connect Phantom or Solflare to request free Devnet SOL for fees.</p>
              )}
            </div>

            <div className="space-y-2.5">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-slate">02 · Wallet network</p>
              <p className="text-[12.5px] leading-relaxed text-slate">
                Your wallet must be on Devnet too. In Phantom or Solflare, open{" "}
                <span className="text-silver">Settings → Developer Settings → Testnet Mode</span>, then choose{" "}
                <span className="text-silver">Solana Devnet</span>.
              </p>
            </div>

            <div className="space-y-2.5">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-slate">03 · Test collateral mint</p>
              <p className="text-[12.5px] leading-relaxed text-slate">
                Use this Devnet SPL mint as the collateral mint when creating a backed series.
              </p>
              <CopyInline value={DEVNET_COLLATERAL_MINT} label="test collateral mint" />
              <a
                href={`https://explorer.solana.com/address/${DEVNET_COLLATERAL_MINT}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-[12px] text-slate underline hover:text-white"
              >
                View mint on Explorer <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
