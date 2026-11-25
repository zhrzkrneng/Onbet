"use client";

import { useBetslip } from "./BetslipProvider";
import { fmtOdds, outcomeLabel } from "@/lib/i18n";

export interface OddButtonProps {
  outcomeId: number;
  eventId: number;
  marketKey: string;
  eventName: string;
  marketName: string;
  /** Raw outcome name from the feed ("1", "Over", ...). */
  name: string;
  /** Label stored in the betslip (team name for 1/2). */
  pick: string;
  odds: number;
  active: boolean;
  /** Hide the outcome label (tables with column headers). */
  compact?: boolean;
}

export function OddButton(p: OddButtonProps) {
  const slip = useBetslip();
  if (!p.active) {
    return (
      <button className="odd lock" disabled aria-label="بازار معلق">
        🔒
      </button>
    );
  }
  const selected = slip.isSelected(p.outcomeId);
  return (
    <button
      className={`odd${selected ? " sel" : ""}`}
      aria-pressed={selected}
      onClick={() =>
        slip.toggle({ outcomeId: p.outcomeId, eventId: p.eventId, marketKey: p.marketKey, eventName: p.eventName, marketName: p.marketName, pick: p.pick, odds: p.odds })
      }
    >
      {!p.compact && <span>{outcomeLabel(p.name)}</span>}
      <b>{fmtOdds(p.odds)}</b>
    </button>
  );
}

export function NoOdds({ cols = 3 }: { cols?: number }) {
  return (
    <>
      {Array.from({ length: cols }, (_, i) => (
        <span key={i} className="odd lock" aria-hidden="true">
          —
        </span>
      ))}
    </>
  );
}
