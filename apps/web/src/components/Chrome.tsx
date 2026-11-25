"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "./Logo";
import { useBetslip } from "./BetslipProvider";

export function Header() {
  const path = usePathname();
  const slip = useBetslip();
  const on = (p: string) => (p === "/" ? path === "/" : path.startsWith(p)) ? "on" : "";
  return (
    <header className="hdr">
      <Link href="/" aria-label="صفحه اصلی">
        <Logo />
      </Link>
      <nav className="menu">
        <Link className={on("/sports")} href="/sports/soccer">ورزش‌ها</Link>
        <Link className={`live ${on("/live")}`} href="/live">زنده</Link>
        <Link className={on("/promotions")} href="/" onClick={(e) => { e.preventDefault(); slip.showToast("پروموشن‌ها به‌زودی فعال می‌شود"); }}>پروموشن‌ها</Link>
      </nav>
      <div className="search" aria-hidden="true">🔍 جستجوی تیم، لیگ یا بازی</div>
      <div className="sp" />
      <button className="btn btn-o" onClick={() => slip.setAuthOpen(true)}>ورود</button>
      <button className="btn btn-p" onClick={() => slip.setAuthOpen(true)}>ثبت‌نام</button>
    </header>
  );
}

export function BottomNav() {
  const path = usePathname();
  const slip = useBetslip();
  return (
    <nav className="bnav" aria-label="ناوبری موبایل">
      <Link className={path === "/" ? "on" : ""} href="/"><div>🏠</div>خانه</Link>
      <Link className={path.startsWith("/live") ? "on" : ""} href="/live"><div>📡</div>زنده</Link>
      <Link className={path.startsWith("/sports") ? "on" : ""} href="/sports/soccer"><div>⚽</div>ورزش‌ها</Link>
      <button className={slip.sheetOpen ? "on" : ""} onClick={() => slip.setSheetOpen(!slip.sheetOpen)}>
        <div>🧾</div>برگه
        {slip.selections.length > 0 && <span className="c">{slip.selections.length}</span>}
      </button>
      <button onClick={() => slip.setAuthOpen(true)}><div>👤</div>حساب</button>
    </nav>
  );
}

export function AuthModal() {
  const slip = useBetslip();
  const [tab, setTab] = useState<"login" | "register">("login");
  useEffect(() => {
    if (!slip.authOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && slip.setAuthOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [slip]);
  if (!slip.authOpen) return null;
  return (
    <div className="overlay" onClick={() => slip.setAuthOpen(false)}>
      <div className="card modal" role="dialog" aria-modal="true" aria-labelledby="auth-title" onClick={(e) => e.stopPropagation()}>
        <button className="close" aria-label="بستن" onClick={() => slip.setAuthOpen(false)}>✕</button>
        <div style={{ marginBottom: 14 }}><Logo /></div>
        <h2 id="auth-title">خوش آمدید 👋</h2>
        <p className="sub">برای ثبت شرط وارد حساب خود شوید.</p>
        <div className="seg">
          <button className={tab === "login" ? "on" : ""} onClick={() => setTab("login")}>ورود</button>
          <button className={tab === "register" ? "on" : ""} onClick={() => setTab("register")}>ثبت‌نام</button>
        </div>
        <div className="soon">ثبت‌نام، ورود و کیف پول در فاز بعدی فعال می‌شود. برگه‌ی شرط شما ذخیره می‌ماند.</div>
        <div className="fld">
          <label htmlFor="auth-phone">شماره موبایل</label>
          <input id="auth-phone" inputMode="tel" placeholder="09xx xxx xxxx" disabled />
        </div>
        <button className="btn btn-p btn-block" disabled>{tab === "login" ? "دریافت کد ورود" : "ثبت‌نام"}</button>
      </div>
    </div>
  );
}

export function Toast() {
  const { toast } = useBetslip();
  return toast ? <div className="toast" role="status">{toast}</div> : null;
}

/** Re-fetches server data periodically (live scores/odds). */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = window.setInterval(() => router.refresh(), seconds * 1000);
    return () => window.clearInterval(t);
  }, [router, seconds]);
  return null;
}
