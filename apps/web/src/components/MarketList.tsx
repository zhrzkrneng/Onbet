"use client";

import { useMemo, useState } from "react";
import type { ApiEventDetail, ApiMarket } from "@/lib/api";
import { marketLabel, selectionLabel } from "@/lib/i18n";
import { OddButton } from "./OddButton";

type Tab = "all" | "main" | "goals" | "handicap" | "other";
const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "همه بازارها" },
  { id: "main", label: "اصلی" },
  { id: "goals", label: "گل‌ها" },
  { id: "handicap", label: "هندیکپ" },
  { id: "other", label: "سایر" },
];

function category(m: ApiMarket): Exclude<Tab, "all"> {
  const n = `${m.name} ${m.type ?? ""}`.toLowerCase();
  if (/handicap|spread/.test(n)) return "handicap";
  if (/over|under|total|both teams|goal|score/.test(n) && !/correct score/.test(n)) return "goals";
  if (/full time result|1x2|double chance|draw no bet|winner|moneyline/.test(n)) return "main";
  return "other";
}

export function MarketList({ event }: { event: ApiEventDetail }) {
  const [tab, setTab] = useState<Tab>("all");
  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: event.markets.length, main: 0, goals: 0, handicap: 0, other: 0 };
    for (const m of event.markets) c[category(m)]++;
    return c;
  }, [event.markets]);
  const markets = tab === "all" ? event.markets : event.markets.filter((m) => category(m) === tab);
  const eventName = `${event.home.name} - ${event.away.name}`;

  return (
    <>
      <div className="mtabs" role="tablist">
        {TABS.filter((t) => t.id === "all" || counts[t.id] > 0).map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
            {t.label} <small className="num">{counts[t.id]}</small>
          </button>
        ))}
      </div>
      {markets.map((m, i) => {
        const name = marketLabel(m.name, m.line);
        return (
          <details key={m.id} className="card mkt" open={i < 6}>
            <summary>
              <span>{name}</span>
              {m.suspended && <span className="tag-s">معلق</span>}
            </summary>
            <div className={`odds${m.outcomes.length === 2 ? " c2" : ""}`}>
              {m.outcomes.map((o) => (
                <OddButton
                  key={o.id}
                  outcomeId={o.id}
                  eventId={event.id}
                  marketKey={m.key}
                  eventName={eventName}
                  marketName={name}
                  name={o.name}
                  pick={selectionLabel(o.name, event.home.name, event.away.name)}
                  odds={o.odds}
                  active={o.active}
                />
              ))}
            </div>
          </details>
        );
      })}
    </>
  );
}
