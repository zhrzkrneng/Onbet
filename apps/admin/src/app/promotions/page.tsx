"use client";

import { useCallback, useEffect, useState } from "react";
import { call, msg, when } from "@/lib/api";
import { Notice, PageHead, Toggle } from "@/components/ui";

interface Promo { id: number; title: string; tag: string | null; description: string; terms: string | null; imageUrl: string | null; ctaText: string | null; linkUrl: string | null; sort: number; active: boolean; startsAt: string | null; endsAt: string | null }
interface Media { id: string; fileName: string; url: string }
type Draft = Omit<Promo, "id"> & { id?: number };

const EMPTY: Draft = { title: "", tag: "", description: "", terms: "", imageUrl: null, ctaText: "", linkUrl: "/wallet", sort: 0, active: true, startsAt: null, endsAt: null };
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export default function PromotionsAdmin() {
  const [list, setList] = useState<Promo[] | null>(null);
  const [media, setMedia] = useState<Media[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, m] = await Promise.all([call<Promo[]>("/promotions"), call<Media[]>("/media")]);
      setList(p);
      setMedia(m);
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!draft) return;
    const { id, ...rest } = draft;
    const body = { ...rest, tag: rest.tag || null, terms: rest.terms || null, ctaText: rest.ctaText || null, linkUrl: rest.linkUrl || null };
    try {
      if (id) await call(`/promotions/${id}`, "PATCH", body);
      else await call("/promotions", "POST", body);
      setDraft(null);
      setNote({ ok: true, text: "پروموشن ذخیره شد و در صفحه‌ی «پروموشن‌ها»ی سایت نمایش داده می‌شود (در بازه‌ی تعیین‌شده)." });
      await load();
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  };
  const patch = async (p: Promo, body: Partial<Promo>) => {
    try {
      await call(`/promotions/${p.id}`, "PATCH", body);
      await load();
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  };
  const remove = async (p: Promo) => {
    if (!window.confirm(`پروموشن «${p.title}» حذف شود؟`)) return;
    await call(`/promotions/${p.id}`, "DELETE").catch((e) => setNote({ ok: false, text: msg(e) }));
    await load();
  };

  return (
    <>
      <PageHead title="پروموشن‌ها">
        <button className="btn btn-p" onClick={() => setDraft({ ...EMPTY })}>+ پروموشن جدید</button>
      </PageHead>
      {note && <Notice kind={note.ok ? "ok" : "err"}>{note.text}</Notice>}
      {draft && (
        <div className="card panel" style={{ marginBottom: 16 }}>
          <h3>{draft.id ? `ویرایش: ${draft.title}` : "پروموشن جدید"}</h3>
          <div className="grid2">
            <label className="fld"><span>عنوان *</span><input value={draft.title} maxLength={120} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
            <label className="fld"><span>برچسب (مثلاً «جدید»)</span><input value={draft.tag ?? ""} maxLength={40} onChange={(e) => setDraft({ ...draft, tag: e.target.value })} /></label>
            <label className="fld" style={{ gridColumn: "1/-1" }}><span>توضیح *</span><textarea rows={3} value={draft.description} maxLength={1000} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
            <label className="fld" style={{ gridColumn: "1/-1" }}><span>شرایط و قوانین</span><textarea rows={4} value={draft.terms ?? ""} maxLength={3000} onChange={(e) => setDraft({ ...draft, terms: e.target.value })} /></label>
            <label className="fld"><span>متن دکمه</span><input value={draft.ctaText ?? ""} maxLength={40} onChange={(e) => setDraft({ ...draft, ctaText: e.target.value })} /></label>
            <label className="fld"><span>لینک (مثلاً /wallet یا https://…)</span><input dir="ltr" value={draft.linkUrl ?? ""} maxLength={300} onChange={(e) => setDraft({ ...draft, linkUrl: e.target.value })} /></label>
            <label className="fld"><span>شروع (اختیاری)</span><input type="datetime-local" value={toLocal(draft.startsAt)} onChange={(e) => setDraft({ ...draft, startsAt: fromLocal(e.target.value) })} /></label>
            <label className="fld"><span>پایان (اختیاری)</span><input type="datetime-local" value={toLocal(draft.endsAt)} onChange={(e) => setDraft({ ...draft, endsAt: fromLocal(e.target.value) })} /></label>
            <label className="fld"><span>ترتیب (کمتر = جلوتر)</span><input type="number" min={0} max={1000} value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: Number(e.target.value) || 0 })} /></label>
          </div>
          <div className="fld">
            <span style={{ fontSize: 12, color: "var(--muted)" }}>تصویر (از کتابخانه‌ی «محتوا و تصاویر»)</span>
            <div className="thumbs">
              <button className={!draft.imageUrl ? "on" : ""} onClick={() => setDraft({ ...draft, imageUrl: null })} style={{ background: "linear-gradient(120deg,#1b1452,#0b3b35)" }} title="بدون تصویر">⚽</button>
              {media.map((m) => (
                <button key={m.id} className={draft.imageUrl === m.url ? "on" : ""} style={{ backgroundImage: `url(${m.url})` }} title={m.fileName} onClick={() => setDraft({ ...draft, imageUrl: m.url })} />
              ))}
            </div>
          </div>
          <div className="row-gap">
            <button className="btn btn-p" disabled={!draft.title.trim() || !draft.description.trim()} onClick={save}>ذخیره</button>
            <button className="btn btn-o" onClick={() => setDraft(null)}>انصراف</button>
          </div>
        </div>
      )}
      {!list ? <div className="skel" style={{ height: 160 }} /> : list.length === 0 ? <div className="card notice">هنوز پروموشنی ندارید.</div> : (
        <div className="bnrs">
          {list.map((p) => (
            <div className="card bnr" key={p.id}>
              <div className="im" style={p.imageUrl ? { backgroundImage: `url(${p.imageUrl})` } : undefined}>{!p.imageUrl && "🎁"}</div>
              <div className="in">
                <div>
                  <b>{p.title}</b>
                  <small>ترتیب {p.sort}{p.tag ? ` · ${p.tag}` : ""}</small>
                  {(p.startsAt || p.endsAt) && <small className="num">{when(p.startsAt)} ← {when(p.endsAt)}</small>}
                </div>
                <Toggle label={`فعال بودن ${p.title}`} on={p.active} onChange={(v) => patch(p, { active: v })} />
              </div>
              <div className="row-gap" style={{ padding: "0 12px 12px" }}>
                <button className="btn btn-o btn-s" onClick={() => setDraft({ ...p })}>ویرایش</button>
                <button className="btn btn-o btn-s" style={{ color: "var(--live)" }} onClick={() => remove(p)}>حذف</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
