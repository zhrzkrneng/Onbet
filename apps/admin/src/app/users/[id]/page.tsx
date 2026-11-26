"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { AdminError, call, faNum, money, msg, when } from "@/lib/api";
import { Notice, PageHead, Prompt } from "@/components/ui";
import { ResponsibleCard } from "@/components/Responsible";
import { useAdmin } from "@/components/Shell";

interface Detail {
  id: number;
  phone: string;
  status: "active" | "blocked";
  createdAt: string;
  lastLoginAt: string | null;
  adultConfirmedAt: string;
  balance: number;
  betStats: { status: string; count: number; stakes: number; payouts: number }[];
  ledger: { id: string; type: string; amount: number; balanceAfter: number; createdAt: string }[];
  payments: { id: string; kind: string; amount: number; status: string; createdAt: string }[];
}
const LT: Record<string, string> = { deposit: "واریز", withdraw_hold: "درخواست برداشت", withdraw_release: "برگشت برداشت", bet_stake: "ثبت شرط", bet_win: "برد", bet_refund: "برگشت شرط", bet_cashout: "کش‌اوت", adjust: "اصلاح ادمین" };
const BS: Record<string, string> = { open: "باز", won: "برنده", lost: "بازنده", void: "باطل", cashed_out: "کش‌اوت" };

export default function UserDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useAdmin();
  const [u, setU] = useState<Detail | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [adjust, setAdjust] = useState<number | null>(null);
  const [amountText, setAmountText] = useState("");

  const load = useCallback(() => call<Detail>(`/users/${id}`).then(setU).catch((e) => setNote({ ok: false, text: msg(e) })), [id]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!u) return note ? <Notice kind="err">{note.text}</Notice> : <div className="skel" style={{ height: 240 }} />;
  const canWrite = me?.permissions.includes("users.write");
  const canAdjust = me?.permissions.includes("wallet.adjust");

  const setStatus = async (status: "active" | "blocked") => {
    if (status === "blocked" && !window.confirm(`کاربر ${u.phone} مسدود و از همه‌ی دستگاه‌ها خارج شود؟`)) return;
    try {
      await call(`/users/${u.id}`, "PATCH", { status });
      setNote({ ok: true, text: status === "blocked" ? "کاربر مسدود شد و نشست‌هایش باطل شد." : "کاربر فعال شد." });
      await load();
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  };

  return (
    <>
      <PageHead title={`کاربر #${u.id}`}>
        <Link className="btn btn-o" href="/users">→ بازگشت</Link>
        <Link className="btn btn-o" href={`/bets?userId=${u.id}`}>🧾 شرط‌ها</Link>
        {canWrite && (u.status === "active" ? <button className="btn btn-d" onClick={() => setStatus("blocked")}>مسدود کردن</button> : <button className="btn btn-p" onClick={() => setStatus("active")}>رفع مسدودی</button>)}
      </PageHead>
      {note && <Notice kind={note.ok ? "ok" : "err"}>{note.text}</Notice>}
      <div className="k4">
        <div className="card kpi"><small>موبایل</small><div className="v num" dir="ltr" style={{ textAlign: "right", fontSize: 18 }}>{u.phone}</div><div className="d">{u.status === "active" ? "فعال" : "مسدود"}</div></div>
        <div className="card kpi"><small>موجودی</small><div className="v num">{money(u.balance)}</div><div className="d">تومان</div></div>
        <div className="card kpi"><small>عضویت</small><div className="v num" style={{ fontSize: 16 }}>{when(u.createdAt)}</div><div className="d">تأیید ۱۸+: {when(u.adultConfirmedAt)}</div></div>
        <div className="card kpi"><small>آخرین ورود</small><div className="v num" style={{ fontSize: 16 }}>{when(u.lastLoginAt)}</div></div>
      </div>

      <ResponsibleCard userId={u.id} canKyc={!!me?.permissions.includes("kyc")} />

      <div className="two">
        <div className="card tbl">
          <div className="panel" style={{ paddingBottom: 6 }}><h3>دفتر کل (۵۰ مورد آخر)</h3></div>
          <div className="scroll">
            <table>
              <thead><tr><th>تاریخ</th><th>نوع</th><th>مبلغ</th><th>موجودی بعد</th></tr></thead>
              <tbody>
                {u.ledger.map((e) => (
                  <tr key={e.id}>
                    <td className="num">{when(e.createdAt)}</td>
                    <td>{LT[e.type] ?? e.type}</td>
                    <td className={`num ${e.amount > 0 ? "plus" : ""}`} dir="ltr" style={{ textAlign: "right" }}>{e.amount > 0 ? "+" : ""}{money(e.amount)}</td>
                    <td className="num">{money(e.balanceAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <div className="card panel">
            <h3>آمار شرط</h3>
            {u.betStats.length === 0 ? <small style={{ color: "var(--muted)" }}>هنوز شرطی ندارد.</small> : u.betStats.map((s) => (
              <div key={s.status} className="row-gap" style={{ justifyContent: "space-between", padding: "4px 0" }}>
                <span>{BS[s.status] ?? s.status} · {faNum(s.count)}</span>
                <span className="num" style={{ color: "var(--muted)" }}>{money(s.stakes)} / {money(s.payouts)}</span>
              </div>
            ))}
          </div>
          {canAdjust && (
            <form className="card panel" onSubmit={(e) => { e.preventDefault(); setAdjust(Number(amountText.replace(/[^\d-]/g, ""))); }}>
              <h3>اصلاح دستی موجودی</h3>
              <div className="fld">
                <label htmlFor="adj">مبلغ (منفی برای کسر)</label>
                <input id="adj" className="num" dir="ltr" placeholder="+100000 یا -50000" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
              </div>
              <button className="btn btn-o" disabled={!/^-?\d+$/.test(amountText.replace(/,/g, "")) || Number(amountText.replace(/,/g, "")) === 0}>ثبت اصلاح…</button>
              <small style={{ display: "block", color: "var(--muted)", marginTop: 8 }}>با دلیل در لاگ ممیزی ثبت می‌شود.</small>
            </form>
          )}
        </div>
      </div>
      {adjust !== null && (
        <Prompt
          title={`${adjust > 0 ? "افزایش" : "کسر"} ${money(Math.abs(adjust))} تومان`}
          label="دلیل (اجباری)"
          confirm="تأیید اصلاح"
          danger={adjust < 0}
          onClose={() => setAdjust(null)}
          onSubmit={async (reason) => {
            try {
              const r = await call<{ balance: number }>(`/users/${u.id}/adjust`, "POST", { amount: adjust, reason });
              setNote({ ok: true, text: `موجودی جدید: ${money(r.balance)} تومان` });
              setAmountText("");
              await load();
            } catch (e) {
              throw new Error(e instanceof AdminError ? msg(e) : String(e));
            }
          }}
        />
      )}
    </>
  );
}
