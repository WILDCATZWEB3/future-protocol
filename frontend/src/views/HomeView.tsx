"use client";
import Link from "next/link";
import { api } from "@/lib/api";
import { plural, formatBps, formatInt, formatSol, timeAgo } from "@/lib/format";
import { useResource, useStream } from "@/lib/hooks";
import { TokenCompactList, TokenFeed } from "@/components/TokenList";
import { ErrorState, Icon, LinkButton, Panel, Skeleton, Stat, StatStrip } from "@/components/ui";

const STEPS = [
  ["Create your token", "Pick a name, a logo and a base ticker. FUTURE appends TURE, so CATZ becomes CATZTURE."],
  ["Launch on the bonding curve", "One signed transaction creates the mint, locks the metadata and opens the curve. The full supply goes into the curve."],
  ["Build trading activity", "Anyone can buy and sell against the curve. The price moves with every trade."],
  ["Reach graduation", "When the curve collects its SOL target, curve trading stops and the token is ready to graduate."],
  ["Move liquidity to Meteora or Raydium", "The SOL and reserved tokens seed the pool the creator picked at launch. The liquidity is locked for good."],
];

export function HomeView() {
  const stats = useResource((s) => api.stats(s), [], { interval: 60_000 });
  const trending = useResource((s) => api.trending({ limit: 8 }, s), []);
  const recent = useResource((s) => api.newest({ limit: 6 }, s), []);
  const graduated = useResource((s) => api.graduated({ limit: 6 }, s), []);
  const live = useStream(() => { stats.reload(); trending.reload(); recent.reload(); graduated.reload(); });
  const s = stats.data;
  const cfg = s?.config;

  return (
    <>
      <section className="grid-bg relative overflow-hidden border-b border-line">
        <div className="container-x grid gap-10 py-12 sm:py-16 lg:grid-cols-[1.4fr_1fr] lg:items-end lg:py-20">
          <div className="min-w-0">
            <p className="eyebrow mb-4 flex items-center gap-2"><span className="size-1.5 bg-accent" />Solana launchpad · Bonding curves</p>
            <h1 className="max-w-3xl text-[clamp(2rem,7.5vw,4.25rem)] font-bold leading-[0.98] tracking-[-0.035em]">THE NEXT GENERATION OF SOLANA LAUNCHES.</h1>
            <p className="mt-5 max-w-xl text-[15px] text-silver sm:text-base">Create, launch and trade tokens with FUTURE. Every token has a ticker ending in TURE.</p>
            <div className="mt-8 flex flex-col gap-2.5 min-[400px]:flex-row">
              <LinkButton href="/launch" variant="primary" size="lg">LAUNCH A TOKEN<Icon name="arrow" /></LinkButton>
              <LinkButton href="/explore" size="lg">EXPLORE TOKENS</LinkButton>
            </div>
          </div>
          <dl className="min-w-0 rounded-[6px] border border-line bg-panel/90 text-[13px]">
            {[
              ["Ticker standard", <span key="t" className="font-mono">BASE<span className="text-accent">TURE</span></span>],
              ["Launch fee", "0 SOL"],
              ["Platform fee", cfg ? formatBps(cfg.platformFeeBps) : "—"],
              ["Creator fee", cfg ? formatBps(cfg.creatorFeeBps) : "—"],
              ["Graduation target", cfg ? formatSol(cfg.graduationThreshold) : "—"],
              ["Graduation DEX", "Meteora or Raydium"],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 last:border-0">
                <dt className="text-muted">{k}</dt><dd className="num text-right">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <div className="container-x space-y-8 pt-8">
        <section aria-labelledby="live-market">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="live-market" className="eyebrow">Live market</h2>
            <span className="flex items-center gap-1.5 text-[11px] text-muted"><span className={"size-1.5 rounded-full " + (live ? "bg-up pulse-dot" : "bg-faint")} />{live ? "Live from indexed chain data" : "Indexed chain data"}</span>
          </div>
          {stats.error && !s ? <Panel><ErrorState error={stats.error} retry={stats.reload} /></Panel> : (
            <StatStrip>
              {[
                ["Tokens launched", s && formatInt(s.totalLaunches), s && plural(s.creators, "creator")],
                ["Verified volume", s && formatSol(s.totalVolume), s && formatSol(s.volume24h) + " in 24h"],
                ["Active tokens", s && formatInt(s.activeTokens), s && (s.migrating ? s.migrating + " migrating" : "On the curve")],
                ["Graduated tokens", s && formatInt(s.graduatedTokens), s && `${s.pools.Meteora ?? 0} Meteora · ${s.pools.Raydium ?? 0} Raydium`],
                ["Trading activity", s && plural(s.totalTrades, "trade"), s && `${formatInt(s.trades24h)} in 24h · ${plural(s.uniqueTraders, "trader")}`],
              ].map(([l, v, sub], i) => (
                <Stat key={String(l)} label={l} value={v ?? <Skeleton className="h-5 w-20" />} sub={sub ?? " "} className={i === 4 ? "col-span-2 lg:col-span-1" : ""} />
              ))}
            </StatStrip>
          )}
        </section>

        <Panel title={<span>Trending <span className="ml-1 font-normal text-muted">last 24h</span></span>} action={<Link href="/trending" className="text-xs text-accent hover:underline">View all</Link>} bodyClassName="">
          <TokenFeed res={trending} empty="No tokens are trending yet. A token needs at least two independent traders in the last 24 hours." ranked
            metric={{ label: "Score", value: (t) => t.trendingScore.toFixed(1) }} />
        </Panel>

        <div className="grid gap-4 md:grid-cols-2">
          <Panel title="Recently launched" action={<Link href="/explore?filter=new" className="text-xs text-accent hover:underline">View all</Link>} bodyClassName="">
            <TokenCompactList res={recent} empty="No tokens have launched yet." right={(t) => <><div className="num text-fg">{formatSol(t.marketCap)}</div><div className="text-muted">{timeAgo(t.launchedAt)}</div></>} />
          </Panel>
          <Panel title="Graduated" action={<Link href="/graduated" className="text-xs text-accent hover:underline">View all</Link>} bodyClassName="">
            <TokenCompactList res={graduated} empty="No tokens have graduated yet." right={(t) => <><div className="text-fg">{t.graduationDestination}</div><div className="text-muted">{timeAgo(t.graduatedAt)}</div></>} />
          </Panel>
        </div>

        <section aria-labelledby="how">
          <h2 id="how" className="eyebrow mb-3">How FUTURE works</h2>
          <ol className="grid gap-px overflow-hidden rounded-[6px] border border-line bg-line sm:grid-cols-2 lg:grid-cols-5">
            {STEPS.map(([t, d], i) => (
              <li key={t} className={"bg-panel p-4 " + (i === 4 ? "sm:col-span-2 lg:col-span-1" : "")}>
                <span className="num text-xs text-accent">0{i + 1}</span>
                <h3 className="mt-2 text-sm font-semibold">{t}</h3>
                <p className="mt-1.5 text-[13px] text-muted">{d}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
