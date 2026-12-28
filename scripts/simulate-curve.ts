import assert from "node:assert/strict";
import {
  DEFAULTS, LAMPORTS_PER_SOL, BPS, MIN_TOTAL_SUPPLY, MAX_TOTAL_SUPPLY, MIN_GRADUATION_THRESHOLD,
  MAX_GRADUATION_THRESHOLD, MIN_CURVE_ALLOCATION_BPS, MAX_CURVE_ALLOCATION_BPS,
  initialCurve, quoteBuy, quoteSell, migrationTokens, spotPrice, mulDivFloor, CurveError,
  type Reserves, type Fees,
} from "../packages/shared/src/index";

const U64_MAX = (1n << 64n) - 1n;
const k = (r: Reserves) => r.virtualSol * r.virtualToken;
function check(r: Reserves, alloc: bigint, threshold: bigint) {
  for (const v of [r.virtualSol, r.virtualToken, r.realSol, r.realToken]) assert.ok(v >= 0n && v <= U64_MAX);
  assert.ok(r.virtualSol > 0n && r.virtualToken > 0n);
  assert.ok(r.realSol <= threshold && r.realToken <= alloc);
}

let seed = 0x9e3779b97f4a7c15n;
const rand = (n: bigint) => { seed = (seed * 6364136223846793005n + 1442695040888963407n) & U64_MAX; return (seed >> 11n) % n; };

let scenarios = 0, trades = 0;
const feeSets: Fees[] = [{ platformBps: 0n, creatorBps: 0n }, { platformBps: 50n, creatorBps: 25n }, { platformBps: 200n, creatorBps: 100n }];
for (const supply of [MIN_TOTAL_SUPPLY, DEFAULTS.totalSupply, MAX_TOTAL_SUPPLY]) {
  for (const threshold of [MIN_GRADUATION_THRESHOLD, DEFAULTS.graduationThreshold, MAX_GRADUATION_THRESHOLD]) {
    for (const bps of [MIN_CURVE_ALLOCATION_BPS, 8_000n, MAX_CURVE_ALLOCATION_BPS]) {
      for (const f of feeSets) {
        const alloc = mulDivFloor(supply, bps, BPS);
        const start = initialCurve(supply, alloc, threshold);
        let r = start, held = 0n, paid = 0n, received = 0n;
        for (let i = 0; i < 400; i++) {
          const before = k(r);
          try {
            if (held > 0n && rand(3n) === 0n) {
              const amt = 1n + rand(held);
              const q = quoteSell(r, f, amt);
              assert.equal(q.grossSol, q.netSol + q.platformFee + q.creatorFee);
              r = q.after; held -= amt; received += q.netSol;
            } else {
              const amt = 1_000n + rand(threshold / 40n);
              const q = quoteBuy(r, f, threshold, amt);
              assert.ok(q.grossSol <= amt);
              assert.equal(q.grossSol, q.netSol + q.platformFee + q.creatorFee);
              if (q.graduated) break;
              r = q.after; held += q.tokenAmount; paid += q.grossSol;
            }
            trades++;
          } catch (e) { if (!(e instanceof CurveError)) throw e; }
          check(r, alloc, threshold);
          assert.ok(k(r) >= before, "invariant decreased");
          assert.equal(held, alloc - r.realToken);
        }
        if (held > 0n) {
          const q = quoteSell(r, f, held);
          received += q.netSol; r = q.after;
          assert.ok(received <= paid, "round trip profited");
          check(r, alloc, threshold);
        }
        // Graduation from a fresh curve in many small steps and in one shot.
        for (const steps of [1n, 997n]) {
          let c = start, sold = 0n, done = false;
          while (!done) {
            const amt = threshold / steps + threshold / 20n / steps + 10_000n;
            const q = quoteBuy(c, f, threshold, amt);
            c = q.after; sold += q.tokenAmount; done = q.graduated; trades++;
            check(c, alloc, threshold);
          }
          assert.equal(c.realSol, threshold);
          const available = supply - sold;
          const mig = migrationTokens(c, available);
          assert.ok(mig > 0n && mig <= available);
          // Pool opening price matches the final curve price within 0.1%.
          const curveP = (c.virtualSol * 10n ** 18n) / c.virtualToken;
          const poolP = (c.realSol * 10n ** 18n) / mig;
          const diff = curveP > poolP ? curveP - poolP : poolP - curveP;
          assert.ok(diff * 1000n <= curveP + 1000n, "migration price mismatch");
        }
        // Single round trips never profit, even with zero fees.
        for (const amt of [100n, 9_999n, 1_000_000n, threshold / 3n]) {
          try {
            const b = quoteBuy(start, f, threshold, amt);
            const s = quoteSell(b.after, f, b.tokenAmount);
            assert.ok(s.grossSol <= b.netSol);
          } catch (e) { if (!(e instanceof CurveError)) throw e; }
        }
        scenarios++;
      }
    }
  }
}

const d = initialCurve(DEFAULTS.totalSupply, DEFAULTS.curveAllocation, DEFAULTS.graduationThreshold);
const g = quoteBuy(d, { platformBps: 0n, creatorBps: 0n }, DEFAULTS.graduationThreshold, DEFAULTS.graduationThreshold);
const sol = (v: bigint) => Number(v) / 1e9;
const mc = (r: Reserves) => spotPrice(r, DEFAULTS.decimals) * 1e9;
console.log(JSON.stringify({
  scenarios, trades,
  default: {
    virtualSol: sol(d.virtualSol), virtualToken: Number(d.virtualToken) / 1e6,
    initialPriceSol: spotPrice(d, 6), initialMarketCapSol: +mc(d).toFixed(3),
    graduationMarketCapSol: +mc(g.after).toFixed(3),
    tokensSoldAtGraduation: Number(g.tokenAmount) / 1e6,
    migrationTokens: Number(migrationTokens(g.after, DEFAULTS.totalSupply - g.tokenAmount)) / 1e6,
  },
}, null, 2));
console.log("curve simulation passed");
