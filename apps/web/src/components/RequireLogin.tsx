"use client";

import type { ReactNode } from "react";
import { useBetslip } from "./BetslipProvider";
import { useSession } from "./SessionProvider";

export function RequireLogin({ children, title }: { children: ReactNode; title: string }) {
  const { me, loading } = useSession();
  const slip = useBetslip();
  if (loading) return <div className="page"><div className="skel" style={{ height: 160 }} /></div>;
  if (!me) {
    return (
      <div className="page">
        <div className="card notice">
          <b>{title}</b>
          برای دیدن این صفحه وارد حساب خود شوید.
          <div style={{ marginTop: 16 }}>
            <button className="btn btn-p" onClick={() => slip.setAuthOpen(true)}>ورود / ثبت‌نام</button>
          </div>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
