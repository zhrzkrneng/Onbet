"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, apiUpload, errorMessage } from "@/lib/client";
import { parseStake } from "@/lib/betslip";
import { fmtMoney } from "@/lib/i18n";
import { RequireLogin } from "@/components/RequireLogin";
import { useSession } from "@/components/SessionProvider";
import { useBetslip } from "@/components/BetslipProvider";
import { NotificationsCard } from "@/components/Notifications";

type KycStatus = "none" | "pending" | "verified" | "rejected";
type Kind = "deposit" | "stake";
type Period = "day" | "week" | "month";

interface Limit {
  kind: Kind;
  period: Period;
  amount: number | null;
  used: number;
  pendingAmount: number | null;
  pendingRemove: boolean;
  pendingAt: string | null;
}
interface Account {
  kyc: {
    level: 0 | 1 | 2;
    status: KycStatus;
    firstName: string | null;
    lastName: string | null;
    nationalId: string | null;
    birthDate: string | null;
    age: number | null;
    documents: { idCard: boolean; selfie: boolean };
    rejectReason: string | null;
    submittedAt: string | null;
  };
  limits: Limit[];
  excludedUntil: string | null;
  realityCheckMinutes: number | null;
}

const STATUS: Record<KycStatus, { cls: string; text: string }> = {
  none: { cls: "mu", text: "احراز نشده" },
  pending: { cls: "wt", text: "در حال بررسی" },
  verified: { cls: "ok", text: "تأیید شده ✓" },
  rejected: { cls: "no", text: "رد شده" },
};
const KIND: Record<Kind, string> = { deposit: "واریز", stake: "مبلغ شرط" };
const PERIOD: Record<Period, string> = { day: "روزانه", week: "هفتگی (۷ روز اخیر)", month: "ماهانه (۳۰ روز اخیر)" };
const EXCLUSION = [
  { days: 1, label: "۲۴ ساعت" },
  { days: 7, label: "۷ روز" },
  { days: 30, label: "۳۰ روز" },
  { days: 180, label: "۶ ماه" },
];
const REMINDER: { v: number | null; label: string }[] = [
  { v: null, label: "خاموش" },
  { v: 30, label: "۳۰ دقیقه" },
  { v: 60, label: "۶۰ دقیقه" },
  { v: 120, label: "۱۲۰ دقیقه" },
];
const dtf = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" });
const when = (iso: string) => dtf.format(new Date(iso));

function KycCard({ a, onChange }: { a: Account; onChange: (a: Account) => void }) {
  const k = a.kyc;
  const editable = k.status === "none" || k.status === "rejected";
  const [form, setForm] = useState({ firstName: k.firstName ?? "", lastName: k.lastName ?? "", nationalId: "", birthDate: k.birthDate ?? "" });
  const [editing, setEditing] = useState(k.level === 0);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const run = async (key: string, f: () => Promise<Account>) => {
    setBusy(key);
    setErr(null);
    try {
      onChange(await f());
      return true;
    } catch (e) {
      setErr(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const saveProfile = async () => {
    if (await run("profile", () => apiFetch<Account>("/v1/kyc/profile", { method: "POST", body: form }))) setEditing(false);
  };
  const upload = (kind: "idCard" | "selfie") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) void run(kind, () => apiUpload<Account>(`/v1/kyc/documents/${kind}`, f));
  };
  const s = STATUS[k.status];

  return (
    <div className="card panel" id="kyc">
      <h3 className="acc-h">🆔 احراز هویت <span className={`st ${s.cls}`}>{s.text}</span></h3>
      <div className="steps">
        <div className="done" data-n="1">موبایل</div>
        <div className={k.level >= 1 ? "done" : "cur"} data-n="2">اطلاعات هویتی</div>
        <div className={k.status === "verified" ? "done" : k.level >= 1 ? "cur" : ""} data-n="3">مدارک</div>
      </div>
      {k.status === "rejected" && <div className="err-box">❌ درخواست شما رد شد: {k.rejectReason}. اطلاعات یا تصاویر را اصلاح و دوباره ارسال کنید.</div>}
      {err && <div className="err" role="alert">{err}</div>}

      {editing && editable ? (
        <>
          <div className="two-col">
            <div className="fld"><label htmlFor="k-fn">نام</label><input id="k-fn" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></div>
            <div className="fld"><label htmlFor="k-ln">نام خانوادگی</label><input id="k-ln" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></div>
            <div className="fld"><label htmlFor="k-nid">کد ملی</label><input id="k-nid" className="num" dir="ltr" inputMode="numeric" maxLength={10} placeholder="0012345678" value={form.nationalId} onChange={(e) => setForm({ ...form, nationalId: e.target.value })} /></div>
            <div className="fld"><label htmlFor="k-bd">تاریخ تولد (شمسی)</label><input id="k-bd" className="num" dir="ltr" placeholder="1375/04/18" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} /></div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn-p" disabled={busy !== null || !form.firstName || !form.lastName || form.nationalId.length < 10 || form.birthDate.length < 8} onClick={saveProfile}>{busy === "profile" ? "در حال ثبت…" : "ثبت اطلاعات"}</button>
            {k.level > 0 && <button className="btn btn-o" onClick={() => setEditing(false)}>انصراف</button>}
          </div>
          <p className="hint">اطلاعات باید با کارت ملی یکسان باشد. پس از ارسال مدارک قابل تغییر نیست.</p>
        </>
      ) : (
        k.level > 0 && (
          <>
            <div className="kv">
              <span>نام</span><b>{k.firstName} {k.lastName}</b>
              <span>کد ملی</span><b className="num" dir="ltr">{k.nationalId}</b>
              <span>تاریخ تولد</span><b className="num">{k.birthDate}</b>
            </div>
            {editable && <button className="btn btn-o btn-s" onClick={() => setEditing(true)}>✏ ویرایش اطلاعات</button>}
          </>
        )
      )}

      {k.level >= 1 && (
        <>
          <div className="drops">
            {(["idCard", "selfie"] as const).map((kind) => (
              <label key={kind} className={`drop ${k.documents[kind] ? "has" : ""} ${editable ? "" : "off"}`}>
                <b>{kind === "idCard" ? "🆔" : "🤳"}</b>
                {kind === "idCard" ? "تصویر کارت ملی" : "سلفی با کارت ملی"}
                <small>{busy === kind ? "در حال بارگذاری…" : k.documents[kind] ? "✓ بارگذاری شد" : "انتخاب تصویر (حداکثر ۵MB)"}</small>
                {editable && <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={upload(kind)} />}
              </label>
            ))}
          </div>
          {editable && (
            <button className="btn btn-p btn-block" disabled={busy !== null || !k.documents.idCard || !k.documents.selfie} onClick={() => run("submit", () => apiFetch<Account>("/v1/kyc/submit", { method: "POST", body: {} }))}>
              {busy === "submit" ? "در حال ارسال…" : "ارسال برای بررسی"}
            </button>
          )}
        </>
      )}
      {k.status === "pending" && <div className="soon" style={{ marginTop: 12 }}>⏳ مدارک شما ارسال شد ({k.submittedAt && when(k.submittedAt)}). بررسی معمولاً کمتر از ۲۴ ساعت طول می‌کشد.</div>}
      {k.status !== "verified" && <div className="lock-note">🔒 برداشت تا تأیید احراز هویت بسته است. واریز و شرط آزاد است.</div>}
    </div>
  );
}

function LimitsCard({ a, onChange }: { a: Account; onChange: (a: Account) => void }) {
  const slip = useBetslip();
  const [kind, setKind] = useState<Kind>("deposit");
  const [period, setPeriod] = useState<Period>("day");
  const [amount, setAmount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const current = a.limits.find((l) => l.kind === kind && l.period === period);

  const save = async (value: number | null) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await apiFetch<Account & { applied: "now" | "delayed"; effectiveAt: string | null }>("/v1/limits", { method: "PUT", body: { kind, period, amount: value } });
      onChange(r);
      setAmount(0);
      slip.showToast(r.applied === "now" ? "سقف جدید اعمال شد" : `تغییر از ${when(r.effectiveAt!)} اعمال می‌شود`);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const cancel = async (l: Limit) => {
    try {
      onChange(await apiFetch<Account>("/v1/limits/pending", { method: "DELETE", body: { kind: l.kind, period: l.period } }));
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <div className="card panel" id="rg">
      <h3>🛡 سقف واریز و شرط</h3>
      {a.limits.length === 0 && <p className="hint" style={{ marginBottom: 12 }}>هنوز سقفی تعیین نکرده‌اید. با تعیین سقف، کنترل هزینه‌ها در دست شماست.</p>}
      {a.limits.map((l) => {
        const pct = l.amount ? Math.min(100, Math.round((l.used / l.amount) * 100)) : 0;
        return (
          <div className="lim" key={`${l.kind}-${l.period}`}>
            <div className="row"><span>{KIND[l.kind]} {PERIOD[l.period]}</span><span className="num">{l.amount === null ? "بدون سقف" : `${fmtMoney(l.used)} / ${fmtMoney(l.amount)}`}</span></div>
            {l.amount !== null && <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i className={pct >= 75 ? "hi" : ""} style={{ width: `${pct}%` }} /></div>}
            {l.pendingAt && (
              <small>
                {l.pendingRemove ? "حذف سقف" : `افزایش به ${fmtMoney(l.pendingAmount!)}`} از {when(l.pendingAt)} اعمال می‌شود ·{" "}
                <button className="link" onClick={() => cancel(l)}>لغو</button>
              </small>
            )}
          </div>
        );
      })}
      <div className="fld" style={{ marginTop: 8 }}>
        <label>تنظیم سقف جدید</label>
        <div className="lim-form">
          <select aria-label="نوع سقف" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="deposit">واریز</option>
            <option value="stake">مبلغ شرط</option>
          </select>
          <select aria-label="بازه" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
            <option value="day">روزانه</option>
            <option value="week">هفتگی</option>
            <option value="month">ماهانه</option>
          </select>
          <input className="num" inputMode="numeric" aria-label="مبلغ سقف" placeholder={current?.amount ? fmtMoney(current.amount) : "مبلغ (تومان)"} value={amount ? fmtMoney(amount) : ""} onChange={(e) => setAmount(parseStake(e.target.value))} />
          <button className="btn btn-p" disabled={busy || amount <= 0} onClick={() => save(amount)}>ذخیره</button>
        </div>
      </div>
      {current?.amount != null && !current.pendingRemove && <button className="link" disabled={busy} onClick={() => save(null)}>حذف سقف {KIND[kind]} {PERIOD[period]}</button>}
      {err && <div className="err" role="alert" style={{ marginTop: 8 }}>{err}</div>}
      <p className="hint">کاهش سقف فوراً اعمال می‌شود؛ افزایش یا حذف سقف ۲۴ ساعت بعد.</p>
    </div>
  );
}

function ExclusionCard({ a, onChange }: { a: Account; onChange: (a: Account) => void }) {
  const session = useSession();
  const [days, setDays] = useState(7);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const label = EXCLUSION.find((e) => e.days === days)!.label;
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      onChange(await apiFetch<Account>("/v1/self-exclusion", { method: "POST", body: { days } }));
      setConfirm("");
      await session.refresh();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card panel">
      <h3>⏸ خودمحرومیت</h3>
      {a.excludedUntil && <div className="soon">حساب شما تا <b>{when(a.excludedUntil)}</b> در خودمحرومیت است. می‌توانید آن را طولانی‌تر کنید.</div>}
      <p className="hint" style={{ marginBottom: 10 }}>برای مدتی از واریز و شرط فاصله بگیرید. ورود و برداشت آزاد می‌ماند. این کار تا پایان دوره <b>قابل لغو نیست</b>.</p>
      <div className="seg">
        {EXCLUSION.map((e) => <button key={e.days} className={days === e.days ? "on" : ""} onClick={() => setDays(e.days)}>{e.label}</button>)}
      </div>
      <div className="fld">
        <label htmlFor="ex-c">برای تأیید کلمه‌ی «تأیید» را بنویسید</label>
        <input id="ex-c" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="تأیید" />
      </div>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn btn-block btn-danger" disabled={busy || confirm.trim() !== "تأیید"} onClick={go}>{busy ? "در حال ثبت…" : `شروع خودمحرومیت ${label}`}</button>
    </div>
  );
}

function ReminderCard({ a, onChange }: { a: Account; onChange: (a: Account) => void }) {
  const session = useSession();
  const set = async (v: number | null) => {
    try {
      onChange(await apiFetch<Account>("/v1/reality-check", { method: "PUT", body: { minutes: v } }));
      await session.refresh();
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="card panel">
      <h3>⏰ یادآور زمان</h3>
      <p className="hint" style={{ marginBottom: 10 }}>هر چند دقیقه یک‌بار مدت حضورتان در سایت را یادآوری کنیم؟</p>
      <div className="seg">
        {REMINDER.map((r) => <button key={r.label} className={a.realityCheckMinutes === r.v ? "on" : ""} onClick={() => set(r.v)}>{r.label}</button>)}
      </div>
    </div>
  );
}

function AccountInner() {
  const [a, setA] = useState<Account | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setA(await apiFetch<Account>("/v1/account"));
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (err) return <div className="page"><div className="err">{err}</div></div>;
  if (!a) return <div className="page"><div className="skel" style={{ height: 300 }} /></div>;
  return (
    <div className="page">
      <h1>👤 حساب من</h1>
      <div className="acc">
        <KycCard a={a} onChange={setA} />
        <LimitsCard a={a} onChange={setA} />
        <ExclusionCard a={a} onChange={setA} />
        <ReminderCard a={a} onChange={setA} />
        <NotificationsCard />
      </div>
    </div>
  );
}

export default function AccountPage() {
  return (
    <RequireLogin title="حساب من">
      <AccountInner />
    </RequireLogin>
  );
}
