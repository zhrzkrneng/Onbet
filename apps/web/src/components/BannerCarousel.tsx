"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ApiBanner } from "@/lib/api";
import { BallMark } from "./Logo";

/** Banners managed in the admin CMS; falls back to the default welcome banner. */
export function BannerCarousel({ banners }: { banners: ApiBanner[] }) {
  const list: ApiBanner[] = banners.length
    ? banners
    : [{ id: 0, title: "۱۰۰٪ بونوس روی اولین واریز", subtitle: "ثبت‌نام کن، واریز کن و با دو برابر موجودی پیش‌بینی کن.", tag: "بونوس خوش‌آمد", ctaText: "مشاهده بازی‌های زنده", linkUrl: "/live", imageUrl: null }];
  const [i, setI] = useState(0);
  useEffect(() => {
    if (list.length < 2) return;
    const t = window.setInterval(() => setI((x) => (x + 1) % list.length), 6000);
    return () => window.clearInterval(t);
  }, [list.length]);
  const b = list[i % list.length]!;
  const external = b.linkUrl?.startsWith("https://");

  return (
    <section
      className="banner"
      aria-label="پیشنهاد ویژه"
      aria-roledescription="carousel"
      style={b.imageUrl ? { backgroundImage: `linear-gradient(90deg, #0a0f1ee6 35%, #0a0f1e33), url(/api${b.imageUrl})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
    >
      {b.tag && <span className="tag">{b.tag}</span>}
      <h2>{b.title}</h2>
      {b.subtitle && <p>{b.subtitle}</p>}
      {b.linkUrl && (
        external ? (
          <a className="btn btn-p" href={b.linkUrl} target="_blank" rel="noopener noreferrer">{b.ctaText || "مشاهده"}</a>
        ) : (
          <Link className="btn btn-p" href={b.linkUrl}>{b.ctaText || "مشاهده"}</Link>
        )
      )}
      {!b.imageUrl && <BallMark className="ball" />}
      {list.length > 1 && (
        <div className="dots" role="tablist">
          {list.map((x, k) => (
            <button key={x.id} role="tab" aria-selected={k === i} aria-label={`بنر ${k + 1}`} className={k === i ? "on" : ""} onClick={() => setI(k)} />
          ))}
        </div>
      )}
    </section>
  );
}
