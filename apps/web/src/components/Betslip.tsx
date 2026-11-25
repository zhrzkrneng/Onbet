"use client";

import { useEffect, useState } from "react";
import { MIN_STAKE, parseStake } from "@/lib/betslip";
import { fmtMoney, fmtOdds } from "@/lib/i18n";
import { useBetslip } from "./BetslipProvider";

const QUICK = [100_000, 200_000, 500_000, 1_000_000];

export function Betslip() {
  const slip = useBetslip();
  const { selections, summary } = slip;
  const [stakeText, setStakeText] = useState(fmtMoney(slip.stake));
  const [acceptChanges, setAcceptChanges] = useState(true);

  useEffect(() => setStakeText(fmtMoney(slip.stake)), [slip.stake]);

  const place = () => {
    if (summary.error) return;
    // Accounts and wallet are the next phase; placing a bet requires signing in.
    slip.setAuthOpen(true);
  };

  return (
    <div className="card slip" aria-label="برگه شرط">
      <div className="tabs">
        <button className="on">
          برگه شرط <span className="cnt">{selections.length}</span>
        </button>
        <button onClick={() => slip.setAuthOpen(true)}>شرط‌های من</button>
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
            {selections.map((s) => (
              <div className="sitem" key={s.outcomeId}>
                <button className="x" aria-label="حذف" onClick={() => slip.remove(s.outcomeId)}>
                  ✕
                </button>
                <div className="m">
                  <span dir="ltr">{s.eventName}</span> · {s.marketName}
                </div>
                <div className="p">
                  <span dir="auto">{s.pick}</span>
                  <span className="num">{fmtOdds(s.odds)}</span>
                </div>
              </div>
            ))}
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
            <label className="chk">
              <input type="checkbox" checked={acceptChanges} onChange={(e) => setAcceptChanges(e.target.checked)} /> پذیرش خودکار تغییر ضرایب
            </label>
            <button className="btn btn-p btn-block" disabled={!!summary.error} onClick={place}>
              ثبت شرط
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
