"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { formatInt, formatSol, formatTokens, toBig } from "@/lib/format";
import { useResource, useStream } from "@/lib/hooks";
import type { Position } from "@/lib/types";
import { ActivityList } from "@/components/ActivityList";
import { TokenIdentity, TokenTable } from "@/components/TokenList";
import { TradesTable } from "@/components/TradesTable";
import { ConnectPrompt } from "@/components/WalletButton";
import { useAppWallet } from "@/components/WalletProvider";
import { Address, Button, Empty, ErrorState, Icon, LinkButton, LoadingRows, PageHeader, Pagination, Panel, Stat, StatStrip, StatusBadge, Table, Tabs } from "@/components/ui";

function Pnl({ v, reason }: { v: string | null; reason?: string | null }) {
  if (v === null) return <span className="text-xs text-muted" title={reason ?? undefined}>Unavailable</span>;
  const n = toBig(v);
  return <span className={"num text-xs " + (n > 0n ? "text-up" : n < 0n ? "text-down" : "text-silver")}>{n > 0n ? "+" : ""}{formatSol(n, { digits: 4 })}</span>;
}

function Positions({ rows }: { rows: Position[] }) {
  if (!rows.length) return <Empty title="No positions" action={<LinkButton href="/explore" size="sm">Explore tokens</LinkButton>} />;
  return (
    <Table head={["Token", "Quantity", "Est. value", "Cost basis", "Unrealized", "Realized", "Status"]}>
      {rows.map((p) => (
        <tr key={p.mint}>
          <td className="max-w-48"><TokenIdentity t={p} size={28} /></td>
          <td className="num text-xs">{formatTokens(p.balance, p.decimals)}</td>
          <td className="num text-xs">{formatSol(p.estimatedValue, { digits: 4 })}</td>
          <td className="num text-xs">{p.pnl.costBasis === null ? <span className="text-muted">—</span> : formatSol(p.pnl.costBasis, { digits: 4 })}</td>
          <td><Pnl v={p.pnl.unrealized} reason={p.pnl.reason} /></td>
          <td><Pnl v={p.pnl.realized} reason={p.pnl.reason} />{p.pnl.reason && <div className="max-w-44 whitespace-normal text-[10.5px] text-faint">{p.pnl.reason}</div>}</td>
          <td><StatusBadge status={p.status} /></td>
        </tr>
      ))}
    </Table>
  );
}

export function PortfolioView() {
  const w = useAppWallet();
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<"open" | "all">("open");
  const res = useResource(w.address ? (s) => api.portfolio(w.address!, { page, limit: 20 }, s) : null, [w.address, page, w.balanceVersion]);
  useStream((e) => { if (res.data && (res.data.positions.some((p) => p.mint === e.mint) || res.data.launched.some((t) => t.mint === e.mint))) res.reload(); }, undefined, !!w.address);
  const d = res.data;
  const dec = new Map(d?.positions.map((p) => [p.mint, p.decimals]));

  return (
    <div className="container-x">
      <PageHeader eyebrow="Your wallet" title="Portfolio" description={w.address ? <Address value={w.address} n={6} /> : "Holdings, positions and launches for your connected wallet."}
        action={w.address && <Button size="sm" onClick={() => w.refreshBalance()}><Icon name="refresh" className="size-3.5" />Refresh</Button>} />
      <div className="mt-5 space-y-4">
        {!w.address ? <Panel><ConnectPrompt title="Connect a wallet to see your portfolio">Balances are read directly from Solana.</ConnectPrompt></Panel>
          : res.error && !d ? <Panel><ErrorState error={res.error} retry={res.reload} /></Panel>
          : !d ? <Panel><LoadingRows /></Panel> : <>
            <StatStrip cols="lg:grid-cols-4">
              <Stat label="SOL balance" value={formatSol(d.solBalance, { digits: 4 })} sub="On chain" />
              <Stat label="Token value" value={formatSol(d.totalEstimatedValue, { digits: 4 })} sub={formatInt(d.holdings.length) + " holdings"} />
              <Stat label="Realized PnL" value={d.realizedPnl.reliablePositions ? <Pnl v={d.realizedPnl.total} /> : <span className="text-muted">Unavailable</span>}
                sub={d.realizedPnl.excludedPositions ? d.realizedPnl.excludedPositions + " excluded as unreliable" : d.realizedPnl.reliablePositions + " positions"} />
              <Stat label="Launched" value={formatInt(d.launched.length)} sub={d.graduated.length + " graduated"} />
            </StatStrip>
            <Panel title="Positions" action={<Tabs label="Positions" value={tab} onChange={setTab} items={[["open", "Open " + d.holdings.length], ["all", "All " + d.positions.length]]} />} bodyClassName="">
              <Positions rows={tab === "open" ? d.holdings : d.positions} />
              <p className="border-t border-line px-3 py-2 text-[11px] text-muted sm:px-4">Values use the current curve or pool price. PnL uses average cost including fees and is only shown when your balance matches indexed curve trades. Trades after graduation aren't indexed, so PnL for graduated tokens is unavailable.</p>
            </Panel>
            <Panel title="Trade history" bodyClassName="">
              {d.trades.items.length ? <><TradesTable trades={d.trades.items} decimals={(m) => dec.get(m) ?? 6} showToken /><Pagination p={d.trades.pagination} onPage={setPage} /></> : <Empty title="No trades yet" />}
            </Panel>
            <Panel title={"Tokens you launched (" + d.launched.length + ")"} bodyClassName="">
              {d.launched.length ? <TokenTable tokens={d.launched} /> : <Empty title="You haven't launched a token yet" action={<LinkButton href="/launch" size="sm" variant="primary">Launch a token</LinkButton>} />}
            </Panel>
            <Panel title={"Graduated tokens (" + d.graduated.length + ")"} bodyClassName="">
              {d.graduated.length ? <TokenTable tokens={d.graduated} /> : <Empty title="None of your tokens have graduated yet" />}
            </Panel>
            <Panel title="Creator activity" bodyClassName=""><ActivityList items={d.creatorActivity} /></Panel>
          </>}
      </div>
    </div>
  );
}
