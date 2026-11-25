"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { call, faNum, money, msg, when } from "@/lib/api";
import { Empty, Notice, PageHead, Pager } from "@/components/ui";

interface U { id: number; phone: string; status: "active" | "blocked"; balance: number; bets: number; createdAt: string; lastLoginAt: string | null }

export default function UsersPage() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; page: number; pageSize: number; items: U[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: "25", ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}) });
    call<typeof data>(`/users?${p}`).then(setData).catch((e) => setErr(msg(e)));
  }, [page, q, status]);
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  return (
    <>
      <PageHead title="کاربران" />
      <div className="filters">
        <input placeholder="🔍 شماره موبایل یا شناسه" inputMode="tel" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <div className="seg">
          {[["", "همه"], ["active", "فعال"], ["blocked", "مسدود"]].map(([v, l]) => (
            <button key={v} className={status === v ? "on" : ""} onClick={() => { setStatus(v!); setPage(1); }}>{l}</button>
          ))}
        </div>
      </div>
      {err && <Notice kind="err">{err}</Notice>}
      <div className="card tbl">
        {!data ? <div className="skel" style={{ height: 200, margin: 12 }} /> : data.items.length === 0 ? <Empty>کاربری پیدا نشد.</Empty> : (
          <div className="scroll">
            <table>
              <thead><tr><th>#</th><th>موبایل</th><th>وضعیت</th><th>موجودی</th><th>شرط‌ها</th><th>عضویت</th><th>آخرین ورود</th></tr></thead>
              <tbody>
                {data.items.map((u) => (
                  <tr key={u.id} className="click" onClick={() => router.push(`/users/${u.id}`)}>
                    <td className="num">{u.id}</td>
                    <td className="num" dir="ltr" style={{ textAlign: "right" }}>{u.phone}</td>
                    <td><span className={`st ${u.status === "active" ? "ok" : "no"}`}>{u.status === "active" ? "فعال" : "مسدود"}</span></td>
                    <td className="num">{money(u.balance)}</td>
                    <td className="num">{faNum(u.bets)}</td>
                    <td className="num">{when(u.createdAt)}</td>
                    <td className="num">{when(u.lastLoginAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </div>
    </>
  );
}
