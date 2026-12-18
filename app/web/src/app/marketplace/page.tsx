"use client";

import React, { useEffect, useState } from "react";

import { Info, Store, ArrowLeftRight } from "lucide-react";
import { apiFetch, formatUnits, shortAddr } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, Notice } from "@/components/EmptyState";
import { StatusBadge } from "@/components/StatusBadge";

export default function MarketplacePage() {
  const [listings, setListings] = useState<any[]>([]);
  const [note, setNote] = useState<string>("");

  useEffect(() => {
    apiFetch<{ data: any[]; note?: string }>("/marketplace/listings")
      .then((res) => {
        setListings(res.data);
        if (res.note) setNote(res.note);
      })
      .catch(() => setListings([]));
  }, []);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Secondary market"
        title="Marketplace"
        description="Discover transferable FSA-1 claims listed by other holders."
        actions={<StatusBadge tone="violet">Order book · v2</StatusBadge>}
      />

      <Notice icon={Info}>
        {note ||
          "Atomic onchain order-book escrow is planned for v2 and isn't available yet. Only real indexed listings appear here. Direct wallet-to-wallet claim transfers already work onchain through future_core::transfer_claim."}
      </Notice>

      {listings.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No active listings"
          description="No transferable claim listings have been indexed. In the meantime, holders can transfer claims directly between wallets."
          actionLabel="View my assets"
          actionHref="/my-assets"
          secondaryLabel="Explore series"
          secondaryHref="/explore"
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {listings.map((l) => (
            <div key={l.id} className="card card-hover p-5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[15px] font-semibold text-white">{l.series?.name}</p>
                <ArrowLeftRight className="h-4 w-4 text-lavender" />
              </div>
              <p className="mt-1 font-mono text-xs text-slate">Seller {shortAddr(l.seller)}</p>
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3 text-xs">
                <div>
                  <p className="text-slate">Amount</p>
                  <p className="mt-0.5 font-mono tabular-nums text-white">{formatUnits(l.amount)}</p>
                </div>
                <div>
                  <p className="text-slate">Ask</p>
                  <p className="mt-0.5 font-mono tabular-nums text-lavender">{formatUnits(l.priceAmount)}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="card grid gap-6 p-6 sm:grid-cols-3 sm:p-8">
        {[
          ["01", "Hold a claim", "Claims from transferable series live in your wallet as tokens."],
          ["02", "Transfer directly", "Send a claim to another wallet with transfer_claim. The transfer settles atomically."],
          ["03", "Escrow comes in v2", "Listed orders with onchain escrow are on the roadmap and clearly marked until they ship."],
        ].map(([n, t, d]) => (
          <div key={n}>
            <p className="font-mono text-xs text-lavender">{n}</p>
            <h3 className="mt-2 text-base font-semibold text-white">{t}</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-slate">{d}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
