"use client";

import { useCallback, useEffect, useState } from "react";
import { call, faNum, msg, when } from "@/lib/api";
import { Empty, Notice, PageHead, Pager } from "@/components/ui";
import { useAdmin } from "@/components/Shell";

interface Log { id: string; admin: string; email: string; action: string; entity: string; entityId: string | null; payload: unknown; ip: string | null; createdAt: string }
interface Run { id: number; provider: string; kind: string; startedAt: string; finishedAt: string | null; requests: number; itemCount: number; ok: boolean; error: string | null }

const ACTIONS: Record<string, string> = {
  login: "ورود",
  "event.update": "تغییر بازی",
  "league.update": "تغییر لیگ",
  "sport.update": "تغییر ورزش",
  "user.status": "تغییر وضعیت کاربر",
  "wallet.adjust": "اصلاح موجودی",
  "bet.void": "ابطال شرط",
  "withdrawal.approve": "تأیید برداشت",
  "withdrawal.reject": "رد برداشت",
  "banner.create": "بنر جدید",
  "banner.update": "ویرایش بنر",
  "banner.delete": "حذف بنر",
  "media.upload": "آپلود تصویر",
  "sync.run": "همگام‌سازی دستی",
  "settlement.run": "تسویه‌ی دستی",
  "support.reply": "پاسخ پشتیبانی",
  "promotion.create": "پروموشن جدید",
  "promotion.update": "ویرایش پروموشن",
  "promotion.delete": "حذف پروموشن",
  "support.close": "بستن گفتگوی پشتیبانی",
};

export default function ActivityPage() {
  const me = useAdmin();
  const canSync = me?.permissions.includes("sync");
  const [page, setPage] = useState(1);
  const [log, setLog] = useState<{ total: number; page: number; pageSize: number; items: Log[] } | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [oddsEvents, setOddsEvents] = useState(3);

  const load = useCallback(() => {
    call<typeof log>(`/audit?page=${page}&pageSize=30`).then(setLog).catch((e) => setNote({ ok: false, text: msg(e) }));
    if (canSync) call<Run[]>("/sync/runs").then(setRuns).catch(() => {});
  }, [page, canSync]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (what: "sync" | "settle") => {
    setBusy(what);
    setNote(null);
    try {
      if (what === "sync") {
        const r = await call<{ events: number; results: number; oddsEvents: number; outcomes: number; requests: number }>("/sync/run", "POST", { sport: "soccer", oddsEvents });
        setNote({ ok: true, text: `همگام‌سازی انجام شد: ${faNum(r.events)} بازی، ${faNum(r.results)} به‌روزرسانی نتیجه، ضرایب ${faNum(r.oddsEvents)} بازی (${faNum(r.outcomes)} ضریب) — ${faNum(r.requests)} درخواست OddsPapi مصرف شد.` });
      } else {
        const r = await call<{ events: number; selections: number; bets: number; errors?: number }>("/settlement/run", "POST", {});
        const failed = r.errors ? ` — ${faNum(r.errors)} بازی به‌خاطر خطای منبع داده ماند و دفعه‌ی بعد دوباره بررسی می‌شود.` : "";
        setNote({ ok: true, text: `تسویه انجام شد: ${faNum(r.events)} بازی بررسی، ${faNum(r.bets)} شرط تسویه شد.${failed}` });
      }
      load();
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHead title="فعالیت و همگام‌سازی" />
      {note && <Notice kind={note.ok ? "ok" : "err"}>{note.text}</Notice>}
      {canSync && (
        <div className="two" style={{ marginBottom: 16 }}>
          <div className="card panel">
            <h3>عملیات دستی</h3>
            <p style={{ color: "var(--muted)", fontSize: 12, marginBottom: 12 }}>پلن رایگان OddsPapi فقط ۲۵۰ درخواست در ماه دارد. هر همگام‌سازی ≈ ۱ + تعداد بازی‌ها (+۱) درخواست مصرف می‌کند.</p>
            <div className="row-gap">
              <label className="row-gap" style={{ color: "var(--muted)", fontSize: 13 }}>
                ضرایب
                <input type="number" min={0} max={20} value={oddsEvents} onChange={(e) => setOddsEvents(Math.max(0, Math.min(20, Number(e.target.value) || 0)))} style={{ width: 60, background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8, padding: "4px 8px" }} />
                بازی
              </label>
              <button className="btn btn-p" disabled={busy !== null} onClick={() => run("sync")}>{busy === "sync" ? "در حال همگام‌سازی…" : "🔄 همگام‌سازی فوتبال"}</button>
              <button className="btn btn-o" disabled={busy !== null} onClick={() => run("settle")}>{busy === "settle" ? "در حال تسویه…" : "✅ تسویه‌ی شرط‌ها"}</button>
            </div>
          </div>
          <div className="card tbl">
            <div className="panel" style={{ paddingBottom: 6 }}><h3>آخرین همگام‌سازی‌ها</h3></div>
            <div className="scroll" style={{ maxHeight: 220 }}>
              <table>
                <thead><tr><th>زمان</th><th>نوع</th><th>تعداد</th><th>درخواست</th><th></th></tr></thead>
                <tbody>
                  {runs.slice(0, 15).map((r) => (
                    <tr key={r.id}>
                      <td className="num">{when(r.startedAt)}</td>
                      <td>{r.kind}</td>
                      <td className="num">{faNum(r.itemCount)}</td>
                      <td className="num">{faNum(r.requests)}</td>
                      <td>{r.ok ? <span className="st ok">موفق</span> : <span className="st no" title={r.error ?? ""}>خطا</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      <div className="card tbl">
        <div className="panel" style={{ paddingBottom: 6 }}><h3>لاگ ممیزی مدیران</h3></div>
        {!log ? <div className="skel" style={{ height: 200, margin: 12 }} /> : log.items.length === 0 ? <Empty>هنوز فعالیتی ثبت نشده.</Empty> : (
          <div className="scroll">
            <table>
              <thead><tr><th>زمان</th><th>مدیر</th><th>عمل</th><th>موجودیت</th><th>جزئیات</th><th>IP</th></tr></thead>
              <tbody>
                {log.items.map((l) => (
                  <tr key={l.id}>
                    <td className="num">{when(l.createdAt)}</td>
                    <td>{l.admin}<small dir="ltr">{l.email}</small></td>
                    <td>{ACTIONS[l.action] ?? l.action}</td>
                    <td className="num">{l.entity}{l.entityId ? ` #${l.entityId.slice(0, 8)}` : ""}</td>
                    <td><small dir="ltr" style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.payload ? JSON.stringify(l.payload) : ""}</small></td>
                    <td className="num"><small>{l.ip}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {log && <Pager page={log.page} pageSize={log.pageSize} total={log.total} onPage={setPage} />}
      </div>
    </>
  );
}
