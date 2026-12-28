import { test } from "node:test";
import assert from "node:assert/strict";
import { finalTicker, initialCurve, quoteBuy, quoteSell, DEFAULTS, LAMPORTS_PER_SOL } from "./index";

test("ticker suffix", () => {
  assert.equal(finalTicker("CATZ"), "CATZTURE");
  for (const bad of ["", "catz", "ABCDEFG", "A-B"]) assert.throws(() => finalTicker(bad));
});

test("default curve", () => {
  const r = initialCurve(DEFAULTS.totalSupply, DEFAULTS.curveAllocation, DEFAULTS.graduationThreshold);
  assert.equal(r.virtualSol, 25n * LAMPORTS_PER_SOL);
  const f = { platformBps: 50n, creatorBps: 25n };
  const b = quoteBuy(r, f, DEFAULTS.graduationThreshold, LAMPORTS_PER_SOL);
  assert.equal(b.platformFee, 5_000_000n);
  assert.equal(b.creatorFee, 2_500_000n);
  const s = quoteSell(b.after, f, b.tokenAmount);
  assert.ok(s.netSol < LAMPORTS_PER_SOL);
});
