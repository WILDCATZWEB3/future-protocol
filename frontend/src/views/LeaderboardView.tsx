"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { plural, formatInt, formatSol, shortAddress, timeAgo } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import type { Period, RankedToken } from "@/lib/types";
import { Disclaimer } from "@/components/Disclaimer";
import { TokenIdentity } from "@/components/TokenList";
import { TokenImage } from "@/components/TokenImage";
import { Empty, ErrorState, LoadingRows, PageHeader, Panel, Tabs } from "@/components/ui";

const PERIODS = [["24h", "24h"], ["7d", "7d"], ["30d", "30d"], ["all", "All time"]] as const;

function Board({ title, sub, children, count }: { title: string; sub: string; children: ReactNode; count: number }) {
  return (
    <Panel title={<span>{title} <span className="ml-1 font-normal text-muted">{sub}</span></span>} bodyClassName="">
      {count ? <ol className="divide-y divide-line/70">{children}</ol> : <Empty title="No activity in this period" />}
    </Panel>
  );
}
function Item({ rank, left, value, sub }: { rank: number; left: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
      <span className={"num w-5 shrink-0 text-xs " + (rank <= 3 ? "text-accent" : "text-muted")}>{rank}</span>
      <div className="min-w-0 flex-1">{left}</div>
      <div className="shrink-0 text-right"><div className="num text-[13px]">{value}</div>{sub && <div className="text-[11px] text-muted">{sub}</div>}</div>
    </li>
  );
}
const tokens = (rows: RankedToken[], v: (r: RankedToken) => [ReactNode, ReactNode]) =>
  rows.map((r) => { const [a, b] = v(r); return <Item key={r.token.mint} rank={r.rank} left={<TokenIdentity t={r.token} size={28} />} value={a} sub={b} />; });

export function LeaderboardView() {
  const [period, setPeriod] = useState<Period>("24h");
  const res = useResource((s) => api.leaderboard(period, s), [period]);
  const d = res.data;
  return (
    <div className="container-x">
      <PageHeader eyebrow="Rankings" title="Leaderboard" description={d ? "Ranking period: " + d.periodLabel : "Ranking period"} action={<Tabs label="Ranking period" value={period} onChange={setPeriod} items={PERIODS} />} />
      <div className="mt-5 space-y-4">
        <Disclaimer>{(d?.disclaimer ?? "Rankings reflect past on-chain activity and are not investment recommendations.") + " Don't treat them as investment advice."}</Disclaimer>
        {res.error && !d ? <Panel><ErrorState error={res.error} retry={res.reload} /></Panel> : !d ? <Panel><LoadingRows /></Panel> : (
          <div className="grid gap-4 lg:grid-cols-2">
            <Board title="Top tokens" sub="by activity score" count={d.topTokens.length}>
              {tokens(d.topTokens, (r) => [(r.score ?? 0).toFixed(1), plural(r.uniqueTraders ?? 0, "trader")])}
            </Board>
            <Board title="Top creators" sub="by volume of their tokens" count={d.topCreators.length}>
              {d.topCreators.map((c) => (
                <Item key={c.wallet} rank={c.rank} value={formatSol(c.periodVolume)} sub={`${c.tokensLaunched} launched · ${c.tokensGraduated} graduated`}
                  left={<Link href={"/creator/" + c.wallet} className="flex min-w-0 items-center gap-2.5 hover:text-accent">
                    <TokenImage src={c.avatarUrl} ticker={c.username ?? c.wallet} size={28} round />
                    <span className="truncate text-[13px] font-medium">{c.username ?? shortAddress(c.wallet)}</span>
                  </Link>} />
              ))}
            </Board>
            <Board title="Highest trading volume" sub={d.periodLabel.toLowerCase()} count={d.highestVolume.length}>
              {tokens(d.highestVolume, (r) => [formatSol(r.periodVolume), plural(r.periodTrades, "trade")])}
            </Board>
            <Board title="Most active tokens" sub="by trade count" count={d.mostActive.length}>
              {tokens(d.mostActive, (r) => [plural(r.periodTrades, "trade"), formatSol(r.periodVolume)])}
            </Board>
            <div className="lg:col-span-2">
              <Board title="Recently graduated" sub={d.periodLabel.toLowerCase()} count={d.recentlyGraduated.length}>
                {d.recentlyGraduated.map((r) => <Item key={r.token.mint} rank={r.rank} left={<TokenIdentity t={r.token} size={28} />} value={r.token.graduationDestination} sub={timeAgo(r.token.graduatedAt)} />)}
              </Board>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
