"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, errorMessage } from "@/lib/client";
import { faNum, fmtMoney, fmtOdds, outcomeLabel } from "@/lib/i18n";
import { RequireLogin } from "@/components/RequireLogin";

interface BetDto {
  id: number;
  type: "single" | "multi";
  stake: number;
  totalOdds: number;
  potentialWin: number;
  status: "open" | "won" | "lost" | "void";
  payout: number | null;
  placedAt: string;
  selections: { id: number; eventId: number; odds: number; result: string; eventName: string; marketName: string; pick: string }[];
}

const STATUS: Record<BetDto["status"], { label: string; cls: string }> = {
  open: { label: "در جریان", cls: "wt" },
  won: { label: "برنده", cls: "ok" },
  lost: { label: "بازنده", cls: "no" },
  void: { label: "برگشت مبلغ", cls: "mu" },
};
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

  useEffect(() => {
    setBets(null);
    apiFetch<BetDto[]>(`/v1/bets?status=${tab}`).then(setBets).catch((e) => setError(errorMessage(e)));
  }, [tab]);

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
                <b className="num" style={{ color: b.status === "lost" ? "var(--live)" : "var(--primary)" }}>{fmtMoney(b.status === "open" ? b.potentialWin : (b.payout ?? 0))}</b>
              </span>
            </div>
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
