"use client";

import React, { useEffect, useRef, useState } from "react";
import type { ChatFile, ChatMessage, ChecklistStep } from "@/lib/agents";
import { greeting, t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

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

  const sizeText = (size: number) =>
    size >= 1024 * 1024
      ? `${(size / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(size / 1024))} KB`;

  return (
    <div className="mt-2.5 space-y-2 border-t border-black/10 pt-2.5">
      {files.map((file) => (
        <div
          key={file.name}
          className="flex items-center gap-3 rounded-xl border border-black/10 bg-white px-3 py-2.5"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-black text-white">
            <Icon name="file" className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold" dir="auto">
              {file.name}
            </p>
            <p className="text-xs text-neutral-500">
              {t(lang, "fileSize")} · {sizeText(file.size)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => download(file)}
            className="min-h-9 shrink-0 rounded-lg bg-black px-3.5 text-xs font-semibold text-white transition hover:bg-neutral-800"
          >
            {t(lang, "download")}
          </button>
        </div>
      ))}
    </div>
  );
}

export function StepIcon({ status }: { status: ChecklistStep["status"] }) {
  if (status === "completed") {
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] bg-black text-white">
        <Icon name="check" className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (status === "in-progress") {
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
        <svg viewBox="0 0 24 24" className="animate-zamil-spin h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="9" strokeDasharray="4 5" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  return <span className="h-5 w-5 shrink-0 rounded-[4px] border-2 border-black/25 bg-white" />;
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
    <div className="mt-2.5 border-t border-black/10 pt-2.5">
      <div className="flex items-center gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
          {t(lang, "draftLabel")}
        </p>
        {approved && (
          <span className="rounded-full bg-black px-2 py-0.5 text-[11px] font-semibold text-white">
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
            className="w-full rounded-lg border border-black/20 bg-white p-3 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-black"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => {
                onSave(body);
                setEditing(false);
              }}
              className="min-h-10 rounded-lg bg-black px-4 text-sm font-semibold text-white transition hover:bg-neutral-800"
            >
              {t(lang, "saveDraft")}
            </button>
            <button
              type="button"
              onClick={() => {
                setBody(draft.body);
                setEditing(false);
              }}
              className="min-h-10 rounded-lg border border-black/20 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100"
            >
              {t(lang, "cancel")}
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-neutral-800" dir="auto">
          {draft.body}
        </p>
      )}
      {!editing && !approved && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onApprove}
            className="min-h-10 rounded-lg bg-black px-4 text-sm font-semibold text-white transition hover:bg-neutral-800"
          >
            {t(lang, "approve")}
          </button>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-h-10 rounded-lg border border-black/20 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100"
          >
            {t(lang, "edit")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Lightweight dependency-free Markdown renderer for agent replies.
 * Supports: ## / ### headings, **bold**, `inline code`, bullet lists (- or •),
 * numbered lists (1. ), and paragraphs. Builds React elements only — no
 * dangerouslySetInnerHTML. Each block gets dir="auto" so Arabic and English
 * text both read in their own direction.
 */
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  // Split on **bold** and `code`, keeping the delimiters.
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  parts.forEach((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      out.push(<strong key={`${keyPrefix}-b${i}`}>{part.slice(2, -2)}</strong>);
    } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      out.push(
        <code
          key={`${keyPrefix}-c${i}`}
          className="rounded bg-black/10 px-1 py-0.5 text-[13px]"
        >
          {part.slice(1, -1)}
        </code>,
      );
    } else if (part) {
      out.push(<React.Fragment key={`${keyPrefix}-t${i}`}>{part}</React.Fragment>);
    }
  });
  return out;
}

function MarkdownText({ text }: { text: string }) {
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
    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length;
      const content = renderInline(heading[2], `h${key}`);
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
              {renderInline(item, `u${key}-${j}`)}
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
              {renderInline(item, `o${key}-${j}`)}
            </li>
          ))}
        </ol>,
      );
      key += 1;
      continue;
    }
    blocks.push(
      <p key={key} dir="auto" className="mt-1.5 text-sm leading-relaxed first:mt-0">
        {renderInline(trimmed, `p${key}`)}
      </p>,
    );
    i += 1;
    key += 1;
  }

  return <div>{blocks}</div>;
}

/** The Zamil avatar: a black circle with a white serif "Z" (Playfair Display,
 * same as the Zamil wordmark). Used for agent bubbles and the typing row. */
function ZAvatar() {
  return (
    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black text-white">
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
          className="animate-zamil-typing-dot h-1.5 w-1.5 rounded-full bg-black"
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
function FileCreatingCard({ fileKind, lang }: { fileKind: FileKind | null; lang: UILang }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl rounded-tl-md border border-black/10 bg-neutral-100 px-4 py-3">
      <span className="animate-zamil-doc-bob flex h-10 w-10 shrink-0 items-center justify-center" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M6 2.5h8L19 7.5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1Z" fill="#fff" />
          <path d="M14 2.5V7.5h5" />
          <path d="M8.5 12h7M8.5 15.5h7" strokeLinecap="round" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold" dir="auto">
          {t(lang, fileCreatingKey(fileKind))}
        </p>
        <div
          className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-black/10"
          role="progressbar"
          aria-label={t(lang, fileCreatingKey(fileKind))}
        >
          <span className="animate-zamil-file-sweep absolute inset-y-0 w-1/3 rounded-full bg-black" />
        </div>
      </div>
    </div>
  );
}

interface ChatPanelProps {
  lang: UILang;
  messages: ChatMessage[];
  sending: boolean;
  aiKey: string;
  aiModel: string;
  onSend: (text: string, ai?: { apiKey?: string; model?: string }) => void;
  onApproveDraft: (messageId: string) => void;
  onSaveDraft: (messageId: string, body: string) => void;
}

export function ChatPanel({
  lang,
  messages,
  sending,
  aiKey,
  aiModel,
  onSend,
  onApproveDraft,
  onSaveDraft,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);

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
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }

  // The file-creation animation shows only while a file request is pending:
  // it keys off the last user message, so ordinary messages keep the plain
  // typing indicator.
  const lastUserText = [...messages].reverse().find((m) => m.role === "user")?.text ?? "";
  const creatingFileKind = sending ? detectFileRequest(lastUserText) : null;

  function submit() {
    const text = input.trim();
    if (!text || sending) return;
    setInput("");
    onSend(text, { apiKey: aiKey || undefined, model: aiModel || undefined });
  }

  return (
    <section aria-label="Chat with Zamil" className="flex h-full min-h-0 flex-col bg-white">
      <div ref={scrollRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center px-2 text-center">
            <p className="text-[26px] font-bold leading-tight sm:text-3xl">{greeting(lang)}</p>
            <p className="mt-2 text-base text-neutral-500">{t(lang, "greetingSub")}</p>
          </div>
        ) : (
          <ul className="mx-auto w-full max-w-3xl space-y-4">
            {messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <li key={msg.id} className="flex">
                    <div
                      className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-black px-4 py-3 text-sm leading-relaxed text-white sm:max-w-[75%]"
                      dir="auto"
                    >
                      {msg.text}
                    </div>
                  </li>
                );
              }
              return (
                /* dir="ltr" pins the agent row to the LEFT in both RTL and LTR modes:
                   avatar on the left, bubble anchored left — user bubbles stay right. */
                <li key={msg.id} dir="ltr" className="animate-zamil-rise flex items-start gap-2.5">
                  <ZAvatar />
                  <div className="min-w-0 max-w-[85%] rounded-2xl rounded-tl-md border border-black/10 bg-neutral-100 px-4 py-3 sm:max-w-[80%]">
                    <p className="text-xs font-semibold text-neutral-500">Zamil</p>
                    {msg.text && (
                      <div className="mt-1">
                        <MarkdownText text={msg.text} />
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
                    {msg.files && msg.files.length > 0 && (
                      <FileAttachments files={msg.files} lang={lang} />
                    )}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-2.5 border-t border-black/10 pt-2.5">
                        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                          {t(lang, "sources")}
                        </p>
                        <ul className="mt-1.5 space-y-1">
                          {msg.sources.map((source) => (
                            <li key={source.url}>
                              <a
                                href={source.url}
                                target="_blank"
                                rel="noreferrer"
                                className="break-all text-sm font-medium underline decoration-black/30 underline-offset-2 transition hover:decoration-black"
                              >
                                {source.title}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
            {sending && (
              <li dir="ltr" className="animate-zamil-rise flex items-start gap-2.5">
                <ZAvatar />
                {creatingFileKind !== null ? (
                  <div className="min-w-0 max-w-[85%] sm:max-w-[80%]">
                    <FileCreatingCard fileKind={creatingFileKind} lang={lang} />
                  </div>
                ) : (
                  <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-black/10 bg-neutral-100 px-4 py-3">
                    <p className="text-sm text-neutral-500" dir="auto">{t(lang, "typing")}</p>
                    <TypingDots />
                  </div>
                )}
              </li>
            )}
          </ul>
        )}
      </div>

      <footer className="shrink-0 border-t border-black/10 bg-white px-4 pb-3 pt-2.5">
        <div className="mx-auto w-full max-w-3xl">
          <div className="flex items-center gap-2">
            <label htmlFor="chat-input" className="sr-only">
              {t(lang, "composerPlaceholder")}
            </label>
            <input
              id="chat-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submit();
              }}
              placeholder={t(lang, "composerPlaceholder")}
              autoComplete="off"
              dir="auto"
              className="min-h-12 min-w-0 flex-1 rounded-xl border border-transparent bg-neutral-100 px-4 text-sm outline-none transition placeholder:text-neutral-500 focus:border-black/20 focus:bg-white focus:ring-2 focus:ring-black"
            />
            <button
              type="button"
              onClick={submit}
              disabled={sending || input.trim() === ""}
              aria-label={t(lang, "sendMessage")}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-black text-white transition hover:bg-neutral-800 disabled:cursor-default disabled:opacity-40"
            >
              <Icon name="send" className="h-5 w-5" />
            </button>
          </div>
        </div>
      </footer>
    </section>
  );
}
