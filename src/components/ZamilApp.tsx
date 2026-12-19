"use client";

import { useEffect, useRef, useState } from "react";
import type {
  Attachment,
  ChatConversation,
  ChatMessage,
  ThinkingLevel,
} from "@/lib/agents";
import {
  DEFAULT_THINKING_LEVEL,
  normalizeThinkingLevel,
} from "@/lib/agents";
import { ChatPanel, sizeText } from "@/components/ChatPanel";
import { Drawer } from "@/components/Drawer";
import { SettingsView } from "@/components/SettingsView";
import { Icon } from "@/components/icons";
import {
  detectInitialLang,
  LANG_STORAGE_KEY,
  t,
  type UILang,
} from "@/lib/i18n";
import type {
  AgentErrorCode,
  AgentEvent,
  AgentReply,
  MemoryItem,
  MessageContentPart,
  ToolStep,
} from "@/lib/agent/types";
import { DEFAULT_CHAT_MODEL, resolveChatModel } from "@/lib/meta/models";
import { clearBlobs, deleteBlobs, getBlobs, putBlobs } from "@/lib/client/blobStore";

const CHATS_KEY = "zamil-chats";
const AI_KEY_STORAGE = "zamil-ai-key";
const AI_MODEL_STORAGE = "zamil-ai-model";
const AI_THINKING_STORAGE = "zamil-ai-thinking";
const AI_WEBSEARCH_STORAGE = "zamil-ai-websearch";
const THEME_STORAGE = "zamil-theme";
const MEMORY_STORAGE = "zamil-memories";
const MEMORY_ON_STORAGE = "zamil-memory-on";
const DEFAULT_AI_MODEL = DEFAULT_CHAT_MODEL;
const MODEL = resolveChatModel(process.env.NEXT_PUBLIC_META_MODEL);

type View = "chat" | "settings";
type Theme = "light" | "dark";

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const short = clean.length > 28 ? `${clean.slice(0, 27)}…` : clean;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

function readAiSettings(): { key: string; model: string } {
  if (typeof window === "undefined") return { key: "", model: MODEL };
  try {
    return {
      key: localStorage.getItem(AI_KEY_STORAGE) ?? "",
      // resolveChatModel also repairs ids saved by older versions ("muse-ember").
      model: resolveChatModel(localStorage.getItem(AI_MODEL_STORAGE), MODEL),
    };
  } catch {
    return { key: "", model: MODEL };
  }
}

/** Web search is ON unless the user explicitly turned it off. */
function readWebSearch(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(AI_WEBSEARCH_STORAGE) !== "0";
  } catch {
    return true;
  }
}

/** Thinking level is the default ("low") unless the user picked another one. */
function readThinking(): ThinkingLevel {
  if (typeof window === "undefined") return DEFAULT_THINKING_LEVEL;
  try {
    return normalizeThinkingLevel(localStorage.getItem(AI_THINKING_STORAGE));
  } catch {
    return DEFAULT_THINKING_LEVEL;
  }
}

/** Saved theme wins; otherwise the OS preference decides the first visit. */
function readTheme(): Theme {
  if (typeof window === "undefined") return "light";
  try {
    const stored = localStorage.getItem(THEME_STORAGE);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Ignore storage errors.
  }
  if (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

function readChats(): ChatConversation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CHATS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatConversation[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c) => c && typeof c.id === "string" && Array.isArray(c.messages),
    );
  } catch {
    return [];
  }
}

function newConversation(): ChatConversation {
  const now = Date.now();
  return { id: uid(), title: "", messages: [], createdAt: now, updatedAt: now };
}

type ApiReply = AgentReply;

/** Fields of a finished reply as stored on the agent message. */
function replyPatch(reply: ApiReply): Partial<ChatMessage> {
  return {
    text: reply.text,
    draft: reply.draft ? { subject: reply.draft.subject, body: reply.draft.body, status: "pending" } : undefined,
    sources: reply.sources && reply.sources.length > 0 ? reply.sources : undefined,
    files: reply.files && reply.files.length > 0 ? reply.files : undefined,
    images: reply.images && reply.images.length > 0 ? reply.images : undefined,
    todos: reply.todos && reply.todos.length > 0 ? reply.todos : undefined,
    streaming: false,
    activeTool: undefined,
  };
}

/** Insert or update a step by id, keeping call order. */
function upsertStep(steps: ToolStep[] | undefined, step: ToolStep): ToolStep[] {
  const list = steps ?? [];
  const i = list.findIndex((s) => s.id === step.id);
  if (i === -1) return [...list, step];
  const next = list.slice();
  next[i] = { ...list[i], ...step };
  return next;
}

/** User-facing i18n key for a server error code. */
function errorKey(code: AgentErrorCode | undefined): "errInvalidKey" | "errModel" | "errRateLimit" | "cantReach" {
  if (code === "invalid_key") return "errInvalidKey";
  if (code === "model_not_found") return "errModel";
  if (code === "rate_limited") return "errRateLimit";
  return "cantReach";
}

type ApiOutMessage = {
  role: "user" | "assistant";
  content: string | MessageContentPart[];
};

/**
 * Build the API history from stored messages. Attached images become vision
 * parts on the user's message; other files are noted by name/size only —
 * their contents are NOT read yet (planned Group 2 file reading).
 */
function messagesForApi(msgs: ChatMessage[]): ApiOutMessage[] {
  // The server trims the history to a token budget; this caps the upload
  // (Vercel limits request bodies to 4.5 MB): photos are sent only for the
  // two most recent user turns that have any.
  const recent = msgs.slice(-60);
  const withPhotos = recent
    .filter((m) => m.role === "user" && (m.attachments ?? []).some((a) => a.dataUrl && a.mime.startsWith("image/")))
    .slice(-2)
    .map((m) => m.id);
  return recent
    .map((m): ApiOutMessage | null => {
      if (m.role === "agent") {
        let content = m.text ?? (m.draft ? `${m.draft.subject}\n${m.draft.body}` : "");
        if (m.draft && m.text) content += `\n\n[Draft shown to the user — subject: ${m.draft.subject}]`;
        if (m.images && m.images.length > 0) {
          content += `\n\n${m.images.map((i) => `[image id: ${i.id}]`).join(" ")}`;
        }
        return content.trim() === "" ? null : { role: "assistant", content };
      }
      const text = m.text ?? "";
      const images = withPhotos.includes(m.id)
        ? (m.attachments ?? []).filter((a) => a.dataUrl && a.mime.startsWith("image/"))
        : [];
      const others = (m.attachments ?? []).filter((a) => !a.mime.startsWith("image/"));
      let fullText = text;
      for (const a of others) {
        if (a.text) {
          const body = a.text.length > DOC_CHARS ? `${a.text.slice(0, DOC_CHARS)}\n…[document truncated]` : a.text;
          fullText += `\n\n<document name="${a.name.replace(/"/g, "'")}"${a.textInfo ? ` info="${a.textInfo}"` : ""}>\n${body}\n</document>`;
        } else {
          fullText += `\n\n[Attached file: ${a.name} (${sizeText(a.size)}) — its content could not be read.]`;
        }
      }
      if (images.length === 0) {
        return fullText.trim() === "" ? null : { role: "user", content: fullText };
      }
      const parts: MessageContentPart[] = [];
      if (fullText.trim() !== "") parts.push({ type: "text", text: fullText });
      for (const img of images) {
        parts.push({ type: "image_url", image_url: { url: img.dataUrl as string } });
      }
      return { role: "user", content: parts };
    })
    .filter((m): m is ApiOutMessage => m !== null);
}

/** The newest generated images (with data loaded), so the agent can edit them. */
function imageRefsForApi(msgs: ChatMessage[]): { id: string; url: string }[] {
  return msgs
    .flatMap((m) => m.images ?? [])
    .filter((i) => i.url.startsWith("data:image/"))
    .slice(-3)
    .map((i) => ({ id: i.id, url: i.url }));
}

/** Keys of every blob stored for these chats: generated images, attached
 * photos, and document text ("text:<attachment id>"). */
function imageIdsOf(chats: ChatConversation[]): string[] {
  return chats.flatMap((c) =>
    c.messages.flatMap((m) => [
      ...(m.images ?? []).map((i) => i.id),
      ...(m.videos ?? []).map((v) => `video:${v.id}`),
      ...(m.attachments ?? []).map((a) => (a.mime.startsWith("image/") ? a.id : `text:${a.id}`)),
    ]),
  );
}

function readMemories(): MemoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(MEMORY_STORAGE) ?? "[]") as MemoryItem[];
    return Array.isArray(parsed) ? parsed.filter((m) => m && typeof m.id === "string" && typeof m.text === "string") : [];
  } catch {
    return [];
  }
}

/** Memory is ON unless the user turned it off. */
function readMemoryOn(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(MEMORY_ON_STORAGE) !== "0";
  } catch {
    return true;
  }
}

/** Download a finished video through our proxy and return an object URL. */
async function downloadVideo(id: string, apiKey: string): Promise<Blob | null> {
  try {
    const res = await fetch("/api/media/video", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...(apiKey ? { apiKey } : {}) }),
    });
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

/** Max characters of one document sent to the model. */
const DOC_CHARS = 60_000;

export default function ZamilApp() {
  const [lang, setLang] = useState<UILang>(() => detectInitialLang());
  const [theme, setTheme] = useState<Theme>(() => readTheme());
  const [chats, setChats] = useState<ChatConversation[]>(() => readChats());
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [view, setView] = useState<View>("chat");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [mode, setMode] = useState<"live" | "demo" | null>(null);
  // The user's own Meta API key + model, stored only in this browser.
  const [ai, setAi] = useState<{ key: string; model: string }>(() => readAiSettings());
  const [thinking, setThinking] = useState<ThinkingLevel>(() => readThinking());
  const [webSearch, setWebSearch] = useState<boolean>(() => readWebSearch());
  const [memories, setMemories] = useState<MemoryItem[]>(() => readMemories());
  const [memoryOn, setMemoryOn] = useState<boolean>(() => readMemoryOn());
  const abortRef = useRef<AbortController | null>(null);
  const demoStopRef = useRef<(() => void) | null>(null);

  // UI language: document dir/lang + persistence.
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Storage unavailable — the setting still applies in memory.
    }
  }, [lang]);

  // Theme: toggle the .dark class on <html> + persistence.
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem(THEME_STORAGE, theme);
    } catch {
      // Storage unavailable — the setting still applies in memory.
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(MEMORY_STORAGE, JSON.stringify(memories));
      localStorage.setItem(MEMORY_ON_STORAGE, memoryOn ? "1" : "0");
    } catch {
      // Storage unavailable — memory still works for this session.
    }
  }, [memories, memoryOn]);

  // Persist chats (client only). Produced files stay in memory only (their
  // downloads are gone after a reload, by design). Image data lives in
  // IndexedDB (localStorage is too small), so it is saved there and
  // stripped from the JSON. Transient streaming state is stripped too.
  const savedImagesRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const toSave: { id: string; url: string }[] = [];
    for (const c of chats) {
      for (const m of c.messages) {
        for (const i of m.images ?? []) {
          if (i.url.startsWith("data:") && !savedImagesRef.current.has(i.id)) toSave.push({ id: i.id, url: i.url });
        }
        for (const a of m.attachments ?? []) {
          if (a.dataUrl && !savedImagesRef.current.has(a.id)) toSave.push({ id: a.id, url: a.dataUrl });
          const textKey = `text:${a.id}`;
          if (a.text && !savedImagesRef.current.has(textKey)) toSave.push({ id: textKey, url: a.text });
        }
      }
    }
    if (toSave.length > 0) {
      for (const e of toSave) savedImagesRef.current.add(e.id);
      void putBlobs(toSave);
    }
    try {
      const stripped = chats.map((c) => ({
        ...c,
        messages: c.messages.map((m) => {
          const { files: _f, streaming: _s, activeTool: _t, pendingImages: _p, pendingVideos: _pv, ...rest } = m;
          void _f;
          void _s;
          void _t;
          void _p;
          void _pv;
          return {
            ...rest,
            ...(rest.images ? { images: rest.images.map((i) => ({ ...i, url: "" })) } : {}),
            ...(rest.videos ? { videos: rest.videos.map(({ url: _u, ...v }) => (void _u, v)) } : {}),
            ...(rest.attachments
              ? {
                  attachments: rest.attachments.map(({ dataUrl: _d, text: _x, ...att }) => {
                    void _d;
                    void _x;
                    return att;
                  }),
                }
              : {}),
          };
        }),
      }));
      localStorage.setItem(CHATS_KEY, JSON.stringify(stripped));
    } catch {
      // Storage full or unavailable — the app keeps working in memory.
    }
  }, [chats]);

  // On first load, re-attach image data from IndexedDB.
  useEffect(() => {
    const ids = imageIdsOf(chats);
    if (ids.length === 0) return;
    let cancelled = false;
    void getBlobs(ids).then((found) => {
      if (cancelled || found.size === 0) return;
      for (const id of found.keys()) savedImagesRef.current.add(id);
      setChats((prev) =>
        prev.map((c) => ({
          ...c,
          messages: c.messages.map((m) => ({
            ...m,
            ...(m.images
              ? {
                  images: m.images.map((i) => {
                    const v = found.get(i.id);
                    return i.url || typeof v !== "string" ? i : { ...i, url: v };
                  }),
                }
              : {}),
            ...(m.videos
              ? {
                  videos: m.videos.map((v) => {
                    const blob = found.get(`video:${v.id}`);
                    return v.url || !(blob instanceof Blob) ? v : { ...v, url: URL.createObjectURL(blob) };
                  }),
                }
              : {}),
            ...(m.attachments
              ? {
                  attachments: m.attachments.map((a) => {
                    if (a.mime.startsWith("image/")) {
                      const v = found.get(a.id);
                      return a.dataUrl || typeof v !== "string" ? a : { ...a, dataUrl: v };
                    }
                    const text = found.get(`text:${a.id}`);
                    return a.text || typeof text !== "string" ? a : { ...a, text };
                  }),
                }
              : {}),
          })),
        })),
      );
    });
    return () => {
      cancelled = true;
    };
    // Runs once on mount: later images are already in memory.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;
  const messages: ChatMessage[] = activeChat?.messages ?? [];

  function setThinkingAndPersist(level: ThinkingLevel) {
    setThinking(level);
    try {
      localStorage.setItem(AI_THINKING_STORAGE, level);
    } catch {
      // Storage unavailable — the setting still applies in memory.
    }
  }

  function toggleWebSearch() {
    setWebSearch((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AI_WEBSEARCH_STORAGE, next ? "1" : "0");
      } catch {
        // Storage unavailable — the setting still applies in memory.
      }
      return next;
    });
  }

  function saveAi(key: string, model: string) {
    const next = { key, model: model || DEFAULT_AI_MODEL };
    setAi(next);
    try {
      if (next.key) localStorage.setItem(AI_KEY_STORAGE, next.key);
      else localStorage.removeItem(AI_KEY_STORAGE);
      localStorage.setItem(AI_MODEL_STORAGE, next.model);
    } catch {
      // Storage unavailable — the app keeps working in memory.
    }
  }

  function clearAi() {
    setAi({ key: "", model: DEFAULT_AI_MODEL });
    try {
      localStorage.removeItem(AI_KEY_STORAGE);
      localStorage.removeItem(AI_MODEL_STORAGE);
    } catch {
      // Ignore storage errors.
    }
  }

  /** Start a fresh chat. If the current one is still empty, just keep it. */
  function newChat() {
    if (activeChat && activeChat.messages.length === 0) {
      setView("chat");
      setDrawerOpen(false);
      return;
    }
    const chat = newConversation();
    setChats((prev) => [chat, ...prev]);
    setActiveChatId(chat.id);
    setView("chat");
    setDrawerOpen(false);
  }

  function selectChat(id: string) {
    setActiveChatId(id);
    setView("chat");
    setDrawerOpen(false);
  }

  function deleteChat(id: string) {
    const gone = chats.filter((c) => c.id === id);
    void deleteBlobs(imageIdsOf(gone));
    setChats((prev) => prev.filter((c) => c.id !== id));
    if (activeChatId === id) setActiveChatId(null);
  }

  function updateChatMessages(chatId: string, updater: (msgs: ChatMessage[]) => ChatMessage[]) {
    setChats((prev) =>
      prev.map((c) =>
        c.id === chatId
          ? { ...c, messages: updater(c.messages), updatedAt: Date.now() }
          : c,
      ),
    );
  }

  function updateAgentMessage(
    chatId: string,
    agentId: string,
    patch: Partial<ChatMessage> | ((m: ChatMessage) => Partial<ChatMessage>),
  ) {
    updateChatMessages(chatId, (msgs) =>
      msgs.map((m) =>
        m.id === agentId ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m,
      ),
    );
  }

  /** Demo mode has no server stream — reveal the local reply word by word
   * so it feels the same as live streaming. Resolves when finished or
   * when the user stops it (keeps the partial text). */
  function simulateDemoReveal(chatId: string, agentId: string, reply: ApiReply): Promise<void> {
    return new Promise((resolve) => {
      const words = reply.text.split(/(?<=\s)/);
      let i = 0;
      let finished = false;
      const finish = (done: boolean) => {
        if (finished) return;
        finished = true;
        window.clearInterval(timer);
        demoStopRef.current = null;
        updateAgentMessage(chatId, agentId, {
          ...replyPatch(reply),
          text: done ? reply.text : words.slice(0, i).join(""),
        });
        resolve();
      };
      const timer = window.setInterval(() => {
        i = Math.min(words.length, i + 3);
        updateAgentMessage(chatId, agentId, { text: words.slice(0, i).join("") });
        if (i >= words.length) finish(true);
      }, 40);
      demoStopRef.current = () => finish(false);
    });
  }

  /** Consume the agent's SSE stream into the agent message. Resolves when
   * the stream ends; throws an Error carrying the server's error code. */
  async function consumeStream(
    body: ReadableStream<Uint8Array>,
    chatId: string,
    agentId: string,
    apiKeyForTurn: string,
  ): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let text = "";
    let done = false;
    const handle = (event: AgentEvent) => {
      if (event.type === "delta") {
        text += event.text;
        const snapshot = text;
        updateAgentMessage(chatId, agentId, { text: snapshot });
      } else if (event.type === "tool") {
        updateAgentMessage(chatId, agentId, (m) => {
          const steps = upsertStep(m.steps, event.step);
          const running = steps.filter((s) => s.status === "running");
          return { steps, activeTool: running.length > 0 ? running[running.length - 1].name : undefined };
        });
      } else if (event.type === "video_pending") {
        updateAgentMessage(chatId, agentId, (m) => ({
          pendingVideos: [
            ...(m.pendingVideos ?? []).filter((p) => p.id !== event.id),
            { id: event.id, width: event.width, height: event.height, progress: event.progress },
          ],
        }));
      } else if (event.type === "video") {
        const video = event.video;
        void downloadVideo(video.id, apiKeyForTurn).then((blob) => {
          if (blob) void putBlobs([{ id: `video:${video.id}`, url: blob }]);
          updateAgentMessage(chatId, agentId, (m) => ({
            videos: [
              ...(m.videos ?? []).filter((v) => v.id !== video.id),
              { ...video, ...(blob ? { url: URL.createObjectURL(blob) } : {}) },
            ],
            pendingVideos: (m.pendingVideos ?? []).filter((p) => p.id !== video.id),
          }));
        });
      } else if (event.type === "memory") {
        const change = event.change;
        setMemories((prev) =>
          change.action === "saved"
            ? [...prev.filter((x) => x.id !== change.item.id), change.item]
            : prev.filter((x) => x.id !== change.id),
        );
      } else if (event.type === "todos") {
        updateAgentMessage(chatId, agentId, { todos: event.todos });
      } else if (event.type === "image_pending") {
        updateAgentMessage(chatId, agentId, (m) => ({
          pendingImages: [...(m.pendingImages ?? []), { id: event.id, width: event.width, height: event.height }],
        }));
      } else if (event.type === "image") {
        updateAgentMessage(chatId, agentId, (m) => ({
          images: [...(m.images ?? []).filter((i) => i.id !== event.image.id), event.image],
          pendingImages: (m.pendingImages ?? []).filter((p) => p.id !== event.image.id),
        }));
      } else if (event.type === "done") {
        setMode("live");
        updateAgentMessage(chatId, agentId, (m) => {
          const patch = replyPatch(event.reply);
          // Videos arrive by their own event and download separately: keep those.
          return { ...patch, videos: m.videos ?? patch.videos };
        });
        done = true;
      } else if (event.type === "error") {
        throw Object.assign(new Error(event.message), { code: event.code });
      }
    };
    try {
      for (;;) {
        const { done: readerDone, value } = await reader.read();
        if (readerDone) break;
        buf += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const rawEvent = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          for (const line of rawEvent.split("\n")) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            let event: AgentEvent;
            try {
              event = JSON.parse(trimmed.slice(5).trim()) as AgentEvent;
            } catch {
              continue;
            }
            handle(event);
          }
        }
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Ignore.
      }
    }
    if (!done && text.trim() === "") {
      throw new Error("Stream ended without a reply");
    }
    // A stream cut mid-reply keeps its partial text.
  }

  /** Apply a plain JSON reply (demo mode) to the agent message. */
  async function applyJsonReply(
    chatId: string,
    agentId: string,
    data: { mode?: string; reply?: ApiReply },
  ): Promise<void> {
    setMode(data.mode === "live" ? "live" : "demo");
    const reply = data.reply ?? { text: t(lang, "noReply") };
    if (data.mode === "demo") {
      await simulateDemoReveal(chatId, agentId, reply);
    } else {
      updateAgentMessage(chatId, agentId, replyPatch(reply));
    }
  }

  /** One full turn: stream the reply into a fresh agent message. Stopping
   * keeps the partial text. Errors show a clear, localized message. The
   * key/model default to the ones saved in Settings, so regenerate and
   * edit (which pass no override) still reach the live model. */
  async function executeTurn(
    chatId: string,
    historyForApi: ApiOutMessage[],
    aiOverride?: { apiKey?: string; model?: string },
  ) {
    const agentId = uid();
    const apiKey = aiOverride?.apiKey ?? ai.key;
    const model = aiOverride?.model ?? ai.model;
    updateChatMessages(chatId, (msgs) => [
      ...msgs,
      { id: agentId, role: "agent", text: "", streaming: true, createdAt: Date.now() },
    ]);
    const controller = new AbortController();
    abortRef.current = controller;
    setSending(true);
    const fail = (code?: AgentErrorCode) =>
      updateAgentMessage(chatId, agentId, (m) => ({
        text: m.text && m.text.trim() !== "" ? `${m.text}\n\n⚠️ ${t(lang, errorKey(code))}` : t(lang, errorKey(code)),
        error: true,
        pendingVideos: undefined,
      }));
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: historyForApi,
          imageRefs: imageRefsForApi(chats.find((c) => c.id === chatId)?.messages ?? []),
          ...(apiKey ? { apiKey } : {}),
          ...(model ? { model } : {}),
          thinking,
          webSearch,
          memory: memoryOn,
          ...(memoryOn ? { memories } : {}),
          stream: true,
        }),
        signal: controller.signal,
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (res.ok && contentType.includes("text/event-stream") && res.body) {
        await consumeStream(res.body, chatId, agentId, apiKey ?? "");
      } else if (res.ok) {
        // Demo mode (no key yet) answers with plain JSON.
        const data = (await res.json()) as { mode?: string; reply?: ApiReply };
        await applyJsonReply(chatId, agentId, data);
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        fail(res.status === 429 ? "rate_limited" : (data.error as AgentErrorCode | undefined));
      }
    } catch (err) {
      // Stopped by the user: keep whatever arrived so far.
      if (!controller.signal.aborted) fail((err as { code?: AgentErrorCode }).code);
    } finally {
      abortRef.current = null;
      demoStopRef.current = null;
      setSending(false);
      updateAgentMessage(chatId, agentId, (m) => ({
        streaming: false,
        activeTool: undefined,
        pendingImages: undefined,
        // A step still "running" when the turn ended did not finish.
        steps: m.steps?.map((s) => (s.status === "running" ? { ...s, status: "error" as const } : s)),
      }));
    }
  }

  async function sendMessage(
    text: string,
    aiOverride?: { apiKey?: string; model?: string },
    attachments?: Attachment[],
  ) {
    if (sending) return;
    // Ensure there is a conversation to send in.
    let chatId = activeChatId;
    if (!chatId) {
      const chat = newConversation();
      chatId = chat.id;
      setChats((prev) => [chat, ...prev]);
      setActiveChatId(chat.id);
    }
    const targetId = chatId;
    const current = chats.find((c) => c.id === targetId);
    const baseMessages = current?.messages ?? [];
    const userMsg: ChatMessage = {
      id: uid(),
      role: "user",
      text,
      createdAt: Date.now(),
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
    };
    const historyForApi = messagesForApi([...baseMessages, userMsg]);

    const title = titleFrom(text || attachments?.[0]?.name || "");
    setChats((prev) =>
      prev.map((c) =>
        c.id === targetId
          ? {
              ...c,
              title: c.title || title,
              messages: [...c.messages, userMsg],
              updatedAt: Date.now(),
            }
          : c,
      ),
    );
    await executeTurn(targetId, historyForApi, aiOverride);
  }

  /** Stop the current reply: aborts the stream (or the demo reveal) and
   * keeps the partial text already shown. */
  function stopSending() {
    if (demoStopRef.current) demoStopRef.current();
    abortRef.current?.abort();
  }

  /** Regenerate an agent reply: drop it and re-run the same user turn. */
  async function regenerateMessage(agentId: string) {
    if (sending || !activeChatId) return;
    const chat = chats.find((c) => c.id === activeChatId);
    if (!chat) return;
    const idx = chat.messages.findIndex((m) => m.id === agentId);
    if (idx <= 0) return;
    let userIdx = idx - 1;
    while (userIdx >= 0 && chat.messages[userIdx].role !== "user") userIdx -= 1;
    if (userIdx < 0) return;
    const kept = chat.messages.slice(0, userIdx + 1);
    setChats((prev) =>
      prev.map((c) =>
        c.id === activeChatId ? { ...c, messages: kept, updatedAt: Date.now() } : c,
      ),
    );
    await executeTurn(activeChatId, messagesForApi(kept));
  }

  /** Edit one of the user's messages: truncate the conversation after it
   * and resend the edited version as a new turn. */
  async function editMessage(messageId: string, text: string) {
    if (sending || !activeChatId) return;
    const chat = chats.find((c) => c.id === activeChatId);
    if (!chat) return;
    const idx = chat.messages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;
    const kept = chat.messages.slice(0, idx);
    const userMsg: ChatMessage = { id: uid(), role: "user", text, createdAt: Date.now() };
    setChats((prev) =>
      prev.map((c) =>
        c.id === activeChatId
          ? {
              ...c,
              title: c.title || titleFrom(text),
              messages: [...kept, userMsg],
              updatedAt: Date.now(),
            }
          : c,
      ),
    );
    await executeTurn(activeChatId, messagesForApi([...kept, userMsg]));
  }

  /** Like / dislike a reply (tap again to clear). Stored with the chat. */
  function setFeedback(messageId: string, value: "like" | "dislike") {
    if (!activeChatId) return;
    updateChatMessages(activeChatId, (msgs) =>
      msgs.map((m) =>
        m.id === messageId
          ? { ...m, feedback: m.feedback === value ? undefined : value }
          : m,
      ),
    );
  }

  function approveDraft(messageId: string) {
    if (!activeChatId) return;
    updateChatMessages(activeChatId, (msgs) =>
      msgs.map((m) =>
        m.id === messageId && m.draft ? { ...m, draft: { ...m.draft, status: "approved" } } : m,
      ),
    );
  }

  function saveDraft(messageId: string, body: string) {
    if (!activeChatId) return;
    updateChatMessages(activeChatId, (msgs) =>
      msgs.map((m) =>
        m.id === messageId && m.draft ? { ...m, draft: { ...m.draft, body } } : m,
      ),
    );
  }

  function clearHistory() {
    void clearBlobs();
    savedImagesRef.current.clear();
    setChats([]);
    setActiveChatId(null);
    try {
      localStorage.removeItem(CHATS_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  function setLangAndClose(next: UILang) {
    setLang(next);
  }

  return (
    <div className="flex h-dvh flex-col bg-white dark:bg-black">
      <header className="flex shrink-0 items-center justify-between border-b border-black/10 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-black sm:px-4">
        {/* Hamburger first in DOM so it sits at the outer edge: far right in RTL, far left in LTR, with the wordmark beside it. */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label={t(lang, "menu")}
            className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-neutral-100 dark:hover:bg-neutral-900"
          >
            <Icon name="menu" className="h-5 w-5" />
          </button>
          <span className="font-display text-[26px] font-semibold leading-none tracking-tight">
            Zamil
          </span>
        </div>
        {/* EN/AR toggle (inline-end). Shows the language you switch to. */}
        <button
          type="button"
          onClick={() => setLang(lang === "ar" ? "en" : "ar")}
          aria-label={lang === "ar" ? "Switch to English" : "التبديل إلى العربية"}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-black/20 bg-white text-xs font-bold transition hover:bg-neutral-100 dark:border-white/20 dark:bg-black dark:hover:bg-neutral-900"
        >
          {lang === "ar" ? "EN" : "AR"}
        </button>
      </header>

      {mode === "demo" && (
        <div className="flex shrink-0 items-start gap-2 border-b border-black/10 bg-neutral-100 px-4 py-2.5 text-[13px] leading-snug dark:border-white/10 dark:bg-neutral-900">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{t(lang, "demoBanner")}</p>
        </div>
      )}

      <main className="min-h-0 flex-1 bg-white dark:bg-black">
        {view === "chat" ? (
          <ChatPanel
            lang={lang}
            messages={messages}
            sending={sending}
            aiKey={ai.key}
            aiModel={ai.model}
            onSend={sendMessage}
            onStop={stopSending}
            onApproveDraft={approveDraft}
            onSaveDraft={saveDraft}
            onRegenerate={regenerateMessage}
            onEditMessage={editMessage}
            onFeedback={setFeedback}
          />
        ) : (
          <div className="h-full overflow-y-auto bg-white pt-4 dark:bg-black">
            <SettingsView
              lang={lang}
              mode={mode}
              model={ai.model}
              aiKey={ai.key}
              aiModel={ai.model}
              thinking={thinking}
              onSetThinking={setThinkingAndPersist}
              webSearch={webSearch}
              onToggleWebSearch={toggleWebSearch}
              onSaveAi={saveAi}
              onClearAi={clearAi}
              onClearHistory={clearHistory}
              onSetLang={setLangAndClose}
              theme={theme}
              onSetTheme={setTheme}
              memoryOn={memoryOn}
              onToggleMemory={() => setMemoryOn((v) => !v)}
              memories={memories}
              onDeleteMemory={(id) => setMemories((prev) => prev.filter((m) => m.id !== id))}
            />
          </div>
        )}
      </main>

      <Drawer
        open={drawerOpen}
        lang={lang}
        chats={chats}
        activeChatId={activeChatId}
        onClose={() => setDrawerOpen(false)}
        onNewChat={newChat}
        onSelectChat={selectChat}
        onDeleteChat={deleteChat}
        onGoSettings={() => {
          setView("settings");
          setDrawerOpen(false);
        }}
      />
    </div>
  );
}
