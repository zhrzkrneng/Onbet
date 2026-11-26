"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { apiFetch, ClientError, errorMessage } from "@/lib/client";
import { fmtMoney } from "@/lib/i18n";
import { Logo } from "./Logo";
import { SearchBox } from "./SearchBox";
import { useBetslip } from "./BetslipProvider";
import { useSession } from "./SessionProvider";
import { NotificationBell } from "./Notifications";

export function Header() {
  const path = usePathname();
  const slip = useBetslip();
  const { me, logout } = useSession();
  const [menu, setMenu] = useState(false);
  const on = (p: string) => ((p === "/" ? path === "/" : path.startsWith(p)) ? "on" : "");
  useEffect(() => {
    setMenu(false);
  }, [path]);
  return (
    <header className="hdr">
      <Link href="/" aria-label="صفحه اصلی">
        <Logo />
      </Link>
      <nav className="menu">
        <Link className={on("/sports")} href="/sports/soccer">ورزش‌ها</Link>
        <Link className={`live ${on("/live")}`} href="/live">زنده</Link>
        <Link className={on("/results")} href="/results">نتایج</Link>
        <Link className={on("/promotions")} href="/promotions">پروموشن‌ها</Link>
        {me && <Link className={on("/bets")} href="/bets">شرط‌های من</Link>}
        <Link className={on("/support")} href="/support">پشتیبانی</Link>
      </nav>
      <SearchBox />
      <Link href="/search" className="search-m" aria-label="جستجو">🔍</Link>
      <div className="sp" />
      {me ? (
        <>
          <Link href="/wallet" className="bal-pill hide-m" title="کیف پول">
            <small>موجودی</small>
            <b className="num">{fmtMoney(me.balance)}</b>
          </Link>
          <Link href="/wallet" className="btn btn-p hdr-dep">+ واریز</Link>
          <NotificationBell />
          <div style={{ position: "relative" }}>
            <button className="btn btn-o" aria-expanded={menu} onClick={() => setMenu(!menu)}>👤</button>
            {menu && (
              <div className="card dropdown" role="menu">
                <div style={{ padding: "10px 14px", color: "var(--muted)", fontSize: 12 }} dir="ltr">{me.phone}</div>
                <Link href="/account" role="menuitem" onClick={() => setMenu(false)}>👤 حساب من {me.kycStatus !== "verified" && <span className="st wt">احراز هویت</span>}</Link>
                <Link href="/account#rg" role="menuitem" onClick={() => setMenu(false)}>🛡 بازی مسئولانه</Link>
                <Link href="/account#notifications" role="menuitem" onClick={() => setMenu(false)}>🔔 تنظیم اعلان‌ها</Link>
                <Link href="/wallet" role="menuitem">💰 کیف پول</Link>
                <Link href="/bets" role="menuitem">🎟 شرط‌های من</Link>
                <button role="menuitem" onClick={async () => { await logout(); slip.showToast("از حساب خارج شدید"); }}>↩ خروج</button>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <button className="btn btn-o" onClick={() => slip.setAuthOpen(true)}>ورود</button>
          <button className="btn btn-p" onClick={() => slip.setAuthOpen(true)}>ثبت‌نام</button>
        </>
      )}
    </header>
  );
}

export function BottomNav() {
  const path = usePathname();
  const slip = useBetslip();
  const { me } = useSession();
  return (
    <nav className="bnav" aria-label="ناوبری موبایل">
      <Link className={path === "/" ? "on" : ""} href="/"><div>🏠</div>خانه</Link>
      <Link className={path.startsWith("/live") ? "on" : ""} href="/live"><div>📡</div>زنده</Link>
      <button className={slip.sheetOpen ? "on" : ""} onClick={() => slip.setSheetOpen(!slip.sheetOpen)}>
        <div>🧾</div>برگه
        {slip.selections.length > 0 && <span className="c">{slip.selections.length}</span>}
      </button>
      {me ? (
        <>
          <Link className={path.startsWith("/bets") ? "on" : ""} href="/bets"><div>🎟</div>شرط‌ها</Link>
          <Link className={path.startsWith("/wallet") ? "on" : ""} href="/wallet"><div>💰</div>{fmtMoney(me.balance)}</Link>
        </>
      ) : (
        <>
          <Link className={path.startsWith("/sports") ? "on" : ""} href="/sports/soccer"><div>⚽</div>ورزش‌ها</Link>
          <button onClick={() => slip.setAuthOpen(true)}><div>👤</div>ورود</button>
        </>
      )}
    </nav>
  );
}

type Step = "phone" | "code";

export function AuthModal() {
  const slip = useBetslip();
  const session = useSession();
  const [tab, setTab] = useState<"login" | "register">("login");
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [masked, setMasked] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [terms, setTerms] = useState(false);
  const [adult, setAdult] = useState(false);
  const [needTerms, setNeedTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!slip.authOpen) return;
    setStep("phone");
    setCode("");
    setError(null);
    setDevCode(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && slip.setAuthOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slip.authOpen]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    if (step === "code") codeRef.current?.focus();
  }, [step]);

  if (!slip.authOpen) return null;
  const showTerms = tab === "register" || needTerms;

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch<{ phone: string; devCode?: string }>("/v1/auth/otp", { method: "POST", body: { phone } });
      setMasked(r.phone);
      setDevCode(r.devCode ?? null);
      setStep("code");
      setResendIn(60);
    } catch (e) {
      if (e instanceof ClientError && e.code === "otp_too_soon") {
        setStep("code");
        setResendIn(Number(e.data.retryAfter ?? 60));
      }
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch<{ isNew: boolean }>("/v1/auth/verify", {
        method: "POST",
        body: { phone, code, ...(showTerms ? { acceptTerms: terms, confirmAdult: adult } : {}) },
      });
      await session.refresh();
      slip.setAuthOpen(false);
      slip.showToast(r.isNew ? "🎉 حساب شما ساخته شد. خوش آمدید!" : "👋 خوش برگشتید");
    } catch (e) {
      if (e instanceof ClientError && e.code === "terms_required") setNeedTerms(true);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onClick={() => slip.setAuthOpen(false)}>
      <div className="card modal" role="dialog" aria-modal="true" aria-labelledby="auth-title" onClick={(e) => e.stopPropagation()}>
        <button className="close" aria-label="بستن" onClick={() => slip.setAuthOpen(false)}>✕</button>
        <div style={{ marginBottom: 14 }}><Logo /></div>
        {step === "phone" ? (
          <>
            <h2 id="auth-title">خوش آمدید 👋</h2>
            <p className="sub">با شماره موبایل وارد شوید یا حساب بسازید؛ بدون رمز عبور.</p>
            <div className="seg">
              <button className={tab === "login" ? "on" : ""} onClick={() => setTab("login")}>ورود</button>
              <button className={tab === "register" ? "on" : ""} onClick={() => setTab("register")}>ثبت‌نام</button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); void sendCode(); }}>
              <div className="fld">
                <label htmlFor="auth-phone">شماره موبایل</label>
                <input id="auth-phone" inputMode="tel" autoComplete="tel" dir="ltr" placeholder="0912 345 6789" value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus />
              </div>
              {error && <div className="err" role="alert">{error}</div>}
              <button className="btn btn-p btn-block" disabled={busy || phone.replace(/\D/g, "").length < 10}>{busy ? "در حال ارسال…" : "دریافت کد"}</button>
            </form>
          </>
        ) : (
          <>
            <h2 id="auth-title">کد تأیید</h2>
            <p className="sub">کد ۵ رقمی ارسال‌شده به <span className="num" dir="ltr">{masked || phone}</span> را وارد کنید.</p>
            {devCode && <div className="soon">محیط آزمایشی — کد: <b className="num">{devCode}</b></div>}
            <form onSubmit={(e) => { e.preventDefault(); void verify(); }}>
              <div className="fld">
                <input ref={codeRef} inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={5} className="num" style={{ textAlign: "center", fontSize: 22, letterSpacing: 8 }} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d۰-۹]/g, "").replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))))} aria-label="کد تأیید" />
              </div>
              {showTerms && (
                <>
                  <label className="chk"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /> تأیید می‌کنم بالای ۱۸ سال سن دارم</label>
                  <label className="chk"><input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} /> قوانین و سیاست بازی مسئولانه را می‌پذیرم</label>
                </>
              )}
              {error && <div className="err" role="alert">{error}</div>}
              <button className="btn btn-p btn-block" disabled={busy || code.length !== 5 || (showTerms && (!terms || !adult))}>{busy ? "در حال بررسی…" : tab === "register" || needTerms ? "ساخت حساب" : "ورود"}</button>
            </form>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12, fontSize: 12 }}>
              <button style={{ color: "var(--muted)" }} onClick={() => setStep("phone")}>→ تغییر شماره</button>
              <button style={{ color: resendIn > 0 ? "var(--muted)" : "var(--primary)" }} disabled={resendIn > 0 || busy} onClick={() => void sendCode()}>
                {resendIn > 0 ? `ارسال مجدد تا ${resendIn} ثانیه` : "ارسال مجدد کد"}
              </button>
            </div>
          </>
        )}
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
