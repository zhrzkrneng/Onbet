"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ApiSearch } from "@/lib/api";
import { fmtOdds, fmtTime, fmtDay } from "@/lib/i18n";

/** Header search with instant suggestions (events + leagues). Enter opens /search. */
export function SearchBox() {
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<ApiSearch | null>(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [path]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setRes(null);
      return;
    }
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      fetch(`/api/v1/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: ApiSearch | null) => {
          if (d) {
            setRes(d);
            setOpen(true);
          }
        })
        .catch(() => {});
    }, 250);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => {
      document.removeEventListener("mousedown", onDoc);
    };
  }, []);

  const empty = res && res.events.length === 0 && res.leagues.length === 0;
  return (
    <div className="search-box" ref={boxRef}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim().length >= 2) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
        }}
      >
        <input
          type="search"
          aria-label="جستجوی تیم، لیگ یا بازی"
          placeholder="🔍 جستجوی تیم، لیگ یا بازی"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => res && setOpen(true)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          autoComplete="off"
        />
      </form>
      {open && res && (
        <div className="card search-drop" role="listbox">
          {empty && <div className="notice" style={{ padding: 16 }}>نتیجه‌ای پیدا نشد.</div>}
          {res.events.length > 0 && <h6>بازی‌ها</h6>}
          {res.events.map((e) => (
            <Link key={e.id} href={`/match/${e.id}`} className="sr" role="option" aria-selected={false}>
              <span>
                <b dir="ltr">{e.home.name} - {e.away.name}</b>
                <small dir="auto">{e.status === "live" ? "🔴 زنده" : `${fmtDay(e.startAt)} ${fmtTime(e.startAt)}`} · {e.league.name}</small>
              </span>
              {e.mainMarket && !e.mainMarket.suspended && <span className="num sr-odds">{e.mainMarket.outcomes.slice(0, 3).map((o) => fmtOdds(o.odds)).join(" · ")}</span>}
            </Link>
          ))}
          {res.leagues.length > 0 && <h6>لیگ‌ها</h6>}
          {res.leagues.map((l) => (
            <Link key={l.id} href={`/sports/${l.sport}?league=${l.id}`} className="sr" role="option" aria-selected={false}>
              <span><b dir="auto">{l.name}</b><small dir="auto">{l.country}</small></span>
            </Link>
          ))}
          {!empty && <Link className="sr more-link" href={`/search?q=${encodeURIComponent(q.trim())}`}>همه‌ی نتایج «{q.trim()}» ←</Link>}
        </div>
      )}
    </div>
  );
}
