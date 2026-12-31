"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Attachment } from "@/lib/agents";
import { t, textDir, type UILang } from "@/lib/i18n";
import { sizeText, uid } from "@/lib/client/chatUtils";
import { DESIGN_ACCEPT, isDesignFile } from "@/lib/designFile";
import { isBeta } from "@/lib/edition";
import { MAX_FILE_BYTES, openFile, ReadError, uploadFile } from "@/lib/client/readFile";
import { isMedia } from "@/lib/studioFile";
import { canUseStudio, keepMedia, lookAtMedia } from "@/lib/client/studio";
import { putBlobs } from "@/lib/client/blobStore";
import { isDataFile, rawKey } from "@/lib/client/python";
import { toast } from "@/lib/client/toast";
import { FolderBar } from "./FolderBar";
import { Icon } from "./icons";
import { hintLabel, ToolMenu, type ToolHint } from "./ToolMenu";
import { useSpeech } from "./useSpeech";

/**
 * The message box: text, attachments, tool hint and voice input. It keeps its
 * own state, so typing re-renders only this box, not the whole conversation.
 */

function downscaleImage(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const original = typeof reader.result === "string" ? reader.result : "";
      const img = new Image();
      img.onload = () => {
        const max = 1280; // enough to read small print, small enough for the request limit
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
/** Kept and edited on the device; larger ones would fill a phone's memory. */
const MAX_MEDIA_BYTES = 500 * 1024 * 1024;

export interface ComposerHandle {
  /** Put text (and a tool hint, or a file) in the box and focus it, for the user to finish. */
  prefill: (text: string, hint: ToolHint | null, file?: File) => void;
}

export function Composer({
  ref,
  lang,
  sending,
  maxChars,
  onSubmit,
  onStop,
  onFileText,
  onSteer,
  onOpenVoice,
}: {
  ref?: Ref<ComposerHandle>;
  lang: UILang;
  sending: boolean;
  /** Free trial: longest message allowed (shows a counter). */
  maxChars?: number;
  onSubmit: (text: string, attachments: Attachment[], hint?: ToolHint) => void;
  onStop: () => void;
  /** A file's text, read on the server after the message may already be sent. */
  onFileText?: (attachmentId: string, text: string, info?: string) => void;
  /** While a reply runs: add to it or correct it. Missing when that isn't possible. */
  onSteer?: (text: string) => void;
  onOpenVoice: () => void;
}) {
  const [input, setInput] = useState("");
  // Voice input appends to whatever was typed before the mic was opened.
  const typedBeforeVoice = useRef("");
  const speech = useSpeech(lang, (spoken) => {
    const base = typedBeforeVoice.current;
    setInput(base ? `${base} ${spoken}` : spoken);
  });
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [hint, setHint] = useState<ToolHint | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({
    prefill(text, nextHint, file) {
      setInput(text);
      setHint(nextHint);
      if (file) void handleFiles([file]);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
          autoGrow(el);
        }
      });
    },
  }));

  function autoGrow(el: HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }

  /** Read a document's text on the server (PDF, Word, Excel, CSV, TXT…). */
  async function readDocument(att: Attachment, file: File) {
    const patch = (p: Partial<Attachment>) =>
      setAttachments((prev) => prev.map((a) => (a.id === att.id ? { ...a, ...p } : a)));
    // Keep the original data file on this device, so Python can work on all of it.
    if (isDataFile(file.name)) void putBlobs([{ id: rawKey(att.id), url: file }]);
    try {
      // The original goes up as it is; the message can be sent from then on.
      const id = await uploadFile(file, (p) => patch({ textInfo: `${p}%` }));
      patch({ extract: "ready", file: id, textInfo: undefined });
      if (isDesignFile(file.name)) return;
      // Its text arrives a little later (for later questions and search), also if the message is already sent.
      const r = await openFile(id).catch(() => null);
      if (r?.text) {
        patch({ text: r.text, textInfo: r.info ?? undefined });
        onFileText?.(att.id, r.text, r.info ?? undefined);
      }
    } catch (e) {
      const code = e instanceof ReadError ? e.code : "unreadable";
      patch({ extract: "failed", textInfo: undefined, extractError: t(lang, code === "too_large" ? "fileTooLarge" : code === "unsupported" ? "fileUnsupported" : "fileUnreadable") });
    }
  }
  /** Without it only the small copy could be changed, so the message waits for it, but not for long. */
  async function sendPhoto(att: Attachment, file: File) {
    const id = await Promise.race([uploadFile(file, undefined, true).catch(() => undefined), new Promise<undefined>((ok) => setTimeout(() => ok(undefined), 25_000))]);
    setAttachments((prev) => prev.map((a) => (a.id === att.id ? { ...a, extract: undefined, ...(id ? { file: id } : {}) } : a)));
  }
  /** Video and sound stay on this device; Zamil gets their length and a few frames. */
  async function readMedia(att: Attachment, file: File) {
    const patch = (p: Partial<Attachment>) => setAttachments((prev) => prev.map((a) => (a.id === att.id ? { ...a, ...p } : a)));
    try {
      const [name, seen] = await Promise.all([keepMedia(att.id, file), lookAtMedia(file)]);
      patch({ name, extract: "ready", textInfo: seen.info, ...(seen.sheet ? { dataUrl: seen.sheet } : {}) });
    } catch {
      patch({ extract: "failed", extractError: t(lang, "mediaUnreadable") });
    }
  }
  async function handleFiles(list: FileList | File[] | null) {
    if (!list) return;
    const picked = [...list].slice(0, Math.max(0, MAX_ATTACHMENTS - attachments.length));
    const next: Attachment[] = [];
    const docs: [Attachment, File][] = [];
    const media: [Attachment, File][] = [];
    const photos: [Attachment, File][] = [];
    let tooBig = 0;
    for (const f of picked) {
      if (isMedia({ name: f.name, mime: f.type })) {
        if (!canUseStudio() || f.size > MAX_MEDIA_BYTES) {
          tooBig++;
          continue;
        }
        const att: Attachment = { id: uid(), name: f.name, mime: f.type || "video/mp4", size: f.size, extract: "reading" };
        media.push([att, f]);
        next.push(att);
        continue;
      }
      if (f.size > MAX_FILE_BYTES) {
        tooBig++;
        continue;
      }
      const att: Attachment = {
        id: uid(),
        name: f.name,
        mime: f.type || "application/octet-stream",
        size: f.size,
      };
      if (isDesignFile(f.name)) att.mime = "application/octet-stream";
      if (f.type.startsWith("image/") && !isDesignFile(f.name)) {
        att.dataUrl = await downscaleImage(f);
        // The model looks at the small copy; changes are made on the photo itself, so that goes up too.
        if (isBeta() && /^image\/(jpeg|png|webp)$/.test(f.type)) {
          att.extract = "reading";
          photos.push([att, f]);
        }
      } else {
        att.extract = "reading";
        docs.push([att, f]);
      }
      next.push(att);
    }
    if (next.length > 0) setAttachments((prev) => [...prev, ...next]);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (tooBig) toast(t(lang, "fileTooLarge"));
    await Promise.all([...photos.map(([a, f]) => sendPhoto(a, f)), ...docs.map(([a, f]) => readDocument(a, f)), ...media.map(([a, f]) => readMedia(a, f))]);
  }

  /** Written into the message, so the person sees exactly what is shared (to about 10 metres). */
  function addLocation() {
    const failed = () => toast(t(lang, "locationFailed"));
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const at = `${t(lang, "myLocation")}: ${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`;
        setInput((v) => (v.trim() ? `${v.trim()}\n${at}` : `${at}\n`));
        textareaRef.current?.focus();
      },
      failed,
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }

  const stillReading = attachments.some((a) => a.extract === "reading");

  const [sendWhenReady, setSendWhenReady] = useState(false);

  function submit() {
    if (speech.listening) speech.stop();
    const text = input.trim();
    if (sending && onSteer && text && attachments.length === 0) {
      setInput("");
      if (textareaRef.current) textareaRef.current.style.height = "auto";
      onSteer(text);
      return;
    }
    if ((!text && attachments.length === 0) || sending) return;
    const bad = attachments.find((a) => a.extract === "failed");
    if (bad) {
      setSendWhenReady(false);
      toast(`${bad.extractError ?? t(lang, "fileUnreadable")} ${t(lang, "fileRemoveFirst")} (${bad.name})`);
      return;
    }
    // Still uploading: it goes by itself when the upload ends.
    if (stillReading) return setSendWhenReady(true);
    setSendWhenReady(false);
    const atts = attachments;
    setInput("");
    setAttachments([]);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    const h = hint;
    setHint(null);
    onSubmit(text, atts, h ?? undefined);
  }

  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });
  useEffect(() => {
    // The upload this message was waiting for has ended.
    if (sendWhenReady && !stillReading) submitRef.current();
  }, [sendWhenReady, stillReading]);

  return (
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
                        ? `${t(lang, "fileReading")}${a.textInfo ? ` ${a.textInfo}` : ""}`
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
          <FolderBar lang={lang} />
          {sendWhenReady && (
            <p role="status" className="mb-2 text-xs font-medium text-neutral-500 dark:text-neutral-400">{t(lang, "sendsAfterUpload")}</p>
          )}
          {/* One rounded box: text on top, tools row below (ChatGPT-style). */}
          <div className="rounded-3xl border border-black/15 bg-white px-2 pb-2 pt-1.5 shadow-sm transition focus-within:border-black/25 dark:border-white/20 dark:bg-neutral-950 dark:focus-within:border-white/30">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={`image/*,video/*,audio/*,.pdf,.docx,.pptx,.xlsx,.txt,.csv,.md,.json,.html${isBeta() ? `,${DESIGN_ACCEPT}` : ""}`}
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
              placeholder={sending && onSteer ? t(lang, "steerPlaceholder") : hint ? hintLabel(lang, hint) : t(lang, "composerPlaceholder")}
              maxLength={maxChars}
              autoComplete="off"
              dir={input.trim() ? textDir(input, lang) : lang === "ar" ? "rtl" : "ltr"}
              className="block max-h-40 min-h-11 w-full resize-none bg-transparent px-2.5 py-2.5 text-[15px] leading-relaxed outline-none placeholder:text-neutral-500"
            />
            {speech.error && <p className="px-2.5 text-[12px] text-red-600">{t(lang, "micBlocked")}</p>}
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
                onLocation={addLocation}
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
                  onClick={onOpenVoice}
                  aria-label={t(lang, "voiceMode")}
                  title={t(lang, "voiceMode")}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black"
                >
                  <Icon name="wave" className="h-5 w-5" />
                </button>
              )}
              {sending ? (
                <>
                {onSteer && input.trim() !== "" && attachments.length === 0 && (
                  <button
                    type="button"
                    onClick={submit}
                    aria-label={t(lang, "steerSend")}
                    title={t(lang, "steerSend")}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-black/20 transition hover:bg-neutral-100 dark:border-white/25 dark:hover:bg-neutral-800"
                  >
                    <Icon name="send" className="h-4 w-4 rtl:-scale-x-100" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onStop}
                  aria-label={t(lang, "stopGeneration")}
                  title={t(lang, "stopGeneration")}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                >
                  <Icon name="stop" className="h-4 w-4" />
                </button>
                </>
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
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                    speech.listening ? "animate-pulse bg-red-600 text-white" : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  }`}
                >
                  <Icon name={speech.listening ? "stop" : "mic"} className="h-5 w-5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={submit}
                  disabled={(input.trim() === "" && attachments.length === 0) || sendWhenReady}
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
  );
}
