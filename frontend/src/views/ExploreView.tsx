"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, FILTERS, isFilter, type Filter } from "@/lib/api";
import { formatSol, plural } from "@/lib/format";
import { useDebounced, useResource, useStream } from "@/lib/hooks";
import type { GraduationDestination, Token } from "@/lib/types";
import { TokenFeed } from "@/components/TokenList";
import { Icon, Input, LinkButton, PageHeader, Panel, Select, cx } from "@/components/ui";

const METRICS: Partial<Record<Filter, { label: string; value: (t: Token) => string }>> = {
  trending: { label: "Score", value: (t) => t.trendingScore.toFixed(1) },
  most_bought: { label: "Bought", value: (t) => formatSol(t.buyVolume) },
  most_sold: { label: "Sold", value: (t) => formatSol(t.sellVolume) },
};
const NOTES: Partial<Record<Filter, string>> = {
  trending: "Ranked by the composite trending score over the last 24 hours.",
  almost_graduating: "Active tokens with at least 75% of the bonding curve filled.",
  most_bought: "Ranked by all-time buy volume.",
  most_sold: "Ranked by all-time sell volume.",
  highest_volume: "Ranked by all-time trading volume.",
  recently_active: "Ordered by the most recent trade.",
};

export function ExploreView() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const f = params.get("filter");
  const filter: Filter = isFilter(f) ? f : "new";
  const q = (params.get("q") ?? "").slice(0, 64);
  const d = params.get("dex");
  const destination: GraduationDestination | "" = d === "Meteora" || d === "Raydium" ? d : "";
  const page = Math.max(1, Math.min(10_000, Number(params.get("page")) || 1));
  const [search, setSearch] = useState(q);
  const debounced = useDebounced(search.trim(), 350);

  const update = (next: Record<string, string | number | undefined>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) { if (v === undefined || v === "" || (k === "page" && v === 1) || (k === "filter" && v === "new")) sp.delete(k); else sp.set(k, String(v)); }
    const s = sp.toString();
    router.replace(path + (s ? "?" + s : ""), { scroll: false });
  };
  useEffect(() => { setSearch(q); }, [q]);
  useEffect(() => { if (debounced !== q && debounced === search.trim()) update({ q: debounced, page: 1 }); }, [debounced]); // eslint-disable-line react-hooks/exhaustive-deps

  const res = useResource((s) => api.tokens({ filter, q, destination, page, limit: 20 }, s), [filter, q, destination, page]);
  useStream(() => res.reload());

  return (
    <div className="container-x">
      <PageHeader eyebrow="Marketplace" title="Explore" description="Every token here was launched through the FUTURE program and indexed from chain." action={<LinkButton href="/launch" variant="primary">Launch a token</LinkButton>} />
      <div className="mt-5 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input aria-label="Search by name, ticker or mint" placeholder="Search by name, ticker or mint address" value={search} maxLength={64} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <Select aria-label="Graduation destination" value={destination} onChange={(e) => update({ dex: e.target.value, page: 1 })} className="sm:w-48">
            <option value="">All destinations</option><option value="Meteora">Meteora DAMM v2</option><option value="Raydium">Raydium CPMM</option>
          </Select>
        </div>
        <div role="group" aria-label="Filters" className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:px-0">
          {FILTERS.map(([k, l]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => update({ filter: k, page: 1 })}
              className={cx("h-8 shrink-0 cursor-pointer whitespace-nowrap rounded-[4px] border px-3 text-xs transition-colors", filter === k ? "border-accent bg-accent/10 text-fg" : "border-line text-muted hover:border-line-strong hover:text-fg")}>{l}</button>
          ))}
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-xs text-muted">
          <span>{NOTES[filter] ?? (filter === "new" ? "Newest launches first." : filter === "graduated" ? "Most recently graduated first." : "Ranked by current market cap.")}</span>
          {res.data && <span className="num">{plural(res.data.pagination.total, "token")}</span>}
        </div>
        <Panel bodyClassName="">
          <TokenFeed res={res} metric={METRICS[filter]} onPage={(n) => { update({ page: n }); window.scrollTo({ top: 0, behavior: "smooth" }); }}
            empty={q ? `No tokens match "${q}" in this filter.` : "No tokens match this filter yet."}
            emptyAction={!q && filter === "new" ? <LinkButton href="/launch" size="sm">Launch the first token</LinkButton> : undefined} />
        </Panel>
      </div>
    </div>
  );
}
