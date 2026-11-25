"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { call, msg, when } from "@/lib/api";
import { Notice, PageHead, Toggle } from "@/components/ui";

interface Banner { id: number; title: string; subtitle: string | null; tag: string | null; ctaText: string | null; linkUrl: string | null; imageUrl: string | null; sort: number; active: boolean; startsAt: string | null; endsAt: string | null }
interface Media { id: string; fileName: string; url: string; size: number }
type Draft = Omit<Banner, "id"> & { id?: number };

const EMPTY: Draft = { title: "", subtitle: "", tag: "", ctaText: "", linkUrl: "/live", imageUrl: null, sort: 0, active: true, startsAt: null, endsAt: null };
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export default function ContentPage() {
  const [banners, setBanners] = useState<Banner[] | null>(null);
  const [media, setMedia] = useState<Media[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [b, m] = await Promise.all([call<Banner[]>("/banners"), call<Media[]>("/media")]);
      setBanners(b);
      setMedia(m);
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setNote({ ok: false, text: "حجم فایل بیش از ۵ مگابایت است." });
    setUploading(true);
    setNote(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const m = await call<Media>("/media", "POST", fd);
      setMedia((list) => [m, ...list]);
      setDraft((d) => (d ? { ...d, imageUrl: m.url } : { ...EMPTY, imageUrl: m.url }));
      setNote({ ok: true, text: "تصویر آپلود شد؛ حالا بنر را تکمیل و ذخیره کنید." });
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    const { id, ...rest } = draft;
    const body = { ...rest, subtitle: rest.subtitle || null, tag: rest.tag || null, ctaText: rest.ctaText || null, linkUrl: rest.linkUrl || null };
    try {
      if (id) await call(`/banners/${id}`, "PATCH", body);
      else await call("/banners", "POST", body);
      setDraft(null);
      setNote({ ok: true, text: "بنر ذخیره شد و در صفحه‌ی اصلی سایت نمایش داده می‌شود (در بازه‌ی زمانی تعیین‌شده)." });
      await load();
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  };

  const patch = async (b: Banner, body: Partial<Banner>) => {
    try {
      await call(`/banners/${b.id}`, "PATCH", body);
      await load();
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  };

  const remove = async (b: Banner) => {
    if (!window.confirm(`بنر «${b.title}» حذف شود؟`)) return;
    try {
      await call(`/banners/${b.id}`, "DELETE");
      await load();
    } catch (e) {
      setNote({ ok: false, text: msg(e) });
    }
  };

  const status = (b: Banner) => {
    const t = Date.now();
    if (!b.active) return ["غیرفعال", "mu"];
    if (b.startsAt && new Date(b.startsAt).getTime() > t) return ["زمان‌بندی‌شده", "wt"];
    if (b.endsAt && new Date(b.endsAt).getTime() <= t) return ["منقضی", "mu"];
    return ["در حال نمایش", "ok"];
  };

  return (
    <>
      <PageHead title="محتوا و تصاویر">
        <button className="btn btn-p" onClick={() => setDraft({ ...EMPTY })}>+ بنر جدید</button>
      </PageHead>
      {note && <Notice kind={note.ok ? "ok" : "err"}>{note.text}</Notice>}

      <div
        className={`drop${over ? " over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files[0]); }}
      >
        <div style={{ fontSize: 30 }}>⬆</div>
        <b style={{ color: "var(--text)" }}>{uploading ? "در حال آپلود…" : "تصویر را اینجا رها کنید"}</b>
        <br />یا <button style={{ color: "var(--primary)" }} onClick={() => fileRef.current?.click()}>انتخاب فایل</button> · JPG / PNG / WebP تا ۵ مگابایت · نسبت پیشنهادی ۳:۱
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void upload(e.target.files?.[0])} />
      </div>

      {draft && (
        <div className="card panel" style={{ marginBottom: 16 }}>
          <h3>{draft.id ? `ویرایش بنر: ${draft.title}` : "بنر جدید"}</h3>
          <div className="grid2">
            <label className="fld"><span>عنوان *</span><input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={120} /></label>
            <label className="fld"><span>برچسب (مثلاً «بونوس خوش‌آمد»)</span><input value={draft.tag ?? ""} onChange={(e) => setDraft({ ...draft, tag: e.target.value })} maxLength={40} /></label>
            <label className="fld" style={{ gridColumn: "1/-1" }}><span>زیرعنوان</span><input value={draft.subtitle ?? ""} onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })} maxLength={240} /></label>
            <label className="fld"><span>متن دکمه</span><input value={draft.ctaText ?? ""} onChange={(e) => setDraft({ ...draft, ctaText: e.target.value })} maxLength={40} /></label>
            <label className="fld"><span>لینک مقصد (مثلاً /live یا https://…)</span><input dir="ltr" value={draft.linkUrl ?? ""} onChange={(e) => setDraft({ ...draft, linkUrl: e.target.value })} maxLength={300} /></label>
            <label className="fld"><span>شروع نمایش (اختیاری)</span><input type="datetime-local" value={toLocal(draft.startsAt)} onChange={(e) => setDraft({ ...draft, startsAt: fromLocal(e.target.value) })} /></label>
            <label className="fld"><span>پایان نمایش (اختیاری)</span><input type="datetime-local" value={toLocal(draft.endsAt)} onChange={(e) => setDraft({ ...draft, endsAt: fromLocal(e.target.value) })} /></label>
            <label className="fld"><span>ترتیب (کمتر = جلوتر)</span><input type="number" min={0} max={1000} value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: Number(e.target.value) || 0 })} /></label>
          </div>
          <div className="fld">
            <label>تصویر</label>
            {media.length === 0 ? <small style={{ color: "var(--muted)" }}>ابتدا یک تصویر آپلود کنید (اختیاری).</small> : (
              <div className="thumbs">
                <button className={!draft.imageUrl ? "on" : ""} onClick={() => setDraft({ ...draft, imageUrl: null })} style={{ background: "linear-gradient(120deg,#1b1452,#0b3b35)" }} title="بدون تصویر (طرح پیش‌فرض)">⚽</button>
                {media.map((m) => (
                  <button key={m.id} className={draft.imageUrl === m.url ? "on" : ""} style={{ backgroundImage: `url(${m.url})` }} title={m.fileName} onClick={() => setDraft({ ...draft, imageUrl: m.url })} />
                ))}
              </div>
            )}
          </div>
          <div className="row-gap">
            <button className="btn btn-p" disabled={!draft.title.trim()} onClick={save}>ذخیره</button>
            <button className="btn btn-o" onClick={() => setDraft(null)}>انصراف</button>
          </div>
        </div>
      )}

      {!banners ? <div className="skel" style={{ height: 160 }} /> : banners.length === 0 ? <div className="card notice">هنوز بنری ندارید. سایت تا آن موقع بنر پیش‌فرض را نشان می‌دهد.</div> : (
        <div className="bnrs">
          {banners.map((b) => {
            const [label, cls] = status(b);
            return (
              <div className="card bnr" key={b.id}>
                <div className="im" style={b.imageUrl ? { backgroundImage: `url(${b.imageUrl})` } : undefined}>{!b.imageUrl && "⚽"}</div>
                <div className="in">
                  <div>
                    <b>{b.title}</b>
                    <small>ترتیب {b.sort} · <span className={`st ${cls}`}>{label}</span></small>
                    {(b.startsAt || b.endsAt) && <small className="num">{when(b.startsAt)} ← {when(b.endsAt)}</small>}
                  </div>
                  <Toggle label={`فعال بودن ${b.title}`} on={b.active} onChange={(v) => patch(b, { active: v })} />
                </div>
                <div className="row-gap" style={{ padding: "0 12px 12px" }}>
                  <button className="btn btn-o btn-s" onClick={() => setDraft({ ...b })}>ویرایش</button>
                  <button className="btn btn-o btn-s" style={{ color: "var(--live)" }} onClick={() => remove(b)}>حذف</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
