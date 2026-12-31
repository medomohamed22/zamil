"use client";

import { useEffect, useRef, useState, useMemo } from "react";
import type { Attachment, ChatMessage } from "@/lib/agents";
import { t, textDir } from "@/lib/i18n";
import type { UILang } from "@/lib/i18n";
import { copyText, sizeText } from "@/lib/client/chatUtils";
import { Icon } from "./icons";
import { ImageGallery, Lightbox, VideoGallery, type PictureTools } from "./ImageGallery";
import { earlierFiles, versionsOf, type Version } from "@/lib/versions";
import type { TouchJob } from "./TouchEdit";
import { MarkdownText } from "./Markdown";
import { SiteConnectCard } from "./SiteCards";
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
import { StartScreen } from "./StartScreen";
import { displayed } from "@/lib/client/chatState";
import { SourcesBar } from "./SourcesBar";
import { PiSignInButton } from "./PiSignInButton";
import dynamic from "next/dynamic";
const VoiceMode = dynamic(() => import("./VoiceMode").then((m) => m.VoiceMode), { ssr: false });
import type { ImageAction } from "./ImageGallery";
import type { ProducedImage } from "@/lib/agent/types";
import { track } from "@/lib/client/track";
import type { ChatAssistant } from "@/lib/assistants";
import type { SpaceCard } from "@/lib/agent/types";
import { SpaceCards } from "./SpaceCards";
import { TaskCard } from "./TaskCard";
import type { ToolHint } from "./ToolMenu";
import { Composer, type ComposerHandle } from "./Composer";
import type React from "react";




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
  /** Add to the running reply (undefined while that isn't possible). */
  onSteer?: (text: string) => void;
  assistant?: ChatAssistant;
  onOpenSpace?: (c: SpaceCard) => void;
  onFileText?: (attachmentId: string, text: string, info?: string) => void;
  /** A new user's first screen, in place of the start screen. */
  welcome?: React.ReactNode;
  /** "Save this method" offer: accepted (write a draft to approve) or dismissed. */
  onLearn: (messageId: string, accept: boolean) => Promise<void>;
  /** Agent-mode card: approve the plan, stop the run, or drop the plan. */
  onTask: (messageId: string, action: "start" | "stop" | "cancel", plan?: string[]) => Promise<void>;
  onApproveDraft: (messageId: string) => void;
  onSaveDraft: (messageId: string, body: string) => void;
  onRegenerate: (messageId: string) => void;
  onFeedback: (messageId: string, f: "like" | "dislike" | undefined) => void;
  onEditMessage: (messageId: string, text: string) => void;
  /** Test edition: changes made by touching a picture, and going back to an earlier version. */
  onTouch?: (img: ProducedImage, job: TouchJob) => Promise<string | null>;
  onVersion?: (v: Version, n: number) => void;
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
  onTask,
  onLearn,
  onSteer,
  assistant,
  onOpenSpace,
  onFileText,
  welcome,
  onApproveDraft,
  onSaveDraft,
  onRegenerate,
  onFeedback,
  onEditMessage,
  onTouch,
  onVersion,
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showJump, setShowJump] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const jumpTimer = useRef<number | undefined>(undefined);
  const [learning, setLearning] = useState<string | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  // The message box keeps its own state, so typing doesn't re-render the message list.
  const composerRef = useRef<ComposerHandle>(null);

  // A new chat starts at the bottom of its history.
  useEffect(() => {
    nearBottomRef.current = true;
    const el = scrollRef.current;
    // An empty chat (start and welcome screens) is read from the top.
    if (el) el.scrollTop = messages.length === 0 ? 0 : el.scrollHeight;
    // Reset scroll when the conversation changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length === 0]);

  // Auto-scroll only when the user is already near the bottom.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && messages.length > 0 && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    nearBottomRef.current = near;
    // Shown while scrolling away from the end; gone 3 seconds after the last movement, so it never covers the text being read.
    window.clearTimeout(jumpTimer.current);
    setShowJump(!near && messages.length > 0);
    if (!near) jumpTimer.current = window.setTimeout(() => setShowJump(false), 3_000);
  }
  useEffect(() => () => window.clearTimeout(jumpTimer.current), []);

  function scrollToBottom() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }



  /** Lightbox actions: prefill the composer so the user adds their own words. */
  function imageAction(img: ProducedImage, action: ImageAction, file?: File) {
    const key =
      action === "edit" ? "promptEdit" : action === "reference" ? "promptReference" : action === "variations" ? "promptVariations" : "promptMarked";
    composerRef.current?.prefill(t(lang, key).replace("{id}", img.id), action === "variations" || action === "reference" ? "image" : null, file);
  }


  const [ownPhoto, setOwnPhoto] = useState<ProducedImage | null>(null);
  const pictureTools: PictureTools | undefined =
    onTouch && onVersion
      ? {
          touch: onTouch,
          versions: (img) => versionsOf(messages, img),
          back: (v) => onVersion(v, versionsOf(messages, v.img).findIndex((x) => x.img.id === v.img.id)),
        }
      : undefined;

  const lastAgent = [...messages].reverse().find((m) => m.role === "agent");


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
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 && welcome !== undefined && !assistant ? (
          welcome
        ) : messages.length === 0 ? (
          <StartScreen
            lang={lang}
            name={userName}
            needsKey={needsKey}
            onOpenSettings={onOpenSettings}
            assistant={assistant}
            onAsk={(q) => composerRef.current?.prefill(`${q} `, null)}
            onPick={(card) => composerRef.current?.prefill(lang === "ar" ? card.prompt.ar : card.prompt.en, card.hint ?? null)}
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
                              {...(pictureTools ? { role: "button", tabIndex: 0, onClick: () => setOwnPhoto({ id: `upload_${a.id}`, url: a.dataUrl!, mime: a.mime, prompt: a.name }) } : {})}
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
                  <span className="max-sm:hidden"><ZAvatar /></span>
                  {/* Replies are full-width text (no bubble): easier to read long answers and tables. */}
                  <div className="min-w-0 flex-1 pt-0.5">
                    {msg.added?.map((a, i) => (
                      <p key={i} className="mb-1.5 flex items-start gap-1.5 rounded-xl bg-neutral-100 px-3 py-1.5 text-[13px] leading-6 dark:bg-neutral-900">
                        <Icon name={a.ok ? "check" : "clock"} className="mt-1 h-3.5 w-3.5 shrink-0" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          <b className="font-semibold">{t(lang, a.ok ? "steerAdded" : "steerWaiting")}:</b> <bdi>{a.text}</bdi>
                        </span>
                      </p>
                    ))}
                    {msg.task && (
                      <TaskCard
                        key={`${msg.task.id}${msg.task.status === "draft"}`}
                        task={msg.task}
                        lang={lang}
                        onStart={(plan) => onTask(msg.id, "start", plan)}
                        onStop={() => onTask(msg.id, "stop")}
                        onCancel={() => void onTask(msg.id, "cancel")}
                      />
                    )}
                    {msg.steps && msg.steps.length > 0 && (
                      <ToolSteps steps={msg.steps} lang={lang} live={!!msg.streaming || msg.task?.status === "running"} />
                    )}
                    {msg.todos && msg.todos.length > 0 && <TodoList todos={msg.todos} lang={lang} live={!!msg.streaming || msg.task?.status === "running"} />}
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
                      <ImageGallery images={msg.images ?? []} pending={msg.pendingImages ?? []} lang={lang} onAction={imageAction} tools={pictureTools} />
                    )}
                    {((msg.videos && msg.videos.length > 0) || (msg.pendingVideos && msg.pendingVideos.length > 0)) && (
                      <VideoGallery videos={msg.videos ?? []} pending={msg.pendingVideos ?? []} lang={lang} />
                    )}
                    {msg.files && msg.files.length > 0 && (
                      <FileAttachments
                        files={msg.files}
                        earlier={onVersion ? (f) => earlierFiles(messages, f) : undefined}
                        lang={lang}
                        onFix={(e) => onSend(lang === "ar" ? `في الصفحة خطأ، أصلحه: ${e}` : `The page has an error, please fix it: ${e}`)}
                      />
                    )}
                    {msg.space && !msg.streaming && <SpaceCards cards={msg.space} lang={lang} onOpen={(c) => onOpenSpace?.(c)} />}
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
                    {msg.sites?.map((c) => <SiteConnectCard key={c.id} site={c} lang={lang} onAsk={sending ? undefined : (text) => onSend(text)} />)}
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
                    {!msg.streaming && msg.learn && msg.id === lastAgent?.id && !sending && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          disabled={learning === msg.id}
                          onClick={() => {
                            setLearning(msg.id);
                            void onLearn(msg.id, true).finally(() => setLearning(null));
                          }}
                          className="flex min-h-9 items-center gap-1.5 rounded-full border border-black/15 px-3.5 text-[13px] font-semibold transition hover:bg-neutral-100 disabled:opacity-50 dark:border-white/20 dark:hover:bg-neutral-900"
                        >
                          <Icon name="book" className="h-4 w-4" />
                          <span dir="auto">
                            {learning === msg.id ? t(lang, "learnWriting") : msg.learn.type === "improve" ? t(lang, "learnImprove").replace("{s}", msg.learn.skill ?? "") : t(lang, "learnNew")}
                          </span>
                        </button>
                        <button type="button" onClick={() => void onLearn(msg.id, false)} aria-label={t(lang, "learnDismiss")} className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-900">
                          <Icon name="close" className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                    {!msg.streaming && msg.text && !msg.error && (
                      <MessageActions
                        message={msg}
                        lang={lang}
                        copied={copiedId === msg.id}
                        onCopy={() => copyMessage(msg)}
                        question={messages.slice(0, messages.findIndex((m) => m.id === msg.id)).findLast((m) => m.role === "user")?.text}
                        onFeedback={(f) => onFeedback(msg.id, f)}
                      />
                    )}
                  </div>
                </li>
              );
            })}
            {lastAgent && !lastAgent.streaming && !sending && lastAgent.suggestions && lastAgent.suggestions.length > 0 && (
              <li className="flex flex-wrap gap-2 sm:ps-11" aria-label={t(lang, "suggestions")}>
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
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label={t(lang, "jumpToLatest")}
          title={t(lang, "jumpToLatest")}
          tabIndex={showJump ? 0 : -1}
          aria-hidden={!showJump}
          className={`absolute bottom-4 left-1/2 z-10 flex h-10 w-10 -translate-x-1/2 items-center justify-center rounded-full border border-black/10 bg-white text-black shadow-lg transition duration-300 hover:bg-neutral-100 dark:border-white/20 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800 ${
            showJump ? "opacity-100" : "pointer-events-none translate-y-2 opacity-0"
          }`}
        >
          <Icon name="arrow-down" className="h-5 w-5" />
        </button>
      </div>

      {ownPhoto && <Lightbox img={ownPhoto} lang={lang} onClose={() => setOwnPhoto(null)} tools={pictureTools} />}
      {voiceOpen && (
        <VoiceMode
          lang={lang}
          sending={sending}
          lastReply={lastAgent && !lastAgent.streaming && lastAgent.text ? { id: lastAgent.id, text: lastAgent.text } : null}
          onSend={(text) => onSend(text, { apiKey: aiKey || undefined, model: aiModel || undefined })}
          onClose={() => setVoiceOpen(false)}
        />
      )}

      <Composer
        ref={composerRef}
        lang={lang}
        sending={sending}
        maxChars={maxChars}
        onSubmit={(text, atts, h) => onSend(text, { apiKey: aiKey || undefined, model: aiModel || undefined }, atts, h)}
        onStop={onStop}
        onSteer={onSteer}
        onFileText={onFileText}
        onOpenVoice={() => (track("voice"), setVoiceOpen(true))}
      />
    </section>
  );
}

