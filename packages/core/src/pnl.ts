export interface PnlTrade { side: "BUY" | "SELL"; grossSol: bigint; netSol: bigint; tokenAmount: bigint }

/**
 * Average-cost realized PnL in lamports. Buys cost gross SOL (fees included),
 * sells return net SOL. Unreliable when the indexed position does not match
 * the on-chain balance or a sell exceeds the known cost basis.
 */
export function realizedPnl(trades: PnlTrade[], onChainBalance: bigint, graduated = false) {
  let qty = 0n, cost = 0n, realized = 0n, bought = 0n, sold = 0n;
  let reason: string | null = null;
  for (const t of trades) {
    if (t.side === "BUY") { qty += t.tokenAmount; cost += t.grossSol; bought += t.grossSol; continue; }
    sold += t.netSol;
    if (t.tokenAmount > qty) { reason = "Sold tokens that were not bought on the curve"; qty = 0n; cost = 0n; continue; }
    const basis = t.tokenAmount === qty ? cost : (cost * t.tokenAmount) / qty;
    realized += t.netSol - basis;
    cost -= basis; qty -= t.tokenAmount;
  }
  if (!reason && graduated) reason = "Trades after graduation are not indexed";
  if (!reason && qty !== onChainBalance) reason = "On-chain balance differs from indexed trades (transfers)";
  if (!reason && trades.length === 0) reason = "No indexed trades";
  return { reliable: reason === null, reason, realized: reason ? null : realized, costBasis: reason ? null : cost, totalBought: bought, totalSold: sold };
}
