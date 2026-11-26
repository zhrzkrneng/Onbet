"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSession } from "./SessionProvider";

const dtf = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" });
const faNum = (n: number) => new Intl.NumberFormat("fa-IR").format(n);

/** Fixed notice while the player's self-exclusion is active. */
export function ExclusionBanner() {
  const { me } = useSession();
  if (!me?.excludedUntil) return null;
  return (
    <div className="excl" role="status">
      ⏸ حساب شما تا <b>{dtf.format(new Date(me.excludedUntil))}</b> در خودمحرومیت است — واریز و شرط بسته است، برداشت آزاد است.
    </div>
  );
}

const START_KEY = "onbet_rc_start";
const ACK_KEY = "onbet_rc_ack";

function readNum(key: string): number | null {
  try {
    const v = Number(sessionStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
function writeNum(key: string, v: number) {
  try {
    sessionStorage.setItem(key, String(v));
  } catch {
    /* private mode: the reminder still works for this page view */
  }
}

/** Reality check: every N minutes of this browser session, show how long the player has been here. */
export function RealityCheck() {
  const { me } = useSession();
  const minutes = me?.realityCheckMinutes ?? null;
  const [shownFor, setShownFor] = useState<number | null>(null);

  useEffect(() => {
    if (!minutes) return;
    const start = readNum(START_KEY) ?? Date.now();
    writeNum(START_KEY, start);
    const tick = () => {
      const elapsedMin = Math.floor((Date.now() - start) / 60_000);
      const lastAck = readNum(ACK_KEY) ?? 0;
      const due = Math.floor(elapsedMin / minutes) * minutes;
      if (due >= minutes && due > lastAck) setShownFor(elapsedMin);
    };
    tick();
    const t = setInterval(tick, 20_000);
    return () => clearInterval(t);
  }, [minutes]);

  if (!minutes || shownFor === null) return null;
  const ack = () => {
    writeNum(ACK_KEY, Math.floor(shownFor / minutes) * minutes);
    setShownFor(null);
  };
  return (
    <div className="overlay" role="alertdialog" aria-labelledby="rc-title">
      <div className="card modal" style={{ textAlign: "center" }}>
        <div style={{ fontSize: 40 }}>⏰</div>
        <h2 id="rc-title">یادآوری زمان</h2>
        <p className="sub">مدت حضور شما در سایت <b className="num">{faNum(shownFor)}</b> دقیقه است.</p>
        <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
          <button className="btn btn-p" onClick={ack}>ادامه</button>
          <Link className="btn btn-o" href="/bets" onClick={ack}>مشاهده‌ی شرط‌ها</Link>
          <Link className="btn btn-o" href="/account#rg" onClick={ack}>تنظیمات</Link>
        </div>
      </div>
    </div>
  );
}
