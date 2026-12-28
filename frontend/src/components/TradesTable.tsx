"use client";
import Link from "next/link";
import { explorerUrl } from "@/lib/config";
import { formatDate, formatPrice, formatSol, formatTokens, shortAddress, timeAgo } from "@/lib/format";
import type { Trade } from "@/lib/types";
import { Table } from "./ui";

export function TradesTable({ trades, decimals, showToken }: { trades: Trade[]; decimals: (mint: string) => number; showToken?: boolean }) {
  return (
    <Table head={["Time", showToken ? "Token" : "Trader", "Side", "SOL", "Tokens", "Price", "Tx"]}>
      {trades.map((t) => (
        <tr key={t.signature + t.eventIndex}>
          <td className="num text-xs text-muted" title={formatDate(t.timestamp)}>{timeAgo(t.timestamp)}</td>
          <td className="text-xs">{showToken ? <Link href={"/token/" + t.mint} className="font-mono hover:text-accent">{t.ticker}</Link>
            : <Link href={"/creator/" + t.trader} className="num text-silver hover:text-accent">{shortAddress(t.trader)}</Link>}</td>
          <td className={"text-xs font-semibold " + (t.side === "BUY" ? "text-up" : "text-down")}>{t.side}</td>
          <td className="num text-xs">{formatSol(t.side === "BUY" ? t.grossSol : t.netSol, { unit: false, digits: 4 })}</td>
          <td className="num text-xs">{formatTokens(t.tokenAmount, decimals(t.mint))}</td>
          <td className="num text-xs text-silver">{formatPrice(t.price)}</td>
          <td><a href={explorerUrl("tx", t.signature)} target="_blank" rel="noopener noreferrer" className="num text-xs text-muted hover:text-accent" title={t.signature}>{shortAddress(t.signature, 4)} ↗</a></td>
        </tr>
      ))}
    </Table>
  );
}
