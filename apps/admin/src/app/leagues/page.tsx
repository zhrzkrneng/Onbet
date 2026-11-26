"use client";

import { useCallback, useEffect, useState } from "react";
import { call, faNum, msg } from "@/lib/api";
import { Empty, Notice, PageHead, Pager, Toggle } from "@/components/ui";
import { CashoutSettings } from "@/components/CashoutSettings";

interface League { id: number; name: string; country: string | null; sport: string; enabled: boolean; marginPercent: number | null; events: number }
interface Sport { id: number; slug: string; name: string; enabled: boolean; events: number }

function MarginCell({ l, global, onSave }: { l: League; global: number; onSave: (v: number | null) => Promise<void> }) {
  const [v, setV] = useState(l.marginPercent == null ? "" : String(l.marginPercent));
  const [busy, setBusy] = useState(false);
  const dirty = v !== (l.marginPercent == null ? "" : String(l.marginPercent));
  return (
    <form className="row-gap" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave(v === "" ? null : Number(v)); setBusy(false); }}>
      <input className="num" style={{ width: 70, background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8, padding: "4px 8px" }} inputMode="decimal" placeholder={`${global}`} value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ""))} aria-label="حاشیه‌ی سود لیگ" />
      <span style={{ color: "var(--muted)" }}>٪</span>
      {dirty && <button className="btn btn-p btn-s" disabled={busy || (v !== "" && (Number(v) < 0 || Number(v) > 30))}>ذخیره</button>}
    </form>
  );
}

export default function LeaguesPage() {
  const [sports, setSports] = useState<Sport[]>([]);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; page: number; pageSize: number; globalMarginPercent: number; items: League[] } | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: "25", ...(q.trim() ? { q: q.trim() } : {}) });
    call<typeof data>(`/leagues?${p}`).then(setData).catch((e) => setNote({ ok: false, text: msg(e) }));
  }, [page, q]);
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);
  useEffect(() => {
    call<Sport[]>("/sports").then(setSports).catch(() => {});
  }, []);

  const patchLeague = async (l: League, body: Partial<Pick<League, "enabled" | "marginPercent">>) => {
    try {
      const r = await call<Pick<League, "id" | "enabled" | "marginPercent">>(`/leagues/${l.id}`, "PATCH", body);
      setData((d) => d && { ...d, items: d.items.map((x) => (x.id === l.id ? { ...x, ...r } : x)) });
      setNote({ ok: true, text: "marginPercent" in body ? `حاشیه‌ی «${l.name}» ذخیره شد و ضرایب باز این لیگ بلافاصله دوباره قیمت‌گذاری شدند.` : `«${l.name}» ${body.enabled ? "فعال" : "غیرفعال"} شد.` });
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  };
  const patchSport = async (s: Sport, enabled: boolean) => {
    try {
      await call(`/sports/${s.id}`, "PATCH", { enabled });
      setSports((list) => list.map((x) => (x.id === s.id ? { ...x, enabled } : x)));
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  };

  return (
    <>
      <PageHead title="لیگ‌ها، ورزش‌ها و حاشیه‌ی سود" />
      {note && <Notice kind={note.ok ? "ok" : "err"}>{note.text}</Notice>}
      <CashoutSettings />
      <div className="card panel" style={{ marginBottom: 16 }}>
        <h3>ورزش‌ها</h3>
        <div className="row-gap">
          {sports.filter((s) => s.events > 0 || !s.enabled).map((s) => (
            <span key={s.id} className="card row-gap" style={{ padding: "6px 10px" }}>
              <Toggle label={`ورزش ${s.name}`} on={s.enabled} onChange={(v) => patchSport(s, v)} />
              {s.name} <small className="num" style={{ color: "var(--muted)" }}>{faNum(s.events)}</small>
            </span>
          ))}
        </div>
      </div>
      <div className="filters">
        <input placeholder="🔍 نام لیگ یا کشور" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        {data && <span style={{ color: "var(--muted)", alignSelf: "center", fontSize: 12 }}>حاشیه‌ی پیش‌فرض: <b className="num">{data.globalMarginPercent}٪</b> — خالی بگذارید تا از پیش‌فرض استفاده شود.</span>}
      </div>
      <div className="card tbl">
        {!data ? <div className="skel" style={{ height: 200, margin: 12 }} /> : data.items.length === 0 ? <Empty>لیگی پیدا نشد.</Empty> : (
          <div className="scroll">
            <table>
              <thead><tr><th>لیگ</th><th>ورزش</th><th>بازی</th><th>حاشیه‌ی سود</th><th>فعال</th></tr></thead>
              <tbody>
                {data.items.map((l) => (
                  <tr key={l.id}>
                    <td><b dir="auto">{l.name}</b><small dir="auto">{l.country}</small></td>
                    <td>{l.sport}</td>
                    <td className="num">{faNum(l.events)}</td>
                    <td><MarginCell l={l} global={data.globalMarginPercent} onSave={(v) => patchLeague(l, { marginPercent: v })} /></td>
                    <td><Toggle label={`لیگ ${l.name}`} on={l.enabled} onChange={(v) => patchLeague(l, { enabled: v })} /></td>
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
