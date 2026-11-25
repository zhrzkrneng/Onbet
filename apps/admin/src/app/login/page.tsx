"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminError, call, msg } from "@/lib/api";
import { Logo } from "@/components/Shell";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await call("/auth/login", "POST", { email, password, ...(code ? { code } : {}) });
      const next = params.get("next");
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
    } catch (x) {
      if (x instanceof AdminError && (x.code === "totp_required" || x.code === "invalid_totp")) setNeedCode(true);
      setErr(x instanceof AdminError && x.code === "totp_required" ? null : msg(x));
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="card modal" onSubmit={submit}>
        <Logo />
        <p className="sub">ورود مدیران — همه‌ی فعالیت‌ها ثبت می‌شوند.</p>
        <div className="fld">
          <label htmlFor="email">ایمیل</label>
          <input id="email" type="email" dir="ltr" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required />
        </div>
        <div className="fld">
          <label htmlFor="password">رمز عبور</label>
          <input id="password" type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {needCode && (
          <div className="fld">
            <label htmlFor="code">کد ورود دومرحله‌ای (Authenticator)</label>
            <input id="code" inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6} className="num" style={{ letterSpacing: 6, textAlign: "center", fontSize: 18 }} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus />
          </div>
        )}
        {err && <div className="err">{err}</div>}
        <button className="btn btn-p" style={{ width: "100%", padding: 12 }} disabled={busy || (needCode && code.length !== 6)}>
          {busy ? "در حال بررسی…" : needCode ? "تأیید و ورود" : "ادامه"}
        </button>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
