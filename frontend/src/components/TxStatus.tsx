"use client";
import { explorerUrl } from "@/lib/config";
import type { TxState } from "@/lib/chain";
import { shortAddress } from "@/lib/format";
import { Notice, Spinner } from "./ui";

const META = {
  signing: { tone: "accent", title: "Waiting for your wallet" },
  pending: { tone: "warn", title: "Pending" },
  confirmed: { tone: "up", title: "Confirmed" },
  failed: { tone: "down", title: "Failed" },
  rejected: { tone: "neutral", title: "Rejected" },
} as const;

export function TxStatusView({ state, success }: { state: TxState; success?: string }) {
  if (state.status === "idle") return null;
  const m = META[state.status];
  const busy = state.status === "signing" || state.status === "pending";
  const body = state.status === "signing" ? "Approve the transaction in your wallet."
    : state.status === "pending" ? state.message ?? "Submitted. Waiting for on-chain confirmation."
    : state.status === "confirmed" ? success ?? "Verified on chain." : state.message;
  return (
    <Notice tone={m.tone} title={<span className="flex items-center gap-2">{busy && <Spinner className="size-3" />}{m.title}</span>}>
      <span data-testid="tx-status" data-status={state.status}>{body}</span>
      {state.signature && (
        <a href={explorerUrl("tx", state.signature)} target="_blank" rel="noopener noreferrer" className="num mt-1 block text-xs text-accent hover:underline">
          {shortAddress(state.signature, 8)} on Solana Explorer
        </a>
      )}
    </Notice>
  );
}
