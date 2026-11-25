"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, errorMessage, ClientError } from "@/lib/client";

interface Msg { id: number; sender: "user" | "bot" | "agent"; text: string; agentName: string | null; createdAt: string }
interface Thread { status: "bot" | "waiting_agent" | "agent" | "closed" | null; messages: Msg[] }

const QUICK = ["چطور واریز کنم؟", "برداشت چطور انجام می‌شود؟", "کد ورود نمی‌آید", "صحبت با کارشناس"];
const timeFmt = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" });

/** Chat thread with the support bot / agents. Used by the floating widget and the /support page. */
export function ChatPanel({ onClose, tall }: { onClose?: () => void; tall?: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [status, setStatus] = useState<Thread["status"]>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastId = msgs.at(-1)?.id ?? 0;

  const poll = useCallback(async (after: number) => {
    try {
      const t = await apiFetch<Thread>(`/v1/support/messages${after ? `?after=${after}` : ""}`);
      setStatus(t.status);
      if (t.messages.length) setMsgs((m) => [...m, ...t.messages.filter((x) => !m.some((y) => y.id === x.id))]);
    } catch {
      /* offline: next poll retries */
    }
  }, []);

  useEffect(() => {
    void poll(0);
  }, [poll]);
  useEffect(() => {
    const t = window.setInterval(() => void poll(lastId), 4000);
    return () => window.clearInterval(t);
  }, [poll, lastId]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs.length]);

  const send = async (value: string) => {
    const v = value.trim();
    if (!v || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await apiFetch<Thread>("/v1/support/messages", { method: "POST", body: { text: v } });
      setStatus(r.status);
      setMsgs((m) => [...m, ...r.messages.filter((x) => !m.some((y) => y.id === x.id))]);
      setText("");
    } catch (e) {
      setErr(e instanceof ClientError && e.code === "too_many_messages" ? "پیام‌های زیادی فرستادید؛ یک دقیقه صبر کنید." : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`card chat${tall ? " tall" : ""}`} role="dialog" aria-label="پشتیبانی آنلاین">
      <div className="chat-h">
        <div>
          <b>💬 پشتیبانی Onbet</b>
          <small>
            {status === "waiting_agent" ? "🟠 در انتظار کارشناس" : status === "agent" ? "🟢 کارشناس پاسخ می‌دهد" : "🤖 پاسخ‌گوی خودکار · ۲۴ ساعته"}
          </small>
        </div>
        {onClose && <button aria-label="بستن" onClick={onClose}>✕</button>}
      </div>
      <div className="chat-b" aria-live="polite">
        <div className="bub bot">سلام! 👋 سؤالتان را بنویسید؛ پاسخ‌گوی خودکار فوراً جواب می‌دهد و در صورت نیاز، کارشناسان ما با شما در ارتباط خواهند بود.</div>
        {msgs.map((m) => (
          <div key={m.id} className={`bub ${m.sender}`}>
            {m.sender === "agent" && <small>🧑‍💼 {m.agentName ?? "کارشناس"}</small>}
            <span dir="auto">{m.text}</span>
            <time className="num">{timeFmt.format(new Date(m.createdAt))}</time>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {msgs.length === 0 && (
        <div className="chat-q">
          {QUICK.map((q) => (
            <button key={q} onClick={() => void send(q)} disabled={busy}>{q}</button>
          ))}
        </div>
      )}
      {err && <div className="err" style={{ margin: "0 12px 8px" }}>{err}</div>}
      <form className="chat-f" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <input aria-label="پیام شما" placeholder="پیام خود را بنویسید…" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} />
        <button className="btn btn-p" disabled={busy || !text.trim()} aria-label="ارسال">➤</button>
      </form>
    </div>
  );
}

/** Floating support button on every page (hidden on /support, which embeds the chat). */
export function SupportWidget() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  if (path.startsWith("/support") || path.startsWith("/pay/")) return null;
  return (
    <>
      {open && <div className="chat-pop"><ChatPanel onClose={() => setOpen(false)} /></div>}
      <button className="chat-fab" aria-label={open ? "بستن پشتیبانی" : "پشتیبانی آنلاین"} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "✕" : "💬"}
      </button>
    </>
  );
}

export function SupportLink() {
  return <Link href="/support">پشتیبانی</Link>;
}
