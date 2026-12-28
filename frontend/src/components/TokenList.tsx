"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { formatBps, formatInt, formatPrice, formatSol, shortAddress, timeAgo } from "@/lib/format";
import type { Resource } from "@/lib/hooks";
import type { Page, Token } from "@/lib/types";
import { TokenImage } from "./TokenImage";
import { CopyButton, Empty, ErrorState, LoadingRows, Pagination, Progress, StatusBadge, cx } from "./ui";

const progressLabel = (bps: number) => (bps > 0 && bps < 10 ? "<0.1%" : (bps / 100).toFixed(bps % 100 === 0 ? 0 : 1) + "%");

export function CreatorLink({ creator, className }: { creator: { wallet: string; username: string | null }; className?: string }) {
  return <Link href={"/creator/" + creator.wallet} onClick={(e) => e.stopPropagation()} className={cx("truncate text-silver hover:text-accent", className)}>{creator.username ?? shortAddress(creator.wallet)}</Link>;
}

export function Ticker({ ticker, className }: { ticker: string; className?: string }) {
  const has = ticker.endsWith("TURE");
  return <span className={cx("font-mono font-semibold", className)}>{has ? <>{ticker.slice(0, -4)}<span className="text-accent">TURE</span></> : ticker}</span>;
}

export function TokenIdentity({ t, size = 32 }: { t: Pick<Token, "mint" | "image" | "ticker" | "name">; size?: number }) {
  return (
    <Link href={"/token/" + t.mint} className="group flex min-w-0 items-center gap-2.5">
      <TokenImage src={t.image} ticker={t.ticker} size={size} />
      <span className="min-w-0">
        <span className="block truncate text-[13px] group-hover:text-accent"><Ticker ticker={t.ticker} /></span>
        <span className="block truncate text-xs text-muted">{t.name}</span>
      </span>
    </Link>
  );
}

export function TokenTable({ tokens, ranked, metric }: { tokens: Token[]; ranked?: number; metric?: { label: string; value: (t: Token) => ReactNode } }) {
  const router = useRouter();
  return (
    <>
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-line text-[11px] uppercase tracking-wider text-muted [&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2 [&>th]:font-medium">
              {ranked !== undefined && <th className="w-8">#</th>}
              <th>Token</th><th>Mint</th><th className="text-right">Price (SOL)</th><th className="text-right">Market cap</th>
              <th className="text-right">Volume</th><th className="text-right">Liquidity</th><th className="text-right">Holders</th>
              {metric && <th className="text-right">{metric.label}</th>}
              <th className="w-36">Curve</th><th>Status</th><th>Creator</th><th className="text-right">Launched</th>
            </tr>
          </thead>
          <tbody>
            {tokens.map((t, i) => (
              <tr key={t.mint} onClick={() => router.push("/token/" + t.mint)} className="cursor-pointer border-b border-line/70 transition-colors last:border-0 hover:bg-surface [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-2.5">
                {ranked !== undefined && <td className="num text-muted">{ranked + i}</td>}
                <td className="max-w-52"><TokenIdentity t={t} /></td>
                <td><span className="num inline-flex items-center gap-0.5 text-xs text-muted">{shortAddress(t.mint)}<CopyButton value={t.mint} label="Copy mint address" /></span></td>
                <td className="num text-right">{formatPrice(t.price)}</td>
                <td className="num text-right">{formatSol(t.marketCap)}</td>
                <td className="num text-right">{formatSol(t.volume)}</td>
                <td className="num text-right">{formatSol(t.liquidity)}</td>
                <td className="num text-right">{formatInt(t.holders)}</td>
                {metric && <td className="num text-right text-accent">{metric.value(t)}</td>}
                <td><div className="flex items-center gap-2"><Progress bps={t.progressBps} className="w-16" /><span className="num text-xs text-silver">{progressLabel(t.progressBps)}</span></div></td>
                <td><StatusBadge status={t.status} /></td>
                <td className="max-w-32 truncate text-xs"><CreatorLink creator={t.creator} /></td>
                <td className="num text-right text-xs text-muted" title={t.launchedAt}>{timeAgo(t.launchedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line/70 lg:hidden">
        {tokens.map((t, i) => (
          <li key={t.mint} className="p-3">
            <div className="flex items-center gap-2">
              {ranked !== undefined && <span className="num w-5 shrink-0 text-xs text-muted">{ranked + i}</span>}
              <div className="min-w-0 flex-1"><TokenIdentity t={t} size={36} /></div>
              <div className="shrink-0 text-right">
                <div className="num text-[13px]">{formatSol(t.marketCap)}</div>
                <div className="text-[10.5px] uppercase tracking-wider text-muted">Mkt cap</div>
              </div>
            </div>
            <dl className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
              {[["Price", formatPrice(t.price)], ["Volume", formatSol(t.volume)], ["Liquidity", formatSol(t.liquidity)], ["Holders", formatInt(t.holders)],
                ["Launched", timeAgo(t.launchedAt)], metric ? [metric.label, metric.value(t)] : ["DEX", t.graduationDestination]].map(([k, v]) => (
                <div key={String(k)} className="min-w-0"><dt className="truncate text-[10.5px] uppercase tracking-wider text-muted">{k}</dt><dd className="num truncate text-silver">{v}</dd></div>
              ))}
            </dl>
            <div className="mt-2.5 flex items-center gap-2"><Progress bps={t.progressBps} /><span className="num shrink-0 text-[11px] text-silver">{progressLabel(t.progressBps)}</span></div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <StatusBadge status={t.status} />
              <span className="num inline-flex items-center text-muted">{shortAddress(t.mint)}<CopyButton value={t.mint} label="Copy mint address" /></span>
              <span className="min-w-0 truncate text-muted">by <CreatorLink creator={t.creator} /></span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function TokenFeed({ res, empty, emptyAction, ranked, metric, onPage }: {
  res: Resource<Page<Token>>; empty: string; emptyAction?: ReactNode; ranked?: boolean;
  metric?: { label: string; value: (t: Token) => ReactNode }; onPage?: (n: number) => void;
}) {
  if (res.error && !res.data) return <ErrorState error={res.error} retry={res.reload} />;
  if (!res.data) return <LoadingRows />;
  if (!res.data.items.length) return <Empty title={empty} action={emptyAction} />;
  const p = res.data.pagination;
  return (
    <div className={cx(res.loading && "opacity-70 transition-opacity")}>
      <TokenTable tokens={res.data.items} ranked={ranked ? (p.page - 1) * p.limit + 1 : undefined} metric={metric} />
      {onPage && <Pagination p={p} onPage={onPage} />}
    </div>
  );
}

export function TokenCompactList({ res, empty, right }: { res: Resource<Page<Token>>; empty: string; right: (t: Token) => ReactNode }) {
  if (res.error && !res.data) return <ErrorState error={res.error} retry={res.reload} />;
  if (!res.data) return <LoadingRows rows={4} />;
  if (!res.data.items.length) return <Empty title={empty} />;
  return (
    <ul className="divide-y divide-line/70">
      {res.data.items.map((t) => (
        <li key={t.mint} className="flex items-center gap-3 px-3 py-2.5 hover:bg-surface sm:px-4">
          <div className="min-w-0 flex-1"><TokenIdentity t={t} size={30} /></div>
          <div className="shrink-0 text-right text-xs">{right(t)}</div>
        </li>
      ))}
    </ul>
  );
}
