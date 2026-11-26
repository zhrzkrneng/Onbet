"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { call, faNum, money, msg, when } from "@/lib/api";
import { Empty, Notice, PageHead, Pager, Prompt } from "@/components/ui";
import { useAdmin } from "@/components/Shell";

interface B {
  id: number;
  userId: number;
  phone: string;
  type: "single" | "multi";
  stake: number;
  totalOdds: number;
  potentialWin: number;
  status: "open" | "won" | "lost" | "void" | "cashed_out";
  payout: number | null;
  placedAt: string;
  selections: { id: number; odds: number; result: string; eventName: string; marketName: string; pick: string }[];
}
const ST: Record<B["status"], [string, string]> = { open: ["باز", "wt"], won: ["برنده", "ok"], lost: ["بازنده", "no"], void: ["باطل", "mu"], cashed_out: ["کش‌اوت", "wt"] };
const RS: Record<string, string> = { pending: "●", win: "✓", half_win: "½✓", lose: "✕", half_lose: "½✕", push: "↩", void: "↩" };

function Bets() {
  const me = useAdmin();
  const params = useSearchParams();
  const userId = params.get("userId");
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; page: number; pageSize: number; items: B[] } | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [voiding, setVoiding] = useState<B | null>(null);

  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: "20", ...(status ? { status } : {}), ...(userId ? { userId } : {}) });
    call<typeof data>(`/bets?${p}`).then(setData).catch((e) => setNote({ ok: false, text: msg(e) }));
  }, [page, status, userId]);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <PageHead title={userId ? `شرط‌های کاربر #${userId}` : "شرط‌ها"}>{userId && <Link className="btn btn-o" href="/bets">همه‌ی شرط‌ها</Link>}</PageHead>
      <div className="filters">
        <div className="seg">
          {[["", "همه"], ["open", "باز"], ["won", "برنده"], ["lost", "بازنده"], ["void", "باطل"], ["cashed_out", "کش‌اوت"]].map(([v, l]) => (
            <button key={v} className={status === v ? "on" : ""} onClick={() => { setStatus(v!); setPage(1); }}>{l}</button>
          ))}
        </div>
      </div>
      {note && <Notice kind={note.ok ? "ok" : "err"}>{note.text}</Notice>}
      <div className="card tbl">
        {!data ? <div className="skel" style={{ height: 200, margin: 12 }} /> : data.items.length === 0 ? <Empty>شرطی پیدا نشد.</Empty> : (
          <div className="scroll">
            <table>
              <thead><tr><th>#</th><th>کاربر</th><th>انتخاب‌ها</th><th>مبلغ</th><th>ضریب</th><th>برد احتمالی / پرداخت</th><th>وضعیت</th><th>زمان</th><th></th></tr></thead>
              <tbody>
                {data.items.map((b) => (
                  <tr key={b.id}>
                    <td className="num">{b.id}</td>
                    <td><Link href={`/users/${b.userId}`} className="num" dir="ltr" style={{ color: "var(--primary)" }}>{b.phone}</Link></td>
                    <td>
                      <small style={{ color: "var(--text)" }}>{b.type === "multi" ? `ترکیبی ${faNum(b.selections.length)}تایی` : "تک"}</small>
                      {b.selections.map((s) => (
                        <small key={s.id} dir="auto">{RS[s.result] ?? s.result} {s.pick} · {s.marketName} @ {s.odds.toFixed(2)} — {s.eventName}</small>
                      ))}
                    </td>
                    <td className="num">{money(b.stake)}</td>
                    <td className="num">{b.totalOdds.toFixed(2)}</td>
                    <td className="num">{b.status === "open" ? money(b.potentialWin) : money(b.payout ?? 0)}</td>
                    <td><span className={`st ${ST[b.status][1]}`}>{ST[b.status][0]}</span></td>
                    <td className="num">{when(b.placedAt)}</td>
                    <td>{b.status === "open" && me?.permissions.includes("bets.void") && <button className="btn btn-o btn-s" onClick={() => setVoiding(b)}>ابطال</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </div>
      {voiding && (
        <Prompt
          title={`ابطال شرط #${voiding.id} و برگشت ${money(voiding.stake)} تومان`}
          label="دلیل ابطال (اجباری، در لاگ ثبت می‌شود)"
          confirm="ابطال شرط"
          danger
          onClose={() => setVoiding(null)}
          onSubmit={async (reason) => {
            try {
              await call(`/bets/${voiding.id}/void`, "POST", { reason });
              setNote({ ok: true, text: `شرط #${voiding.id} باطل و مبلغ به کیف پول کاربر برگشت.` });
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

export default function BetsPage() {
  return <Suspense><Bets /></Suspense>;
}
