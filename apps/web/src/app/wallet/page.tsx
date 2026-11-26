"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { parseStake } from "@/lib/betslip";
import { fmtMoney } from "@/lib/i18n";
import { RequireLogin } from "@/components/RequireLogin";
import { useSession } from "@/components/SessionProvider";
import { useBetslip } from "@/components/BetslipProvider";

interface WalletDto {
  balance: number;
  pendingWithdrawal: number;
  entries: { id: string; type: string; amount: number; balanceAfter: number; createdAt: string }[];
}

const TYPES: Record<string, { label: string; icon: string }> = {
  deposit: { label: "واریز", icon: "⬇" },
  withdraw_hold: { label: "درخواست برداشت", icon: "⬆" },
  withdraw_release: { label: "برگشت برداشت", icon: "↩" },
  bet_stake: { label: "ثبت شرط", icon: "🎟" },
  bet_win: { label: "برد شرط", icon: "🏆" },
  bet_refund: { label: "برگشت مبلغ شرط", icon: "↩" },
  bet_cashout: { label: "کش‌اوت", icon: "💰" },
  adjust: { label: "اصلاح موجودی", icon: "⚙" },
};
const QUICK = [200_000, 500_000, 1_000_000, 5_000_000];
const dt = new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tehran" });

function WalletInner() {
  const session = useSession();
  const slip = useBetslip();
  const router = useRouter();
  const params = useSearchParams();
  const [w, setW] = useState<WalletDto | null>(null);
  const [amount, setAmount] = useState(500_000);
  const [wAmount, setWAmount] = useState(0);
  const [iban, setIban] = useState("");
  const [busy, setBusy] = useState<"dep" | "wd" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setW(await apiFetch<WalletDto>("/v1/wallet"));
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Back from the payment gateway
  useEffect(() => {
    const id = params.get("payment");
    if (!id) return;
    apiFetch<{ status: string; amount: number }>(`/v1/payments/${id}`)
      .then((p) => setMsg(p.status === "succeeded" ? { ok: true, text: `✅ ${fmtMoney(p.amount)} تومان به کیف پول شما اضافه شد.` } : { ok: false, text: "پرداخت انجام نشد یا لغو شد." }))
      .catch(() => {});
    void session.refresh();
    router.replace("/wallet");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const deposit = async () => {
    setBusy("dep");
    setMsg(null);
    try {
      const p = await apiFetch<{ payUrl: string }>("/v1/wallet/deposits", { method: "POST", body: { amount } });
      router.push(p.payUrl);
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
      setBusy(null);
    }
  };

  const withdraw = async () => {
    setBusy("wd");
    setMsg(null);
    try {
      await apiFetch("/v1/wallet/withdrawals", { method: "POST", body: { amount: wAmount, iban } });
      setMsg({ ok: true, text: "✅ درخواست برداشت ثبت شد و پس از بررسی واریز می‌شود." });
      setWAmount(0);
      setIban("");
      await Promise.all([load(), session.refresh()]);
      slip.showToast("درخواست برداشت ثبت شد");
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page">
      <h1>💰 کیف پول</h1>
      {msg && <div className={msg.ok ? "soon" : "err"} style={msg.ok ? { color: "var(--up)", borderColor: "#22c55e55", background: "#22c55e14" } : { marginBottom: 12 }} role="status">{msg.text}</div>}
      <div className="wtop">
        <div className="card wbal">
          <small>موجودی قابل استفاده</small>
          <div className="v">{w ? fmtMoney(w.balance) : "…"} <small style={{ fontSize: 14 }}>تومان</small></div>
          {w && w.pendingWithdrawal > 0 && <small>در انتظار برداشت: <b className="num">{fmtMoney(w.pendingWithdrawal)}</b></small>}
        </div>
        <div className="card panel">
          <h3>⬇ واریز</h3>
          <div className="quick">
            {QUICK.map((v) => (
              <button key={v} className={amount === v ? "btn-p" : ""} style={amount === v ? { color: "var(--primary-ink)" } : undefined} onClick={() => setAmount(v)}>
                {v >= 1e6 ? `${v / 1e6}M` : `${v / 1e3}K`}
              </button>
            ))}
          </div>
          <div className="amt">
            <input className="num" inputMode="numeric" aria-label="مبلغ واریز" value={amount ? fmtMoney(amount) : ""} onChange={(e) => setAmount(parseStake(e.target.value))} />
            <span style={{ color: "var(--muted)" }}>تومان</span>
          </div>
          <button className="btn btn-p btn-block" disabled={busy !== null || amount <= 0} onClick={deposit}>{busy === "dep" ? "در حال انتقال به درگاه…" : "پرداخت"}</button>
        </div>
      </div>

      <div className="card panel" style={{ marginTop: 16 }}>
        <h3>⬆ برداشت</h3>
        {session.me?.kycStatus !== "verified" ? (
          <div className="lock-note kyc-gate" style={{ marginTop: 0 }}>
            <span>🔒 {session.me?.kycStatus === "pending" ? "احراز هویت شما در حال بررسی است؛ پس از تأیید می‌توانید برداشت کنید." : "برای برداشت ابتدا احراز هویت را کامل کنید."}</span>
            {session.me?.kycStatus !== "pending" && <Link className="btn btn-p" href="/account#kyc">احراز هویت ←</Link>}
          </div>
        ) : (
        <>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
          <div className="fld">
            <label htmlFor="wd-amount">مبلغ (تومان)</label>
            <input id="wd-amount" className="num" inputMode="numeric" value={wAmount ? fmtMoney(wAmount) : ""} onChange={(e) => setWAmount(parseStake(e.target.value))} />
          </div>
          <div className="fld">
            <label htmlFor="wd-iban">شماره شبا</label>
            <input id="wd-iban" className="num" dir="ltr" placeholder="IR00 0000 0000 0000 0000 0000 00" value={iban} onChange={(e) => setIban(e.target.value)} />
          </div>
        </div>
        <button className="btn btn-o" disabled={busy !== null || !wAmount || iban.length < 24} onClick={withdraw}>{busy === "wd" ? "در حال ثبت…" : "ثبت درخواست برداشت"}</button>
        </>
        )}
      </div>

      <div className="card" style={{ marginTop: 16, overflow: "hidden" }}>
        <div className="panel" style={{ paddingBottom: 8 }}><h3>تراکنش‌ها</h3></div>
        {w && w.entries.length === 0 ? (
          <div className="notice">هنوز تراکنشی ندارید.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="list">
              <thead>
                <tr><th>تاریخ</th><th>نوع</th><th>مبلغ</th><th>موجودی بعد</th></tr>
              </thead>
              <tbody>
                {w?.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="num">{dt.format(new Date(e.createdAt))}</td>
                    <td>{TYPES[e.type]?.icon} {TYPES[e.type]?.label ?? e.type}</td>
                    <td className={`num ${e.amount > 0 ? "plus" : "minus"}`} dir="ltr" style={{ textAlign: "right" }}>{e.amount > 0 ? "+" : ""}{fmtMoney(e.amount)}</td>
                    <td className="num">{fmtMoney(e.balanceAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function WalletPage() {
  return (
    <RequireLogin title="کیف پول">
      <Suspense>
        <WalletInner />
      </Suspense>
    </RequireLogin>
  );
}
