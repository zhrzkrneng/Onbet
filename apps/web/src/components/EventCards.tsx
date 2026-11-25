import Link from "next/link";
import type { ApiEventListItem, ApiMarket } from "@/lib/api";
import { fmtDay, fmtTime, liveMinute, marketLabel, selectionLabel } from "@/lib/i18n";
import { NoOdds, OddButton } from "./OddButton";
import { TeamBadge } from "./TeamBadge";

function MainOdds({ e, market, compact }: { e: ApiEventListItem; market: ApiMarket | null; compact?: boolean }) {
  if (!market || market.outcomes.length === 0) return <NoOdds />;
  const eventName = `${e.home.name} - ${e.away.name}`;
  const mName = marketLabel(market.name, market.line);
  return (
    <>
      {market.outcomes.slice(0, 3).map((o) => (
        <OddButton
          key={o.id}
          outcomeId={o.id}
          eventId={e.id}
          marketKey={market.key}
          eventName={eventName}
          marketName={mName}
          name={o.name}
          pick={selectionLabel(o.name, e.home.name, e.away.name)}
          odds={o.odds}
          active={o.active}
          compact={compact}
        />
      ))}
    </>
  );
}

/** Card for live and featured events (home grid). */
export function EventCard({ e }: { e: ApiEventListItem }) {
  const live = e.status === "live";
  const minute = live ? liveMinute(e.startAt) : 0;
  return (
    <div className="card lcard">
      <div className="top">
        <span>{e.league.country ? `${e.league.country} · ` : ""}{e.league.name}</span>
        {live ? <span className="min">{minute > 120 ? "LIVE" : `${minute}'`}</span> : <span className="when">{fmtDay(e.startAt)} {fmtTime(e.startAt)}</span>}
      </div>
      <div className="team">
        <TeamBadge team={e.home} />
        <span className="nm">{e.home.name}</span>
        {e.score && <span className="sc">{e.score.home}</span>}
      </div>
      <div className="team">
        <TeamBadge team={e.away} />
        <span className="nm">{e.away.name}</span>
        {e.score && <span className="sc">{e.score.away}</span>}
      </div>
      {live && (
        <div className="prog">
          <i style={{ width: `${Math.min(100, (minute / 95) * 100)}%` }} />
        </div>
      )}
      <div className="odds" style={live ? undefined : { marginTop: 12 }}>
        <MainOdds e={e} market={e.mainMarket} />
      </div>
      <Link className="more" href={`/match/${e.id}`}>
        {e.marketsCount > 0 ? `+${e.marketsCount} بازار ←` : "جزئیات بازی ←"}
      </Link>
    </div>
  );
}

/** League-grouped table rows for upcoming events. */
export function EventTable({ league, events }: { league: ApiEventListItem["league"]; events: ApiEventListItem[] }) {
  return (
    <div className="card tbl">
      <div className="lh">
        <span>{league.country ? `${league.country} · ` : ""}{league.name}</span>
        <div className="cols">
          <span>۱</span>
          <span>X</span>
          <span>۲</span>
        </div>
      </div>
      {events.map((e) => (
        <div className="row" key={e.id}>
          <span className="t">
            {e.status === "live" ? <span className="badge-live">LIVE</span> : fmtTime(e.startAt)}
            <br />
            {e.status !== "live" && fmtDay(e.startAt)}
          </span>
          <Link className="ts" href={`/match/${e.id}`}>
            <div>
              <TeamBadge team={e.home} />
              {e.home.name}
            </div>
            <div>
              <TeamBadge team={e.away} />
              {e.away.name}
            </div>
          </Link>
          <div className="o3">
            <MainOdds e={e} market={e.mainMarket} compact />
          </div>
          <Link className="mc num" href={`/match/${e.id}`}>
            {e.marketsCount > 0 ? `+${e.marketsCount}` : ""}
          </Link>
        </div>
      ))}
    </div>
  );
}
