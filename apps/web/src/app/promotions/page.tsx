import type { Metadata } from "next";
import Link from "next/link";
import { api } from "@/lib/api";
import { ApiDown, Empty } from "@/components/Shell";
import { BallMark } from "@/components/Logo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "پروموشن‌ها" };

const dateFmt = new Intl.DateTimeFormat("fa-IR", { day: "numeric", month: "long", timeZone: "Asia/Tehran" });

export default async function PromotionsPage() {
  let promos;
  try {
    promos = await api.promotions();
  } catch (e) {
    return <ApiDown error={e} />;
  }
  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <h1>🎁 پروموشن‌ها</h1>
      {promos.length === 0 ? (
        <Empty title="فعلاً پروموشن فعالی نیست" text="پیشنهادهای ویژه به‌زودی همین‌جا اعلام می‌شوند." />
      ) : (
        <div className="promos">
          {promos.map((p) => {
            const external = p.linkUrl?.startsWith("https://");
            return (
              <article className="card promo-card" key={p.id}>
                <div className="pimg" style={p.imageUrl ? { backgroundImage: `url(/api${p.imageUrl})` } : undefined}>
                  {!p.imageUrl && <BallMark className="pball" />}
                  {p.tag && <span className="tag">{p.tag}</span>}
                </div>
                <div className="pbody">
                  <h2>{p.title}</h2>
                  <p>{p.description}</p>
                  {p.endsAt && <small className="pend">⏳ معتبر تا {dateFmt.format(new Date(p.endsAt))}</small>}
                  {p.terms && (
                    <details>
                      <summary>شرایط و قوانین</summary>
                      <p style={{ whiteSpace: "pre-wrap" }}>{p.terms}</p>
                    </details>
                  )}
                  {p.linkUrl &&
                    (external ? (
                      <a className="btn btn-p" href={p.linkUrl} target="_blank" rel="noopener noreferrer">{p.ctaText || "شرکت در پروموشن"}</a>
                    ) : (
                      <Link className="btn btn-p" href={p.linkUrl}>{p.ctaText || "شرکت در پروموشن"}</Link>
                    ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
