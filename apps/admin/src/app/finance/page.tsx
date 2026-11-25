"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { call, money, msg, when } from "@/lib/api";
import { Empty, Notice, PageHead, Pager, Prompt } from "@/components/ui";

interface Pay {
  id: string;
  kind: "deposit" | "withdrawal";
  userId: number;
  phone: string;
  userStatus: string;
  amount: number;
  status: "pending" | "succeeded" | "failed" | "cancelled";
  gateway: string;
  gatewayRef: string | null;
  iban: string | null;
  reviewNote: string | null;
  createdAt: string;
  completedAt: string | null;
}
const ST: Record<Pay["status"], [string, string]> = { pending: ["در انتظار", "wt"], succeeded: ["موفق", "ok"], failed: ["رد / ناموفق", "no"], cancelled: ["لغو", "mu"] };
const fmtIban = (s: string) => s.replace(/(.{4})/g, "$1 ").trim();

export default function FinancePage() {
  const [kind, setKind] = useState<"withdrawal" | "deposit">("withdrawal");
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; page: number; pageSize: number; items: Pay[] } | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [action, setAction] = useState<{ p: Pay; kind: "approve" | "reject" } | null>(null);

  const load = useCallback(() => {
    const q = new URLSearchParams({ kind, page: String(page), pageSize: "25", ...(status ? { status } : {}) });
    call<typeof data>(`/payments?${q}`).then(setData).catch((e) => setNote({ ok: false, text: msg(e) }));
  }, [kind, status, page]);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <PageHead title="مالی" />
      <div className="filters">
        <div className="seg">
          <button className={kind === "withdrawal" ? "on" : ""} onClick={() => { setKind("withdrawal"); setStatus("pending"); setPage(1); }}>برداشت‌ها</button>
          <button className={kind === "deposit" ? "on" : ""} onClick={() => { setKind("deposit"); setStatus(""); setPage(1); }}>واریزها</button>
        </div>
        <div className="seg">
          {[["pending", "در انتظار"], ["succeeded", "موفق"], ["failed", "رد شده"], ["", "همه"]].map(([v, l]) => (
            <button key={v} className={status === v ? "on" : ""} onClick={() => { setStatus(v!); setPage(1); }}>{l}</button>
          ))}
        </div>
      </div>
      {kind === "withdrawal" && status === "pending" && (
        <p style={{ color: "var(--muted)", fontSize: 12, marginBottom: 10 }}>مبلغ هنگام درخواست از کیف پول کاربر بلوکه شده است. «تأیید» یعنی واریز بانکی انجام شد (کد پیگیری را وارد کنید)؛ «رد» مبلغ را به کیف پول برمی‌گرداند. قدیمی‌ترین درخواست‌ها اول هستند.</p>
      )}
      {note && <Notice kind={note.ok ? "ok" : "err"}>{note.text}</Notice>}
      <div className="card tbl">
        {!data ? <div className="skel" style={{ height: 200, margin: 12 }} /> : data.items.length === 0 ? <Empty>{status === "pending" ? "درخواستی در انتظار نیست 🎉" : "موردی پیدا نشد."}</Empty> : (
          <div className="scroll">
            <table>
              <thead><tr><th>زمان</th><th>کاربر</th><th>مبلغ</th>{kind === "withdrawal" ? <th>شبا</th> : <th>درگاه</th>}<th>وضعیت</th><th>توضیح</th><th></th></tr></thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.id}>
                    <td className="num">{when(p.createdAt)}</td>
                    <td>
                      <Link href={`/users/${p.userId}`} className="num" dir="ltr" style={{ color: "var(--primary)" }}>{p.phone}</Link>
                      {p.userStatus !== "active" && <small style={{ color: "var(--live)" }}>کاربر مسدود</small>}
                    </td>
                    <td className="num"><b>{money(p.amount)}</b></td>
                    <td className="num" dir="ltr" style={{ textAlign: "right" }}>{kind === "withdrawal" ? (p.iban ? fmtIban(p.iban) : "—") : p.gateway}</td>
                    <td><span className={`st ${ST[p.status][1]}`}>{ST[p.status][0]}</span></td>
                    <td><small>{p.reviewNote ?? p.gatewayRef ?? ""}</small></td>
                    <td>
                      {p.kind === "withdrawal" && p.status === "pending" && (
                        <div className="row-gap">
                          <button className="btn btn-p btn-s" onClick={() => setAction({ p, kind: "approve" })}>تأیید</button>
                          <button className="btn btn-o btn-s" onClick={() => setAction({ p, kind: "reject" })}>رد</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </div>
      {action && (
        <Prompt
          title={`${action.kind === "approve" ? "تأیید" : "رد"} برداشت ${money(action.p.amount)} تومان`}
          label={action.kind === "approve" ? "کد پیگیری واریز بانکی" : "دلیل رد (به کاربر برگشت داده می‌شود)"}
          confirm={action.kind === "approve" ? "تأیید پرداخت" : "رد و برگشت مبلغ"}
          danger={action.kind === "reject"}
          onClose={() => setAction(null)}
          onSubmit={async (v) => {
            try {
              await call(`/withdrawals/${action.p.id}/${action.kind}`, "POST", action.kind === "approve" ? { reference: v } : { reason: v });
              setNote({ ok: true, text: action.kind === "approve" ? "برداشت تأیید شد." : "برداشت رد شد و مبلغ به کیف پول کاربر برگشت." });
              load();
            } catch (e) {
              throw new Error(msg(e));
            }
          }}
        />
      )}
    </>
  );
}
