/** Spot price in SOL per whole token as a fixed decimal string. */
export function priceString(virtualSol: bigint, virtualToken: bigint, decimals: number): string {
  if (virtualToken === 0n) return "0";
  // price = (vsol / 1e9) / (vtok / 10^dec)
  const scale = 10n ** 24n;
  const v = (virtualSol * 10n ** BigInt(decimals) * scale) / (virtualToken * 1_000_000_000n);
  const s = v.toString().padStart(25, "0");
  return (s.slice(0, -24) + "." + s.slice(-24)).replace(/\.?0+$/, "") || "0";
}
/** Market cap in lamports. */
export function marketCap(virtualSol: bigint, virtualToken: bigint, supply: bigint): bigint {
  return virtualToken === 0n ? 0n : (virtualSol * supply) / virtualToken;
}
export function progress(realSol: bigint, threshold: bigint): number {
  if (threshold === 0n) return 0;
  const b = Number((realSol * 10_000n) / threshold);
  return Math.max(0, Math.min(10_000, b));
}
export const valueOf = (amount: bigint, virtualSol: bigint, virtualToken: bigint) => (virtualToken === 0n ? 0n : (amount * virtualSol) / virtualToken);
