"use client";

import React, { useEffect, useRef, useState } from "react";
import type {
  Attachment,
  ChatFile,
  ChatMessage,
} from "@/lib/agents";
import { greeting, t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";
import { TodoList, ToolSteps } from "./ToolSteps";
import { ImageGallery, VideoGallery } from "./ImageGallery";
import { useSpeech } from "./useSpeech";

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function sizeText(size: number): string {
  return size >= 1024 * 1024
    ? `${(size / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(size / 1024))} KB`;
}

/** Clipboard copy with a textarea fallback for older browsers. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      return true;
    } catch {
      return false;
    }
  }
}

/** Files produced by a skill: name, size and a Download button. The bytes
 * live in memory for the session only (base64 → Blob URL on click). */
function FileAttachments({ files, lang }: { files: ChatFile[]; lang: UILang }) {
  function download(file: ChatFile) {
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: file.mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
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
          <button
            type="button"
            onClick={() => download(file)}
            className="min-h-9 shrink-0 rounded-lg bg-black px-3.5 text-xs font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            {t(lang, "download")}
          </button>
        </div>
      ))}
    </div>
  );
}

function DraftInline({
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

type Source = { title: string; url: string };

/**
 * Lightweight dependency-free Markdown renderer for agent replies.
 * Supports: ## / ### headings, **bold**, `inline code`, bullet lists (- or •),
 * numbered lists (1. ), fenced code blocks (```) with a copy button, tables,
 * paragraphs, and inline source citations [1] [2] linked to `sources`.
 * Builds React elements only — no dangerouslySetInnerHTML. Each block gets
 * dir="auto" so Arabic and English text both read in their own direction.
 */
function renderInline(
  text: string,
  keyPrefix: string,
  sources?: Source[],
): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  // Split on **bold**, `code`, and citation markers [n], keeping delimiters.
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d+\])/g);
  parts.forEach((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      out.push(<strong key={`${keyPrefix}-b${i}`}>{part.slice(2, -2)}</strong>);
    } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      out.push(
        <code
          key={`${keyPrefix}-c${i}`}
          className="rounded bg-black px-1 py-0.5 text-[13px] text-white dark:bg-white dark:text-black"
        >
          {part.slice(1, -1)}
        </code>,
      );
    } else if (/^\[\d+\]$/.test(part) && sources && sources.length > 0) {
      const n = Number.parseInt(part.slice(1, -1), 10);
      const source = sources[n - 1];
      if (source) {
        out.push(
          <a
            key={`${keyPrefix}-s${i}`}
            href={source.url}
            target="_blank"
            rel="noreferrer"
            title={source.title}
            className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-black px-1 align-super text-[10px] font-bold leading-none text-white transition hover:bg-neutral-700 dark:bg-white dark:text-black dark:hover:bg-neutral-300"
          >
            {n}
          </a>,
        );
      } else {
        out.push(<React.Fragment key={`${keyPrefix}-t${i}`}>{part}</React.Fragment>);
      }
    } else if (part) {
      out.push(<React.Fragment key={`${keyPrefix}-t${i}`}>{part}</React.Fragment>);
    }
  });
  return out;
}

function CodeBlock({ code, lang: codeLang, uiLang }: { code: string; lang: string; uiLang: UILang }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (await copyText(code)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }
  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-black/10 bg-black text-neutral-100 dark:border-white/20">
      <div className="flex items-center justify-between gap-2 border-b border-white/15 px-3 py-1.5">
        <span className="truncate text-xs font-semibold text-neutral-400" dir="ltr">
          {codeLang || "code"}
        </span>
        <button
          type="button"
          onClick={copy}
          className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold text-neutral-300 transition hover:bg-white/10 hover:text-white"
        >
          <Icon name={copied ? "check" : "copy"} className="h-3.5 w-3.5" />
          {copied ? t(uiLang, "codeCopied") : t(uiLang, "copyCode")}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-[13px] leading-relaxed">
        <code dir="ltr" className="whitespace-pre">
          {code}
        </code>
      </pre>
    </div>
  );
}

function parseTableRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;
  return trimmed
    .slice(1, -1)
    .split("|")
    .map((c) => c.trim());
}

function isSeparatorRow(line: string): boolean {
  const cells = parseTableRow(line);
  if (!cells || cells.length === 0) return false;
  return cells.every((c) => /^:?-+:?$/.test(c));
}

function MarkdownText({
  text,
  sources,
  lang,
  streaming,
}: {
  text: string;
  sources?: Source[];
  lang: UILang;
  streaming?: boolean;
}) {
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === "") {
      i += 1;
      continue;
    }
    // Fenced code block.
    if (trimmed.startsWith("```")) {
      const fenceLang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip the closing fence
      blocks.push(
        <CodeBlock key={key} code={codeLines.join("\n")} lang={fenceLang} uiLang={lang} />,
      );
      key += 1;
      continue;
    }
    // Table: header row + separator row + body rows.
    const headerCells = parseTableRow(trimmed);
    if (headerCells && i + 1 < lines.length && isSeparatorRow(lines[i + 1])) {
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const row = parseTableRow(lines[i].trim());
        if (!row) break;
        rows.push(row);
        i += 1;
      }
      blocks.push(
        <div
          key={key}
          className="mt-2 overflow-x-auto rounded-xl border border-black/15 dark:border-white/20"
        >
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                {headerCells.map((cell, j) => (
                  <th
                    key={j}
                    dir="auto"
                    className="border-b border-black/15 bg-neutral-100 px-3 py-2 text-start font-bold dark:border-white/20 dark:bg-neutral-900"
                  >
                    {renderInline(cell, `th${key}-${j}`, sources)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, j) => (
                    <td
                      key={j}
                      dir="auto"
                      className="border-b border-black/10 px-3 py-2 align-top leading-relaxed last:border-b-0 dark:border-white/10"
                    >
                      {renderInline(cell, `td${key}-${r}-${j}`, sources)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      key += 1;
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length;
      const content = renderInline(heading[2], `h${key}`, sources);
      blocks.push(
        level <= 2 ? (
          <p key={key} dir="auto" className="mt-2.5 text-sm font-bold leading-snug first:mt-0">
            {content}
          </p>
        ) : (
          <p key={key} dir="auto" className="mt-2 text-sm font-semibold leading-snug first:mt-0">
            {content}
          </p>
        ),
      );
      i += 1;
      key += 1;
      continue;
    }
    if (/^[-•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-•]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={key} className="mt-1.5 list-disc space-y-1 ps-5">
          {items.map((item, j) => (
            <li key={j} dir="auto" className="text-sm leading-relaxed">
              {renderInline(item, `u${key}-${j}`, sources)}
            </li>
          ))}
        </ul>,
      );
      key += 1;
      continue;
    }
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={key} className="mt-1.5 list-decimal space-y-1 ps-5">
          {items.map((item, j) => (
            <li key={j} dir="auto" className="text-sm leading-relaxed">
              {renderInline(item, `o${key}-${j}`, sources)}
            </li>
          ))}
        </ol>
      );
      key += 1;
      continue;
    }
    blocks.push(
      <p key={key} dir="auto" className="mt-1.5 text-sm leading-relaxed first:mt-0">
        {renderInline(trimmed, `p${key}`, sources)}
      </p>,
    );
    i += 1;
    key += 1;
  }

  // While streaming, pin a blinking caret to the end of the last block.
  if (streaming && blocks.length > 0) {
    const last = blocks[blocks.length - 1];
    if (React.isValidElement(last)) {
      const caret = (
        <span
          key="caret"
          className="animate-zamil-caret ms-1 inline-block h-4 w-[2px] translate-y-[3px] bg-black dark:bg-white"
          aria-hidden="true"
        />
      );
      const children = React.Children.toArray(
        (last.props as { children?: React.ReactNode }).children,
      );
      blocks[blocks.length - 1] = React.cloneElement(last, {
        key: last.key,
        children: [...children, caret],
      } as Partial<unknown> as never);
    }
  }

  return <div>{blocks}</div>;
}

/** The Zamil avatar: a black circle with a white serif "Z" (Playfair Display,
 * same as the Zamil wordmark). Used for agent bubbles and the typing row. */
function ZAvatar() {
  return (
    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black text-white dark:bg-white dark:text-black">
      <span className="font-display text-[19px] font-bold leading-none">Z</span>
    </span>
  );
}

function TypingDots() {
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
function detectFileRequest(text: string): FileKind | null {
  if (!FILE_TYPE_RE.test(text) || !FILE_CREATE_RE.test(text)) return null;
  if (/\bpdf\b|بي دي اف/i.test(text)) return "pdf";
  if (/\bpptx?\b|powerpoint|باوربوينت|عرض تقديمي/i.test(text)) return "pptx";
  if (/\bxlsx?\b|spreadsheet|excel|إكسل|اكسل|جدول بيانات/i.test(text)) return "xlsx";
  if (/\bdocx?\b|word|وورد|مستند وورد/i.test(text)) return "docx";
  return "pdf";
}

function fileKindFromTool(tool: string | undefined): FileKind | null {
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
function FileCreatingContents({ fileKind, lang }: { fileKind: FileKind | null; lang: UILang }) {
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

function FileCreatingCard({ fileKind, lang }: { fileKind: FileKind | null; lang: UILang }) {
  return (
    <div className="rounded-2xl rounded-tl-md border border-black/10 bg-neutral-100 px-4 py-3 dark:border-white/10 dark:bg-neutral-900">
      <FileCreatingContents fileKind={fileKind} lang={lang} />
    </div>
  );
}

/** Small action row under an agent reply: copy, regenerate, like/dislike. */
function MessageActions({
  message,
  lang,
  copied,
  sending,
  onCopy,
  onRegenerate,
  onFeedback,
}: {
  message: ChatMessage;
  lang: UILang;
  copied: boolean;
  sending: boolean;
  onCopy: () => void;
  onRegenerate: () => void;
  onFeedback: (value: "like" | "dislike") => void;
}) {
  const base =
    "flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition";
  const idle = "text-neutral-500 hover:bg-black/5 hover:text-black dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white";
  return (
    <div className="mt-2.5 flex items-center gap-1 border-t border-black/10 pt-1.5 dark:border-white/10">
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
        {t(lang, "regenerate")}
      </button>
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
function downscaleImage(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const original = typeof reader.result === "string" ? reader.result : "";
      const img = new Image();
      img.onload = () => {
        const max = 1024;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(original);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => resolve(original);
      img.src = original;
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

const MAX_ATTACHMENTS = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Documents are read on the server; Vercel caps uploads at 4.5 MB. */
const MAX_DOC_BYTES = 4 * 1024 * 1024;

interface ChatPanelProps {
  lang: UILang;
  messages: ChatMessage[];
  sending: boolean;
  aiKey: string;
  aiModel: string;
  onSend: (text: string, ai?: { apiKey?: string; model?: string }, attachments?: Attachment[]) => void;
  onStop: () => void;
  onApproveDraft: (messageId: string) => void;
  onSaveDraft: (messageId: string, body: string) => void;
  onRegenerate: (messageId: string) => void;
  onEditMessage: (messageId: string, text: string) => void;
  onFeedback: (messageId: string, value: "like" | "dislike") => void;
}

export function ChatPanel({
  lang,
  messages,
  sending,
  aiKey,
  aiModel,
  onSend,
  onStop,
  onApproveDraft,
  onSaveDraft,
  onRegenerate,
  onEditMessage,
  onFeedback,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  // Voice input appends to whatever was typed before the mic was opened.
  const typedBeforeVoice = useRef("");
  const speech = useSpeech(lang, (spoken) => {
    const base = typedBeforeVoice.current;
    setInput(base ? `${base} ${spoken}` : spoken);
  });
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showJump, setShowJump] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // A new chat starts at the bottom of its history.
  useEffect(() => {
    nearBottomRef.current = true;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    // Reset scroll when the conversation changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length === 0]);

  // Auto-scroll only when the user is already near the bottom.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    nearBottomRef.current = near;
    setShowJump(!near && messages.length > 0);
  }

  function scrollToBottom() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  function autoGrow(el: HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }

  /** Read a document's text on the server (PDF, Word, Excel, CSV, TXT…). */
  async function readDocument(att: Attachment, file: File) {
    const patch = (p: Partial<Attachment>) =>
      setAttachments((prev) => prev.map((a) => (a.id === att.id ? { ...a, ...p } : a)));
    if (file.size > MAX_DOC_BYTES) {
      patch({ extract: "failed", extractError: t(lang, "fileTooLarge") });
      return;
    }
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/files/extract", { method: "POST", body: form });
      const data = (await res.json()) as { text?: string; info?: string | null; message?: string };
      if (res.ok && data.text) patch({ extract: "ready", text: data.text, textInfo: data.info ?? undefined });
      else patch({ extract: "failed", extractError: data.message ?? t(lang, "fileUnreadable") });
    } catch {
      patch({ extract: "failed", extractError: t(lang, "fileUnreadable") });
    }
  }

  async function handleFiles(list: FileList | null) {
    if (!list) return;
    const picked = [...list].slice(0, Math.max(0, MAX_ATTACHMENTS - attachments.length));
    const next: Attachment[] = [];
    const docs: [Attachment, File][] = [];
    for (const f of picked) {
      if (f.size > MAX_FILE_BYTES) continue;
      const att: Attachment = {
        id: uid(),
        name: f.name,
        mime: f.type || "application/octet-stream",
        size: f.size,
      };
      if (f.type.startsWith("image/")) {
        att.dataUrl = await downscaleImage(f);
      } else {
        att.extract = "reading";
        docs.push([att, f]);
      }
      next.push(att);
    }
    if (next.length > 0) setAttachments((prev) => [...prev, ...next]);
    if (fileInputRef.current) fileInputRef.current.value = "";
    await Promise.all(docs.map(([a, f]) => readDocument(a, f)));
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }

  const stillReading = attachments.some((a) => a.extract === "reading");

  function submit() {
    if (speech.listening) speech.stop();
    const text = input.trim();
    if ((!text && attachments.length === 0) || sending || stillReading) return;
    const atts = attachments;
    setInput("");
    setAttachments([]);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    onSend(text, { apiKey: aiKey || undefined, model: aiModel || undefined }, atts);
  }

  async function copyMessage(message: ChatMessage) {
    if (!message.text) return;
    if (await copyText(message.text)) {
      setCopiedId(message.id);
      setTimeout(() => setCopiedId((cur) => (cur === message.id ? null : cur)), 1500);
    }
  }

  function startEdit(message: ChatMessage) {
    setEditingId(message.id);
    setEditText(message.text ?? "");
  }

  function saveEdit(message: ChatMessage) {
    const text = editText.trim();
    setEditingId(null);
    if (!text || text === message.text) return;
    onEditMessage(message.id, text);
  }

  // The file-creation animation shows only while a file request is pending:
  // it keys off the last user message, so ordinary messages keep the plain
  // typing indicator. Once the stream starts, the server's tool event
  // (activeTool on the streaming message) drives it instead.
  const streamingMsg = messages.find((m) => m.streaming);
  const lastUserText = [...messages].reverse().find((m) => m.role === "user")?.text ?? "";
  const creatingFileKind = sending
    ? (fileKindFromTool(streamingMsg?.activeTool) ?? detectFileRequest(lastUserText))
    : null;

  return (
    <section aria-label="Chat with Zamil" className="relative flex h-full min-h-0 flex-col bg-white dark:bg-black">
      <div ref={scrollRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center px-2 text-center">
            <p className="text-[26px] font-bold leading-tight sm:text-3xl">{greeting(lang)}</p>
            <p className="mt-2 text-base text-neutral-500 dark:text-neutral-400">{t(lang, "greetingSub")}</p>
          </div>
        ) : (
          <ul className="mx-auto w-full max-w-3xl space-y-4">
            {messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <li key={msg.id} className="group flex flex-col items-end">
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">
                        {msg.attachments.map((a) =>
                          a.dataUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element -- user-uploaded data URL; next/image cannot optimize it
                            <img
                              key={a.id}
                              src={a.dataUrl}
                              alt={a.name}
                              className="h-20 w-20 rounded-xl border border-black/10 object-cover dark:border-white/20"
                            />
                          ) : (
                            <span
                              key={a.id}
                              className="flex items-center gap-2 rounded-xl bg-black px-3 py-2 text-xs font-medium text-white dark:bg-white dark:text-black"
                            >
                              <Icon name="file" className="h-4 w-4 shrink-0" />
                              <span className="max-w-[160px] truncate" dir="auto">
                                {a.name}
                              </span>
                              <span className="shrink-0 opacity-70">{sizeText(a.size)}</span>
                            </span>
                          ),
                        )}
                      </div>
                    )}
                    {editingId === msg.id ? (
                      <div className="w-full max-w-[85%] rounded-2xl rounded-br-md border border-black/20 bg-white p-2 dark:border-white/20 dark:bg-neutral-900 sm:max-w-[75%]">
                        <label htmlFor={`edit-${msg.id}`} className="sr-only">
                          {t(lang, "editMessage")}
                        </label>
                        <textarea
                          id={`edit-${msg.id}`}
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          rows={3}
                          dir="auto"
                          autoFocus
                          className="w-full resize-none rounded-lg bg-transparent p-2 text-sm leading-relaxed outline-none"
                        />
                        <div className="mt-1 flex gap-2 px-1 pb-1">
                          <button
                            type="button"
                            onClick={() => saveEdit(msg)}
                            className="min-h-9 rounded-lg bg-black px-3.5 text-xs font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                          >
                            {t(lang, "saveEdit")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="min-h-9 rounded-lg border border-black/20 bg-white px-3.5 text-xs font-semibold transition hover:bg-neutral-100 dark:border-white/20 dark:bg-black dark:hover:bg-neutral-900"
                          >
                            {t(lang, "cancel")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      msg.text && (
                        <div
                          className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-black px-4 py-3 text-sm leading-relaxed text-white dark:bg-white dark:text-black sm:max-w-[75%]"
                          dir="auto"
                        >
                          {msg.text}
                        </div>
                      )
                    )}
                    {editingId !== msg.id && msg.text && (
                      <button
                        type="button"
                        onClick={() => startEdit(msg)}
                        className="mt-1 flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-neutral-400 transition hover:text-black dark:text-neutral-500 dark:hover:text-white"
                      >
                        <Icon name="edit" className="h-3.5 w-3.5" />
                        {t(lang, "edit")}
                      </button>
                    )}
                  </li>
                );
              }
              // dir="ltr" pins the agent row to the LEFT in both RTL and LTR modes:
              // avatar on the left, bubble anchored left — user bubbles stay right.
              const hasValidMarkers =
                !!msg.sources &&
                msg.sources.length > 0 &&
                /\[\d+\]/.test(msg.text ?? "") &&
                msg.sources.some((_, idx) => (msg.text ?? "").includes(`[${idx + 1}]`));
              return (
                <li key={msg.id} dir="ltr" className="animate-zamil-rise flex items-start gap-2.5">
                  <ZAvatar />
                  <div className="min-w-0 max-w-[85%] rounded-2xl rounded-tl-md border border-black/10 bg-neutral-100 px-4 py-3 dark:border-white/10 dark:bg-neutral-900 sm:max-w-[80%]">
                    <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Zamil</p>
                    {msg.steps && msg.steps.length > 0 && (
                      <ToolSteps steps={msg.steps} lang={lang} live={!!msg.streaming} />
                    )}
                    {msg.todos && msg.todos.length > 0 && <TodoList todos={msg.todos} lang={lang} />}
                    {msg.text && (
                      <div className="mt-1">
                        <MarkdownText
                          text={msg.text}
                          sources={msg.sources}
                          lang={lang}
                          streaming={msg.streaming}
                        />
                      </div>
                    )}
                    {/* While the streaming reply has no text yet, the bubble
                     shows the pending state: the file-creation animation
                     for file requests, the typing dots otherwise. */}
                    {msg.streaming && !msg.text && !msg.pendingImages?.length && !msg.pendingVideos?.length && (
                      <div className="mt-1.5">
                        {creatingFileKind !== null ? (
                          <FileCreatingContents fileKind={creatingFileKind} lang={lang} />
                        ) : (
                          <div className="flex items-center gap-2 py-1">
                            <p className="text-sm text-neutral-500 dark:text-neutral-400" dir="auto">
                              {t(lang, "typing")}
                            </p>
                            <TypingDots />
                          </div>
                        )}
                      </div>
                    )}
                    {msg.text && msg.activeTool && fileKindFromTool(msg.activeTool) && (
                      <div className="mt-2.5">
                        <FileCreatingCard fileKind={fileKindFromTool(msg.activeTool)} lang={lang} />
                      </div>
                    )}
                    {msg.draft && (
                      <DraftInline
                        message={msg}
                        lang={lang}
                        onApprove={() => onApproveDraft(msg.id)}
                        onSave={(body) => onSaveDraft(msg.id, body)}
                      />
                    )}
                    {((msg.images && msg.images.length > 0) || (msg.pendingImages && msg.pendingImages.length > 0)) && (
                      <ImageGallery images={msg.images ?? []} pending={msg.pendingImages ?? []} lang={lang} />
                    )}
                    {((msg.videos && msg.videos.length > 0) || (msg.pendingVideos && msg.pendingVideos.length > 0)) && (
                      <VideoGallery videos={msg.videos ?? []} pending={msg.pendingVideos ?? []} lang={lang} />
                    )}
                    {msg.files && msg.files.length > 0 && (
                      <FileAttachments files={msg.files} lang={lang} />
                    )}
                    {msg.sources && msg.sources.length > 0 && !hasValidMarkers && (
                      <div className="mt-2.5 border-t border-black/10 pt-2.5 dark:border-white/10">
                        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                          {t(lang, "sources")}
                        </p>
                        <ul className="mt-1.5 space-y-1">
                          {msg.sources.map((source) => (
                            <li key={source.url}>
                              <a
                                href={source.url}
                                target="_blank"
                                rel="noreferrer"
                                className="break-all text-sm font-medium underline decoration-black/30 underline-offset-2 transition hover:decoration-black dark:decoration-white/40 dark:hover:decoration-white"
                              >
                                {source.title}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {!msg.streaming && msg.text && (
                      <MessageActions
                        message={msg}
                        lang={lang}
                        copied={copiedId === msg.id}
                        sending={sending}
                        onCopy={() => copyMessage(msg)}
                        onRegenerate={() => onRegenerate(msg.id)}
                        onFeedback={(value) => onFeedback(msg.id, value)}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {showJump && messages.length > 0 && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="absolute bottom-[86px] left-1/2 z-10 flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full bg-black px-3.5 text-xs font-semibold text-white shadow-lg transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
        >
          <Icon name="arrow-down" className="h-4 w-4" />
          {t(lang, "jumpToLatest")}
        </button>
      )}

      <footer className="shrink-0 border-t border-black/10 bg-white px-4 pb-3 pt-2.5 dark:border-white/10 dark:bg-black">
        <div className="mx-auto w-full max-w-3xl">
          {attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {attachments.map((a) => (
                <span
                  key={a.id}
                  className="flex items-center gap-2 rounded-xl border border-black/10 bg-white px-2 py-1.5 dark:border-white/15 dark:bg-neutral-900"
                >
                  {a.dataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- user-uploaded data URL; next/image cannot optimize it
                    <img src={a.dataUrl} alt={a.name} className="h-9 w-9 rounded-lg object-cover" />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-black text-white dark:bg-white dark:text-black">
                      <Icon name="file" className="h-4 w-4" />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block max-w-[140px] truncate text-xs font-semibold" dir="auto">
                      {a.name}
                    </span>
                    <span
                      className={`block text-[11px] ${a.extract === "failed" ? "text-red-600 dark:text-red-400" : "text-neutral-500 dark:text-neutral-400"}`}
                      title={a.extractError}
                    >
                      {a.extract === "reading"
                        ? t(lang, "fileReading")
                        : a.extract === "ready"
                          ? `${sizeText(a.size)} · ${t(lang, "fileRead")}`
                          : a.extract === "failed"
                            ? t(lang, "fileNotRead")
                            : sizeText(a.size)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(a.id)}
                    aria-label={t(lang, "removeAttachment")}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-neutral-500 transition hover:bg-black/5 hover:text-black dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    <Icon name="close" className="h-4 w-4" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.docx,.xlsx,.txt,.csv,.md,.json,.html"
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(e) => void handleFiles(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={sending}
              aria-label={t(lang, "attachFile")}
              title={t(lang, "attachFile")}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-black/15 bg-white text-black transition hover:bg-neutral-100 disabled:cursor-default disabled:opacity-40 dark:border-white/20 dark:bg-black dark:text-white dark:hover:bg-neutral-900"
            >
              <Icon name="paperclip" className="h-5 w-5" />
            </button>
            <label htmlFor="chat-input" className="sr-only">
              {t(lang, "composerPlaceholder")}
            </label>
            <textarea
              id="chat-input"
              ref={textareaRef}
              value={input}
              rows={1}
              onChange={(e) => {
                setInput(e.target.value);
                autoGrow(e.currentTarget);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={t(lang, "composerPlaceholder")}
              autoComplete="off"
              dir="auto"
              className="min-h-12 min-w-0 flex-1 resize-none rounded-xl border border-transparent bg-neutral-100 px-4 py-3 text-sm leading-relaxed outline-none transition placeholder:text-neutral-500 focus:border-black/20 focus:bg-white focus:ring-2 focus:ring-black dark:bg-neutral-900 dark:focus:bg-black dark:focus:ring-white"
            />
            {sending ? (
              <button
                type="button"
                onClick={onStop}
                aria-label={t(lang, "stopGeneration")}
                title={t(lang, "stopGeneration")}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-black text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
              >
                <Icon name="stop" className="h-5 w-5" />
              </button>
            ) : speech.supported && (speech.listening || (input.trim() === "" && attachments.length === 0)) ? (
              <button
                type="button"
                onClick={() => {
                  if (speech.listening) {
                    speech.stop();
                  } else {
                    typedBeforeVoice.current = input.trim();
                    speech.start();
                  }
                }}
                aria-label={speech.listening ? t(lang, "voiceStop") : t(lang, "voiceInput")}
                title={speech.listening ? t(lang, "listening") : t(lang, "voiceInput")}
                aria-pressed={speech.listening}
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition ${
                  speech.listening
                    ? "animate-pulse bg-red-600 text-white"
                    : "border border-black/15 bg-white text-black hover:bg-neutral-100 dark:border-white/20 dark:bg-black dark:text-white dark:hover:bg-neutral-900"
                }`}
              >
                <Icon name={speech.listening ? "stop" : "mic"} className="h-5 w-5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={(input.trim() === "" && attachments.length === 0) || stillReading}
                aria-label={t(lang, "sendMessage")}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-black text-white transition hover:bg-neutral-800 disabled:cursor-default disabled:opacity-40 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
              >
                <Icon name="send" className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      </footer>
    </section>
  );
}
