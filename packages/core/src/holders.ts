import type { TokenAccountBalance } from "./chain";

export const HOLDER_METHODOLOGY =
  "Holders are read from every SPL token account of the mint and summed per owner wallet, so several token accounts of one wallet count once. " +
  "Zero balances are ignored. Program-controlled accounts are excluded from the holder count and ranking: the bonding curve vault, " +
  "the migration authority, and Raydium CPMM and Meteora DAMM v2 pool vaults. Excluded balances are reported separately.";

export interface AggregatedHolder { owner: string; balance: bigint; accountCount: number; excluded: boolean; excludeReason: string | null }

export function aggregateHolders(accounts: TokenAccountBalance[], excluded: Map<string, string>): AggregatedHolder[] {
  const seen = new Set<string>();
  const by = new Map<string, AggregatedHolder>();
  for (const a of accounts) {
    if (seen.has(a.address)) continue;
    seen.add(a.address);
    if (a.amount <= 0n) continue;
    const h = by.get(a.owner);
    if (h) { h.balance += a.amount; h.accountCount++; continue; }
    const reason = excluded.get(a.owner) ?? null;
    by.set(a.owner, { owner: a.owner, balance: a.amount, accountCount: 1, excluded: reason !== null, excludeReason: reason });
  }
  return [...by.values()].sort((x, y) => (x.balance === y.balance ? x.owner.localeCompare(y.owner) : x.balance > y.balance ? -1 : 1));
}
