"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { formatInt, timeAgo } from "@/lib/format";
import { useResource, useStream } from "@/lib/hooks";
import type { GraduationDestination } from "@/lib/types";
import { Disclaimer } from "@/components/Disclaimer";
import { TokenFeed } from "@/components/TokenList";
import { Badge, PageHeader, Panel, Tabs } from "@/components/ui";

export function GraduatedView() {
  const [page, setPage] = useState(1);
  const [dex, setDex] = useState<"all" | GraduationDestination>("all");
  const res = useResource((s) => api.tokens({ filter: "graduated", destination: dex === "all" ? "" : dex, page, limit: 20 }, s), [page, dex]);
  const stats = useResource((s) => api.stats(s), []);
  useStream(() => { res.reload(); stats.reload(); });
  const pools = stats.data?.pools ?? {};
  return (
    <div className="container-x">
      <PageHeader eyebrow="Graduated" title="Graduated tokens" description="Tokens that filled their bonding curve and moved liquidity into a verified Meteora or Raydium pool." action={<Badge tone="accent">All time · newest first</Badge>} />
      <div className="mt-5 space-y-3">
        <Tabs label="Destination" value={dex} onChange={(v) => { setDex(v); setPage(1); }} className="w-fit"
          items={[["all", "All " + (stats.data ? formatInt(stats.data.graduatedTokens) : "")], ["Meteora", "Meteora " + (pools.Meteora ?? 0)], ["Raydium", "Raydium " + (pools.Raydium ?? 0)]]} />
        <Panel bodyClassName="">
          <TokenFeed res={res} onPage={setPage} empty="No tokens have graduated here yet." metric={{ label: "Graduated", value: (t) => t.graduationDestination + " · " + timeAgo(t.graduatedAt) }} />
        </Panel>
        <Disclaimer>Graduation shows that a curve filled. It isn't an endorsement or investment advice. Volume and trades shown are from the bonding curve.</Disclaimer>
      </div>
    </div>
  );
}
