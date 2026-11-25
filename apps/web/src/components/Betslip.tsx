"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MIN_STAKE, parseStake } from "@/lib/betslip";
import { apiFetch, ClientError, errorMessage } from "@/lib/client";
import { fmtMoney, fmtOdds, outcomeLabel } from "@/lib/i18n";
import { useBetslip } from "./BetslipProvider";
import { useSession } from "./SessionProvider";

const QUICK = [100_000, 200_000, 500_000, 1_000_000];
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export function Betslip() {
  const slip = useBetslip();
  const { selections, summary } = slip;
  const [stakeText, setStakeText] = useState(fmtMoney(slip.stake));
  const [acceptChanges, setAcceptChanges] = useState(true);

  useEffect(() => {
    setStakeText(fmtMoney(slip.stake));
  }, [slip.stake]);

  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; walletLink?: boolean } | null>(null);
  // One key per slip attempt: a double click or network retry never places the same slip twice.
  const keyRef = useRef<string>(newKey());

  // Any change to the slip is a new attempt (the error message stays visible until the next attempt).
  useEffect(() => {
    keyRef.current = newKey();
  }, [selections, slip.type, slip.stake]);

  const place = async () => {
    if (summary.error || busy) return;
    if (!session.me) {
      slip.setAuthOpen(true);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const r = await apiFetch<{ bets: { id: number }[] }>("/v1/bets", {
        method: "POST",
        body: {
          type: summary.type,
          stake: slip.stake,
          acceptOddsChanges: acceptChanges,
          idempotencyKey: keyRef.current,
          selections: selections.map((s) => ({ outcomeId: s.outcomeId, odds: s.odds })),
        },
      });
      slip.clear();
      slip.setSheetOpen(false);
      slip.showToast(r.bets.length > 1 ? `✅ ${r.bets.length} شرط ثبت شد` : "✅ شرط شما ثبت شد");
      void session.refresh();
    } catch (e) {
      if (e instanceof ClientError && e.code === "odds_changed") slip.applyOddsChanges((e.data.changes as { outcomeId: number; odds: number }[]) ?? []);
      if (e instanceof ClientError && e.code === "selection_unavailable") slip.markUnavailable((e.data.outcomeIds as number[]) ?? []);
      if (e instanceof ClientError && e.code === "unauthorized") {
        await session.refresh();
        slip.setAuthOpen(true);
      }
      setMessage({ text: errorMessage(e), walletLink: e instanceof ClientError && e.code === "insufficient_balance" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card slip" aria-label="برگه شرط">
      <div className="tabs">
        <button className="on">
          برگه شرط <span className="cnt">{selections.length}</span>
        </button>
        <Link href="/bets" style={{ flex: 1, padding: 12, color: "var(--muted)", textAlign: "center", fontWeight: 500 }} onClick={() => slip.setSheetOpen(false)}>
          شرط‌های من
        </Link>
      </div>

      {selections.length === 0 ? (
        <div className="empty">
          <div>🧾</div>
          برگه شرط خالی است
          <br />
          <small>روی یک ضریب کلیک کنید تا اضافه شود</small>
        </div>
      ) : (
        <>
          <div className="stype">
            <button className={summary.type === "single" ? "on" : ""} onClick={() => slip.setType("single")}>
              تک
            </button>
            <button className={summary.type === "multi" ? "on" : ""} onClick={() => slip.setType("multi")} disabled={selections.length < 2}>
              ترکیبی
            </button>
            <button disabled title="به‌زودی">
              سیستمی
            </button>
          </div>
          <div className="sitems">
            {selections.map((s) => {
              const off = slip.unavailable.includes(s.outcomeId);
              return (
                <div className="sitem" key={s.outcomeId} style={off ? { opacity: 0.6, outline: "1px solid var(--live)" } : undefined}>
                  <button className="x" aria-label="حذف" onClick={() => slip.remove(s.outcomeId)}>
                    ✕
                  </button>
                  <div className="m">
                    <span dir="ltr">{s.eventName}</span> · {s.marketName}
                  </div>
                  <div className="p">
                    <span dir="auto">{outcomeLabel(s.pick)}</span>
                    {off ? <span style={{ color: "var(--live)", fontSize: 12 }}>معلق</span> : <span className="num">{fmtOdds(s.odds)}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="sfoot">
            {summary.type === "multi" && (
              <div className="l">
                <span>ضریب کل</span>
                <b className="num">{fmtOdds(summary.totalOdds)}</b>
              </div>
            )}
            <div className="amt">
              <input
                className="num"
                inputMode="numeric"
                aria-label="مبلغ شرط"
                value={stakeText}
                onChange={(ev) => {
                  const n = parseStake(ev.target.value);
                  setStakeText(n ? fmtMoney(n) : "");
                  slip.setStake(n);
                }}
              />
              <span style={{ color: "var(--muted)" }}>تومان</span>
            </div>
            <div className="quick">
              {QUICK.map((v) => (
                <button key={v} onClick={() => slip.setStake(v)}>
                  {v >= 1e6 ? `${v / 1e6}M` : `${v / 1e3}K`}
                </button>
              ))}
            </div>
            {summary.type === "single" && selections.length > 1 && (
              <div className="l">
                <span>مجموع مبلغ ({selections.length} شرط)</span>
                <b className="num">{fmtMoney(summary.totalStake)}</b>
              </div>
            )}
            <div className="l win">
              <span>برد احتمالی</span>
              <b className="num">{fmtMoney(summary.potentialWin)}</b>
            </div>
            {summary.error === "min_stake" && <div className="err">حداقل مبلغ شرط {fmtMoney(MIN_STAKE)} تومان است.</div>}
            {message && (
              <div className="err" role="alert">
                {message.text}{" "}
                {message.walletLink && (
                  <Link href="/wallet" style={{ color: "var(--primary)" }} onClick={() => slip.setSheetOpen(false)}>
                    افزایش موجودی ←
                  </Link>
                )}
              </div>
            )}
            <label className="chk">
              <input type="checkbox" checked={acceptChanges} onChange={(e) => setAcceptChanges(e.target.checked)} /> پذیرش خودکار تغییر ضرایب
            </label>
            <button className="btn btn-p btn-block" disabled={!!summary.error || busy || slip.unavailable.some((id) => selections.some((s) => s.outcomeId === id))} onClick={place}>
              {busy ? "در حال ثبت…" : session.me ? "ثبت شرط" : "ورود و ثبت شرط"}
            </button>
            <button className="more" style={{ width: "100%" }} onClick={slip.clear}>
              پاک کردن همه
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Right-hand column; becomes a bottom sheet on mobile. */
export function SlipColumn() {
  const slip = useBetslip();
  return (
    <>
      {slip.sheetOpen && <div className="overlay" style={{ zIndex: 65, background: "#000a" }} onClick={() => slip.setSheetOpen(false)} />}
      <aside className={`slip-col${slip.sheetOpen ? " open" : ""}`}>
        <Betslip />
        <div className="card promo">
          <h4>🎁 پیش‌بینی ترکیبی</h4>
          <p>هرچه انتخاب‌های بیشتری ترکیب کنید، ضریب کل و برد احتمالی بیشتر می‌شود.</p>
        </div>
      </aside>
    </>
  );
}
