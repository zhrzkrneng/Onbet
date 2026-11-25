import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { api, ApiError, groupByLeague } from "@/lib/api";
import { faNum, sportLabel } from "@/lib/i18n";
import { EventTable } from "@/components/EventCards";
import { ApiDown, Empty, loadNav, Shell, Sidebar, SportChips } from "@/components/Shell";

export const dynamic = "force-dynamic";
const PAGE = 50;

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ league?: string; page?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return { title: `پیش‌بینی ${sportLabel(slug, slug).name}` };
}

export default async function SportPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const league = sp.league && /^\d+$/.test(sp.league) ? Number(sp.league) : undefined;
  const page = sp.page && /^\d+$/.test(sp.page) ? Math.max(1, Number(sp.page)) : 1;
  try {
    const { sports, leagues } = await loadNav(slug);
    const sport = sports.find((s) => s.slug === slug);
    if (!sport) notFound();
    const events = await api.events({ sport: slug, league, status: "live,upcoming", limit: PAGE, offset: (page - 1) * PAGE });
    const label = sportLabel(slug, sport.name);
    const leagueName = league ? leagues.find((l) => l.id === league)?.name : undefined;
    const pages = Math.ceil(events.total / PAGE);
    const href = (p: number) => `/sports/${slug}?${new URLSearchParams({ ...(league ? { league: String(league) } : {}), page: String(p) })}`;

    return (
      <Shell chips={<SportChips sports={sports} active={slug} />} sidebar={<Sidebar sports={sports} leagues={leagues} sport={slug} league={league} />}>
        <div className="sec-h" style={{ marginTop: 0 }}>
          <h1>
            {label.icon} {label.name}
            {leagueName && <span style={{ color: "var(--muted)", fontWeight: 500 }} dir="auto"> · {leagueName}</span>}
          </h1>
          <span style={{ color: "var(--muted)" }}>{faNum(events.total)} بازی</span>
        </div>
        {league && <p style={{ marginBottom: 12 }}><Link href={`/sports/${slug}`} style={{ color: "var(--primary)" }}>× حذف فیلتر لیگ</Link></p>}
        {events.items.length === 0 ? (
          <Empty title="بازی‌ای پیدا نشد" text="برای این ورزش فعلاً بازی با ضریب ثبت نشده است." />
        ) : (
          groupByLeague(events.items).map((g) => <EventTable key={g.league.id} league={g.league} events={g.events} />)
        )}
        {pages > 1 && (
          <div style={{ display: "flex", gap: 8, justifyContent: "center", margin: "16px 0" }}>
            {page > 1 && <Link className="btn btn-o" href={href(page - 1)}>→ قبلی</Link>}
            <span className="btn" style={{ color: "var(--muted)" }}>صفحه {faNum(page)} از {faNum(pages)}</span>
            {page < pages && <Link className="btn btn-o" href={href(page + 1)}>بعدی ←</Link>}
          </div>
        )}
      </Shell>
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    if ((e as { digest?: string })?.digest?.startsWith?.("NEXT_")) throw e;
    return <ApiDown error={e} />;
  }
}
