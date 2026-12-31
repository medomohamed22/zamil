"use client";

import { useEffect, useState } from "react";
import type { ChatFile, ChatMessage } from "@/lib/agents";
import { codeProjectId } from "@/lib/projectFile";
import { ProjectCard } from "./ProjectCard";
import { studioId } from "@/lib/studioFile";
import { AppCard, isMiniApp } from "./AppCard";
import { StudioCard } from "./StudioCard";
import type { ReplyCost } from "@/lib/agent/types";
import { engineLabel } from "@/lib/ai/models";
import { t, type UILang } from "@/lib/i18n";
import { sizeText } from "@/lib/client/chatUtils";
import { Icon } from "./icons";
import { speak, stopSpeaking } from "@/lib/client/tts";
import { track } from "@/lib/client/track";
import { replyText } from "@/lib/feedback";
import { FeedbackSheet } from "./FeedbackSheet";
import { FilePreview } from "./FilePreview";
import { fileBlob, fileExpired } from "@/lib/client/files";
import { saveFromApp } from "@/lib/client/download";


/** Files the agent made: name, size, outline, Preview and Download. A
 * stored copy (30 days) keeps them available after a reload. */
export function FileAttachments({ files: all, lang, onFix, earlier }: { files: ChatFile[]; lang: UILang; onFix?: (error: string) => void; earlier?: (f: ChatFile) => ChatFile[] }) {
  const apps = all.filter(isMiniApp);
  const scenes = all.filter((f) => studioId(f) !== null);
  const rest = all.filter((f) => !isMiniApp(f) && studioId(f) === null && codeProjectId(f) === null);
  const projects = all.filter((f) => codeProjectId(f) !== null);
  return (
    <>
      {apps.map((f) => (
        <AppCard key={f.id ?? f.name} file={f} lang={lang} onFix={onFix} />
      ))}
      {scenes.map((f) => (
        <StudioCard key={studioId(f)} file={f} lang={lang} onFix={onFix} />
      ))}
      {projects.map((f) => (
        <ProjectCard key={f.id ?? codeProjectId(f)} file={f} lang={lang} />
      ))}
      {rest.length > 0 && <FileList files={rest} lang={lang} earlier={earlier} />}
    </>
  );
}

function FileList({ files, lang, earlier }: { files: ChatFile[]; lang: UILang; earlier?: (f: ChatFile) => ChatFile[] }) {
  const [preview, setPreview] = useState<ChatFile | null>(null);
  function download(file: ChatFile) {
    void saveFromApp({ name: file.name, url: file.base64 ? undefined : file.url, blob: () => fileBlob(file), lang, kind: "file" });
  }

  return (
    <div className="animate-zamil-pop mt-2.5 space-y-2 border-t border-black/10 pt-2.5 dark:border-white/10">
      {files.map((file) => (
        <div
          key={file.name}
          className="flex items-center gap-3 rounded-xl border border-black/10 bg-white px-3 py-2.5 dark:border-white/15 dark:bg-black"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-black text-white dark:bg-white dark:text-black">
            <Icon name="file" className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold" dir="auto">
              {file.name}
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {t(lang, "fileSize")} · {sizeText(file.size)}
            </p>
            {file.outline && file.outline.length > 1 && (
              <ol className="mt-1 space-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400" dir="auto">
                {file.outline.slice(1, 7).map((h, i) => (
                  <li key={i} className="truncate">
                    {i + 1}. {h}
                  </li>
                ))}
                {file.outline.length > 7 && <li>…</li>}
              </ol>
            )}
            {(earlier?.(file) ?? []).length > 0 && (
              <details className="mt-1 text-xs">
                <summary className="min-h-8 cursor-pointer font-semibold leading-8">{lang === "ar" ? `النسخ السابقة (${earlier!(file).length})` : `Earlier versions (${earlier!(file).length})`}</summary>
                {earlier!(file).map((f, i, l) => (
                  <button key={f.id ?? i} type="button" disabled={fileExpired(f)} onClick={() => download(f)} className="flex min-h-9 w-full items-center gap-2 text-start underline underline-offset-4 disabled:opacity-40">
                    <Icon name="download" className="h-3.5 w-3.5 shrink-0" />
                    {lang === "ar" ? `نسخة ${l.length - i}` : `Version ${l.length - i}`} · {sizeText(f.size)}
                  </button>
                ))}
              </details>
            )}
          </div>
          {/* Animated checkmark: the file has arrived. */}
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black text-white dark:bg-white dark:text-black"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.5 12.5l5 5 10-11" className="animate-zamil-check-draw" />
            </svg>
          </span>
          {fileExpired(file) ? (
            <span className="shrink-0 text-[11px] text-neutral-500">{t(lang, "fileExpired")}</span>
          ) : (
            <span className="flex shrink-0 flex-col gap-1 sm:flex-row">
              <button
                type="button"
                onClick={() => setPreview(file)}
                className="min-h-9 rounded-lg border border-black/15 px-3 text-xs font-semibold transition hover:bg-neutral-100 dark:border-white/20 dark:hover:bg-neutral-900"
              >
                {t(lang, "preview")}
              </button>
              <button
                type="button"
                onClick={() => download(file)}
                className="min-h-9 rounded-lg bg-black px-3.5 text-xs font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
              >
                {t(lang, "download")}
              </button>
            </span>
          )}
        </div>
      ))}
      {preview && <FilePreview file={preview} lang={lang} onClose={() => setPreview(null)} />}
    </div>
  );
}

export function DraftInline({
  message,
  lang,
  onApprove,
  onSave,
}: {
  message: ChatMessage;
  lang: UILang;
  onApprove: () => void;
  onSave: (body: string) => void;
}) {
  const draft = message.draft;
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(draft?.body ?? "");
  if (!draft) return null;
  const approved = draft.status === "approved";

  return (
    <div className="mt-2.5 border-t border-black/10 pt-2.5 dark:border-white/10">
      <div className="flex items-center gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
          {t(lang, "draftLabel")}
        </p>
        {approved && (
          <span className="rounded-full bg-black px-2 py-0.5 text-[11px] font-semibold text-white dark:bg-white dark:text-black">
            {t(lang, "approved")}
          </span>
        )}
      </div>
      {draft.subject && (
        <p className="mt-1.5 text-sm font-bold" dir="auto">
          {draft.subject}
        </p>
      )}
      {editing ? (
        <div className="mt-2">
          <label htmlFor={`draft-${message.id}`} className="sr-only">
            {t(lang, "editDraft")}
          </label>
          <textarea
            id={`draft-${message.id}`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={7}
            dir="auto"
            className="w-full rounded-lg border border-black/20 bg-white p-3 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-black dark:border-white/20 dark:bg-neutral-900 dark:focus:ring-white"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => {
                onSave(body);
                setEditing(false);
              }}
              className="min-h-10 rounded-lg bg-black px-4 text-sm font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
            >
              {t(lang, "saveDraft")}
            </button>
            <button
              type="button"
              onClick={() => {
                setBody(draft.body);
                setEditing(false);
              }}
              className="min-h-10 rounded-lg border border-black/20 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100 dark:border-white/20 dark:bg-black dark:hover:bg-neutral-900"
            >
              {t(lang, "cancel")}
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-neutral-800 dark:text-neutral-200" dir="auto">
          {draft.body}
        </p>
      )}
      {!editing && !approved && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onApprove}
            className="min-h-10 rounded-lg bg-black px-4 text-sm font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            {t(lang, "approve")}
          </button>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-h-10 rounded-lg border border-black/20 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100 dark:border-white/20 dark:bg-black dark:hover:bg-neutral-900"
          >
            {t(lang, "edit")}
          </button>
        </div>
      )}
    </div>
  );
}


export function ZAvatar() {
  return (
    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black text-white dark:bg-white dark:text-black">
      <span className="font-display text-[19px] font-bold leading-none">Z</span>
    </span>
  );
}

export function TypingDots() {
  return (
    <span className="flex items-end gap-1" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="animate-zamil-typing-dot h-1.5 w-1.5 rounded-full bg-black dark:bg-white"
          style={{ animationDelay: `${i * 0.18}s` }}
        />
      ))}
    </span>
  );
}

type FileKind = "pdf" | "docx" | "xlsx" | "pptx";

const FILE_TYPE_RE =
  /\b(pdf|docx?|xlsx?|pptx?|powerpoint|spreadsheet|excel|word)\b|بي دي اف|باوربوينت|عرض تقديمي|وورد|إكسل|اكسل|جدول بيانات|مستند وورد/i;
const FILE_CREATE_RE =
  /create|make|generate|build|اعمل|أنشئ|انشئ|أعمل|اعملي|اعمل لي|أنشئ لي|سوّي|سوي|حضّر|حضر|جهز|جهّز|إنشاء|انشاء|ملف/i;

/** True when the message asks Zamil to create a file (creation verb + file type). */
export function detectFileRequest(text: string): FileKind | null {
  if (!FILE_TYPE_RE.test(text) || !FILE_CREATE_RE.test(text)) return null;
  if (/\bpdf\b|بي دي اف/i.test(text)) return "pdf";
  if (/\bpptx?\b|powerpoint|باوربوينت|عرض تقديمي/i.test(text)) return "pptx";
  if (/\bxlsx?\b|spreadsheet|excel|إكسل|اكسل|جدول بيانات/i.test(text)) return "xlsx";
  if (/\bdocx?\b|word|وورد|مستند وورد/i.test(text)) return "docx";
  return "pdf";
}

export function fileKindFromTool(tool: string | undefined): FileKind | null {
  if (tool === "create_pdf") return "pdf";
  if (tool === "create_docx") return "docx";
  if (tool === "create_xlsx") return "xlsx";
  if (tool === "create_pptx") return "pptx";
  return null;
}

function fileCreatingKey(kind: FileKind | null): "creatingFile" | "creatingFilePdf" | "creatingFileDocx" | "creatingFileXlsx" | "creatingFilePptx" {
  if (kind === "pdf") return "creatingFilePdf";
  if (kind === "docx") return "creatingFileDocx";
  if (kind === "xlsx") return "creatingFileXlsx";
  if (kind === "pptx") return "creatingFilePptx";
  return "creatingFile";
}

/**
 * File-creation animation — deliberately different from the 3-dot typing
 * indicator: an animated document card with a folded-corner document icon
 * and a sweeping progress bar, shown only while a file request is pending.
 */
export function FileCreatingContents({ fileKind, lang }: { fileKind: FileKind | null; lang: UILang }) {
  return (
    <div className="flex items-center gap-3">
      <span className="animate-zamil-doc-bob flex h-10 w-10 shrink-0 items-center justify-center" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M6 2.5h8L19 7.5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1Z" />
          <path d="M14 2.5V7.5h5" />
          <path d="M8.5 12h7M8.5 15.5h7" strokeLinecap="round" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold" dir="auto">
          {t(lang, fileCreatingKey(fileKind))}
        </p>
        <div
          className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/15"
          role="progressbar"
          aria-label={t(lang, fileCreatingKey(fileKind))}
        >
          <span className="animate-zamil-file-sweep absolute inset-y-0 w-1/3 rounded-full bg-black dark:bg-white" />
        </div>
      </div>
    </div>
  );
}

export function FileCreatingCard({ fileKind, lang }: { fileKind: FileKind | null; lang: UILang }) {
  return (
    <div className="rounded-2xl rounded-tl-md border border-black/10 bg-neutral-100 px-4 py-3 dark:border-white/10 dark:bg-neutral-900">
      <FileCreatingContents fileKind={fileKind} lang={lang} />
    </div>
  );
}

/** Small action row under an agent reply: copy, regenerate, like/dislike. */
export function MessageActions({
  message,
  lang,
  copied,
  onCopy,
  question,
  onFeedback,
}: {
  message: ChatMessage;
  /** What the user asked, for a report they choose to send. */
  question?: string;
  onFeedback?: (f: "like" | "dislike" | undefined) => void;
  lang: UILang;
  copied: boolean;
  onCopy: () => void;
}) {
  const [voice, setVoice] = useState<"idle" | "loading" | "speaking">("idle");
  const [progress, setProgress] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  function rate(f: "like" | "dislike") {
    const on = message.feedback !== f;
    onFeedback?.(on ? f : undefined);
    if (!on) return;
    track(f === "like" ? "liked" : "disliked");
    if (f === "dislike") setAsking(true);
  }
  useEffect(() => () => stopSpeaking(), []);
  function toggleSpeak() {
    if (voice !== "idle") {
      stopSpeaking();
      setVoice("idle");
      return;
    }
    setVoice("loading");
    void speak(message.text ?? "", {
      onLoading: (p) => setProgress(p),
      onStart: () => setVoice("speaking"),
      onEnd: () => {
        setVoice("idle");
        setProgress(null);
      },
    }).catch(() => setVoice("idle"));
  }
  const base = "flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition";
  const idle = "text-neutral-500 hover:bg-black/5 hover:text-black dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white";
  return (
    <>
    <div className="mt-1.5 flex items-center gap-0.5">
      <button type="button" onClick={onCopy} title={t(lang, "copy")} aria-label={t(lang, "copy")} className={`${base} ${idle}`}>
        <Icon name={copied ? "check" : "copy"} className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={toggleSpeak}
        aria-pressed={voice !== "idle"}
        title={t(lang, voice === "idle" ? "readAloud" : "stopReading")}
        aria-label={t(lang, voice === "idle" ? "readAloud" : "stopReading")}
        className={`${base} ${voice === "idle" ? idle : "bg-black text-white dark:bg-white dark:text-black"}`}
      >
        {voice === "loading" ? (
          <>
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
            {progress !== null && <span className="tabular-nums">{progress}%</span>}
          </>
        ) : (
          <Icon name={voice === "speaking" ? "stop" : "volume"} className="h-4 w-4" />
        )}
      </button>
      {onFeedback &&
        (["like", "dislike"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => rate(f)}
            aria-pressed={message.feedback === f}
            title={t(lang, f)}
            aria-label={t(lang, f)}
            className={`${base} ${message.feedback === f ? "text-black dark:text-white" : idle}`}
          >
            <Icon name={f === "like" ? "thumb-up" : "thumb-down"} className={`h-4 w-4 ${message.feedback === f ? "fill-current" : ""}`} />
          </button>
        ))}
      {message.usage && engineLabel(message.usage.expert ?? message.usage.model) && (
        <span dir="ltr" className="ms-1 text-[11px] text-neutral-500 dark:text-neutral-400">
          {engineLabel(message.usage.expert ?? message.usage.model)}
        </span>
      )}
    </div>
    {asking && <FeedbackSheet lang={lang} question={question ?? ""} answer={replyText(message)} tools={(message.steps ?? []).map((s) => s.name)} onClose={() => setAsking(false)} />}
    {message.usage?.cost && <ReplyCostLine cost={message.usage.cost} lang={lang} />}
    </>
  );
}

/** Dollars, with enough digits for very cheap replies. */
const usd = (micros: number) => {
  const d = micros / 1_000_000;
  return `$${d === 0 ? "0" : d < 0.001 ? d.toFixed(6) : d < 1 ? d.toFixed(5) : d.toFixed(2)}`;
};
const count = (n: number) => n.toLocaleString("en-US");

/** Owner only: tokens and cost of this reply; tap for each model and service. */
function ReplyCostLine({ cost, lang }: { cost: ReplyCost; lang: UILang }) {
  const sum = (k: "input" | "cached" | "output" | "inMicros" | "outMicros") => cost.lines.reduce((n, l) => n + (l[k] ?? 0), 0);
  const ar = lang === "ar";
  const other = cost.micros - sum("inMicros") - sum("outMicros");
  return (
    <details dir="ltr" className="mt-0.5 px-2 text-start text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
      <summary className="cursor-pointer leading-5">
        In {count(sum("input"))} ({usd(sum("inMicros"))}) · Out {count(sum("output"))} ({usd(sum("outMicros"))}) ·{" "}
        <b className="font-semibold text-neutral-700 dark:text-neutral-200">{usd(cost.micros)}</b>
      </summary>
      <ul className="mt-1 space-y-1 pb-1 leading-5">
        {cost.lines.map((l) => {
          const [what, model] = l.kind.split(":");
          return (
            <li key={l.kind}>
              <b className="font-semibold">
                {what}
                {model ? ` · ${engineLabel(model) || model}` : ""} ×{l.calls}
              </b>{" "}
              = {usd(l.micros)}
              {l.input !== undefined && (
                <span className="block">
                  In {count(l.input)} (cached {count(l.cached ?? 0)}) {usd(l.inMicros ?? 0)} · Out {count(l.output ?? 0)} {usd(l.outMicros ?? 0)}
                </span>
              )}
            </li>
          );
        })}
        {other > 1 && <li>Images / search fees = {usd(other)}</li>}
        <li>Total = {usd(cost.micros)}</li>
        <li dir={ar ? "rtl" : "ltr"} className="text-start">
          {ar ? "محسوبة من عدد الـ tokens الفعلي والأسعار الرسمية. ظاهرة لحسابك فقط." : "From the actual token counts and official prices. Only you see this."}
        </li>
      </ul>
    </details>
  );
}

/** Downscale an image client-side (max 1024px, JPEG 0.82) so vision
 * payloads stay small; falls back to the original data URL. */
