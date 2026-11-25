"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { call, faNum, money, msg } from "@/lib/api";
import { Kpi, Notice, PageHead } from "@/components/ui";
import { useAdmin } from "@/components/Shell";

interface Dash {
  users: { total: number; newToday: number; active24h: number };
  today: { bets: number; stakes: number; payouts: number; ggr: number; deposits: number; depositCount: number };
  pendingWithdrawals: { count: number; amount: number };
  open: { bets: number; stakes: number; liability: number };
  customerBalances: number;
  series: { day: string; stakes: number; payouts: number }[];
}
const dayFmt = new Intl.DateTimeFormat("fa-IR", { weekday: "short", timeZone: "Asia/Tehran" });

function Chart({ series }: { series: Dash["series"] }) {
  const W = 600;
  const H = 180;
  const max = Math.max(1, ...series.flatMap((s) => [s.stakes, s.payouts]));
  const x = (i: number) => (series.length < 2 ? W / 2 : (i / (series.length - 1)) * W);
  const y = (v: number) => H - 10 - (v / max) * (H - 30);
  const line = (k: "stakes" | "payouts") => series.map((s, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(s[k]).toFixed(1)}`).join(" ");
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H + 18}`} preserveAspectRatio="none" role="img" aria-label="حجم شرط و پرداخت ۷ روز اخیر">
        <defs>
          <linearGradient id="g" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#16E0A3" stopOpacity=".3" />
            <stop offset="1" stopColor="#16E0A3" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="#243056" />)}
        <path d={`${line("stakes")} L${W} ${H} L0 ${H}Z`} fill="url(#g)" />
        <path d={line("stakes")} fill="none" stroke="#16E0A3" strokeWidth="3" vectorEffect="non-scaling-stroke" />
        <path d={line("payouts")} fill="none" stroke="#FFB547" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />
        {series.map((s, i) => (
          <text key={s.day} x={Math.min(Math.max(x(i), 18), W - 18)} y={H + 14} fontSize="11" fill="#8A94B8" textAnchor="middle">{dayFmt.format(new Date(s.day))}</text>
        ))}
      </svg>
      <div className="legend">
        <span><i style={{ background: "var(--primary)" }} />حجم شرط</span>
        <span><i style={{ background: "var(--accent)" }} />پرداخت برد</span>
      </div>
    </>
  );
}

export default function Dashboard() {
  const me = useAdmin();
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const load = () => call<Dash>("/dashboard").then(setD).catch((e) => setErr(msg(e)));
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  return (
    <>
      <PageHead title="داشبورد">
        <small style={{ color: "var(--muted)" }}>امروز به وقت تهران · به‌روزرسانی هر دقیقه</small>
      </PageHead>
      {err && <Notice kind="err">{err}</Notice>}
      {!d ? (
        <div className="skel" style={{ height: 300 }} />
      ) : (
        <>
          <div className="k4">
            <Kpi label="کاربران" value={money(d.users.total)} hint={`${faNum(d.users.newToday)} ثبت‌نام امروز · ${faNum(d.users.active24h)} فعال ۲۴ ساعت`} tone="up" />
            <Kpi label="حجم شرط امروز" value={money(d.today.stakes)} hint={`${faNum(d.today.bets)} شرط`} />
            <Kpi label="سود ناخالص امروز (GGR)" value={money(d.today.ggr)} hint={`پرداخت برد: ${money(d.today.payouts)}`} tone={d.today.ggr >= 0 ? "up" : "down"} />
            <Kpi label="برداشت در انتظار" value={faNum(d.pendingWithdrawals.count)} hint={`${money(d.pendingWithdrawals.amount)} تومان`} tone={d.pendingWithdrawals.count ? "warn" : undefined} />
          </div>
          <div className="k4">
            <Kpi label="واریز امروز" value={money(d.today.deposits)} hint={`${faNum(d.today.depositCount)} تراکنش`} />
            <Kpi label="شرط‌های باز" value={faNum(d.open.bets)} hint={`مبلغ: ${money(d.open.stakes)}`} />
            <Kpi label="ریسک باز (حداکثر پرداخت)" value={money(d.open.liability)} tone="warn" hint="اگر همه‌ی شرط‌های باز ببرند" />
            <Kpi label="موجودی کل کاربران" value={money(d.customerBalances)} hint="بدهی سایت به کاربران" />
          </div>
          <div className="two">
            <div className="card panel chart">
              <h3>حجم شرط و پرداخت ۷ روز اخیر</h3>
              <Chart series={d.series} />
            </div>
            <div className="card panel">
              <h3>میانبرها</h3>
              <div style={{ display: "grid", gap: 8 }}>
                {me?.permissions.includes("finance") && <Link className="btn btn-o" href="/finance">💰 بررسی {faNum(d.pendingWithdrawals.count)} درخواست برداشت</Link>}
                {me?.permissions.includes("catalog") && <Link className="btn btn-o" href="/events?status=live">⚽ بازی‌های زنده</Link>}
                {me?.permissions.includes("bets.read") && <Link className="btn btn-o" href="/bets?status=open">🧾 شرط‌های باز</Link>}
                {me?.permissions.includes("content") && <Link className="btn btn-o" href="/content">🖼 بنرهای صفحه‌ی اصلی</Link>}
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
