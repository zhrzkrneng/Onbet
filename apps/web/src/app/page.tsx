import Link from "next/link";
import { api, groupByLeague } from "@/lib/api";
import { faNum } from "@/lib/i18n";
import { BallMark } from "@/components/Logo";
import { EventCard, EventTable } from "@/components/EventCards";
import { ApiDown, Empty, loadNav, Shell, Sidebar, SportChips } from "@/components/Shell";
import { AutoRefresh } from "@/components/Chrome";

export const dynamic = "force-dynamic";

export default async function Home() {
  try {
    const [{ sports, leagues }, live, upcoming] = await Promise.all([
      loadNav("soccer"),
      api.events({ status: "live", limit: 8 }),
      api.events({ status: "upcoming", limit: 60 }),
    ]);
    const featured = upcoming.items.filter((e) => e.mainMarket).slice(0, 6);
    const rest = upcoming.items.filter((e) => !featured.includes(e)).slice(0, 40);

    return (
      <Shell chips={<SportChips sports={sports} />} sidebar={<Sidebar sports={sports} leagues={leagues} sport="soccer" />}>
        <AutoRefresh seconds={30} />
        <section className="banner" aria-label="پیشنهاد ویژه">
          <span className="tag">بونوس خوش‌آمد</span>
          <h2>۱۰۰٪ بونوس روی اولین واریز</h2>
          <p>ثبت‌نام کن، واریز کن و با دو برابر موجودی پیش‌بینی کن. (به‌زودی)</p>
          <Link className="btn btn-p" href="/live">مشاهده بازی‌های زنده</Link>
          <BallMark className="ball" />
        </section>

        <div className="sec-h">
          <h3><span className="badge-live">LIVE</span> بازی‌های زنده</h3>
          <Link href="/live">همه {faNum(live.total)} بازی ←</Link>
        </div>
        {live.items.length > 0 ? (
          <div className="live-grid">{live.items.map((e) => <EventCard key={e.id} e={e} />)}</div>
        ) : (
          <Empty title="در حال حاضر بازی زنده‌ای نیست" text="بازی‌های پیش رو را در پایین ببینید." />
        )}

        {featured.length > 0 && (
          <>
            <div className="sec-h"><h3>⭐ پیشنهادهای ویژه</h3></div>
            <div className="live-grid">{featured.map((e) => <EventCard key={e.id} e={e} />)}</div>
          </>
        )}

        <div className="sec-h">
          <h3>📅 بازی‌های پیش رو</h3>
          <Link href="/sports/soccer">مشاهده همه ←</Link>
        </div>
        {rest.length > 0 ? (
          groupByLeague(rest).map((g) => <EventTable key={g.league.id} league={g.league} events={g.events} />)
        ) : (
          <Empty title="بازی پیش رویی ثبت نشده" text="به‌زودی بازی‌های جدید اضافه می‌شوند." />
        )}
      </Shell>
    );
  } catch (e) {
    return <ApiDown error={e} />;
  }
}
