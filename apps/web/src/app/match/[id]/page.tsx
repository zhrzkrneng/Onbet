import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { fmtDay, fmtTime, liveMinute, sportLabel } from "@/lib/i18n";
import { MarketList } from "@/components/MarketList";
import { TeamBadge } from "@/components/TeamBadge";
import { ApiDown, Empty, loadNav, Shell, Sidebar, SportChips } from "@/components/Shell";
import { AutoRefresh } from "@/components/Chrome";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };

async function load(id: string) {
  if (!/^\d+$/.test(id)) notFound();
  try {
    return await api.event(Number(id));
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  try {
    const e = await load(id);
    return { title: `${e.home.name} - ${e.away.name}` };
  } catch {
    return { title: "جزئیات بازی" };
  }
}

export default async function MatchPage({ params }: Props) {
  const { id } = await params;
  let e;
  let nav;
  try {
    e = await load(id);
    nav = await loadNav(e.sport.slug);
  } catch (err) {
    if ((err as { digest?: string })?.digest?.startsWith?.("NEXT_")) throw err;
    return <ApiDown error={err} />;
  }
  const live = e.status === "live";
  const sl = sportLabel(e.sport.slug, e.sport.name);

  return (
    <Shell chips={<SportChips sports={nav.sports} active={e.sport.slug} />} sidebar={<Sidebar sports={nav.sports} leagues={nav.leagues} sport={e.sport.slug} league={e.league.id} />}>
      {live && <AutoRefresh seconds={15} />}
      <section className="card mhead">
        <div className="crumb">
          <Link href={`/sports/${e.sport.slug}`}>{sl.icon} {sl.name}</Link> ·{" "}
          <Link href={`/sports/${e.sport.slug}?league=${e.league.id}`} dir="auto">{e.league.country ? `${e.league.country} · ` : ""}{e.league.name}</Link>
        </div>
        <div className="vs">
          <div className="tm"><TeamBadge team={e.home} />{e.home.name}</div>
          <div>
            {e.score ? <div className="score">{e.score.home} : {e.score.away}</div> : <div className="kick">{fmtDay(e.startAt)}<br /><b className="num" style={{ fontSize: 24 }}>{fmtTime(e.startAt)}</b></div>}
            {live && <span className="badge-live">LIVE {liveMinute(e.startAt)}&apos;</span>}
            {e.status === "finished" && <span style={{ color: "var(--muted)" }}>پایان بازی</span>}
            {e.status === "cancelled" && <span style={{ color: "var(--live)" }}>لغو شده</span>}
          </div>
          <div className="tm"><TeamBadge team={e.away} />{e.away.name}</div>
        </div>
      </section>
      {e.markets.length > 0 ? (
        <MarketList event={e} />
      ) : (
        <div style={{ marginTop: 16 }}>
          <Empty title="ضرایب این بازی هنوز منتشر نشده" text="ضرایب پیش از شروع بازی اضافه می‌شوند؛ کمی بعد دوباره سر بزنید." />
        </div>
      )}
    </Shell>
  );
}
