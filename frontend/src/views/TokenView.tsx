"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { api, errorMessage } from "@/lib/api";
import { buildTransaction, claimCreatorFeesInstruction, type TxState } from "@/lib/chain";
import { explorerUrl } from "@/lib/config";
import { formatBps, formatDate, formatInt, formatPct, formatPrice, formatSol, formatTokens, isAddress, safeUrl, shortAddress, timeAgo } from "@/lib/format";
import { useResource, useStream } from "@/lib/hooks";
import type { Timeframe, TokenDetail } from "@/lib/types";
import { ReportButton } from "@/components/ReportButton";
import { Socials } from "@/components/Socials";
import { TokenChart } from "@/components/TokenChart";
import { TokenImage } from "@/components/TokenImage";
import { CreatorLink, Ticker } from "@/components/TokenList";
import { TradeTerminal } from "@/components/TradeTerminal";
import { TradesTable } from "@/components/TradesTable";
import { TxStatusView } from "@/components/TxStatus";
import { useAppWallet } from "@/components/WalletProvider";
import { Address, Badge, Button, Empty, ErrorState, Icon, LinkButton, LoadingRows, Notice, Pagination, Panel, Progress, Row, Stat, StatStrip, STATUS_META, StatusBadge, Table, Tabs } from "@/components/ui";

export function TokenView({ mint }: { mint: string }) {
  const valid = isAddress(mint);
  const res = useResource(valid ? (s) => api.token(mint, s) : null, [mint], { interval: 45_000 });
  const [version, setVersion] = useState(0);
  const live = useStream(() => { res.reload(); setVersion((v) => v + 1); }, mint, valid);
  const t = res.data;
  useEffect(() => { if (t) document.title = t.ticker + " · FUTURE"; }, [t?.ticker]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!valid) return <div className="container-x py-16"><Empty title="That isn't a valid mint address" action={<LinkButton href="/explore">Explore tokens</LinkButton>} /></div>;
  if (res.error && !t) return <div className="container-x py-16"><ErrorState error={res.error} retry={res.reload} /><div className="text-center"><Link href="/explore" className="text-sm text-accent">Back to Explore</Link></div></div>;
  if (!t) return <div className="container-x py-8"><LoadingRows rows={8} /></div>;

  const onTraded = () => { res.reload(); setVersion((v) => v + 1); setTimeout(() => { res.reload(); setVersion((v) => v + 1); }, 4000); };

  return (
    <div className="container-x space-y-4 pt-5">
      <header className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <TokenImage src={t.image} ticker={t.ticker} size={60} />
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="break-words text-xl font-semibold tracking-tight sm:text-2xl">{t.name}</h1>
              <Ticker ticker={t.ticker} className="text-sm" />
              <StatusBadge status={t.status} />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <span>by <CreatorLink creator={t.creator} /></span>
              <span title={formatDate(t.launchedAt)}>Launched {timeAgo(t.launchedAt)}</span>
              <Address value={t.mint} n={5} />
            </div>
            <Socials links={t.links} />
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <span className="mr-1 flex items-center gap-1.5 text-[11px] text-muted"><span className={"size-1.5 rounded-full " + (live ? "bg-up pulse-dot" : "bg-faint")} />{live ? "Live" : "Offline"}</span>
          <LinkButton href={explorerUrl("address", t.mint)} external size="sm">Explorer<Icon name="external" className="size-3" /></LinkButton>
          <ReportButton mint={t.mint} />
        </div>
      </header>

      <StatStrip cols="lg:grid-cols-6">
        <Stat label="Price" value={formatPrice(t.price)} sub="SOL" />
        <Stat label="Market cap" value={formatSol(t.marketCap)} />
        <Stat label="Liquidity" value={formatSol(t.liquidity)} />
        <Stat label="Volume" value={formatSol(t.volume)} sub={formatInt(t.trades) + " trades"} />
        <Stat label="Holders" value={formatInt(t.holders)} />
        <Stat label="Buys / sells" value={<><span className="text-up">{formatInt(t.buys)}</span> / <span className="text-down">{formatInt(t.sells)}</span></>} />
      </StatStrip>

      {t.status !== "Active" && t.status !== "Graduated" && <Notice tone={t.status === "MigrationFailed" ? "down" : "warn"} title={STATUS_META[t.status].label}>{STATUS_META[t.status].hint}</Notice>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 space-y-4 lg:order-1">
          <ChartSection mint={t.mint} version={version} />
        </div>
        <aside className="min-w-0 space-y-4 lg:order-2 lg:row-span-2">
          <TradeTerminal token={t} onTraded={onTraded} />
          <CurvePanel t={t} />
          <InfoPanel t={t} />
          <ClaimFees t={t} onDone={onTraded} />
        </aside>
        <div className="min-w-0 lg:order-3">
          <Activity t={t} version={version} />
        </div>
      </div>
    </div>
  );
}

function ChartSection({ mint, version }: { mint: string; version: number }) {
  const [tf, setTf] = useState<Timeframe>("1h");
  const res = useResource((s) => api.chart(mint, tf, s), [mint, tf]);
  useEffect(() => { if (version) res.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  return <TokenChart res={res} timeframe={tf} onTimeframe={setTf} />;
}

function CurvePanel({ t }: { t: TokenDetail }) {
  const c = t.curve;
  const pool = t.pool?.verified ? t.pool : null;
  return (
    <Panel title="Bonding curve">
      <div className="flex items-baseline justify-between">
        <span className="num text-lg">{formatBps(c.progressBps)}</span>
        <span className="num text-xs text-muted">{formatSol(c.realSol, { unit: false })} / {formatSol(c.graduationThreshold)}</span>
      </div>
      <Progress bps={c.progressBps} className="mt-2 h-2" />
      <div className="mt-3 divide-y divide-line/60">
        <Row label="Graduation" value={t.graduationDestination === "Meteora" ? "Meteora DAMM v2" : "Raydium CPMM"} />
        <Row label="Tokens left on curve" value={formatTokens(c.realToken, t.decimals)} />
        <Row label="Fees collected" value={formatSol(c.feesCollected, { digits: 6 })} />
        {t.graduation && t.status !== "Graduated" && <Row label="Migration attempts" value={t.graduation.attempts} />}
        {pool && <>
          <Row label="Verified pool" value={<Address value={pool.address} n={5} />} />
          <Row label="SOL migrated" value={formatSol(pool.solMigrated)} />
          <Row label="Tokens migrated" value={formatTokens(pool.tokensMigrated, t.decimals)} />
          {pool.signature && <Row label="Migration tx" value={<Address value={pool.signature} kind="tx" n={5} />} />}
        </>}
      </div>
    </Panel>
  );
}

function InfoPanel({ t }: { t: TokenDetail }) {
  const l = t.launchConfig;
  const meta = safeUrl(t.metadataUri);
  return (
    <Panel title="About">
      {t.description ? <p className="mb-3 whitespace-pre-line break-words text-[13px] text-silver">{t.description}</p> : <p className="mb-3 text-[13px] text-muted">No description.</p>}
      <Link href={"/creator/" + t.creator.wallet} className="mb-3 flex items-center gap-2 rounded-[4px] border border-line bg-surface p-2 hover:border-line-strong">
        <TokenImage src={t.creator.avatarUrl} ticker={t.creator.username ?? t.creator.wallet} size={28} round />
        <span className="min-w-0"><span className="block text-[11px] text-muted">Creator</span><span className="block truncate text-[13px]">{t.creator.username ?? shortAddress(t.creator.wallet, 6)}</span></span>
      </Link>
      <div className="divide-y divide-line/60">
        <Row label="Total supply" value={formatTokens(t.totalSupply, t.decimals)} />
        <Row label="Circulating" value={formatTokens(t.circulatingSupply, t.decimals)} />
        <Row label="Decimals" value={t.decimals} />
        <Row label="Curve / pool" value={formatTokens(l.curveAllocation, t.decimals) + " / " + formatTokens(l.migrationAllocation, t.decimals)} />
        <Row label="Platform fee" value={formatBps(l.platformFeeBps)} />
        <Row label="Creator fee" value={l.creatorFeeBps ? formatBps(l.creatorFeeBps) : "Waived"} />
        <Row label="Mint" value={<Address value={t.mint} />} />
        <Row label="Curve account" value={<Address value={t.curve.address} />} />
        <Row label="SOL vault" value={<Address value={t.curve.solVault} />} />
        <Row label="Ticker registry" value={<Address value={l.tickerRegistry} />} />
        {t.launchSignature && <Row label="Launch tx" value={<Address value={t.launchSignature} kind="tx" />} />}
        {meta && <Row label="Metadata" value={<a href={meta} target="_blank" rel="noopener noreferrer" className="text-xs text-silver hover:text-accent">View JSON ↗</a>} />}
      </div>
    </Panel>
  );
}

function ClaimFees({ t, onDone }: { t: TokenDetail; onDone: () => void }) {
  const w = useAppWallet();
  const [tx, setTx] = useState<TxState>({ status: "idle" });
  if (w.address !== t.creator.wallet || !t.launchConfig.creatorFeeBps) return null;
  const claim = async () => {
    if (!w.publicKey) return;
    try {
      const ix = claimCreatorFeesInstruction(w.publicKey, new PublicKey(t.mint), t.ticker);
      const { tx: vtx, lastValidBlockHeight } = await buildTransaction(w.connection, w.publicKey, [ix], 60_000);
      const r = await w.execute({ tx: vtx, lastValidBlockHeight, onState: setTx });
      if (r.status === "confirmed") onDone();
    } catch (e) { setTx({ status: "failed", message: errorMessage(e) }); }
  };
  return (
    <Panel title="Creator fees">
      <p className="mb-3 text-xs text-muted">Claim the creator fees this token has earned. They're sent to your wallet.</p>
      <Button className="w-full" loading={tx.status === "signing" || tx.status === "pending"} onClick={claim}>Claim creator fees</Button>
      {tx.status !== "idle" && <div className="mt-3"><TxStatusView state={tx} success="Creator fees claimed." /></div>}
    </Panel>
  );
}

function Activity({ t, version }: { t: TokenDetail; version: number }) {
  const [tab, setTab] = useState<"trades" | "holders">("trades");
  const [side, setSide] = useState<"" | "BUY" | "SELL">("");
  const [tp, setTp] = useState(1);
  const [hp, setHp] = useState(1);
  const trades = useResource((s) => api.trades(t.mint, { page: tp, limit: 20, side }, s), [t.mint, tp, side]);
  const holders = useResource((s) => api.holders(t.mint, { page: hp, limit: 20 }, s), [t.mint, hp]);
  useEffect(() => { if (version) { trades.reload(); holders.reload(); } }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = holders.data;
  return (
    <section className="min-w-0 rounded-[6px] border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-2">
        <Tabs label="Activity" value={tab} onChange={setTab} items={[["trades", "Trades"], ["holders", "Holders " + formatInt(h?.holderCount ?? t.holders)]]} />
        {tab === "trades" && <Tabs label="Trade filter" value={side} onChange={(v) => { setSide(v); setTp(1); }} items={[["", "All"], ["BUY", "Buys"], ["SELL", "Sells"]]} />}
      </div>
      {tab === "trades" ? (
        trades.error && !trades.data ? <ErrorState error={trades.error} retry={trades.reload} />
          : !trades.data ? <LoadingRows />
          : !trades.data.items.length ? <Empty title="No trades yet" />
          : <><TradesTable trades={trades.data.items} decimals={() => t.decimals} /><Pagination p={trades.data.pagination} onPage={setTp} /></>
      ) : (
        holders.error && !h ? <ErrorState error={holders.error} retry={holders.reload} />
          : !h ? <LoadingRows />
          : <>
            <div className="flex flex-wrap justify-between gap-2 px-3 py-2 text-xs text-muted sm:px-4">
              <span><span className="num text-fg">{formatInt(h.holderCount)}</span> unique holders</span>
              <span>Updated {timeAgo(h.syncedAt)}</span>
            </div>
            {!h.items.length ? <Empty title="No holders yet" /> : (
              <Table head={["#", "Wallet", "Balance", "Share"]}>
                {h.items.map((x) => (
                  <tr key={x.owner}>
                    <td className="num text-xs text-muted">{x.rank}</td>
                    <td><span className="inline-flex items-center gap-2"><Address value={x.owner} href={"/creator/" + x.owner} n={5} />{x.isCreator && <Badge tone="accent">Creator</Badge>}</span></td>
                    <td className="num text-xs">{formatTokens(x.balance, t.decimals)}</td>
                    <td className="num text-xs">{formatPct(x.sharePct)}</td>
                  </tr>
                ))}
              </Table>
            )}
            <Pagination p={h.pagination} onPage={setHp} />
            <details className="border-t border-line px-3 py-2.5 text-xs text-muted sm:px-4">
              <summary className="cursor-pointer text-silver">How holders are counted</summary>
              <p className="mt-2">{h.methodology}</p>
              {h.excluded.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {h.excluded.map((x) => <li key={x.owner} className="flex flex-wrap justify-between gap-2"><span>{x.reason ?? "Excluded"} · <Address value={x.owner} copy={false} /></span><span className="num">{formatTokens(x.balance, t.decimals)} ({formatPct(x.sharePct)})</span></li>)}
                </ul>
              )}
            </details>
          </>
      )}
    </section>
  );
}
