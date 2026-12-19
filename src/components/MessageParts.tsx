"use client";

import { useEffect, useState } from "react";
import type { Rewrite } from "@/lib/agent/request";
import type { ChatFile, ChatMessage } from "@/lib/agents";
import { t, type UILang } from "@/lib/i18n";
import { sizeText } from "@/lib/client/chatUtils";
import { Icon } from "./icons";
import { FilePreview } from "./FilePreview";
import { fileBlob, fileExpired, saveBlob } from "@/lib/client/files";


/** Files the agent made: name, size, outline, Preview and Download. A
 * stored copy (30 days) keeps them available after a reload. */
export function FileAttachments({ files, lang }: { files: ChatFile[]; lang: UILang }) {
  const [preview, setPreview] = useState<ChatFile | null>(null);
  function download(file: ChatFile) {
    void fileBlob(file).then((blob) => blob && saveBlob(blob, file.name));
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
      <p className="mt-1.5 text-sm font-bold" dir="auto">
        {draft.subject}
      </p>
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
  sending,
  onCopy,
  onRegenerate,
  onRewrite,
  onSelectVersion,
  onFeedback,
}: {
  message: ChatMessage;
  lang: UILang;
  copied: boolean;
  sending: boolean;
  onCopy: () => void;
  onRegenerate: () => void;
  onRewrite: (kind: Rewrite) => void;
  onSelectVersion?: (index: number) => void;
  onFeedback: (value: "like" | "dislike") => void;
}) {
  const [speaking, setSpeaking] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;
  useEffect(() => () => {
    if (speaking) window.speechSynthesis.cancel();
  }, [speaking]);
  function toggleSpeak() {
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    synth.cancel();
    const plain = (message.text ?? "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/\[(\d+)\]/g, "")
      .replace(/[*_`#>|]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const u = new SpeechSynthesisUtterance(plain);
    const ar = /[\u0600-\u06FF]/.test(plain);
    u.lang = ar ? "ar-EG" : "en-US";
    const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(ar ? "ar" : "en"));
    if (voice) u.voice = voice;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(u);
  }
  const base =
    "flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition";
  const idle = "text-neutral-500 hover:bg-black/5 hover:text-black dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white";
  return (
    <div className="mt-2.5 flex items-center gap-1 border-t border-black/10 pt-1.5 dark:border-white/10">
      {message.versions && message.versions.length > 0 && onSelectVersion && (
        <span dir="ltr" className="me-1 flex items-center rounded-lg text-xs font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">
          {(() => {
            const total = message.versions.length + 1;
            const cur = message.versionView ?? total - 1;
            return (
              <>
                <button
                  type="button"
                  disabled={cur === 0 || sending}
                  onClick={() => onSelectVersion(cur - 1)}
                  aria-label={t(lang, "prevVersion")}
                  className="flex h-8 w-7 items-center justify-center rounded-lg hover:bg-black/5 disabled:opacity-30 dark:hover:bg-white/10"
                >
                  <Icon name="chevron-left" className="h-4 w-4" />
                </button>
                <span aria-label={t(lang, "version")}>{cur + 1}/{total}</span>
                <button
                  type="button"
                  disabled={cur === total - 1 || sending}
                  onClick={() => onSelectVersion(cur + 1)}
                  aria-label={t(lang, "nextVersion")}
                  className="flex h-8 w-7 items-center justify-center rounded-lg hover:bg-black/5 disabled:opacity-30 dark:hover:bg-white/10"
                >
                  <Icon name="chevron-right" className="h-4 w-4" />
                </button>
              </>
            );
          })()}
        </span>
      )}
      <button type="button" onClick={onCopy} title={t(lang, "copy")} className={`${base} ${idle}`}>
        <Icon name={copied ? "check" : "copy"} className="h-3.5 w-3.5" />
        {copied ? t(lang, "copied") : t(lang, "copy")}
      </button>
      <button
        type="button"
        onClick={onRegenerate}
        disabled={sending}
        title={t(lang, "regenerate")}
        className={`${base} ${idle} disabled:cursor-default disabled:opacity-40`}
      >
        <Icon name="refresh" className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{t(lang, "regenerate")}</span>
      </button>
      <span className="relative">
        <button
          type="button"
          onClick={() => setAdjustOpen((v) => !v)}
          disabled={sending}
          aria-haspopup="menu"
          aria-expanded={adjustOpen}
          className={`${base} ${idle} disabled:cursor-default disabled:opacity-40`}
        >
          <Icon name="sparkle" className="h-3.5 w-3.5" />
          {t(lang, "adjustReply")}
        </button>
        {adjustOpen && (
          <>
            <button type="button" aria-hidden="true" tabIndex={-1} className="fixed inset-0 z-10 cursor-default" onClick={() => setAdjustOpen(false)} />
            <span role="menu" className="absolute bottom-full start-0 z-20 mb-1 flex w-36 flex-col rounded-xl border border-black/10 bg-white p-1 shadow-lg dark:border-white/15 dark:bg-neutral-900">
              {(["shorter", "longer", "simpler", "smarter"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAdjustOpen(false);
                    onRewrite(k);
                  }}
                  className="min-h-9 rounded-lg px-3 text-start text-sm font-medium transition hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  {t(lang, k)}
                </button>
              ))}
            </span>
          </>
        )}
      </span>
      {canSpeak && (
        <button
          type="button"
          onClick={toggleSpeak}
          aria-pressed={speaking}
          title={t(lang, speaking ? "stopReading" : "readAloud")}
          aria-label={t(lang, speaking ? "stopReading" : "readAloud")}
          className={`${base} ${speaking ? "bg-black text-white dark:bg-white dark:text-black" : idle}`}
        >
          <Icon name={speaking ? "stop" : "volume"} className="h-3.5 w-3.5" />
        </button>
      )}
      <span className="ms-auto flex items-center gap-1">
        <button
          type="button"
          onClick={() => onFeedback("like")}
          aria-pressed={message.feedback === "like"}
          title={t(lang, "like")}
          aria-label={t(lang, "like")}
          className={`${base} ${
            message.feedback === "like"
              ? "bg-black text-white dark:bg-white dark:text-black"
              : idle
          }`}
        >
          <Icon name="thumb-up" className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onFeedback("dislike")}
          aria-pressed={message.feedback === "dislike"}
          title={t(lang, "dislike")}
          aria-label={t(lang, "dislike")}
          className={`${base} ${
            message.feedback === "dislike"
              ? "bg-black text-white dark:bg-white dark:text-black"
              : idle
          }`}
        >
          <Icon name="thumb-down" className="h-3.5 w-3.5" />
        </button>
      </span>
    </div>
  );
}

/** Downscale an image client-side (max 1024px, JPEG 0.82) so vision
 * payloads stay small; falls back to the original data URL. */
