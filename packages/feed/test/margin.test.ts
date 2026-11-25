import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMargin, applyMarginToMarkets, overround, MIN_ODDS } from "../src/index.ts";
import type { Market } from "../src/index.ts";

test("applyMargin with 0% keeps odds (rounded down to 2 decimals)", () => {
  assert.equal(applyMargin(1.85, 0), 1.85);
  assert.equal(applyMargin(2.059, 0), 2.05);
});

test("applyMargin lowers odds and never rounds up", () => {
  assert.equal(applyMargin(2.0, 5), 1.9); // 2 / 1.05 = 1.9047 -> 1.90
  assert.equal(applyMargin(4.2, 3), 4.07); // 4.0776 -> 4.07
});

test("applyMargin floors at MIN_ODDS and handles bad input", () => {
  assert.equal(applyMargin(1.02, 10), MIN_ODDS);
  assert.equal(applyMargin(0.5, 3), MIN_ODDS);
  assert.equal(applyMargin(Number.NaN, 3), MIN_ODDS);
  assert.throws(() => applyMargin(2, -1), RangeError);
});

test("margin raises market overround", () => {
  const m: Market = {
    id: "101",
    name: "1X2",
    suspended: false,
    outcomes: [
      { id: "101", name: "1", odds: 1.85, active: true },
      { id: "102", name: "X", odds: 3.6, active: true },
      { id: "103", name: "2", odds: 4.2, active: true },
    ],
  };
  const [ours] = applyMarginToMarkets([m], 3);
  assert.ok(overround(ours!) > overround(m) + 2.9);
  assert.equal(m.outcomes[0]!.odds, 1.85, "input is not mutated");
});
