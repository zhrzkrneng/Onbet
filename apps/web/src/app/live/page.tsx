import type { Metadata } from "next";
import { api, groupByLeague } from "@/lib/api";
import { faNum } from "@/lib/i18n";
import { EventCard } from "@/components/EventCards";
import { ApiDown, Empty, loadNav, Shell, Sidebar, SportChips } from "@/components/Shell";
import { AutoRefresh } from "@/components/Chrome";

export const metadata: Metadata = { title: "بازی‌های زنده" };
export const dynamic = "force-dynamic";

export default async function LivePage() {
  try {
    const [{ sports, leagues }, live] = await Promise.all([loadNav("soccer"), api.events({ status: "live", limit: 100 })]);
    return (
      <Shell chips={<SportChips sports={sports} />} sidebar={<Sidebar sports={sports} leagues={leagues} sport="soccer" />}>
        <AutoRefresh seconds={15} />
        <div className="sec-h" style={{ marginTop: 0 }}>
          <h1><span className="badge-live">LIVE</span> زنده · {faNum(live.total)} بازی</h1>
        </div>
        {live.items.length === 0 ? (
          <Empty title="در حال حاضر بازی زنده‌ای نیست" text="این صفحه هر ۱۵ ثانیه خودکار به‌روز می‌شود." />
        ) : (
          groupByLeague(live.items).map((g) => (
            <section key={g.league.id} style={{ marginBottom: 16 }}>
              <div className="sec-h" style={{ margin: "8px 0" }}><h3 style={{ fontSize: 14 }}>{g.league.name}</h3></div>
              <div className="live-grid">{g.events.map((e) => <EventCard key={e.id} e={e} />)}</div>
            </section>
          ))
        )}
      </Shell>
    );
  } catch (e) {
    return <ApiDown error={e} />;
  }
}
