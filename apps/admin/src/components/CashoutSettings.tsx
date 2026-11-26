"use client";

import { useEffect, useState } from "react";
import { call, faNum, money, msg } from "@/lib/api";
import { Toggle } from "./ui";

interface S {
  enabled: boolean;
  marginPercent: number;
  last24h: { count: number; paid: number; stakes: number };
}

/** Cash-out switch + margin (leagues & margins page). */
export function CashoutSettings() {
  const [s, setS] = useState<S | null>(null);
  const [m, setM] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    call<S>("/settings/cashout").then((r) => { setS(r); setM(String(r.marginPercent)); }).catch((e) => setNote({ ok: false, text: msg(e) }));
  }, []);
  if (!s) return note ? <div className="err">{note.text}</div> : null;
  const save = async (body: Partial<Pick<S, "enabled" | "marginPercent">>) => {
    try {
      const r = await call<Pick<S, "enabled" | "marginPercent">>("/settings/cashout", "PATCH", body);
      setS({ ...s, ...r });
      setM(String(r.marginPercent));
      setNote({ ok: true, text: "enabled" in body ? (r.enabled ? "کش‌اوت روشن شد." : "کش‌اوت خاموش شد؛ دکمه‌ی کش‌اوت از سایت حذف می‌شود.") : `حاشیه‌ی کش‌اوت ${faNum(r.marginPercent)}٪ شد.` });
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  };
  const dirty = m !== String(s.marginPercent);
  const valid = m !== "" && Number(m) >= 0 && Number(m) <= 30;
  return (
    <div className="card panel" style={{ marginBottom: 16 }}>
      <h3>💰 کش‌اوت</h3>
      <div className="row-gap" style={{ marginBottom: 10 }}>
        <Toggle label="کش‌اوت در سایت" on={s.enabled} onChange={(v) => save({ enabled: v })} />
        <span>کش‌اوت در سایت {s.enabled ? "روشن" : "خاموش"}</span>
        <form className="row-gap" style={{ marginRight: "auto" }} onSubmit={(e) => { e.preventDefault(); if (valid) void save({ marginPercent: Number(m) }); }}>
          <label htmlFor="co-m" style={{ color: "var(--muted)", fontSize: 12 }}>حاشیه‌ی کش‌اوت</label>
          <input id="co-m" className="num" style={{ width: 70, background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 8, padding: "4px 8px" }} inputMode="decimal" value={m} onChange={(e) => setM(e.target.value.replace(/[^\d.]/g, ""))} />
          <span style={{ color: "var(--muted)" }}>٪</span>
          {dirty && <button className="btn btn-p btn-s" disabled={!valid}>ذخیره</button>}
        </form>
      </div>
      <small style={{ color: "var(--muted)", display: "block" }}>
        مبلغ پیشنهادی = مبلغ شرط × ضریب ثبت‌شده ÷ ضریب فعلی انتخاب‌های باز × (۱ − حاشیه). فقط وقتی همه‌ی انتخاب‌های باز قابل شرط‌بندی باشند پیشنهاد می‌شود.
        {" "}۲۴ ساعت اخیر: <b className="num">{faNum(s.last24h.count)}</b> کش‌اوت، پرداخت <b className="num">{money(s.last24h.paid)}</b> از مبلغ شرط <b className="num">{money(s.last24h.stakes)}</b>.
      </small>
      {note && <div className={note.ok ? "ok-box" : "err"} style={{ marginTop: 8 }}>{note.text}</div>}
    </div>
  );
}
