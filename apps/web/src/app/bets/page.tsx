"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, errorMessage } from "@/lib/client";
import { faNum, fmtMoney, fmtOdds, outcomeLabel } from "@/lib/i18n";
import { RequireLogin } from "@/components/RequireLogin";
import { useBetslip } from "@/components/BetslipProvider";
import { useSession } from "@/components/SessionProvider";
import { ClientError } from "@/lib/client";

type Quote = { available: true; amount: number } | { available: false; reason: "disabled" | "not_open" | "lost" | "suspended" | "settling" | "too_small" };

interface BetDto {
  id: number;
  type: "single" | "multi";
  stake: number;
  totalOdds: number;
  potentialWin: number;
  status: "open" | "won" | "lost" | "void" | "cashed_out";
  payout: number | null;
  placedAt: string;
  cashout?: Quote | null;
  selections: { id: number; eventId: number; odds: number; result: string; eventName: string; marketName: string; pick: string }[];
}

const STATUS: Record<BetDto["status"], { label: string; cls: string }> = {
  open: { label: "در جریان", cls: "wt" },
  won: { label: "برنده", cls: "ok" },
  lost: { label: "بازنده", cls: "no" },
  void: { label: "برگشت مبلغ", cls: "mu" },
  cashed_out: { label: "کش‌اوت", cls: "co-st" },
};
const REFRESH_MS = 10_000;
type Trend = "up" | "dn";

/** Live cash-out offer with a two-step confirm (5 s window). */
function CashoutButton({ bet, trend, onDone }: { bet: BetDto; trend: Trend | undefined; onDone: () => void }) {
  const slip = useBetslip();
  const session = useSession();
  const [confirm, setConfirm] = useState(0);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const q = bet.cashout;
  const amount = changed ?? (q?.available ? q.amount : 0);

  useEffect(() => {
    if (confirm <= 0) return;
    const t = setTimeout(() => setConfirm((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [confirm]);
  useEffect(() => {
    setChanged(null);
  }, [q]);

  if (!q || (!q.available && q.reason !== "suspended")) return null;
  if (!q.available) return <button className="co off" disabled>⏸ کش‌اوت موقتاً معلق است</button>;

  const go = async () => {
    if (confirm <= 0) {
      setErr(null);
      setConfirm(5);
      return;
    }
    setBusy(true);
    try {
      const r = await apiFetch<{ amount: number }>(`/v1/bets/${bet.id}/cashout`, { method: "POST", body: { amount } });
      slip.showToast(`✅ ${fmtMoney(r.amount)} تومان به کیف پول اضافه شد`);
      await session.refresh();
      onDone();
    } catch (e) {
      if (e instanceof ClientError && e.code === "cashout_changed" && typeof e.data.amount === "number") setChanged(e.data.amount);
      else setErr(errorMessage(e));
    } finally {
      setBusy(false);
      setConfirm(0);
    }
  };
  return (
    <>
      <button className={`co ${confirm > 0 ? "confirm" : (trend ?? "")}`} disabled={busy} onClick={go} aria-live="polite">
        {busy ? "در حال ثبت…" : confirm > 0 ? <>تأیید کش‌اوت <b className="num">{fmtMoney(amount)}</b>؟ ({faNum(confirm)})</> : <>💰 کش‌اوت <b className="num">{fmtMoney(amount)}</b> تومان {trend && <span className="tr" aria-label={trend === "up" ? "افزایش" : "کاهش"}>{trend === "up" ? "▲" : "▼"}</span>}</>}
      </button>
      {changed !== null && <div className="chg">مبلغ کش‌اوت به <b className="num">{fmtMoney(changed)}</b> تغییر کرد؛ دوباره تأیید کنید.</div>}
      {err && <div className="err" style={{ marginTop: 6 }}>{err}</div>}
    </>
  );
}
const LEG: Record<string, { i: string; cls: string }> = {
  pending: { i: "●", cls: "p" },
  win: { i: "✓", cls: "w" },
  half_win: { i: "½", cls: "w" },
  lose: { i: "✕", cls: "l" },
  half_lose: { i: "½", cls: "l" },
  push: { i: "↩", cls: "v" },
  void: { i: "↩", cls: "v" },
};
const MARKETS: Record<string, string> = { "Full Time Result": "نتیجه نهایی", "Both Teams To Score": "گل زدن هر دو تیم", "Over Under Full Time": "مجموع گل" };
const marketFa = (m: string) => Object.entries(MARKETS).reduce((s, [en, fa]) => s.replace(en, fa), m);
const pickFa = (p: string) => (p === "Draw" ? "مساوی" : outcomeLabel(p));
const dt = new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tehran" });

function BetsInner() {
  const [tab, setTab] = useState<"open" | "settled">("open");
  const [bets, setBets] = useState<BetDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Last offered amount per bet, and the direction of its last change (kept until it changes again).
  const prev = useRef(new Map<number, number>());
  const [trends, setTrends] = useState(new Map<number, Trend>());
  const load = useCallback(async () => {
    try {
      const list = await apiFetch<BetDto[]>(`/v1/bets?status=${tab}`);
      // Compute changes now: a state updater would run later, after prev.current is replaced.
      const changes: [number, Trend][] = [];
      for (const b of list) {
        if (!b.cashout?.available) continue;
        const before = prev.current.get(b.id);
        if (before !== undefined && before !== b.cashout.amount) changes.push([b.id, b.cashout.amount > before ? "up" : "dn"]);
      }
      if (changes.length) setTrends((old) => new Map([...old, ...changes]));
      prev.current = new Map(list.flatMap((b) => (b.cashout?.available ? [[b.id, b.cashout.amount] as [number, number]] : [])));
      setBets(list);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [tab]);
  useEffect(() => {
    setBets(null);
    prev.current = new Map();
    setTrends(new Map());
    void load();
    if (tab !== "open") return;
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [tab, load]);

  return (
    <div className="page">
      <h1>🎟 شرط‌های من</h1>
      <div className="seg" style={{ maxWidth: 360 }}>
        <button className={tab === "open" ? "on" : ""} onClick={() => setTab("open")}>باز</button>
        <button className={tab === "settled" ? "on" : ""} onClick={() => setTab("settled")}>تسویه‌شده</button>
      </div>
      {error && <div className="err">{error}</div>}
      {!bets ? (
        <div className="skel" style={{ height: 140 }} />
      ) : bets.length === 0 ? (
        <div className="card notice">
          <b>{tab === "open" ? "شرط بازی ندارید" : "هنوز شرطی تسویه نشده"}</b>
          <Link href="/" style={{ color: "var(--primary)" }}>مشاهده بازی‌ها ←</Link>
        </div>
      ) : (
        bets.map((b) => (
          <div className="card bc" key={b.id}>
            <div className="hd">
              <b>{b.type === "multi" ? `ترکیبی ${faNum(b.selections.length)}تایی` : "تک"} <small style={{ color: "var(--muted)", fontWeight: 400 }} className="num">#{b.id}</small></b>
              <span className={`st ${STATUS[b.status].cls}`}>{STATUS[b.status].label}</span>
            </div>
            {b.selections.map((s) => (
              <div className="leg" key={s.id}>
                <i className={LEG[s.result]?.cls}>{LEG[s.result]?.i}</i>
                <div>
                  <div dir="auto">{pickFa(s.pick)} <small style={{ color: "var(--muted)" }}>· {marketFa(s.marketName)}</small></div>
                  <small style={{ color: "var(--muted)" }} dir="ltr">{s.eventName}</small>
                </div>
                <span className="o">{fmtOdds(s.odds)}</span>
              </div>
            ))}
            <div className="ft">
              <span>{dt.format(new Date(b.placedAt))}</span>
              <span>مبلغ <b className="num">{fmtMoney(b.stake)}</b> · ضریب <b className="num">{fmtOdds(b.totalOdds)}</b></span>
              <span>
                {b.status === "open" ? "برد احتمالی" : "پرداختی"}{" "}
                <b className="num" style={{ color: b.status === "lost" ? "var(--live)" : b.status === "cashed_out" ? "var(--accent)" : "var(--primary)" }}>{fmtMoney(b.status === "open" ? b.potentialWin : (b.payout ?? 0))}</b>
              </span>
            </div>
            {b.status === "open" && <CashoutButton bet={b} trend={trends.get(b.id)} onDone={load} />}
          </div>
        ))
      )}
    </div>
  );
}

export default function BetsPage() {
  return (
    <RequireLogin title="شرط‌های من">
      <BetsInner />
    </RequireLogin>
  );
}
