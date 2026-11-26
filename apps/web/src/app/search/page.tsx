import type { Metadata } from "next";
import Link from "next/link";
import { api, groupByLeague } from "@/lib/api";
import { EventTable } from "@/components/EventCards";
import { ApiDown, Empty } from "@/components/Shell";
import { SlipColumn } from "@/components/Betslip";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "جستجو" };

type Props = { searchParams: Promise<{ q?: string }> };

export default async function SearchPage({ searchParams }: Props) {
  const q = ((await searchParams).q ?? "").trim().slice(0, 60);
  let res;
  try {
    res = q.length >= 2 ? await api.search(q) : { events: [], leagues: [] };
  } catch (e) {
    return <ApiDown error={e} />;
  }
  return (
    <div className="grid3" style={{ gridTemplateColumns: "minmax(0,1fr) 320px" }}>
      <main>
        <form action="/search" className="search-page-form" role="search">
          <input name="q" type="search" defaultValue={q} placeholder="نام تیم یا لیگ (حداقل ۲ حرف)…" aria-label="جستجو" autoFocus={!q} />
          <button className="btn btn-p">جستجو</button>
        </form>
        {q.length < 2 ? (
          <Empty title="چه چیزی را جستجو کنیم؟" text="نام تیم یا لیگ را به انگلیسی بنویسید؛ مثلاً Real، Arsenal یا Premier." />
        ) : res.events.length === 0 && res.leagues.length === 0 ? (
          <Empty title={`نتیجه‌ای برای «${q}» پیدا نشد`} text="نام‌ها همان‌طور که در منبع داده آمده‌اند انگلیسی هستند؛ املای دیگری را امتحان کنید." />
        ) : (
          <>
            {res.leagues.length > 0 && (
              <>
                <div className="sec-h" style={{ marginTop: 16 }}><h3>🏆 لیگ‌ها</h3></div>
                <div className="chips" style={{ padding: 0, border: 0, flexWrap: "wrap" }}>
                  {res.leagues.map((l) => (
                    <Link key={l.id} className="chip" href={`/sports/${l.sport}?league=${l.id}`} dir="auto">{l.name}{l.country ? <small>{l.country}</small> : null}</Link>
                  ))}
                </div>
              </>
            )}
            {res.events.length > 0 && (
              <>
                <div className="sec-h"><h3>⚽ بازی‌ها</h3></div>
                {groupByLeague(res.events).map((g) => <EventTable key={g.league.id} league={g.league} events={g.events} />)}
              </>
            )}
          </>
        )}
      </main>
      <SlipColumn />
    </div>
  );
}
