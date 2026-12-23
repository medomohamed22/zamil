"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ChatFile } from "@/lib/agents";
import { fileBlob } from "@/lib/client/files";
import { saveFromApp } from "@/lib/client/download";
import type { UILang } from "@/lib/i18n";
import { Icon } from "./icons";

export const isMiniApp = (f: ChatFile) => f.mime === "text/html" && Boolean(f.spec?.includes('"edit_mini_app"'));

/** The page can run its own code and nothing else: no network, no other files, no access to Zamil. */
const LOCK = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:"><meta name="viewport" content="width=device-width,initial-scale=1">`;
/** Tells the card about errors, so the user can have them fixed with one tap. */
const WATCH = `<script>(function(){var n=0;function s(m){if(n++<3)parent.postMessage({zamilApp:1,error:String(m).slice(0,300)},"*")}addEventListener("error",function(e){s(e.message+(e.lineno?" (line "+e.lineno+")":""))});addEventListener("unhandledrejection",function(e){s(e.reason&&e.reason.message||e.reason)})})()</script>`;

export function lockedPage(html: string): string {
  const head = /<head[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + LOCK + WATCH + html.slice(head.index + head[0].length);
  const doc = /<!doctype[^>]*>/i.exec(html);
  return `${doc ? doc[0] : "<!doctype html>"}<head>${LOCK}${WATCH}</head>${doc ? html.slice(doc.index + doc[0].length) : html}`;
}

const L = {
  en: { full: "Full screen", close: "Close", reload: "Restart", save: "Download", fix: "Fix it", err: "The page has an error", loading: "Loading…", gone: "This page has expired (kept 30 days)." },
  ar: { full: "ملء الشاشة", close: "إغلاق", reload: "إعادة تشغيل", save: "تنزيل", fix: "أصلحه", err: "في الصفحة خطأ", loading: "جارٍ التحميل…", gone: "انتهت صلاحية هذه الصفحة (تُحفظ 30 يومًا)." },
} as const;

/** A small page Zamil built, running live in the chat. */
export function AppCard({ file, lang, onFix }: { file: ChatFile; lang: UILang; onFix?: (error: string) => void }) {
  const s = L[lang];
  const [html, setHtml] = useState<string | null | undefined>(undefined);
  const [full, setFull] = useState(false);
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
  }, [full]);

  const page = useMemo(() => (html ? lockedPage(html) : ""), [html]);
  const title = file.name.replace(/\.html$/, "");
  const btn = "flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10";
  const bar = (
    <div className="flex items-center gap-1 border-b border-black/10 bg-neutral-50 px-2 py-1 dark:border-white/10 dark:bg-neutral-900">
      <span dir="auto" className="min-w-0 flex-1 truncate px-1.5 text-sm font-semibold">{title}</span>
      <button type="button" className={btn} title={s.reload} aria-label={s.reload} onClick={() => { setError(""); setRun((n) => n + 1); }}>
        <Icon name="refresh" className="h-4 w-4" />
      </button>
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
  if (full) {
    return createPortal(
      <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex flex-col bg-white pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] dark:bg-black">
        {bar}
        {view}
        {problem}
      </div>,
      document.body,
    );
  }
  return (
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-black/15 dark:border-white/20">
      {bar}
      {view}
      {problem}
    </div>
  );
}
