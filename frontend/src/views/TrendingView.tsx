"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useResource, useStream } from "@/lib/hooks";
import { Disclaimer } from "@/components/Disclaimer";
import { TokenFeed } from "@/components/TokenList";
import { Badge, PageHeader, Panel } from "@/components/ui";

const LABELS: Record<string, string> = { uniqueTraders: "Unique traders", volume: "Adjusted volume", activity: "Activity", sustained: "Sustained activity", holderGrowth: "Holder growth", liquidity: "Liquidity", momentum: "Price momentum" };

export function TrendingView() {
  const [page, setPage] = useState(1);
  const res = useResource((s) => api.trending({ page, limit: 20 }, s), [page], { interval: 60_000 });
  useStream(() => res.reload());
  const weights = res.data?.weights;
  return (
    <div className="container-x">
      <PageHeader eyebrow="Rankings" title="Trending" description="Tokens with the strongest mix of independent traders, volume and sustained activity." action={<Badge tone="accent">Period: last 24 hours</Badge>} />
      <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_260px]">
        <div className="min-w-0 space-y-3">
          <Panel bodyClassName="">
            <TokenFeed res={res} ranked onPage={setPage} metric={{ label: "Score", value: (t) => t.trendingScore.toFixed(1) }}
              empty="Nothing is trending right now. A token needs at least two independent traders in the last 24 hours." />
          </Panel>
          <Disclaimer />
        </div>
        <Panel title="How the score works" className="self-start">
          {weights ? (
            <ul className="space-y-2">
              {Object.entries(weights).map(([k, v]) => (
                <li key={k} className="text-xs">
                  <div className="flex justify-between"><span className="text-silver">{LABELS[k] ?? k}</span><span className="num text-muted">{Math.round(v * 100)}%</span></div>
                  <div className="mt-1 h-1 bg-raised"><div className="h-1 bg-accent-strong" style={{ width: v * 100 * 3 + "%" }} /></div>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-muted">Loading weights…</p>}
          <p className="mt-4 text-xs text-muted">Each wallet's volume is capped at 2 SOL, round-trip volume is discounted by 75%, and dust trades and the creator's own trades don't count.</p>
        </Panel>
      </div>
    </div>
  );
}
