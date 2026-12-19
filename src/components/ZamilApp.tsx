"use client";

import { useEffect, useRef, useState } from "react";
import type {
  Attachment,
  ChatConversation,
  ChatFile,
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
import type { MessageContentPart, StreamEvent } from "@/lib/ai/meta";
import { DEFAULT_CHAT_MODEL, resolveChatModel } from "@/lib/ai/models";

const CHATS_KEY = "zamil-chats";
const AI_KEY_STORAGE = "zamil-ai-key";
const AI_MODEL_STORAGE = "zamil-ai-model";
const AI_THINKING_STORAGE = "zamil-ai-thinking";
const AI_WEBSEARCH_STORAGE = "zamil-ai-websearch";
const THEME_STORAGE = "zamil-theme";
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

interface ApiReply {
  text: string;
  draft?: { subject: string; body: string };
  sources?: { title: string; url: string }[];
  files?: ChatFile[];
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
  return msgs
    .slice(-12)
    .map((m): ApiOutMessage | null => {
      if (m.role === "agent") {
        const content =
          m.text ?? (m.draft ? `${m.draft.subject}\n${m.draft.body}` : "");
        return content.trim() === "" ? null : { role: "assistant", content };
      }
      const text = m.text ?? "";
      const images = (m.attachments ?? []).filter(
        (a) => a.dataUrl && a.mime.startsWith("image/"),
      );
      const others = (m.attachments ?? []).filter(
        (a) => !a.dataUrl || !a.mime.startsWith("image/"),
      );
      let fullText = text;
      if (others.length > 0) {
        const note = others.map((a) => `${a.name} (${sizeText(a.size)})`).join(", ");
        fullText =
          `${fullText}\n\n[Attached files: ${note}] — the contents of these files are not readable yet, only their names and sizes.`;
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

  // Persist chats (client only). Files produced by skills are kept
  // in memory only — base64 in localStorage would bloat it and go stale, so
  // they are stripped here (downloads are gone after a reload, by design).
  // Streaming flags and image data URLs are stripped the same way.
  useEffect(() => {
    try {
      const stripped = chats.map((c) => ({
        ...c,
        messages: c.messages.map((m) => {
          const { files: _files, streaming: _streaming, activeTool: _tool, ...rest } = m;
          void _files;
          void _streaming;
          void _tool;
          if (!rest.attachments) return rest;
          return {
            ...rest,
            attachments: rest.attachments.map(({ dataUrl: _dataUrl, ...att }) => {
              void _dataUrl;
              return att;
            }),
          };
        }),
      }));
      localStorage.setItem(CHATS_KEY, JSON.stringify(stripped));
    } catch {
      // Storage full or unavailable — the app keeps working in memory.
    }
  }, [chats]);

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
          text: done ? reply.text : words.slice(0, i).join(""),
          draft: reply.draft ? { ...reply.draft, status: "pending" } : undefined,
          sources: reply.sources && reply.sources.length > 0 ? reply.sources : undefined,
          files: reply.files && reply.files.length > 0 ? reply.files : undefined,
          streaming: false,
          activeTool: undefined,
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

  /** Consume an SSE stream into the agent message. Throws when the stream
   * ends without a "done" event and no text arrived (caller retries JSON). */
  async function consumeStream(
    body: ReadableStream<Uint8Array>,
    chatId: string,
    agentId: string,
  ): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let text = "";
    let done = false;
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
            let event: StreamEvent;
            try {
              event = JSON.parse(trimmed.slice(5).trim()) as StreamEvent;
            } catch {
              continue;
            }
            if (event.type === "delta") {
              text += event.text;
              const snapshot = text;
              updateAgentMessage(chatId, agentId, { text: snapshot });
            } else if (event.type === "tool") {
              updateAgentMessage(chatId, agentId, {
                activeTool: event.phase === "start" ? event.name : undefined,
              });
            } else if (event.type === "done") {
              const reply = event.reply;
              setMode("live");
              updateAgentMessage(chatId, agentId, {
                text: reply.text,
                draft: reply.draft ? { ...reply.draft, status: "pending" } : undefined,
                sources: reply.sources && reply.sources.length > 0 ? reply.sources : undefined,
                files: reply.files && reply.files.length > 0 ? reply.files : undefined,
                streaming: false,
                activeTool: undefined,
              });
              done = true;
            } else if (event.type === "error") {
              throw new Error(event.message);
            }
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
    // A stream that ends mid-sentence keeps its partial text — no error.
  }

  /** Apply a plain JSON reply (live or demo) to the agent message. */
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
      updateAgentMessage(chatId, agentId, {
        text: reply.text,
        draft: reply.draft ? { ...reply.draft, status: "pending" } : undefined,
        sources: reply.sources && reply.sources.length > 0 ? reply.sources : undefined,
        files: reply.files && reply.files.length > 0 ? reply.files : undefined,
        streaming: false,
        activeTool: undefined,
      });
    }
  }

  /** One full turn: stream the reply into a fresh agent message. On a
   * streaming failure with no text yet, retry once over plain JSON (which
   * itself falls back to demo mode). Stopping keeps the partial text.
   * The key/model default to the ones saved in Settings, so regenerate
   * and edit (which pass no override) still reach the live model. */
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
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: historyForApi,
          ...(apiKey ? { apiKey } : {}),
          ...(model ? { model } : {}),
          thinking,
          webSearch,
          stream: true,
        }),
        signal: controller.signal,
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (res.ok && contentType.includes("text/event-stream") && res.body) {
        await consumeStream(res.body, chatId, agentId);
      } else if (res.status === 429) {
        // The shared server key is rate-limited; the user's own key is not.
        updateAgentMessage(chatId, agentId, { text: t(lang, "rateLimited") });
      } else {
        const data = (await res.json()) as { mode?: string; reply?: ApiReply };
        await applyJsonReply(chatId, agentId, data);
      }
    } catch {
      if (controller.signal.aborted) {
        // Stopped by the user — keep whatever text arrived so far.
        return;
      }
      // One plain-JSON retry (the JSON path falls back to demo on failure).
      try {
        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: historyForApi,
            ...(apiKey ? { apiKey } : {}),
            ...(model ? { model } : {}),
            thinking,
            webSearch,
            stream: false,
          }),
          signal: controller.signal,
        });
        const data = (await res.json()) as { mode?: string; reply?: ApiReply };
        await applyJsonReply(chatId, agentId, data);
      } catch {
        updateChatMessages(chatId, (msgs) =>
          msgs.map((m) =>
            m.id === agentId
              ? { ...m, text: m.text && m.text.trim() !== "" ? m.text : t(lang, "cantReach") }
              : m,
          ),
        );
      }
    } finally {
      abortRef.current = null;
      demoStopRef.current = null;
      setSending(false);
      updateAgentMessage(chatId, agentId, { streaming: false, activeTool: undefined });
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
