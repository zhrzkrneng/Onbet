import type { Market } from "./types.js";

/** Lowest decimal odds Onbet will ever display. */
export const MIN_ODDS = 1.01;

/**
 * Applies Onbet's margin on top of the source odds.
 * Each implied probability is raised by `marginPercent`, i.e. odds' = odds / (1 + m).
 * Result is rounded DOWN to 2 decimals (never in the player's favour) and floored at MIN_ODDS.
 */
export function applyMargin(odds: number, marginPercent: number): number {
  if (!Number.isFinite(odds) || odds <= 1) return MIN_ODDS;
  if (!Number.isFinite(marginPercent) || marginPercent < 0) {
    throw new RangeError(`marginPercent must be >= 0, got ${marginPercent}`);
  }
  const raw = odds / (1 + marginPercent / 100);
  const rounded = Math.floor(raw * 100 + 1e-9) / 100;
  return Math.max(MIN_ODDS, rounded);
}

export function applyMarginToMarkets(markets: Market[], marginPercent: number): Market[] {
  return markets.map((m) => ({
    ...m,
    outcomes: m.outcomes.map((o) => ({ ...o, odds: applyMargin(o.odds, marginPercent) })),
  }));
}

/** Bookmaker overround of a market in percent (sum of implied probabilities - 100). */
export function overround(market: Market): number {
  const active = market.outcomes.filter((o) => o.active && o.odds > 1);
  if (active.length === 0) return 0;
  const sum = active.reduce((acc, o) => acc + 1 / o.odds, 0);
  return (sum - 1) * 100;
}
