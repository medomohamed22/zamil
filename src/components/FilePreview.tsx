"use client";

import { piAuthHeader } from "@/lib/client/pi";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ProducedFile } from "@/lib/agent/types";
import { fileBlob } from "@/lib/client/files";
import { saveFromApp } from "@/lib/client/download";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

type State =
  | { kind: "loading" }
  | { kind: "pdf"; url: string }
  | { kind: "text"; text: string }
  | { kind: "outline" }
  | { kind: "error" };

/** Full-screen preview: PDFs render natively; Word/Excel show their text; slides show their outline. */
export function FilePreview({ file, lang, onClose }: { file: ProducedFile; lang: UILang; onClose: () => void }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    (async () => {
      if (file.mime.includes("presentation")) {
        setState({ kind: "outline" });
        return;
      }
      const blob = await fileBlob(file);
      if (!alive) return;
      if (!blob) return setState({ kind: "error" });
      if (file.mime === "application/pdf") {
        objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        return setState({ kind: "pdf", url: objectUrl });
      }
      if (file.mime.startsWith("text/")) return setState({ kind: "text", text: await blob.text() });
      try {
        const form = new FormData();
        form.append("file", new File([blob], file.name, { type: file.mime }));
        const res = await fetch("/api/files/extract", { method: "POST", body: form, headers: piAuthHeader() });
        const data = (await res.json()) as { text?: string };
        if (alive) setState(data.text ? { kind: "text", text: data.text } : { kind: "error" });
      } catch {
        if (alive) setState({ kind: "error" });
      }
    })();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={file.name} className="fixed inset-0 z-[100] flex flex-col bg-white dark:bg-black">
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
      <div className="min-h-0 flex-1 overflow-auto bg-neutral-50 dark:bg-neutral-950">
        {state.kind === "loading" && <p className="p-6 text-center text-sm text-neutral-500">{t(lang, "fileReading")}</p>}
        {state.kind === "error" && <p className="p-6 text-center text-sm text-neutral-500">{t(lang, "previewUnavailable")}</p>}
        {state.kind === "pdf" && <iframe src={state.url} title={file.name} className="h-full w-full border-0 bg-white" />}
        {state.kind === "text" && (
          <pre dir="auto" className="mx-auto max-w-3xl whitespace-pre-wrap break-words bg-white p-6 font-sans text-[15px] leading-relaxed shadow-sm dark:bg-black">
            {state.text}
          </pre>
        )}
        {state.kind === "outline" && (
          <ol className="mx-auto grid max-w-3xl gap-3 p-6 sm:grid-cols-2">
            {(file.outline ?? []).map((title, i) => (
              <li key={i} className="flex aspect-video flex-col justify-between rounded-xl border border-black/10 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-black">
                <span className="text-[11px] font-bold text-neutral-400">{i + 1}</span>
                <span dir="auto" className="text-base font-semibold leading-snug">{title}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>,
    document.body,
  );
}
