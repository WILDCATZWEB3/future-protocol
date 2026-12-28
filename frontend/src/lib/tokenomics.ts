import { CurveError, initialCurve, spotPrice } from "@future/shared";
import { parseUnits, toBig } from "./format";
import type { LaunchConfig } from "./types";

export interface TokenomicsInput { supply: string; decimals: number; curvePct: number; creatorFeeEnabled: boolean }

export function computeTokenomics(t: TokenomicsInput, cfg: LaunchConfig) {
  const supply = parseUnits(t.supply, t.decimals);
  if (supply === null || supply <= 0n) return { ok: false as const, error: "Enter a valid total supply." };
  const min = toBig(cfg.limits.minTotalSupply), max = toBig(cfg.limits.maxTotalSupply);
  const unit = 10n ** BigInt(t.decimals);
  if (supply < min || supply > max) {
    return { ok: false as const, error: `Supply must be between ${(min / unit).toLocaleString("en-US")} and ${(max / unit).toLocaleString("en-US")} tokens at ${t.decimals} decimals.` };
  }
  const bps = BigInt(Math.round(t.curvePct * 100));
  if (bps < toBig(cfg.limits.minCurveAllocationBps) || bps > toBig(cfg.limits.maxCurveAllocationBps)) {
    return { ok: false as const, error: "Curve allocation is outside the allowed range." };
  }
  const curve = (supply * bps) / 10_000n;
  const threshold = toBig(cfg.graduationThreshold);
  try {
    const r = initialCurve(supply, curve, threshold);
    const endSol = r.virtualSol + threshold;
    const endTok = (r.virtualSol * r.virtualToken) / endSol;
    return {
      ok: true as const, supply, curve, migration: supply - curve, threshold, reserves: r,
      initialPrice: spotPrice(r, t.decimals), initialMarketCap: (r.virtualSol * supply) / r.virtualToken,
      graduationMarketCap: (endSol * supply) / endTok,
      platformFeeBps: cfg.fees.platformFeeBps, creatorFeeBps: t.creatorFeeEnabled ? cfg.fees.creatorFeeBps : 0,
    };
  } catch (e) {
    if (e instanceof CurveError) return { ok: false as const, error: "These tokenomics can't form a valid curve (" + e.message + ")." };
    throw e;
  }
}
