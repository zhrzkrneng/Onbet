import type { Metadata } from "next";
import Link from "next/link";
import { api, groupByLeague, type ApiEvent } from "@/lib/api";
import { fmtTime, sportLabel } from "@/lib/i18n";
import { TeamBadge } from "@/components/TeamBadge";
import { ApiDown, Empty } from "@/components/Shell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "نتایج" };

const DAYS = ["امروز", "دیروز", "پریروز"];
type Props = { searchParams: Promise<{ day?: string; sport?: string }> };

function ResultRow({ e }: { e: ApiEvent }) {
  return (
    <div className="row">
      <span className="t num">{fmtTime(e.startAt)}</span>
      <Link className="ts" href={`/match/${e.id}`}>
        <div><TeamBadge team={e.home} />{e.home.name}</div>
        <div><TeamBadge team={e.away} />{e.away.name}</div>
      </Link>
      <div className="res">
        {e.status === "cancelled" ? (
          <span className="st-c">لغو</span>
        ) : e.score ? (
          <b className="num" dir="ltr">{e.score.home} - {e.score.away}</b>
        ) : (
          <small>پایان یافته</small>
        )}
      </div>
    </div>
  );
}

export default async function ResultsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const day = Math.min(Math.max(Number(sp.day ?? 0) || 0, 0), 2);
  const sport = sp.sport && /^[a-z-]{2,40}$/.test(sp.sport) ? sp.sport : undefined;
  let data;
  let sports;
  try {
    [data, sports] = await Promise.all([api.results({ sport, day }), api.sports()]);
  } catch (e) {
    return <ApiDown error={e} />;
  }
  const href = (d: number, s?: string) => `/results?${new URLSearchParams({ ...(d ? { day: String(d) } : {}), ...(s ? { sport: s } : {}) })}`;
  return (
    <div className="page" style={{ maxWidth: 1000 }}>
      <h1>📋 نتایج</h1>
      <div className="filters-row">
        <div className="seg">
          {DAYS.map((label, d) => (
            <Link key={d} className={d === day ? "on" : ""} href={href(d, sport)}>{label}</Link>
          ))}
        </div>
        <div className="chips" style={{ padding: 0, border: 0 }}>
          <Link className={`chip${!sport ? " on" : ""}`} href={href(day)}>همه</Link>
          {sports.filter((s) => s.live + s.upcoming > 0 || s.slug === sport).map((s) => {
            const l = sportLabel(s.slug, s.name);
            return <Link key={s.id} className={`chip${sport === s.slug ? " on" : ""}`} href={href(day, s.slug)}>{l.icon} {l.name}</Link>;
          })}
        </div>
      </div>
      {data.items.length === 0 ? (
        <Empty title={`نتیجه‌ای برای ${DAYS[day]} ثبت نشده`} text="نتایج بعد از پایان بازی‌ها و اعلام رسمی اضافه می‌شوند." />
      ) : (
        groupByLeague(data.items).map((g) => (
          <div className="card tbl" key={g.league.id}>
            <div className="lh"><span dir="auto">{g.league.country ? `${g.league.country} · ` : ""}{g.league.name}</span></div>
            {g.events.map((e) => <ResultRow key={e.id} e={e} />)}
          </div>
        ))
      )}
    </div>
  );
}
