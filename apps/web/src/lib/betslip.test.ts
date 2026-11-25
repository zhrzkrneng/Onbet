import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_SELECTIONS, parseStake, summarize, toggleSelection, totalOdds, type Selection } from "./betslip.ts";
import { fmtDay, initials, marketLabel, selectionLabel } from "./i18n.ts";

const sel = (outcomeId: number, eventId: number, odds: number): Selection => ({
  outcomeId,
  eventId,
  marketKey: "101",
  eventName: `E${eventId}`,
  marketName: "نتیجه نهایی",
  pick: "1",
  odds,
});

test("toggle adds, removes, and replaces within the same event", () => {
  let s = toggleSelection([], sel(1, 10, 1.85));
  s = toggleSelection(s, sel(5, 20, 2.05));
  assert.deepEqual(s.map((x) => x.outcomeId), [1, 5]);
  s = toggleSelection(s, sel(2, 10, 3.6)); // other outcome, same event
  assert.deepEqual(s.map((x) => x.outcomeId), [2, 5]);
  s = toggleSelection(s, sel(2, 10, 3.6)); // same outcome again
  assert.deepEqual(s.map((x) => x.outcomeId), [5]);
});

test("toggle respects MAX_SELECTIONS", () => {
  let s: Selection[] = [];
  for (let i = 0; i < MAX_SELECTIONS + 3; i++) s = toggleSelection(s, sel(i, i, 1.1));
  assert.equal(s.length, MAX_SELECTIONS);
});

test("multi: product of odds and potential win", () => {
  const list = [sel(1, 10, 1.85), sel(5, 20, 2.05)];
  assert.equal(totalOdds(list), 3.79);
  const r = summarize(list, "multi", 500_000);
  assert.equal(r.totalStake, 500_000);
  assert.equal(r.totalOdds, 3.79);
  assert.equal(r.potentialWin, 1_895_000);
  assert.equal(r.error, null);
});

test("single: stake per selection; one selection forces single", () => {
  const list = [sel(1, 10, 2), sel(5, 20, 3)];
  const r = summarize(list, "single", 100_000);
  assert.equal(r.totalStake, 200_000);
  assert.equal(r.potentialWin, 500_000);
  assert.equal(summarize([sel(1, 10, 2)], "multi", 100_000).type, "single");
});

test("validation: empty slip and minimum stake", () => {
  assert.equal(summarize([], "multi", 100_000).error, "empty");
  assert.equal(summarize([sel(1, 10, 2)], "single", 5_000).error, "min_stake");
});

test("parseStake handles separators and Persian digits", () => {
  assert.equal(parseStake("500,000"), 500_000);
  assert.equal(parseStake("۲۵۰۰۰۰"), 250_000);
  assert.equal(parseStake(""), 0);
});

test("i18n helpers", () => {
  assert.equal(marketLabel("Full Time Result", 0), "نتیجه نهایی");
  assert.equal(marketLabel("Over Under Full Time", 2.5), "مجموع گل ۲٫۵");
  assert.equal(selectionLabel("1", "Arsenal", "Chelsea"), "Arsenal");
  assert.equal(selectionLabel("Over", "A", "B"), "بیشتر");
  assert.equal(initials("Real Madrid"), "RM");
  assert.equal(initials("Arsenal"), "ARS");
  const now = new Date("2026-11-26T08:00:00Z");
  assert.equal(fmtDay("2026-11-26T18:00:00Z", now), "امروز");
  assert.equal(fmtDay("2026-11-27T18:00:00Z", now), "فردا");
});
