"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/client";
import { useSession } from "./SessionProvider";

interface Item {
  id: number;
  category: string;
  type: string;
  title: string;
  body: string;
  url: string | null;
  read: boolean;
  createdAt: string;
}
const POLL_MS = 60_000;
const faNum = (n: number) => new Intl.NumberFormat("fa-IR").format(n);

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "همین حالا";
  if (s < 3600) return `${faNum(Math.floor(s / 60))} دقیقه پیش`;
  if (s < 86_400) return `${faNum(Math.floor(s / 3600))} ساعت پیش`;
  return `${faNum(Math.floor(s / 86_400))} روز پیش`;
}

/** 🔔 in the header: unread count + latest notifications. */
export function NotificationBell() {
  const { me } = useSession();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ unread: number; items: Item[] } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiFetch<{ unread: number; items: Item[] }>("/v1/notifications"));
    } catch {
      /* keep last state */
    }
  }, []);

  useEffect(() => {
    if (!me) return;
    void load();
    const t = setInterval(() => void load(), POLL_MS);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [me, load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (!me) return null;
  const markRead = async (body: { ids?: number[]; all?: boolean }) => {
    try {
      const r = await apiFetch<{ unread: number }>("/v1/notifications/read", { method: "POST", body });
      setData((d) => d && { unread: r.unread, items: d.items.map((i) => (body.all || body.ids?.includes(i.id) ? { ...i, read: true } : i)) });
    } catch {
      /* ignore */
    }
  };
  const unread = data?.unread ?? 0;

  return (
    <div className="bellbox" ref={box}>
      <button className="btn btn-o bell" aria-label={unread ? `اعلان‌ها، ${unread} خوانده‌نشده` : "اعلان‌ها"} aria-expanded={open} onClick={() => setOpen(!open)}>
        🔔{unread > 0 && <span className="cnt num">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="card dropdown ndrop" role="menu">
          <div className="nh">
            <b>اعلان‌ها</b>
            {unread > 0 && <button className="link" onClick={() => markRead({ all: true })}>همه خوانده شد</button>}
          </div>
          {!data || data.items.length === 0 ? (
            <div className="empty" style={{ padding: 20 }}>هنوز اعلانی ندارید.</div>
          ) : (
            data.items.map((n) => (
              <Link
                key={n.id}
                href={n.url ?? "#"}
                className={`ni ${n.read ? "" : "unread"}`}
                role="menuitem"
                onClick={() => {
                  if (!n.read) void markRead({ ids: [n.id] });
                  setOpen(false);
                }}
              >
                <b>{n.title}</b>
                <span>{n.body}</span>
                <small>{ago(n.createdAt)}</small>
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ push settings (account page)

type Prefs = { bets: boolean; payments: boolean; account: boolean };
const CATS: { key: keyof Prefs; label: string }[] = [
  { key: "bets", label: "🏆 نتیجه‌ی شرط‌ها" },
  { key: "payments", label: "💰 پرداخت‌ها" },
  { key: "account", label: "🆔 حساب و احراز هویت" },
];

function b64ToUint8(b64: string): Uint8Array {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

type PushState = "unsupported" | "server_off" | "denied" | "off" | "on" | "loading";

/** "🔔 اعلان‌ها" card: device push switch + categories. */
export function NotificationsCard() {
  const [state, setState] = useState<PushState>("loading");
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cfg = useRef<{ enabled: boolean; publicKey: string | null } | null>(null);

  useEffect(() => {
    void (async () => {
      apiFetch<Prefs>("/v1/notification-prefs").then(setPrefs).catch(() => {});
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported");
      cfg.current = await apiFetch<{ enabled: boolean; publicKey: string | null }>("/v1/push/config").catch(() => null);
      if (!cfg.current?.enabled || !cfg.current.publicKey) return setState("server_off");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })();
  }, []);

  const toggle = async () => {
    setBusy(true);
    setErr(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      if (state === "on") {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await apiFetch("/v1/push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } }).catch(() => {});
          await sub.unsubscribe();
        }
        setState("off");
        return;
      }
      // The permission prompt only ever appears after this click.
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(cfg.current!.publicKey!) as BufferSource });
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await apiFetch("/v1/push/subscribe", { method: "POST", body: { endpoint: json.endpoint, keys: json.keys } });
      setState("on");
    } catch (e) {
      setErr(e instanceof Error && e.name === "AbortError" ? "سرویس اعلان مرورگر در دسترس نیست (ممکن است در شبکه‌ی شما مسدود باشد)." : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const setPref = async (k: keyof Prefs, v: boolean) => {
    try {
      setPrefs(await apiFetch<Prefs>("/v1/notification-prefs", { method: "PUT", body: { [k]: v } }));
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  const note: Partial<Record<PushState, string>> = {
    unsupported: "این مرورگر اعلان پوش را پشتیبانی نمی‌کند. در iPhone ابتدا Onbet را به صفحه‌ی اصلی اضافه کنید.",
    server_off: "اعلان روی دستگاه هنوز روی سرور فعال نشده است؛ اعلان‌ها در 🔔 سایت نمایش داده می‌شوند.",
    denied: "اجازه‌ی اعلان در تنظیمات مرورگر رد شده است؛ از تنظیمات سایت در مرورگر آن را فعال کنید.",
  };

  return (
    <div className="card panel" id="notifications">
      <h3>🔔 اعلان‌ها</h3>
      <div className="swrow">
        <span>اعلان روی این دستگاه</span>
        <button role="switch" aria-checked={state === "on"} className={`tg ${state === "on" ? "" : "off"}`} disabled={busy || state === "loading" || !!note[state]} onClick={toggle} aria-label="اعلان روی این دستگاه" />
      </div>
      {note[state] && <p className="hint" style={{ marginTop: 0, marginBottom: 8 }}>{note[state]}</p>}
      {prefs &&
        CATS.map((c) => (
          <div className="swrow" key={c.key}>
            <span>{c.label}</span>
            <button role="switch" aria-checked={prefs[c.key]} className={`tg ${prefs[c.key] ? "" : "off"}`} onClick={() => setPref(c.key, !prefs[c.key])} aria-label={c.label} />
          </div>
        ))}
      {err && <div className="err" style={{ marginTop: 8 }}>{err}</div>}
      <p className="hint">همه‌ی اعلان‌ها در 🔔 بالای سایت هم ذخیره می‌شوند؛ این کلیدها فقط ارسال به گوشی را کنترل می‌کنند.</p>
    </div>
  );
}
