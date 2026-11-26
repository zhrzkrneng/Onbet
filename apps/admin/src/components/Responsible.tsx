"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { call, faNum, money, msg, when } from "@/lib/api";

interface Rg {
  kyc: { status: "none" | "pending" | "verified" | "rejected"; name: string | null };
  excludedUntil: string | null;
  realityCheckMinutes: number | null;
  limits: { kind: "deposit" | "stake"; period: "day" | "week" | "month"; amount: number | null; used: number; pendingAmount: number | null; pendingRemove: boolean; pendingAt: string | null }[];
}
const KYC: Record<Rg["kyc"]["status"], [string, string]> = { none: ["احراز نشده", "mu"], pending: ["در حال بررسی", "wt"], verified: ["تأیید شده", "ok"], rejected: ["رد شده", "no"] };
const KIND = { deposit: "واریز", stake: "شرط" } as const;
const PERIOD = { day: "روزانه", week: "هفتگی", month: "ماهانه" } as const;

/** Read-only KYC + responsible-gambling summary on the user page. */
export function ResponsibleCard({ userId, canKyc }: { userId: number; canKyc: boolean }) {
  const [r, setR] = useState<Rg | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    call<Rg>(`/users/${userId}/responsible`).then(setR).catch((e) => setErr(msg(e)));
  }, [userId]);
  if (err) return null;
  if (!r) return <div className="skel" style={{ height: 90, marginBottom: 16 }} />;
  return (
    <div className="two" style={{ marginBottom: 16 }}>
      <div className="card panel">
        <h3>🆔 احراز هویت</h3>
        <div className="row-gap">
          <span className={`st ${KYC[r.kyc.status][1]}`}>{KYC[r.kyc.status][0]}</span>
          {r.kyc.name && <b>{r.kyc.name}</b>}
          {canKyc && r.kyc.status !== "none" && <Link href="/kyc" className="btn btn-o btn-s">صف احراز هویت</Link>}
        </div>
        {r.kyc.status !== "verified" && <small style={{ color: "var(--muted)", display: "block", marginTop: 8 }}>تا تأیید، برداشت برای این کاربر بسته است.</small>}
      </div>
      <div className="card panel">
        <h3>🛡 بازی مسئولانه</h3>
        {r.excludedUntil && <div className="err" style={{ marginBottom: 8 }}>⏸ در خودمحرومیت تا {when(r.excludedUntil)} (واریز و شرط بسته)</div>}
        {r.limits.length === 0 ? <small style={{ color: "var(--muted)" }}>کاربر سقفی تعیین نکرده است.</small> : (
          <ul style={{ listStyle: "none", display: "grid", gap: 4, fontSize: 13 }}>
            {r.limits.map((l) => (
              <li key={`${l.kind}${l.period}`}>
                سقف {KIND[l.kind]} {PERIOD[l.period]}: <b className="num">{l.amount === null ? "—" : money(l.amount)}</b> <small className="num" style={{ color: "var(--muted)" }}>(مصرف {money(l.used)})</small>
                {l.pendingAt && <small style={{ color: "var(--accent)" }}> · {l.pendingRemove ? "حذف" : `افزایش به ${money(l.pendingAmount)}`} از {when(l.pendingAt)}</small>}
              </li>
            ))}
          </ul>
        )}
        <small style={{ color: "var(--muted)", display: "block", marginTop: 8 }}>یادآور زمان: {r.realityCheckMinutes ? `هر ${faNum(r.realityCheckMinutes)} دقیقه` : "خاموش"} · سقف‌ها و محرومیت را فقط خود کاربر تعیین می‌کند.</small>
      </div>
    </div>
  );
}
