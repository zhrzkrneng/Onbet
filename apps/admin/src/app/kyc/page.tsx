"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { call, faNum, msg, when } from "@/lib/api";
import { Empty, Notice, PageHead } from "@/components/ui";

type Status = "pending" | "verified" | "rejected";
interface Row {
  userId: number;
  phone: string;
  name: string;
  status: Status;
  submittedAt: string | null;
  reviewedAt: string | null;
}
interface Queue {
  counts: Partial<Record<Status | "none", number>>;
  reasons: string[];
  items: Row[];
}
interface Detail {
  userId: number;
  phone: string;
  firstName: string;
  lastName: string;
  nationalId: string;
  birthDate: string;
  age: number;
  status: Status;
  documents: { idCard: boolean; selfie: boolean };
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  rejectReason: string | null;
  registeredAt: string;
}

const ST: Record<Status, [string, string]> = { pending: ["در حال بررسی", "wt"], verified: ["تأیید شده", "ok"], rejected: ["رد شده", "no"] };
const TABS: Status[] = ["pending", "verified", "rejected"];

export default function KycPage() {
  const [status, setStatus] = useState<Status>("pending");
  const [q, setQ] = useState<Queue | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [d, setD] = useState<Detail | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  const load = useCallback(() => {
    call<Queue>(`/kyc?status=${status}`)
      .then((r) => {
        setQ(r);
        setReason((x) => x || r.reasons[0] || "");
      })
      .catch((e) => setNote({ ok: false, text: msg(e) }));
  }, [status]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    setD(null);
    if (sel === null) return;
    call<Detail>(`/kyc/${sel}`).then(setD).catch((e) => setNote({ ok: false, text: msg(e) }));
  }, [sel]);

  const review = async (decision: "approve" | "reject") => {
    if (!d) return;
    setBusy(true);
    setNote(null);
    try {
      await call(`/kyc/${d.userId}/review`, "POST", decision === "approve" ? { decision } : { decision, reason });
      setNote({ ok: true, text: decision === "approve" ? `احراز هویت ${d.firstName} ${d.lastName} تأیید شد.` : `درخواست رد شد: ${reason}` });
      setSel(null);
      load();
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    } finally {
      setBusy(false);
    }
  };

  const img = (kind: "idCard" | "selfie") => `/api/kyc/${d!.userId}/files/${kind}`;

  return (
    <>
      <PageHead title="احراز هویت" />
      <div className="filters">
        <div className="seg">
          {TABS.map((t) => (
            <button key={t} className={status === t ? "on" : ""} onClick={() => { setStatus(t); setSel(null); }}>
              {ST[t][0]} {q?.counts[t] ? <span className="num">({faNum(q.counts[t]!)})</span> : null}
            </button>
          ))}
        </div>
      </div>
      {status === "pending" && <p style={{ color: "var(--muted)", fontSize: 12, marginBottom: 10 }}>قدیمی‌ترین درخواست‌ها اول هستند. نام، کد ملی و تاریخ تولد را با کارت ملی و چهره را با سلفی مقایسه کنید. هر مشاهده و تصمیم در لاگ ممیزی ثبت می‌شود.</p>}
      {note && <Notice kind={note.ok ? "ok" : "err"}>{note.text}</Notice>}
      <div className="kq">
        <div className="card tbl">
          {!q ? <div className="skel" style={{ height: 200, margin: 12 }} /> : q.items.length === 0 ? <Empty>{status === "pending" ? "درخواستی در انتظار بررسی نیست 🎉" : "موردی پیدا نشد."}</Empty> : (
            <div className="scroll">
              <table>
                <thead><tr><th>کاربر</th><th>نام</th><th>{status === "pending" ? "ارسال" : "بررسی"}</th><th>وضعیت</th></tr></thead>
                <tbody>
                  {q.items.map((r) => (
                    <tr key={r.userId} className={`click ${sel === r.userId ? "sel" : ""}`} onClick={() => setSel(r.userId)}>
                      <td className="num" dir="ltr" style={{ textAlign: "right" }}>{r.phone}</td>
                      <td>{r.name}</td>
                      <td className="num">{when(status === "pending" ? r.submittedAt : r.reviewedAt)}</td>
                      <td><span className={`st ${ST[r.status][1]}`}>{ST[r.status][0]}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="card panel">
          {sel === null ? <Empty>یک درخواست را از فهرست انتخاب کنید.</Empty> : !d ? <div className="skel" style={{ height: 300 }} /> : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <b style={{ fontSize: 16 }}>{d.firstName} {d.lastName}</b>
                <span className={`st ${d.age >= 18 ? "ok" : "no"}`}>سن {faNum(d.age)} سال</span>
                <span className={`st ${ST[d.status][1]}`}>{ST[d.status][0]}</span>
              </div>
              <div className="kv">
                <span>کد ملی</span><b className="num" dir="ltr">{d.nationalId}</b>
                <span>تاریخ تولد</span><b className="num">{d.birthDate}</b>
                <span>موبایل</span><Link href={`/users/${d.userId}`} className="num" dir="ltr" style={{ color: "var(--primary)" }}>{d.phone}</Link>
                <span>عضویت</span><b className="num">{when(d.registeredAt)}</b>
                {d.reviewedBy && <><span>بررسی</span><b>{d.reviewedBy} — <span className="num">{when(d.reviewedAt)}</span></b></>}
                {d.rejectReason && <><span>دلیل رد</span><b style={{ color: "var(--live)" }}>{d.rejectReason}</b></>}
              </div>
              <div className="docs">
                {(["idCard", "selfie"] as const).map((k) => (
                  <figure key={k}>
                    {d.documents[k] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={img(k)} alt={k === "idCard" ? "کارت ملی" : "سلفی"} onClick={() => setZoom(img(k))} />
                    ) : <div className="ph">بدون تصویر</div>}
                    <figcaption>{k === "idCard" ? "🆔 کارت ملی" : "🤳 سلفی با کارت"}</figcaption>
                  </figure>
                ))}
              </div>
              {d.status === "pending" && (
                <>
                  <div className="fld">
                    <label htmlFor="rj">دلیل رد (به کاربر نمایش داده می‌شود)</label>
                    <select id="rj" value={reason} onChange={(e) => setReason(e.target.value)}>
                      {q?.reasons.map((r) => <option key={r}>{r}</option>)}
                    </select>
                  </div>
                  <div className="row-gap">
                    <button className="btn btn-p" style={{ flex: 1 }} disabled={busy} onClick={() => review("approve")}>✓ تأیید</button>
                    <button className="btn btn-d" style={{ flex: 1 }} disabled={busy || !reason} onClick={() => review("reject")}>رد</button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
      {zoom && (
        <div className="overlay" onClick={() => setZoom(null)} role="dialog" aria-label="بزرگ‌نمایی تصویر">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="" style={{ maxWidth: "95vw", maxHeight: "90vh", borderRadius: 12 }} />
        </div>
      )}
    </>
  );
}
