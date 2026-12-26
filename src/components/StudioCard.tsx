"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatFile } from "@/lib/agents";
import { saveFromApp } from "@/lib/client/download";
import { jobOf, packed, Studio, STUDIO_URL, type StudioAnswer } from "@/lib/client/studio";
import { track } from "@/lib/client/track";
import type { UILang } from "@/lib/i18n";
import type { StudioJob } from "@/lib/studioFile";
import { useFull } from "./embedContext";
import { Icon } from "./icons";

const L = {
  en: { full: "Full screen", close: "Close", video: "Save video", small: "Small video", gif: "GIF", sound: "Sound", png: "Save PNG", jpg: "JPG", fix: "Fix it", err: "Can't show it", loading: "Loading…", gone: "This scene has expired (kept 30 days).", making: "Making it…", silent: "Saved without sound: this browser can't write it. Try Chrome.", old: "This browser can't make videos. Open Zamil in an up-to-date Chrome.", stop: "Stop", missing: "The original file isn't on this device. Attach it again." },
  ar: { full: "ملء الشاشة", close: "إغلاق", video: "حفظ الفيديو", small: "فيديو بحجم أصغر", gif: "GIF", sound: "الصوت", png: "حفظ PNG", jpg: "JPG", fix: "أصلحه", err: "تعذّر العرض", loading: "جارٍ التحميل…", gone: "انتهت صلاحية هذا المشهد (يُحفظ 30 يومًا).", making: "جارٍ التجهيز…", silent: "حُفظ بدون صوت لأن هذا المتصفح لا يدعم كتابته. جرّب Chrome.", old: "هذا المتصفح لا يصنع الفيديو. افتح زميل من نسخة حديثة من Chrome.", stop: "إيقاف", missing: "الملف الأصلي ليس على هذا الجهاز. أرفقه مرة أخرى." },
} as const;

/** A scene or video edit: plays here, and is exported on this device. */
export function StudioCard({ file, lang, onFix }: { file: ChatFile; lang: UILang; onFix?: (error: string) => void }) {
  const s = L[lang];
  const [job, setJob] = useState<StudioJob | null | undefined>(undefined);
  const [info, setInfo] = useState<StudioAnswer | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [work, setWork] = useState<number | null>(null);
  const [full, setFull] = useFull();
  const [near, setNear] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const studio = useRef<Studio | null>(null);
  const [run, setRun] = useState(0);
  const wide = useRef({ full, setFull });
  useEffect(() => {
    wide.current = { full, setFull };
    studio.current?.tell("full", { on: full });
  }, [full, setFull]);

  // Started only when it comes near the screen: a long chat may hold many.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new IntersectionObserver((e) => e[0]?.isIntersecting && setNear(true), { rootMargin: "300px" });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let alive = true;
    jobOf(file).then(
      (j) => alive && setJob(j),
      () => alive && setJob(null),
    );
    return () => {
      alive = false;
    };
  }, [file, near]);
  useEffect(() => {
    const f = frame.current;
    if (!job || !f) return;
    let alive = true;
    const st = new Studio(f, (e) => alive && setError(e), (on) => alive && wide.current.setFull(on));
    studio.current = st;
    f.src = STUDIO_URL;
    void packed(job)
      .then((data) => st.ask("player", { ...data, name: job.title, full: wide.current.full }))
      .then((r) => {
        if (!alive) return;
        if (r.ok) setInfo(r);
        else setError(r.error ?? "");
      });
    return () => {
      alive = false;
      st.close();
    };
  }, [job, run]);
  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [full, setFull]);

  const title = job?.title ?? file.name.replace(/\.studio$/, "");
  const make = async (op: string, args: Record<string, unknown> = {}) => {
    setNote("");
    setWork(0);
    const r = await studio.current?.ask(op, args, setWork);
    setWork(null);
    if (!r || r.error === "closed" || r.error === "stopped") return;
    if (!r.ok || !r.blob) return setNote(r.error === "no_encoder" ? s.old : (r.error ?? s.err));
    if (r.silent) setNote(s.silent);
    track("studio_export");
    const blob = r.blob;
    await saveFromApp({ name: `${title}.${r.ext}`, blob: async () => blob, lang, kind: r.ext === "png" || r.ext === "jpg" ? "image" : "file" });
  };
  const still = info?.duration === 0;
  const soundOnly = Boolean(info && !info.width) || job?.recipe?.output === "audio" || Boolean((info as { audioOnly?: boolean } | null)?.audioOnly);
  const gifFirst = job?.recipe?.output === "gif";
  const pill = "min-h-10 rounded-full border border-black/15 px-4 text-[13px] font-semibold transition hover:bg-black/5 disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/10";
  const main = "min-h-10 rounded-full bg-black px-5 text-[13px] font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-black";
  const ratio = info?.width && info.height ? info.width / info.height : 1;
  // The player has its own title and full-screen button over the picture.
  const film = !still && !soundOnly && job !== null;
  // Never taller than the space between the header and the message box.
  const tall = info ? Math.max(320, Math.min(540, Math.round(window.screen.height * 0.6))) : 480;
  const missing = /isn't on this device/.test(error);
  const buttons = still
    ? [[s.png, "picture", { scale: 1 }], [s.jpg, "picture", { type: "image/jpeg" }]]
    : soundOnly
      ? [["MP3", "sound", { format: "mp3" }], ["WAV", "sound", { format: "wav" }]]
      : gifFirst
        ? [[s.gif, "gif", {}], [s.video, "video", { scale: 1 }]]
        : [[s.video, "video", { scale: 1 }], [s.small, "video", { scale: 0.5 }], [s.gif, "gif", {}], ...(info?.sound ? [[s.sound, "sound", { format: "mp3" }]] : [])];

  return (
    <div
      ref={box}
      style={!full && film && ratio < 1 ? { maxWidth: "26rem" } : undefined}
      className={full ? "fixed inset-0 z-50 flex flex-col bg-black pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]" : "mt-2.5 overflow-hidden rounded-3xl border border-black/10 dark:border-white/15"}
    >
      {!film && (
        <div className="flex items-center gap-1 border-b border-black/10 bg-neutral-50 px-2 py-1 dark:border-white/10 dark:bg-neutral-900">
          <span dir="auto" className="min-w-0 flex-1 truncate px-1.5 text-start text-sm font-semibold">{title}</span>
          <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10" title={full ? s.close : s.full} aria-label={full ? s.close : s.full} onClick={() => setFull(!full)}>
            <Icon name={full ? "close" : "expand"} className="h-4 w-4" />
          </button>
        </div>
      )}
      {job === null ? (
        <p className="p-6 text-center text-sm text-neutral-500">{s.gone}</p>
      ) : (
        <div className={`relative bg-[#0b0b0f] ${full ? "min-h-0 flex-1" : ""}`} style={full ? undefined : soundOnly ? { height: 84 } : { width: "100%", aspectRatio: String(ratio), maxHeight: still ? 460 : tall }}>
          <iframe ref={frame} sandbox="allow-scripts" title={title} className={`h-full w-full border-0 transition-opacity duration-300 ${info ? "" : "opacity-0"}`} />
          {!info && !error && <p role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-[13px] font-medium text-neutral-400"><span className="h-8 w-8 animate-spin rounded-full border-[3px] border-white/20 border-t-white" />{s.loading}</p>}
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-center gap-2 border-t border-black/10 px-3 py-2 text-sm dark:border-white/10">
          <Icon name="alert" className="h-4 w-4 shrink-0 text-red-600" />
          <span className="min-w-0 flex-1 break-words">{missing ? s.missing : <>{s.err}: <bdi dir="ltr">{error}</bdi></>}</span>
          {onFix && !missing && (
            <button type="button" onClick={() => { setFull(false); onFix(error); }} className={`${main} min-h-9 px-4 text-xs`}>{s.fix}</button>
          )}
        </div>
      )}
      {info && (
        <div className="border-t border-black/10 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-black">
          {work === null ? (
            <div className="flex flex-wrap gap-2">
              {buttons.map(([label, op, args], i) => (
                <button key={label as string} type="button" className={i ? pill : main} onClick={() => void make(op as string, args as Record<string, unknown>)}>{label as string}</button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-3" role="status">
              <span className="shrink-0 text-[13px] font-semibold">{s.making}</span>
              <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
                <span className="block h-full rounded-full bg-black transition-[width] dark:bg-white" style={{ width: `${Math.round(work * 100)}%` }} />
              </span>
              <button type="button" className={pill} onClick={() => { void studio.current?.ask("stop"); setWork(null); setInfo(null); setRun((n) => n + 1); }}>{s.stop}</button>
            </div>
          )}
          {note && <p role="status" className="mt-2 text-[13px] leading-6">{note}</p>}
        </div>
      )}
    </div>
  );
}
