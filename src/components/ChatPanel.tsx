"use client";

import { piAuthHeader } from "@/lib/client/pi";
import { useEffect, useRef, useState, useMemo } from "react";
import type { Attachment, ChatMessage } from "@/lib/agents";
import { t, textDir } from "@/lib/i18n";
import type { UILang } from "@/lib/i18n";
import { copyText, sizeText, uid } from "@/lib/client/chatUtils";
import { Icon } from "./icons";
import { ImageGallery, VideoGallery } from "./ImageGallery";
import { MarkdownText } from "./Markdown";
import {
  detectFileRequest,
  DraftInline,
  FileAttachments,
  FileCreatingCard,
  FileCreatingContents,
  fileKindFromTool,
  MessageActions,
  TypingDots,
  ZAvatar,
} from "./MessageParts";
import { TodoList, ToolSteps } from "./ToolSteps";
import { useSpeech } from "./useSpeech";
import { StartScreen } from "./StartScreen";
import { displayed } from "@/lib/client/chatState";
import { SourcesBar } from "./SourcesBar";
import { PiSignInButton } from "./PiSignInButton";
import { VoiceMode } from "./VoiceMode";
import type { ImageAction } from "./ImageGallery";
import type { ProducedImage } from "@/lib/agent/types";
import { hintLabel, ToolMenu, type ToolHint } from "./ToolMenu";
import type React from "react";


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
  onSend: (text: string, ai?: { apiKey?: string; model?: string }, attachments?: Attachment[], hint?: ToolHint) => void;
  /** No key anywhere: show the connect card on the start screen. */
  needsKey: boolean;
  /** User's name (from memory) for the greeting. */
  userName?: string;
  onOpenSettings: () => void;
  /** Offered when a guest hits the daily limit. */
  onSignIn?: () => void;
  /** Offered when the daily limit is reached (opens Settings → Plans). */
  onOpenPlans?: () => void;
  /** Free trial: longest message allowed (shows a counter). */
  maxChars?: number;
  /** Extra start-screen content (e.g. the Today card). */
  startExtra?: React.ReactNode;
  onStop: () => void;
  onApproveDraft: (messageId: string) => void;
  onSaveDraft: (messageId: string, body: string) => void;
  onRegenerate: (messageId: string) => void;
  onEditMessage: (messageId: string, text: string) => void;
}

/** Small token line under a reply: total tokens and how much came from cache. */

export function ChatPanel({
  lang,
  messages: rawMessages,
  sending,
  aiKey,
  aiModel,
  onSend,
  onStop,
  onApproveDraft,
  onSaveDraft,
  onRegenerate,
  onEditMessage,
  needsKey,
  userName,
  onOpenSettings,
  onSignIn,
  onOpenPlans,
  maxChars,
  startExtra,
}: ChatPanelProps) {
  // Show the selected version of each reply.
  const messages = useMemo(() => rawMessages.map(displayed), [rawMessages]);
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
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [hint, setHint] = useState<ToolHint | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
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
      const res = await fetch("/api/files/extract", { method: "POST", body: form, headers: piAuthHeader() });
      const data = (await res.json()) as { text?: string; info?: string | null; message?: string };
      if (res.ok && data.text) patch({ extract: "ready", text: data.text, textInfo: data.info ?? undefined });
      else patch({ extract: "failed", extractError: data.message ?? t(lang, "fileUnreadable") });
    } catch {
      patch({ extract: "failed", extractError: t(lang, "fileUnreadable") });
    }
  }

  /** Lightbox actions: prefill the composer so the user adds their own words. */
  function imageAction(img: ProducedImage, action: ImageAction, file?: File) {
    const key =
      action === "edit" ? "promptEdit" : action === "reference" ? "promptReference" : action === "variations" ? "promptVariations" : "promptMarked";
    setInput(t(lang, key).replace("{id}", img.id));
    setHint(action === "variations" || action === "reference" ? "image" : null);
    if (file) void handleFiles([file]);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
        autoGrow(el);
      }
    });
  }

  async function handleFiles(list: FileList | File[] | null) {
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
  const lastAgent = [...messages].reverse().find((m) => m.role === "agent");

  function submit() {
    if (speech.listening) speech.stop();
    const text = input.trim();
    if ((!text && attachments.length === 0) || sending || stillReading) return;
    const atts = attachments;
    setInput("");
    setAttachments([]);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    const h = hint;
    setHint(null);
    onSend(text, { apiKey: aiKey || undefined, model: aiModel || undefined }, atts, h ?? undefined);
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
          <StartScreen
            lang={lang}
            name={userName}
            needsKey={needsKey}
            onOpenSettings={onOpenSettings}
            onPick={(card) => {
              setInput(lang === "ar" ? card.prompt.ar : card.prompt.en);
              setHint(card.hint ?? null);
              requestAnimationFrame(() => {
                const el = textareaRef.current;
                if (el) {
                  el.focus();
                  el.setSelectionRange(el.value.length, el.value.length);
                  autoGrow(el);
                }
              });
            }}
          >
            {startExtra}
          </StartScreen>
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
                          className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-black px-4 py-3 text-sm leading-relaxed text-white [overflow-wrap:anywhere] dark:bg-white dark:text-black sm:max-w-[75%]"
                          dir={textDir(msg.text, lang)}
                        >
                          {msg.text}
                        </div>
                      )
                    )}
                    {editingId !== msg.id && msg.text && (
                      <div className="mt-1 flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => void copyMessage(msg)}
                          className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-neutral-400 transition hover:text-black dark:text-neutral-500 dark:hover:text-white"
                        >
                          <Icon name={copiedId === msg.id ? "check" : "copy"} className="h-3.5 w-3.5" />
                          {t(lang, copiedId === msg.id ? "copied" : "copy")}
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(msg)}
                          className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-neutral-400 transition hover:text-black dark:text-neutral-500 dark:hover:text-white"
                        >
                          <Icon name="edit" className="h-3.5 w-3.5" />
                          {t(lang, "edit")}
                        </button>
                      </div>
                    )}
                  </li>
                );
              }
              return (
                <li key={msg.id} className="animate-zamil-rise flex items-start gap-3">
                  <ZAvatar />
                  {/* Replies are full-width text (no bubble): easier to read long answers and tables. */}
                  <div className="min-w-0 flex-1 pt-0.5">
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
                            <p className="zamil-text-shimmer text-sm text-neutral-500 dark:text-neutral-400" dir="auto">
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
                      <ImageGallery images={msg.images ?? []} pending={msg.pendingImages ?? []} lang={lang} onAction={imageAction} />
                    )}
                    {((msg.videos && msg.videos.length > 0) || (msg.pendingVideos && msg.pendingVideos.length > 0)) && (
                      <VideoGallery videos={msg.videos ?? []} pending={msg.pendingVideos ?? []} lang={lang} />
                    )}
                    {msg.files && msg.files.length > 0 && (
                      <FileAttachments files={msg.files} lang={lang} />
                    )}
                    {!msg.streaming && msg.sources && msg.sources.length > 0 && (
                      <SourcesBar sources={msg.sources} lang={lang} />
                    )}
                    {msg.memoryNotes && msg.memoryNotes.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {msg.memoryNotes.map((note, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={onOpenSettings}
                            title={note.text}
                            className="flex min-h-7 items-center gap-1.5 rounded-full bg-neutral-100 px-2.5 text-[11px] font-semibold text-neutral-600 transition hover:bg-neutral-200 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
                          >
                            <Icon name={note.action === "saved" ? "brain" : "trash"} className="h-3.5 w-3.5" />
                            {t(lang, note.action === "saved" ? "savedToMemory" : "forgotMemory")}
                          </button>
                        ))}
                      </div>
                    )}
                    {msg.approvals && msg.approvals.length > 0 && (
                      <div className="mt-2 flex flex-col gap-1.5">
                        {msg.approvals.map((ap) => (
                          <p
                            key={ap.id}
                            className={`flex items-start gap-1.5 text-xs font-semibold ${
                              ap.status === "approved"
                                ? "text-green-700 dark:text-green-400"
                                : ap.status === "failed"
                                  ? "text-red-600"
                                  : "text-neutral-500 dark:text-neutral-400"
                            }`}
                          >
                            <Icon name={ap.status === "approved" ? "check" : ap.status === "pending" ? "clock" : "close"} className="mt-px h-3.5 w-3.5 shrink-0" />
                            <span>
                              {t(lang, ap.status === "approved" ? "approvalDone" : ap.status === "denied" ? "approvalDenied" : ap.status === "expired" ? "approvalExpired" : ap.status === "failed" ? "approvalFailed" : "approvalWaiting")}
                              {ap.actions.length > 0 && (
                                <span className="font-normal opacity-80">
                                  {" "}
                                  <bdi>({ap.actions.join(", ")})</bdi>
                                </span>
                              )}
                              {ap.status === "failed" && ap.result && <span className="block font-normal">{ap.result}</span>}
                            </span>
                          </p>
                        ))}
                      </div>
                    )}
                    {!msg.streaming && msg.quota === "guest" && onSignIn && (
                      <div className="mt-3 max-w-xs">
                        <PiSignInButton lang={lang} onClick={onSignIn} />
                      </div>
                    )}
                    {!msg.streaming && (msg.quota === "user" || msg.quota === "pro") && onOpenPlans && (
                      <button
                        type="button"
                        onClick={onOpenPlans}
                        className="mt-3 flex min-h-10 items-center gap-2 rounded-full bg-black px-5 text-sm font-bold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black"
                      >
                        <Icon name="sparkle" className="h-4 w-4" />
                        {t(lang, "seePlans")}
                      </button>
                    )}
                    {!msg.streaming && msg.error && !msg.quota && (
                      <button
                        type="button"
                        onClick={() => onRegenerate(msg.id)}
                        disabled={sending}
                        className="mt-2 flex min-h-9 items-center gap-1.5 rounded-full border border-black/15 px-3.5 text-sm font-semibold transition hover:bg-neutral-100 disabled:opacity-40 dark:border-white/20 dark:hover:bg-neutral-900"
                      >
                        <Icon name="refresh" className="h-4 w-4" />
                        {t(lang, "retry")}
                      </button>
                    )}
                    {!msg.streaming && msg.text && !msg.error && (
                      <MessageActions
                        message={msg}
                        lang={lang}
                        copied={copiedId === msg.id}
                        onCopy={() => copyMessage(msg)}
                      />
                    )}
                  </div>
                </li>
              );
            })}
            {lastAgent && !lastAgent.streaming && !sending && lastAgent.suggestions && lastAgent.suggestions.length > 0 && (
              <li className="flex flex-wrap gap-2 ps-11" aria-label={t(lang, "suggestions")}>
                {lastAgent.suggestions.map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    dir="auto"
                    onClick={() => onSend(sug, { apiKey: aiKey || undefined, model: aiModel || undefined })}
                    className="min-h-9 rounded-full border border-black/15 bg-white px-3.5 text-sm font-medium transition hover:bg-neutral-100 dark:border-white/20 dark:bg-black dark:hover:bg-neutral-900"
                  >
                    {sug}
                  </button>
                ))}
              </li>
            )}
          </ul>
        )}
      </div>

      {voiceOpen && (
        <VoiceMode
          lang={lang}
          sending={sending}
          lastReply={lastAgent && !lastAgent.streaming && lastAgent.text ? { id: lastAgent.id, text: lastAgent.text } : null}
          onSend={(text) => onSend(text, { apiKey: aiKey || undefined, model: aiModel || undefined })}
          onClose={() => setVoiceOpen(false)}
        />
      )}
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

      <footer className="shrink-0 bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 dark:bg-black sm:px-4">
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
          {/* One rounded box: text on top, tools row below (ChatGPT-style). */}
          <div className="rounded-3xl border border-black/15 bg-white px-2 pb-2 pt-1.5 shadow-sm transition focus-within:border-black/25 dark:border-white/20 dark:bg-neutral-950 dark:focus-within:border-white/30">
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
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(e) => void handleFiles(e.target.files)}
            />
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
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              onPaste={(e) => {
                if (e.clipboardData.files.length) {
                  e.preventDefault();
                  void handleFiles(e.clipboardData.files);
                }
              }}
              placeholder={
                speech.busy
                  ? speech.progress !== null
                    ? t(lang, "voiceModelDownload").replace("{n}", String(speech.progress))
                    : t(lang, "transcribing")
                  : hint
                    ? hintLabel(lang, hint)
                    : t(lang, "composerPlaceholder")
              }
              maxLength={maxChars}
              autoComplete="off"
              dir={input.trim() ? textDir(input, lang) : lang === "ar" ? "rtl" : "ltr"}
              className="block max-h-40 min-h-11 w-full resize-none bg-transparent px-2.5 py-2.5 text-[15px] leading-relaxed outline-none placeholder:text-neutral-500"
            />
            {speech.error && (
              <p className="px-2.5 text-[12px] text-red-600">{t(lang, speech.error === "mic" ? "micBlocked" : "transcribeFailed")}</p>
            )}
            {maxChars !== undefined && input.length > maxChars * 0.6 && (
              <p className={`px-2.5 text-end text-[11px] tabular-nums ${input.length >= maxChars ? "font-semibold text-red-600" : "text-neutral-400"}`}>
                {input.length} / {maxChars}
              </p>
            )}
            <div className="flex items-center gap-1.5">
              <ToolMenu
                lang={lang}
                disabled={sending}
                onAttach={() => fileInputRef.current?.click()}
                onCamera={() => cameraInputRef.current?.click()}
                onPick={(h) => {
                  setHint(h);
                  textareaRef.current?.focus();
                }}
              />
              {hint && (
                <span className="flex min-h-8 items-center gap-1 rounded-full bg-neutral-100 ps-3 pe-1 text-xs font-semibold dark:bg-neutral-800">
                  <span dir="auto">{hintLabel(lang, hint)}</span>
                  <button
                    type="button"
                    onClick={() => setHint(null)}
                    aria-label={t(lang, "removeHint")}
                    className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Icon name="close" className="h-3.5 w-3.5" />
                  </button>
                </span>
              )}
              <div className="flex-1" />
              {speech.supported && !sending && !speech.listening && input.trim() === "" && attachments.length === 0 && (
                <button
                  type="button"
                  onClick={() => setVoiceOpen(true)}
                  aria-label={t(lang, "voiceMode")}
                  title={t(lang, "voiceMode")}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black"
                >
                  <Icon name="wave" className="h-5 w-5" />
                </button>
              )}
              {sending ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label={t(lang, "stopGeneration")}
                  title={t(lang, "stopGeneration")}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                >
                  <Icon name="stop" className="h-4 w-4" />
                </button>
              ) : speech.supported && (speech.listening || (input.trim() === "" && attachments.length === 0)) ? (
                <button
                  type="button"
                  disabled={speech.busy}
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
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                    speech.listening ? "animate-pulse bg-red-600 text-white" : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  }`}
                >
                  {speech.busy ? (
                    <svg viewBox="0 0 24 24" className="animate-zamil-spin h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                      <circle cx="12" cy="12" r="9" strokeDasharray="4 5" strokeLinecap="round" />
                    </svg>
                  ) : (
                    <Icon name={speech.listening ? "stop" : "mic"} className="h-5 w-5" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={submit}
                  disabled={(input.trim() === "" && attachments.length === 0) || stillReading}
                  aria-label={t(lang, "sendMessage")}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-white transition hover:bg-neutral-800 disabled:cursor-default disabled:opacity-30 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                >
                  <Icon name="send" className="h-4 w-4 rtl:-scale-x-100" />
                </button>
              )}
            </div>
          </div>
        </div>
      </footer>
    </section>
  );
}

