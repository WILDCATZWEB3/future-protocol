"use client";

import React, { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { apiFetch, formatUnits, shortAddr } from "@/lib/api";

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
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Marketplace</h1>
        <p className="mt-1 text-sm text-silver/70">
          Secondary discovery for transferable FSA-1 claims.
        </p>
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-lavender/30 bg-lavender/10 p-4 text-xs text-silver">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-lavender" />
        <p>
          {note ||
            "Atomic onchain order-book escrow is scheduled for v2 and is currently unavailable. Only real indexed listings are shown; direct wallet-to-wallet claim transfers execute onchain via future_core::transfer_claim."}
        </p>
      </div>

      {listings.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-surface p-12 text-center text-sm text-silver/70">
          No active transferable claim listings indexed.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {listings.map((l) => (
            <div key={l.id} className="rounded-xl border border-white/10 bg-surface p-5 space-y-2 text-xs">
              <p className="font-medium text-white">{l.series?.name}</p>
              <p className="font-mono text-silver/70">Seller: {shortAddr(l.seller)}</p>
              <p className="font-mono text-white">Amount: {formatUnits(l.amount)}</p>
              <p className="font-mono text-lavender">Ask: {formatUnits(l.priceAmount)}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
