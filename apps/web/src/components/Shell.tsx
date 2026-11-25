import Link from "next/link";
import type { ReactNode } from "react";
import { api, ApiError, type ApiLeague, type ApiSport } from "@/lib/api";
import { faNum, sportLabel } from "@/lib/i18n";
import { SlipColumn } from "./Betslip";

export async function loadNav(activeSport = "soccer"): Promise<{ sports: ApiSport[]; leagues: ApiLeague[] }> {
  const sports = await api.sports();
  const leagues = await api.leagues(activeSport).catch(() => []);
  return { sports, leagues };
}

export function SportChips({ sports, active }: { sports: ApiSport[]; active?: string }) {
  const visible = sports.filter((s) => s.live + s.upcoming > 0 || s.slug === active);
  return (
    <div className="chips" role="navigation" aria-label="ورزش‌ها">
      <Link className={`chip${!active ? " on" : ""}`} href="/">🔥 همه</Link>
      {visible.map((s) => {
        const l = sportLabel(s.slug, s.name);
        return (
          <Link key={s.id} className={`chip${active === s.slug ? " on" : ""}`} href={`/sports/${s.slug}`}>
            {l.icon} {l.name} <small>{s.live + s.upcoming}</small>
          </Link>
        );
      })}
    </div>
  );
}

export function Sidebar({ sports, leagues, sport, league }: { sports: ApiSport[]; leagues: ApiLeague[]; sport: string; league?: number }) {
  const top = [...leagues].sort((a, b) => b.events - a.events).slice(0, 12);
  return (
    <aside className="card side" aria-label="لیگ‌ها و ورزش‌ها">
      {top.length > 0 && (
        <>
          <h4>لیگ‌های پربازی</h4>
          {top.map((l) => (
            <Link key={l.id} className={league === l.id ? "on" : ""} href={`/sports/${sport}?league=${l.id}`}>
              <span dir="auto">{l.name}</span>
              <small className="num">{l.events}</small>
            </Link>
          ))}
        </>
      )}
      <h4>ورزش‌ها</h4>
      {sports.map((s) => {
        const lb = sportLabel(s.slug, s.name);
        return (
          <Link key={s.id} className={sport === s.slug ? "on" : ""} href={`/sports/${s.slug}`}>
            <span>{lb.icon} {lb.name}</span>
            <small className="num">{s.live + s.upcoming || ""}</small>
          </Link>
        );
      })}
    </aside>
  );
}

export function Shell({ chips, sidebar, children }: { chips: ReactNode; sidebar: ReactNode; children: ReactNode }) {
  return (
    <>
      {chips}
      <div className="grid3">
        {sidebar}
        <main>{children}</main>
        <SlipColumn />
      </div>
    </>
  );
}

export function ApiDown({ error }: { error: unknown }) {
  const unreachable = error instanceof ApiError && error.status === 0;
  return (
    <div className="grid3" style={{ gridTemplateColumns: "1fr" }}>
      <div className="card notice">
        <b>{unreachable ? "اتصال به سرور برقرار نشد" : "خطا در دریافت اطلاعات"}</b>
        {unreachable ? "سرور API در دسترس نیست. چند لحظه بعد دوباره تلاش کنید." : "لطفاً صفحه را دوباره بارگذاری کنید."}
      </div>
    </div>
  );
}

export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="card notice">
      <b>{title}</b>
      {text}
    </div>
  );
}

export const countLabel = (n: number) => `${faNum(n)} بازی`;
