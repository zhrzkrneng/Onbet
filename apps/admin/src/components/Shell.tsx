"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { call } from "@/lib/api";

export interface AdminMe {
  id: number;
  email: string;
  name: string;
  role: "superadmin" | "operator" | "finance" | "content";
  permissions: string[];
}

const Ctx = createContext<AdminMe | null>(null);
export const useAdmin = () => useContext(Ctx);

const NAV: { href: string; icon: string; label: string; perm?: string; group?: string }[] = [
  { href: "/", icon: "📊", label: "داشبورد", group: "عمومی" },
  { href: "/events", icon: "⚽", label: "بازی‌ها", perm: "catalog" },
  { href: "/leagues", icon: "🗂", label: "لیگ‌ها و حاشیه", perm: "catalog" },
  { href: "/content", icon: "🖼", label: "محتوا و تصاویر", perm: "content" },
  { href: "/promotions", icon: "🎁", label: "پروموشن‌ها", perm: "content" },
  { href: "/support", icon: "💬", label: "پشتیبانی", perm: "support" },
  { href: "/users", icon: "👥", label: "کاربران", perm: "users.read", group: "کاربران و مالی" },
  { href: "/kyc", icon: "🆔", label: "احراز هویت", perm: "kyc" },
  { href: "/bets", icon: "🧾", label: "شرط‌ها", perm: "bets.read" },
  { href: "/finance", icon: "💰", label: "مالی و برداشت", perm: "finance" },
  { href: "/activity", icon: "📈", label: "فعالیت و همگام‌سازی", perm: "audit", group: "سیستم" },
];

const ROLE_FA: Record<AdminMe["role"], string> = { superadmin: "مدیر کل", operator: "اپراتور", finance: "مالی", content: "محتوا" };

function Mark() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <g stroke="var(--accent)" strokeWidth="4" strokeLinecap="round"><path d="M3 22h12M7 32h10M3 42h12" /></g>
      <circle cx="40" cy="32" r="18" fill="var(--primary)" />
      <polygon points="40,25 46.7,29.8 44.1,37.7 35.9,37.7 33.3,29.8" fill="var(--surface)" />
      <g stroke="var(--surface)" strokeWidth="2.5" strokeLinecap="round"><path d="M40 25V15M46.7 29.8l9-3M44.1 37.7l5.5 8M35.9 37.7l-5.5 8M33.3 29.8l-9-3" /></g>
    </svg>
  );
}

export function Logo({ small }: { small?: boolean }) {
  return (
    <span className="logo" style={small ? { fontSize: 22 } : undefined}>
      <Mark />On<span>bet</span>
      <small className="tagline">پنل مدیریت</small>
    </span>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<AdminMe | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (path === "/login") return;
    call<AdminMe>("/me").then(setMe).catch(() => {});
  }, [path]);
  useEffect(() => {
    setOpen(false);
  }, [path]);

  if (path === "/login") return <>{children}</>;
  if (!me) return <div className="boot"><div className="skel" style={{ width: 220, height: 24 }} /></div>;

  const items = NAV.filter((n) => !n.perm || me.permissions.includes(n.perm));
  const logout = async () => {
    await call("/auth/logout", "POST", {}).catch(() => {});
    router.replace("/login");
  };

  return (
    <Ctx.Provider value={me}>
      <div className="admin">
        <aside className={`aside${open ? " open" : ""}`}>
          <div style={{ padding: "6px 10px 14px" }}><Logo small /></div>
          {items.map((n) => (
            <div key={n.href}>
              {n.group && <h5>{n.group}</h5>}
              <Link href={n.href} className={(n.href === "/" ? path === "/" : path.startsWith(n.href)) ? "on" : ""}>
                <span>{n.icon}</span> {n.label}
              </Link>
            </div>
          ))}
          <div className="who">
            <b>{me.name}</b>
            <small dir="ltr">{me.email}</small>
            <span className="st mu">{ROLE_FA[me.role]}</span>
            <button className="btn btn-o" style={{ marginTop: 10, width: "100%" }} onClick={logout}>خروج</button>
          </div>
        </aside>
        <main className="amain">
          <button className="btn btn-o burger" onClick={() => setOpen(!open)} aria-label="منو">☰</button>
          {children}
        </main>
      </div>
    </Ctx.Provider>
  );
}
