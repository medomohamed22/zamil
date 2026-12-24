"use client";

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ChatFile } from "@/lib/agents";
import { lockedPage } from "@/lib/lockedPage";
import { miniAppId } from "@/lib/miniAppId";
import { fileBlob } from "@/lib/client/files";
import { saveFromApp } from "@/lib/client/download";
import { copyText } from "@/lib/client/chatUtils";
import { piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";
import { SPACE_TEXT } from "@/lib/spaceText";
import { EmbedContext, useFull } from "./embedContext";
import { Icon } from "./icons";

export const isMiniApp = (f: ChatFile) => miniAppId(f) !== null;

const L = {
  en: { full: "Full screen", close: "Close", reload: "Restart", save: "Download", fix: "Fix it", err: "The page has an error", loading: "Loading…", gone: "This page has expired (kept 30 days)." },
  ar: { full: "ملء الشاشة", close: "إغلاق", reload: "إعادة تشغيل", save: "تنزيل", fix: "أصلحه", err: "في الصفحة خطأ", loading: "جارٍ التحميل…", gone: "انتهت صلاحية هذه الصفحة (تُحفظ 30 يومًا)." },
} as const;

/** A small page Zamil built, running live in the chat. */
export function AppCard({ file, lang, onFix }: { file: ChatFile; lang: UILang; onFix?: (error: string) => void }) {
  const s = L[lang];
  const { inApp } = useContext(EmbedContext);
  const p = SPACE_TEXT[lang];
  const [html, setHtml] = useState<string | null | undefined>(undefined);
  const [full, setFull] = useFull();
  const [run, setRun] = useState(0);
  const [error, setError] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let alive = true;
    void fileBlob(file).then(async (b) => {
      const text = b ? await b.text() : null;
      if (alive) setHtml(text);
    });
    return () => {
      alive = false;
    };
  }, [file]);

  useEffect(() => {
    const on = (e: MessageEvent) => {
      const d = e.data as { zamilApp?: number; error?: string } | null;
      if (d?.zamilApp && e.source === frame.current?.contentWindow) setError(d.error ?? "");
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);

  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [full, setFull]);

  const [pub, setPub] = useState<"" | "busy" | string>("");
  const publish = async () => {
    setPub("busy");
    try {
      const res = await fetch("/api/space", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ do: "publish", id: miniAppId(file), title: file.name.replace(/\.html$/, "") }) });
      const d = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !d.url) return setPub(d.error === "limit" ? p.paid : d.error === "refused" ? p.refused : d.error === "gone" ? s.gone : p.err);
      setPub(d.url);
      await copyText(d.url).catch(() => false);
    } catch {
      setPub(p.err);
    }
  };
  const page = useMemo(() => (html ? lockedPage(html) : ""), [html]);
  const title = file.name.replace(/\.html$/, "");
  const btn = "flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10";
  const bar = (
    <div className="flex items-center gap-1 border-b border-black/10 bg-neutral-50 px-2 py-1 dark:border-white/10 dark:bg-neutral-900">
      <span dir="auto" className="min-w-0 flex-1 truncate px-1.5 text-sm font-semibold">{title}</span>
      <button type="button" className={btn} title={s.reload} aria-label={s.reload} onClick={() => { setError(""); setRun((n) => n + 1); }}>
        <Icon name="refresh" className="h-4 w-4" />
      </button>
      {!inApp && <button type="button" disabled={pub === "busy"} onClick={() => void publish()} className="min-h-9 rounded-full px-3 text-[13px] font-semibold hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/10">
        {pub === "busy" ? p.publishing : p.publish}
      </button>}
      <button type="button" className={btn} title={s.save} aria-label={s.save} onClick={() => void saveFromApp({ name: file.name, url: file.base64 ? undefined : file.url, blob: () => fileBlob(file), lang, kind: "file" })}>
        <Icon name="download" className="h-4 w-4" />
      </button>
      <button type="button" className={btn} title={full ? s.close : s.full} aria-label={full ? s.close : s.full} onClick={() => setFull(!full)}>
        <Icon name={full ? "close" : "expand"} className="h-4 w-4" />
      </button>
    </div>
  );
  const view = page ? (
    <iframe key={run} ref={frame} srcDoc={page} sandbox="allow-scripts" title={title} className={`w-full border-0 bg-white ${full ? "min-h-0 flex-1" : "h-[440px]"}`} />
  ) : (
    <p className="p-6 text-center text-sm text-neutral-500">{html === undefined ? s.loading : s.gone}</p>
  );
  const problem = error && (
    <div role="alert" className="flex items-center gap-2 border-t border-black/10 px-3 py-2 text-sm dark:border-white/10">
      <Icon name="alert" className="h-4 w-4 shrink-0 text-red-600" />
      <span className="min-w-0 flex-1 truncate">{s.err}: <bdi dir="ltr">{error}</bdi></span>
      {onFix && (
        <button type="button" onClick={() => { setFull(false); onFix(error); }} className="min-h-9 shrink-0 rounded-full bg-black px-4 text-xs font-bold text-white dark:bg-white dark:text-black">
          {s.fix}
        </button>
      )}
    </div>
  );
  const note = pub && pub !== "busy" && (
    <p role="status" className="border-t border-black/10 px-3 py-2 text-[13px] leading-6 dark:border-white/10">
      {pub.startsWith("https://") ? (
        <>
          {p.published} <a href={pub} target="_blank" rel="noreferrer" dir="ltr" className="break-all font-semibold underline underline-offset-2">{pub.replace("https://", "")}</a>
        </>
      ) : (
        pub
      )}
    </p>
  );
  if (full) {
    return createPortal(
      <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex flex-col bg-white pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] dark:bg-black">
        {bar}
        {view}
        {note}
        {problem}
      </div>,
      document.body,
    );
  }
  return (
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-black/15 dark:border-white/20">
      {bar}
      {view}
      {note}
      {problem}
    </div>
  );
}
