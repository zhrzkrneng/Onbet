/** Pure betslip logic (no React), shared by the UI and tests. */

export interface Selection {
  outcomeId: number;
  eventId: number;
  marketKey: string;
  eventName: string;
  marketName: string;
  pick: string;
  odds: number;
}

export type BetType = "single" | "multi";

export const MIN_STAKE = 10_000;
export const MAX_SELECTIONS = 20;

/**
 * Click on an odds button:
 * - same outcome again -> removed
 * - another outcome of the same event -> replaces it (one pick per event)
 * - otherwise appended (up to MAX_SELECTIONS)
 */
export function toggleSelection(list: Selection[], s: Selection): Selection[] {
  if (list.some((x) => x.outcomeId === s.outcomeId)) return list.filter((x) => x.outcomeId !== s.outcomeId);
  const sameEvent = list.findIndex((x) => x.eventId === s.eventId);
  if (sameEvent >= 0) return list.map((x, i) => (i === sameEvent ? s : x));
  if (list.length >= MAX_SELECTIONS) return list;
  return [...list, s];
}

export function totalOdds(list: Selection[]): number {
  if (list.length === 0) return 0;
  return Math.round(list.reduce((acc, s) => acc * s.odds, 1) * 100) / 100;
}

export interface SlipSummary {
  type: BetType;
  totalStake: number;
  totalOdds: number;
  potentialWin: number;
  error: string | null;
}

/** single: the stake is placed on each selection; multi: one combined bet. */
export function summarize(list: Selection[], type: BetType, stake: number): SlipSummary {
  const effective: BetType = list.length < 2 ? "single" : type;
  const valid = Number.isFinite(stake) ? Math.max(0, Math.floor(stake)) : 0;
  const totalStake = effective === "single" ? valid * list.length : valid;
  const odds = effective === "multi" ? totalOdds(list) : 0;
  const potentialWin = effective === "multi" ? Math.floor(valid * odds) : Math.floor(list.reduce((a, s) => a + valid * s.odds, 0));
  let error: string | null = null;
  if (list.length === 0) error = "empty";
  else if (valid < MIN_STAKE) error = "min_stake";
  return { type: effective, totalStake, totalOdds: effective === "multi" ? odds : list.length === 1 ? list[0]!.odds : 0, potentialWin, error };
}

/** Parses user input like "500,000" or "۵۰۰۰۰۰". */
export function parseStake(input: string): number {
  const latin = input.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[^0-9]/g, "");
  return latin ? Number(latin) : 0;
}
