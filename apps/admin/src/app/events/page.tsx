"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { call, faNum, msg, when } from "@/lib/api";
import { Empty, Notice, PageHead, Pager, Toggle } from "@/components/ui";

interface Ev {
  id: number;
  name: string;
  league: string;
  country: string | null;
  sport: string;
  startAt: string;
  status: "upcoming" | "live" | "finished" | "cancelled";
  hidden: boolean;
  suspended: boolean;
  markets: number;
  openSelections: number;
  oddsSyncedAt: string | null;
}
const ST: Record<Ev["status"], [string, string]> = { upcoming: ["پیش‌رو", "ok"], live: ["زنده", "no"], finished: ["تمام", "mu"], cancelled: ["لغو", "mu"] };

function Events() {
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; page: number; pageSize: number; items: Ev[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: "25", ...(status ? { status } : {}), ...(q.trim() ? { q: q.trim() } : {}) });
    call<typeof data>(`/events?${p}`).then(setData).catch((e) => setErr(msg(e)));
  }, [page, status, q]);
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const patch = async (e: Ev, body: Partial<Pick<Ev, "hidden" | "suspended">>) => {
    setErr(null);
    try {
      await call(`/events/${e.id}`, "PATCH", body);
      setData((d) => d && { ...d, items: d.items.map((x) => (x.id === e.id ? { ...x, ...body } : x)) });
    } catch (x) {
      setErr(msg(x));
    }
  };

  return (
    <>
      <PageHead title="بازی‌ها" />
      <div className="filters">
        <input placeholder="🔍 جستجوی تیم یا لیگ" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <div className="seg">
          {[["", "همه"], ["live", "زنده"], ["upcoming", "پیش‌رو"], ["finished", "تمام"], ["cancelled", "لغو"]].map(([v, l]) => (
            <button key={v} className={status === v ? "on" : ""} onClick={() => { setStatus(v!); setPage(1); }}>{l}</button>
          ))}
        </div>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 12, marginBottom: 10 }}>بازی‌ها خودکار از فید 1xbet می‌آیند. «تعلیق» همه‌ی بازارها را قفل می‌کند (حتی بعد از همگام‌سازی بعدی)؛ «مخفی» بازی را از سایت حذف می‌کند.</p>
      {err && <Notice kind="err">{err}</Notice>}
      <div className="card tbl">
        {!data ? <div className="skel" style={{ height: 200, margin: 12 }} /> : data.items.length === 0 ? <Empty>بازی‌ای پیدا نشد.</Empty> : (
          <div className="scroll">
            <table>
              <thead><tr><th>بازی</th><th>زمان</th><th>وضعیت</th><th>بازار</th><th>انتخاب باز</th><th>آخرین ضریب</th><th>تعلیق</th><th>مخفی</th></tr></thead>
              <tbody>
                {data.items.map((e) => (
                  <tr key={e.id}>
                    <td><b dir="auto">{e.name}</b><small dir="auto">{e.country ? `${e.country} · ` : ""}{e.league}</small></td>
                    <td className="num">{when(e.startAt)}</td>
                    <td><span className={`st ${ST[e.status][1]}`}>{ST[e.status][0]}</span></td>
                    <td className="num">{faNum(e.markets)}</td>
                    <td className="num">{e.openSelections ? <b style={{ color: "var(--accent)" }}>{faNum(e.openSelections)}</b> : "—"}</td>
                    <td className="num">{when(e.oddsSyncedAt)}</td>
                    <td><Toggle label="تعلیق بازی" on={e.suspended} onChange={(v) => patch(e, { suspended: v })} /></td>
                    <td><Toggle label="مخفی کردن بازی" on={e.hidden} onChange={(v) => patch(e, { hidden: v })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </div>
    </>
  );
}

export default function EventsPage() {
  return <Suspense><Events /></Suspense>;
}
