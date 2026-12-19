"use client";

import { piAuthHeader } from "@/lib/client/pi";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ProducedFile } from "@/lib/agent/types";
import { fileBlob } from "@/lib/client/files";
import { saveFromApp } from "@/lib/client/download";
import { t, textDir, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

type Kind = "pdf" | "docx" | "xlsx" | "pptx" | "html" | "csv" | "text" | "other";

/** Lets a generated page load fonts, styles, scripts and images, but never send data out. */
const HTML_PREVIEW_CSP =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https:; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; media-src data: blob: https:; connect-src 'none'; form-action 'none'">`;

export function previewKind(file: { name: string; mime: string }): Kind {
  const n = file.name.toLowerCase();
  const m = file.mime;
  if (m === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (m.includes("wordprocessingml") || n.endsWith(".docx")) return "docx";
  if (m.includes("spreadsheetml") || n.endsWith(".xlsx")) return "xlsx";
  if (m.includes("presentationml") || n.endsWith(".pptx")) return "pptx";
  if (m === "text/html" || n.endsWith(".html") || n.endsWith(".htm")) return "html";
  if (m === "text/csv" || n.endsWith(".csv")) return "csv";
  if (m.startsWith("text/") || /\.(txt|md|json|js|ts|py|css|xml|yaml|yml)$/.test(n)) return "text";
  return "other";
}

/* ------------------------------ PDF (pdf.js) ------------------------------ */

function PdfView({ blob, onError }: { blob: Blob; onError: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | undefined;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        // disableFontFace: draw glyphs from the PDF's own embedded fonts (Arabic
        // shapes stay right) instead of handing them to the browser's font loader.
        const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), disableFontFace: true, useSystemFonts: false });
        // Free the worker and page memory when the preview closes (phones run out of memory fast).
        destroy = () => void task.destroy();
        if (cancelled) return destroy();
        const doc = await task.promise;
        const box = ref.current;
        if (!box || cancelled) return;
        const width = Math.min(box.clientWidth - 24, 900);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let i = 1; i <= Math.min(doc.numPages, 40) && !cancelled; i++) {
          const page = await doc.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (width / base.width) * dpr });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.width = `${width}px`;
          canvas.className = "zamil-reveal mx-auto mb-3 block rounded-md bg-white shadow-sm";
          box.appendChild(canvas);
          await page.render({ canvas, viewport }).promise;
          page.cleanup();
        }
      } catch {
        if (!cancelled) onError();
      }
    })();
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [blob, onError]);
  return <div ref={ref} className="px-3 py-4" />;
}

/* ------------------------------ Word (docx-preview) ------------------------------ */

function DocxView({ blob, onError }: { blob: Blob; onError: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { renderAsync } = await import("docx-preview");
        if (!ref.current || cancelled) return;
        await renderAsync(blob, ref.current, undefined, {
          className: "docx",
          inWrapper: true,
          ignoreLastRenderedPageBreak: true,
          experimental: false,
          renderHeaders: true,
          renderFooters: true,
        });
      } catch {
        if (!cancelled) onError();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [blob, onError]);
  return <div ref={ref} className="zamil-docx" />;
}

/* ------------------------------ Excel ------------------------------ */

interface Sheet {
  name: string;
  rows: string[][];
  rtl?: boolean;
}

function Table({ rows, rtl, header = true }: { rows: string[][]; rtl?: boolean; header?: boolean }) {
  const [head, ...body] = header ? rows : [[], ...rows];
  return (
    <div dir={rtl ? "rtl" : "ltr"} className="overflow-auto rounded-xl border border-black/10 bg-white shadow-sm dark:border-white/10 dark:bg-black">
      <table className="w-max min-w-full border-collapse text-sm">
        {header && head.length > 0 && (
          <thead className="sticky top-0">
            <tr>
              {head.map((c, i) => (
                <th key={i} className="border-b border-black/10 bg-neutral-100 px-3 py-2 text-start font-bold dark:border-white/10 dark:bg-neutral-900">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {body.map((r, i) => (
            <tr key={i} className="odd:bg-neutral-50/60 dark:odd:bg-white/[0.03]">
              {r.map((c, j) => (
                <td key={j} className="max-w-[16rem] border-b border-black/5 px-3 py-1.5 align-top dark:border-white/10">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SheetView({ blob, file, onError }: { blob: Blob; file: ProducedFile; onError: () => void }) {
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [tab, setTab] = useState(0);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const form = new FormData();
        form.append("file", new File([blob], file.name, { type: file.mime }));
        const res = await fetch("/api/files/preview", { method: "POST", body: form, headers: piAuthHeader() });
        const d = (await res.json()) as { sheets?: Sheet[] };
        if (!alive) return;
        if (d.sheets?.length) setSheets(d.sheets);
        else onError();
      } catch {
        if (alive) onError();
      }
    })();
    return () => {
      alive = false;
    };
  }, [blob, file, onError]);
  if (!sheets) return null;
  const s = sheets[Math.min(tab, sheets.length - 1)];
  return (
    <div className="mx-auto max-w-5xl p-3">
      {sheets.length > 1 && (
        <div className="mb-3 flex gap-1.5 overflow-x-auto">
          {sheets.map((sh, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setTab(i)}
              className={`min-h-9 shrink-0 rounded-full px-3.5 text-xs font-semibold ${i === tab ? "bg-black text-white dark:bg-white dark:text-black" : "border border-black/15 dark:border-white/20"}`}
            >
              {sh.name}
            </button>
          ))}
        </div>
      )}
      <Table rows={s.rows} rtl={s.rtl} />
    </div>
  );
}

/* ------------------------------ PowerPoint (from Zamil's spec) ------------------------------ */

interface SlideSpec {
  title?: string;
  text?: string;
  bullets?: string[];
  chart?: { type?: string; title?: string; labels?: string[]; series?: { name?: string; values?: number[] }[] };
}

function SlidesView({ file, lang }: { file: ProducedFile; lang: UILang }) {
  let args: { title?: string; subtitle?: string; accent_color?: string; slides?: SlideSpec[]; sections?: { heading?: string; paragraphs?: string[]; bullets?: string[] }[] } = {};
  try {
    args = file.spec ? (JSON.parse(file.spec) as { args: typeof args }).args ?? {} : {};
  } catch {
    args = {};
  }
  const accent = /^#?[0-9a-f]{6}$/i.test(args.accent_color ?? "") ? `#${(args.accent_color ?? "").replace("#", "")}` : "#1F4E79";
  const slides: SlideSpec[] =
    args.slides ??
    (args.sections ?? []).map((s) => ({ title: s.heading, text: (s.paragraphs ?? []).join("\n"), bullets: s.bullets }));
  // No spec (e.g. an uploaded deck): the slide titles only.
  if (!file.spec || (!args.title && slides.length === 0)) {
    return (
      <ol className="mx-auto grid max-w-3xl gap-3 p-4 sm:grid-cols-2">
        {(file.outline ?? []).map((title, i) => (
          <li key={i} className="flex aspect-video flex-col justify-between rounded-xl border border-black/10 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-black">
            <span className="text-[11px] font-bold text-neutral-400">{i + 1}</span>
            <span dir="auto" className="text-base font-semibold leading-snug">{title}</span>
          </li>
        ))}
      </ol>
    );
  }
  const dir = textDir([args.title, ...slides.map((s) => s.title)].join(" "), lang);
  return (
    <ol className="mx-auto flex max-w-3xl flex-col gap-4 p-4" dir={dir}>
      <li className="zamil-reveal relative flex aspect-video flex-col justify-center overflow-hidden rounded-xl p-[6%] text-white shadow-md" style={{ background: accent }}>
        <span className="absolute -end-[12%] -top-[30%] aspect-square w-1/2 rounded-full bg-white/10" aria-hidden="true" />
        <p className="text-[clamp(18px,5vw,34px)] font-bold leading-tight">{args.title}</p>
        <span className="mt-3 h-1 w-14 rounded-full bg-white/80" />
        {args.subtitle && <p className="mt-3 text-[clamp(12px,2.6vw,18px)] opacity-90">{args.subtitle}</p>}
      </li>
      {slides.map((s, i) => {
        const series = s.chart?.series?.[0]?.values ?? [];
        const max = Math.max(1, ...series);
        return (
          <li key={i} className="zamil-reveal relative flex aspect-video flex-col overflow-hidden rounded-xl bg-white p-[5%] text-neutral-800 shadow-md dark:bg-neutral-900 dark:text-neutral-100">
            <span className="absolute inset-y-0 start-0 w-1.5" style={{ background: accent }} aria-hidden="true" />
            <p className="text-[clamp(14px,3.6vw,24px)] font-bold leading-snug">{s.title}</p>
            <span className="mt-2 h-1 w-10 rounded-full" style={{ background: accent }} />
            <div className="mt-3 flex min-h-0 flex-1 gap-4 overflow-hidden">
              <div className="min-w-0 flex-1 text-[clamp(10px,2.2vw,15px)] leading-relaxed">
                {s.text && <p className="mb-2 line-clamp-4">{s.text}</p>}
                {s.bullets && (
                  <ul className="list-disc space-y-1 ps-5">
                    {s.bullets.slice(0, 7).map((b, j) => (
                      <li key={j} className="line-clamp-2">{b}</li>
                    ))}
                  </ul>
                )}
              </div>
              {series.length > 0 && (
                <div dir="ltr" className="flex h-full w-2/5 items-end gap-1.5 pb-1">
                  {series.slice(0, 8).map((v, j) => (
                    <div key={j} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                      <div className="flex w-full flex-1 items-end border-b border-black/10 dark:border-white/15">
                        <div className="w-full rounded-t-sm" style={{ height: `${(v / max) * 100}%`, minHeight: 2, background: accent }} />
                      </div>
                      <span className="max-w-full truncate text-[9px] text-neutral-500">{s.chart?.labels?.[j]}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <span className="absolute bottom-[4%] end-[4%] text-[10px] text-neutral-400">{i + 2}</span>
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------ Preview dialog ------------------------------ */

/**
 * Full-screen preview for every file type: PDF pages (pdf.js, works in Pi
 * Browser where embedded PDFs don't), Word pages (docx-preview), Excel sheets,
 * PowerPoint slides (drawn from how Zamil made them), HTML (sandboxed), CSV
 * tables and text.
 */
export function FilePreview({ file, lang, onClose }: { file: ProducedFile; lang: UILang; onClose: () => void }) {
  const kind = previewKind(file);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (kind === "pptx") return;
      const b = await fileBlob(file);
      if (!alive) return;
      if (!b) return setFailed(true);
      if (kind === "html" || kind === "csv" || kind === "text") setText(await b.text());
      else if (kind === "other") {
        // Anything else: its readable text, if the server can extract it.
        try {
          const form = new FormData();
          form.append("file", new File([b], file.name, { type: file.mime }));
          const res = await fetch("/api/files/extract", { method: "POST", body: form, headers: piAuthHeader() });
          const data = (await res.json()) as { text?: string };
          if (!alive) return;
          if (data.text) setText(data.text);
          else setFailed(true);
        } catch {
          if (alive) setFailed(true);
        }
      } else setBlob(b);
    })();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [file, kind]);

  const fail = useCallback(() => setFailed(true), []);
  const loading = !failed && kind !== "pptx" && !blob && text === null;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={file.name} className="animate-zamil-pop fixed inset-0 z-[100] flex flex-col bg-white dark:bg-black">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-black/10 px-3 dark:border-white/10">
        <button
          type="button"
          onClick={onClose}
          aria-label={t(lang, "close")}
          className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900"
        >
          <Icon name="close" className="h-5 w-5" />
        </button>
        <p dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold">
          {file.name}
        </p>
        <button
          type="button"
          onClick={() => void saveFromApp({ name: file.name, url: file.base64 ? undefined : file.url, blob: () => fileBlob(file), lang, kind: "file" })}
          className="flex min-h-9 items-center gap-1.5 rounded-full bg-black px-3.5 text-xs font-semibold text-white dark:bg-white dark:text-black"
        >
          <Icon name="download" className="h-4 w-4" />
          {t(lang, "download")}
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain bg-neutral-100 dark:bg-neutral-950">
        {loading && (
          <div className="flex flex-col items-center gap-3 p-10 text-sm text-neutral-500">
            <span className="zamil-breathe flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-sm dark:bg-black">
              <Icon name="file" className="h-5 w-5" />
            </span>
            <span className="zamil-text-shimmer">{t(lang, "fileReading")}</span>
          </div>
        )}
        {failed && <p className="p-6 text-center text-sm text-neutral-500">{t(lang, "previewUnavailable")}</p>}
        {!failed && blob && kind === "pdf" && <PdfView blob={blob} onError={fail} />}
        {!failed && blob && kind === "docx" && <DocxView blob={blob} onError={fail} />}
        {!failed && blob && kind === "xlsx" && <SheetView blob={blob} file={file} onError={fail} />}
        {!failed && kind === "pptx" && <SlidesView file={file} lang={lang} />}
        {!failed && text !== null && kind === "html" && (
          // Scripts may run, but in an opaque origin: no access to Zamil, cookies or storage,
          // and the CSP stops the page from sending its content anywhere (no fetch, forms or beacons).
          <iframe srcDoc={HTML_PREVIEW_CSP + text} sandbox="allow-scripts" title={file.name} className="h-full w-full border-0 bg-white" />
        )}
        {!failed && text !== null && kind === "csv" && (
          <div className="mx-auto max-w-5xl p-3">
            <Table rows={parseCsv(text).slice(0, 300)} rtl={textDir(text.slice(0, 500), lang) === "rtl"} />
          </div>
        )}
        {!failed && text !== null && (kind === "text" || kind === "other") && (
          <pre dir={textDir(text.slice(0, 2000), lang)} className="mx-auto max-w-3xl whitespace-pre-wrap break-words bg-white p-6 font-sans text-[15px] leading-relaxed shadow-sm [overflow-wrap:anywhere] dark:bg-black">
            {text}
          </pre>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** CSV rows, with quoted fields ("a, b" and "" escapes) kept whole. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}
