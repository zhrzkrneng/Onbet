"use client";

import { useEffect, useState, type ReactNode } from "react";
import { faNum } from "@/lib/api";

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="ahd">
      <h1>{title}</h1>
      <div className="row-gap">{children}</div>
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button className="btn btn-o" disabled={page <= 1} onClick={() => onPage(page - 1)}>→ قبلی</button>
      <span>صفحه {faNum(page)} از {faNum(pages)} · {faNum(total)} مورد</span>
      <button className="btn btn-o" disabled={page >= pages} onClick={() => onPage(page + 1)}>بعدی ←</button>
    </div>
  );
}

export function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "up" | "down" | "warn" }) {
  return (
    <div className="card kpi">
      <small>{label}</small>
      <div className="v num">{value}</div>
      {hint && <div className={`d ${tone ?? ""}`}>{hint}</div>}
    </div>
  );
}

export function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return <button role="switch" aria-checked={on} aria-label={label} className={`tgl${on ? "" : " off"}`} disabled={disabled} onClick={() => onChange(!on)} />;
}

/** Prompt dialog for actions that need a reason/reference (audited). */
export function Prompt({ title, label, confirm, danger, minLength = 3, onSubmit, onClose }: { title: string; label: string; confirm: string; danger?: boolean; minLength?: number; onSubmit: (v: string) => Promise<void>; onClose: () => void }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <form
        className="card modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(null);
          try {
            await onSubmit(v.trim());
            onClose();
          } catch (x) {
            setErr(x instanceof Error ? x.message : String(x));
            setBusy(false);
          }
        }}
      >
        <h2>{title}</h2>
        <div className="fld">
          <label htmlFor="prompt-v">{label}</label>
          <input id="prompt-v" autoFocus value={v} onChange={(e) => setV(e.target.value)} />
        </div>
        {err && <div className="err">{err}</div>}
        <div className="row-gap">
          <button className={`btn ${danger ? "btn-d" : "btn-p"}`} disabled={busy || v.trim().length < minLength}>{confirm}</button>
          <button type="button" className="btn btn-o" onClick={onClose}>انصراف</button>
        </div>
      </form>
    </div>
  );
}

export function Notice({ kind, children }: { kind: "ok" | "err"; children: ReactNode }) {
  return <div className={kind === "ok" ? "ok-box" : "err"} role="status">{children}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="notice">{children}</div>;
}
