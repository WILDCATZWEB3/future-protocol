export const LAMPORTS_PER_SOL = 1_000_000_000n;
export const BPS = 10_000n;
export const MAX_PLATFORM_FEE_BPS = 200n;
export const MAX_CREATOR_FEE_BPS = 100n;
export const MIN_GRADUATION_THRESHOLD = LAMPORTS_PER_SOL / 10n;
export const MAX_GRADUATION_THRESHOLD = 10_000n * LAMPORTS_PER_SOL;
export const MIN_DECIMALS = 6;
export const MAX_DECIMALS = 9;
export const MIN_TOTAL_SUPPLY = 1_000_000_000_000n;
export const MAX_TOTAL_SUPPLY = 1_000_000_000_000_000_000n;
export const MIN_CURVE_ALLOCATION_BPS = 7_000n;
export const MAX_CURVE_ALLOCATION_BPS = 8_500n;
const U64_MAX = (1n << 64n) - 1n;

export const DEFAULTS = {
  decimals: 6,
  totalSupply: 1_000_000_000n * 1_000_000n,
  curveAllocation: 800_000_000n * 1_000_000n,
  graduationThreshold: 75n * LAMPORTS_PER_SOL,
  platformFeeBps: 50n,
  creatorFeeBps: 25n,
};

export class CurveError extends Error {}
const fail = (m: string): never => { throw new CurveError(m); };
const u64 = (v: bigint) => (v < 0n || v > U64_MAX ? fail("MathOverflow") : v);
export const mulDivFloor = (a: bigint, b: bigint, d: bigint) => (d === 0n ? fail("MathOverflow") : u64((a * b) / d));
export const mulDivCeil = (a: bigint, b: bigint, d: bigint) => (d === 0n ? fail("MathOverflow") : u64((a * b + d - 1n) / d));
export const feeAmount = (amount: bigint, bps: bigint) => mulDivCeil(amount, bps, BPS);

export interface Reserves { virtualSol: bigint; virtualToken: bigint; realSol: bigint; realToken: bigint }
export interface Fees { platformBps: bigint; creatorBps: bigint }
export interface Quote {
  grossSol: bigint; netSol: bigint; tokenAmount: bigint; platformFee: bigint; creatorFee: bigint;
  after: Reserves; graduated: boolean;
}

export function initialCurve(totalSupply: bigint, curveAllocation: bigint, threshold: bigint): Reserves {
  if (totalSupply < MIN_TOTAL_SUPPLY || totalSupply > MAX_TOTAL_SUPPLY) fail("InvalidSupply");
  const min = mulDivCeil(totalSupply, MIN_CURVE_ALLOCATION_BPS, BPS);
  const max = mulDivFloor(totalSupply, MAX_CURVE_ALLOCATION_BPS, BPS);
  if (curveAllocation < min || curveAllocation > max) fail("InvalidCurveAllocation");
  const migration = totalSupply - curveAllocation;
  const virtualSol = mulDivFloor(migration, threshold, curveAllocation - migration);
  if (virtualSol === 0n) fail("InvalidCurveAllocation");
  const virtualToken = mulDivFloor(curveAllocation, virtualSol + threshold, threshold);
  return { virtualSol, virtualToken, realSol: 0n, realToken: curveAllocation };
}

export function quoteBuy(r: Reserves, f: Fees, threshold: bigint, solIn: bigint): Quote {
  if (solIn <= 0n) fail("ZeroAmount");
  const remaining = threshold - r.realSol;
  if (remaining <= 0n) fail("CurveNotActive");
  let platformFee = feeAmount(solIn, f.platformBps);
  let creatorFee = feeAmount(solIn, f.creatorBps);
  if (solIn <= platformFee + creatorFee) fail("ZeroOutput");
  let net = solIn - platformFee - creatorFee;
  let gross = solIn;
  if (net > remaining) {
    net = remaining;
    const denom = BPS - f.platformBps - f.creatorBps;
    platformFee = mulDivCeil(net, f.platformBps, denom);
    creatorFee = mulDivCeil(net, f.creatorBps, denom);
    const capped = platformFee + creatorFee;
    const maxFee = solIn - net;
    if (capped > maxFee) {
      const excess = capped - maxFee;
      const fromCreator = excess < creatorFee ? excess : creatorFee;
      creatorFee -= fromCreator;
      platformFee -= excess - fromCreator;
    }
    gross = net + platformFee + creatorFee;
  }
  const newVsol = u64(r.virtualSol + net);
  const out = mulDivFloor(r.virtualToken, net, newVsol);
  if (out === 0n && net !== remaining) fail("ZeroOutput");
  if (out > r.realToken) fail("InsufficientReserves");
  const after = { virtualSol: newVsol, virtualToken: r.virtualToken - out, realSol: r.realSol + net, realToken: r.realToken - out };
  return { grossSol: gross, netSol: net, tokenAmount: out, platformFee, creatorFee, after, graduated: after.realSol === threshold };
}

export function quoteSell(r: Reserves, f: Fees, tokensIn: bigint): Quote {
  if (tokensIn <= 0n) fail("ZeroAmount");
  const newVtok = u64(r.virtualToken + tokensIn);
  const gross = mulDivFloor(r.virtualSol, tokensIn, newVtok);
  if (gross === 0n) fail("ZeroOutput");
  if (gross > r.realSol) fail("InsufficientReserves");
  const platformFee = feeAmount(gross, f.platformBps);
  const creatorFee = feeAmount(gross, f.creatorBps);
  if (gross <= platformFee + creatorFee) fail("ZeroOutput");
  const after = { virtualSol: r.virtualSol - gross, virtualToken: newVtok, realSol: r.realSol - gross, realToken: u64(r.realToken + tokensIn) };
  return { grossSol: gross, netSol: gross - platformFee - creatorFee, tokenAmount: tokensIn, platformFee, creatorFee, after, graduated: false };
}

export function migrationTokens(r: Reserves, available: bigint): bigint {
  const needed = mulDivFloor(r.realSol, r.virtualToken, r.virtualSol);
  return needed < available ? needed : available;
}

/** Spot price in SOL per whole token. */
export function spotPrice(r: Reserves, decimals: number): number {
  return (Number(r.virtualSol) / Number(r.virtualToken)) * 10 ** decimals / 1e9;
}

export function curveProgressBps(r: Reserves, threshold: bigint): number {
  return Number((r.realSol * BPS) / threshold);
}
