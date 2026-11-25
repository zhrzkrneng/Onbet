"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { call, msg, when } from "@/lib/api";
import { Empty, Notice, PageHead } from "@/components/ui";

type Status = "bot" | "waiting_agent" | "agent" | "closed";
interface Conv { id: number; channel: "web" | "telegram"; status: Status; who: string; lastMessage: string; lastSender: string | null; messages: number; lastMessageAt: string }
interface Msg { id: number; sender: "user" | "bot" | "agent"; text: string; agentName: string | null; createdAt: string }
interface Detail { id: number; channel: "web" | "telegram"; status: Status; messages: Msg[] }

const ST: Record<Status, [string, string]> = { waiting_agent: ["در انتظار کارشناس", "no"], agent: ["در حال پاسخ", "wt"], bot: ["پاسخ خودکار", "ok"], closed: ["بسته", "mu"] };
const SENDER: Record<Msg["sender"], string> = { user: "👤 کاربر", bot: "🤖 بات", agent: "🧑‍💼 کارشناس" };

export default function SupportInbox() {
  const [filter, setFilter] = useState<"open" | "closed">("open");
  const [list, setList] = useState<Conv[] | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const loadList = useCallback(() => call<Conv[]>(`/support?status=${filter}`).then(setList).catch((e) => setErr(msg(e))), [filter]);
  const loadDetail = useCallback(() => {
    if (sel != null) call<Detail>(`/support/${sel}`).then(setDetail).catch((e) => setErr(msg(e)));
  }, [sel]);

  useEffect(() => {
    void loadList();
    const t = setInterval(loadList, 10_000);
    return () => clearInterval(t);
  }, [loadList]);
  useEffect(() => {
    loadDetail();
    const t = setInterval(loadDetail, 5_000);
    return () => clearInterval(t);
  }, [loadDetail]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [detail?.messages.length]);

  const reply = async () => {
    if (!sel || !text.trim()) return;
    setBusy(true);
    try {
      await call(`/support/${sel}/reply`, "POST", { text: text.trim() });
      setText("");
      loadDetail();
      void loadList();
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };
  const close = async () => {
    if (!sel || !window.confirm(`گفتگوی #${sel} بسته شود؟`)) return;
    await call(`/support/${sel}/close`, "POST", {}).catch((e) => setErr(msg(e)));
    loadDetail();
    void loadList();
  };

  return (
    <>
      <PageHead title="پشتیبانی">
        <div className="seg">
          <button className={filter === "open" ? "on" : ""} onClick={() => setFilter("open")}>باز</button>
          <button className={filter === "closed" ? "on" : ""} onClick={() => setFilter("closed")}>بسته</button>
        </div>
      </PageHead>
      <p style={{ color: "var(--muted)", fontSize: 12, marginBottom: 10 }}>پیام‌های سایت و تلگرام اینجا جمع می‌شوند. گفتگوهای «در انتظار کارشناس» بالای لیست هستند. پاسخ شما برای کاربر تلگرام فوراً ارسال می‌شود و کاربر سایت آن را در پنجره‌ی چت می‌بیند.</p>
      {err && <Notice kind="err">{err}</Notice>}
      <div className="two" style={{ gridTemplateColumns: "1fr 1.4fr", alignItems: "start" }}>
        <div className="card tbl">
          {!list ? <div className="skel" style={{ height: 200, margin: 12 }} /> : list.length === 0 ? <Empty>گفتگویی نیست.</Empty> : (
            <div className="scroll" style={{ maxHeight: "70vh" }}>
              <table>
                <tbody>
                  {list.map((c) => (
                    <tr key={c.id} className="click" onClick={() => setSel(c.id)} style={sel === c.id ? { background: "#16e0a30f" } : undefined}>
                      <td>
                        <div className="row-gap" style={{ justifyContent: "space-between" }}>
                          <b>{c.channel === "telegram" ? "✈️" : "🌐"} #{c.id} · <span dir="auto">{c.who}</span></b>
                          <span className={`st ${ST[c.status][1]}`}>{ST[c.status][0]}</span>
                        </div>
                        <small dir="auto" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 320 }}>{c.lastMessage}</small>
                        <small className="num">{when(c.lastMessageAt)}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="card panel">
          {!detail ? <Empty>یک گفتگو را انتخاب کنید.</Empty> : (
            <>
              <div className="row-gap" style={{ justifyContent: "space-between", marginBottom: 10 }}>
                <h3 style={{ margin: 0 }}>گفتگوی #{detail.id} · {detail.channel === "telegram" ? "تلگرام" : "سایت"}</h3>
                <div className="row-gap">
                  <span className={`st ${ST[detail.status][1]}`}>{ST[detail.status][0]}</span>
                  {detail.status !== "closed" && <button className="btn btn-o btn-s" onClick={close}>بستن گفتگو</button>}
                </div>
              </div>
              <div style={{ maxHeight: "52vh", overflow: "auto", display: "grid", gap: 8, padding: "4px 2px" }}>
                {detail.messages.map((m) => (
                  <div key={m.id} style={{ justifySelf: m.sender === "user" ? "start" : "end", maxWidth: "85%", background: m.sender === "user" ? "var(--surface-2)" : m.sender === "agent" ? "#16e0a31f" : "#ffb54714", border: "1px solid var(--border)", borderRadius: 12, padding: "8px 12px" }}>
                    <small style={{ color: "var(--muted)", display: "block", fontSize: 11 }}>{SENDER[m.sender]}{m.agentName ? ` · ${m.agentName}` : ""} · <span className="num">{when(m.createdAt)}</span></small>
                    <div dir="auto" style={{ whiteSpace: "pre-wrap" }}>{m.text}</div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>
              <form className="row-gap" style={{ marginTop: 12, flexWrap: "nowrap" }} onSubmit={(e) => { e.preventDefault(); void reply(); }}>
                <input aria-label="پاسخ کارشناس" placeholder="پاسخ خود را بنویسید…" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} style={{ flex: 1, background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 10, padding: "9px 12px" }} />
                <button className="btn btn-p" disabled={busy || !text.trim()}>ارسال</button>
              </form>
            </>
          )}
        </div>
      </div>
    </>
  );
}
