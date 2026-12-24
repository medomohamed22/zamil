"use client";

import { useEffect, useMemo, useState } from "react";
import type { ChatFile } from "@/lib/agents";
import { copyText } from "@/lib/client/chatUtils";
import { saveFromApp } from "@/lib/client/download";
import { piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";
import { lockedPage } from "@/lib/lockedPage";
import { codeProjectId, previewPage, type CodeProject } from "@/lib/projectFile";
import { useFull } from "./embedContext";
import { Icon } from "./icons";

const L = {
  en: { preview: "Preview", code: "Code", zip: "Download ZIP", copy: "Copy", copied: "Copied", loading: "Loading…", gone: "This project has expired (kept 30 days).", files: "{n} files", full: "Full screen", close: "Close" },
  ar: { preview: "معاينة", code: "الكود", zip: "تنزيل ZIP", copy: "نسخ", copied: "تم النسخ", loading: "جارٍ التحميل…", gone: "انتهت صلاحية هذا المشروع (يُحفظ 30 يومًا).", files: "الملفات: {n}", full: "ملء الشاشة", close: "إغلاق" },
} as const;

/** A code project: its files, a live page when it has one, and a ZIP. */
export function ProjectCard({ file, lang }: { file: ChatFile; lang: UILang }) {
  const s = L[lang];
  const [p, setP] = useState<CodeProject | null | undefined>(undefined);
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [open, setOpen] = useState("");
  const [copied, setCopied] = useState(false);
  const [full, setFull] = useFull();
  useEffect(() => {
    let alive = true;
    const done = (x: CodeProject | null) => alive && setP(x);
    if (file.base64) done(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0)))) as CodeProject);
    else
      fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ action: "code_project", id: codeProjectId(file) }) })
        .then(async (r) => done(r.ok ? (((await r.json()) as { project?: CodeProject | null }).project ?? null) : null))
        .catch(() => done(null));
    return () => {
      alive = false;
    };
  }, [file]);
  const page = useMemo(() => (p ? previewPage(p.files) : null), [p]);
  if (!p) return <p className="mt-2.5 rounded-2xl border border-black/15 p-6 text-center text-sm text-neutral-500 dark:border-white/20">{p === undefined ? s.loading : s.gone}</p>;
  const names = Object.keys(p.files).sort();
  const now = open || names[0];
  const show = page ? tab : "code";
  const zip = async () => {
    const { default: JSZip } = await import("jszip");
    const z = new JSZip();
    for (const n of names) z.file(n, p.files[n]);
    return z.generateAsync({ type: "blob", compression: "DEFLATE" });
  };
  const tabCls = (on: boolean) => `min-h-9 rounded-full px-3.5 text-[13px] font-semibold ${on ? "bg-black text-white dark:bg-white dark:text-black" : "hover:bg-black/5 dark:hover:bg-white/10"}`;
  return (
    <div className={full ? "fixed inset-0 z-50 flex flex-col bg-white pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] dark:bg-black" : "mt-2.5 overflow-hidden rounded-2xl border border-black/15 dark:border-white/20"}>
      <div className="flex items-center gap-2 border-b border-black/10 bg-neutral-50 px-3 py-1.5 dark:border-white/10 dark:bg-neutral-900">
        <Icon name="code" className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold"><bdi>{p.title}</bdi> <span className="font-normal text-neutral-500 dark:text-neutral-400">{s.files.replace("{n}", String(names.length))}</span></span>
        <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10" aria-label={full ? s.close : s.full} title={full ? s.close : s.full} onClick={() => setFull(!full)}>
          <Icon name={full ? "close" : "expand"} className="h-4 w-4" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-black/10 px-2 py-1.5 dark:border-white/10">
        {page && (["preview", "code"] as const).map((k) => <button key={k} type="button" aria-pressed={show === k} className={tabCls(show === k)} onClick={() => setTab(k)}>{s[k]}</button>)}
        <span className="flex-1" />
        <button type="button" className="min-h-9 rounded-full border border-black/15 px-3.5 text-[13px] font-semibold dark:border-white/20" onClick={() => void saveFromApp({ name: `${p.title}.zip`, blob: zip, lang, kind: "file" })}>{s.zip}</button>
      </div>
      {show === "preview" && page ? (
        <iframe srcDoc={lockedPage(page)} sandbox="allow-scripts" title={p.title} className={`w-full border-0 bg-white ${full ? "min-h-0 flex-1" : "h-[440px]"}`} />
      ) : (
        <div dir="ltr" className={`flex flex-col ${full ? "min-h-0 flex-1" : "h-[440px]"}`}>
          <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-black/10 px-2 py-1.5 dark:border-white/10">
            {names.map((n) => <button key={n} type="button" aria-pressed={n === now} onClick={() => setOpen(n)} className={`min-h-8 shrink-0 rounded-lg px-2.5 font-mono text-xs ${n === now ? "bg-neutral-200 font-semibold dark:bg-neutral-800" : "hover:bg-black/5 dark:hover:bg-white/10"}`}>{n}</button>)}
          </div>
          <div className="relative min-h-0 flex-1 bg-black text-neutral-100">
            <button type="button" className="absolute end-2 top-2 z-10 rounded-md bg-neutral-800 px-2.5 py-1.5 text-xs font-semibold" onClick={() => void copyText(p.files[now]).then((ok) => { if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1500); } })}>{copied ? s.copied : s.copy}</button>
            <pre className="h-full overflow-auto p-3 text-[13px] leading-relaxed"><code>{p.files[now]}</code></pre>
          </div>
        </div>
      )}
    </div>
  );
}
