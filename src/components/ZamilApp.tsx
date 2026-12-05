"use client";

import { useEffect, useRef, useState } from "react";
import type {
  AgentTask,
  ChatConversation,
  ChatFile,
  ChatMessage,
  ChecklistStep,
  ThinkingLevel,
} from "@/lib/agents";
import {
  DEFAULT_THINKING_LEVEL,
  normalizeThinkingLevel,
} from "@/lib/agents";
import { ChatPanel } from "@/components/ChatPanel";
import { Drawer } from "@/components/Drawer";
import { SettingsView } from "@/components/SettingsView";
import { Icon } from "@/components/icons";
import {
  detectInitialLang,
  LANG_STORAGE_KEY,
  t,
  type UILang,
} from "@/lib/i18n";

const CHATS_KEY = "zamil-chats";
const TASKS_KEY = "zamil-tasks";
const AI_KEY_STORAGE = "zamil-ai-key";
const AI_MODEL_STORAGE = "zamil-ai-model";
const AI_THINKING_STORAGE = "zamil-ai-thinking";
const AI_WEBSEARCH_STORAGE = "zamil-ai-websearch";
const DEFAULT_AI_MODEL = "muse-ember";
const MODEL = process.env.NEXT_PUBLIC_META_MODEL ?? "muse-ember";

type View = "chat" | "settings";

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
      model: localStorage.getItem(AI_MODEL_STORAGE) ?? MODEL,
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

/** Thinking level is "medium" unless the user picked another one. */
function readThinking(): ThinkingLevel {
  if (typeof window === "undefined") return DEFAULT_THINKING_LEVEL;
  try {
    return normalizeThinkingLevel(localStorage.getItem(AI_THINKING_STORAGE));
  } catch {
    return DEFAULT_THINKING_LEVEL;
  }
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

function readTasks(): AgentTask[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(TASKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AgentTask[];
    return Array.isArray(parsed) ? parsed : [];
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
  checklist?: { label: string; status: "completed" | "in-progress" | "pending" }[];
  draft?: { subject: string; body: string };
  sources?: { title: string; url: string }[];
  files?: ChatFile[];
}

export default function ZamilApp() {
  const [lang, setLang] = useState<UILang>(() => detectInitialLang());
  const [chats, setChats] = useState<ChatConversation[]>(() => readChats());
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [tasks, setTasks] = useState<AgentTask[]>(() => readTasks());
  const [view, setView] = useState<View>("chat");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [mode, setMode] = useState<"live" | "demo" | null>(null);
  // The user's own Meta API key + model, stored only in this browser.
  const [ai, setAi] = useState<{ key: string; model: string }>(() => readAiSettings());
  const [thinking, setThinking] = useState<ThinkingLevel>(() => readThinking());
  const [webSearch, setWebSearch] = useState<boolean>(() => readWebSearch());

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

  // Persist chats + tasks (client only). Files produced by skills are kept
  // in memory only — base64 in localStorage would bloat it and go stale, so
  // they are stripped here (downloads are gone after a reload, by design).
  useEffect(() => {
    try {
      const stripped = chats.map((c) => ({
        ...c,
        messages: c.messages.map((m) => {
          const { files: _files, ...rest } = m;
          void _files;
          return rest;
        }),
      }));
      localStorage.setItem(CHATS_KEY, JSON.stringify(stripped));
    } catch {
      // Storage full or unavailable — the app keeps working in memory.
    }
  }, [chats]);

  useEffect(() => {
    try {
      localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
    } catch {
      // Storage full or unavailable — the app keeps working in memory.
    }
  }, [tasks]);

  const tasksRef = useRef(tasks);
  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  // Simulated work: every few seconds the oldest in-progress task advances one step.
  useEffect(() => {
    const timer = setInterval(() => {
      const current = tasksRef.current;
      const idx = current.findIndex((t) => t.status === "in-progress" && !t.hold);
      if (idx === -1) return;
      const task = current[idx];
      const steps: ChecklistStep[] = task.steps.map((s) => ({ ...s }));
      const cur = steps.findIndex((s) => s.status === "in-progress");
      if (cur === -1) return;
      const time = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      steps[cur] = { ...steps[cur], status: "completed", detail: `Completed · ${time}` };
      const next = steps.findIndex((s) => s.status === "pending");
      if (next !== -1) steps[next] = { ...steps[next], status: "in-progress", detail: "In progress" };
      const done = steps.filter((s) => s.status === "completed").length;
      const progress = Math.round((done / steps.length) * 100);
      const status = done === steps.length ? "completed" : "in-progress";
      const updated: AgentTask = { ...task, steps, stepsDone: done, progress, status };
      setTasks((prev) => {
        const nextTasks = [...prev];
        nextTasks[idx] = updated;
        return nextTasks;
      });
    }, 3500);
    return () => clearInterval(timer);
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

  async function sendMessage(text: string, aiOverride?: { apiKey?: string; model?: string }) {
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
    const userMsg: ChatMessage = { id: uid(), role: "user", text, createdAt: Date.now() };
    const historyForApi = [...baseMessages, userMsg]
      .slice(-12)
      .map((m) => ({
        role: m.role === "agent" ? ("assistant" as const) : ("user" as const),
        content: m.text ?? (m.draft ? `${m.draft.subject}\n${m.draft.body}` : ""),
      }))
      .filter((m) => m.content.trim() !== "");

    const title = titleFrom(text);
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
    setSending(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: historyForApi,
          ...(aiOverride?.apiKey ? { apiKey: aiOverride.apiKey } : {}),
          ...(aiOverride?.model ? { model: aiOverride.model } : {}),
          thinking,
          webSearch,
        }),
      });
      const data = (await res.json()) as { mode?: string; reply?: ApiReply };
      setMode(data.mode === "live" ? "live" : "demo");
      const reply = data.reply ?? { text: t(lang, "noReply") };

      const agentMsg: ChatMessage = {
        id: uid(),
        role: "agent",
        text: reply.text,
        createdAt: Date.now(),
      };

      if (reply.checklist && reply.checklist.length > 0) {
        const taskId = `task-${uid()}`;
        const steps: ChecklistStep[] = reply.checklist.map((s, i) => ({
          id: `${taskId}-s${i}`,
          label: s.label,
          status: s.status,
          detail:
            s.status === "completed"
              ? `Completed · ${new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
              : s.status === "in-progress"
                ? "In progress"
                : "Pending",
        }));
        const done = steps.filter((s) => s.status === "completed").length;
        const task: AgentTask = {
          id: taskId,
          title,
          status: done === steps.length ? "completed" : "in-progress",
          progress: Math.round((done / steps.length) * 100),
          stepsDone: done,
          stepsTotal: steps.length,
          steps,
          estimate: "~5 minutes",
          createdAt: Date.now(),
        };
        agentMsg.checklist = steps;
        agentMsg.taskId = taskId;
        setTasks((prev) => [task, ...prev]);
      }

      if (reply.draft) {
        agentMsg.draft = { ...reply.draft, status: "pending" };
      }

      if (reply.sources && reply.sources.length > 0) {
        agentMsg.sources = reply.sources;
      }

      if (reply.files && reply.files.length > 0) {
        agentMsg.files = reply.files;
      }

      updateChatMessages(targetId, (msgs) => [...msgs, agentMsg]);
    } catch {
      updateChatMessages(targetId, (msgs) => [
        ...msgs,
        {
          id: uid(),
          role: "agent",
          text: t(lang, "cantReach"),
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setSending(false);
    }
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
    setTasks([]);
    setActiveChatId(null);
    try {
      localStorage.removeItem(CHATS_KEY);
      localStorage.removeItem(TASKS_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  function setLangAndClose(next: UILang) {
    setLang(next);
  }

  return (
    <div className="flex h-dvh flex-col bg-white">
      <header className="flex shrink-0 items-center justify-between border-b border-black/10 bg-white px-3 py-2.5 sm:px-4">
        {/* Hamburger first in DOM so it sits at the outer edge: far right in RTL, far left in LTR, with the wordmark beside it. */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label={t(lang, "menu")}
            className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-neutral-100"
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
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-black/20 bg-white text-xs font-bold transition hover:bg-neutral-100"
        >
          {lang === "ar" ? "EN" : "AR"}
        </button>
      </header>

      {mode === "demo" && (
        <div className="flex shrink-0 items-start gap-2 border-b border-black/10 bg-neutral-100 px-4 py-2.5 text-[13px] leading-snug">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{t(lang, "demoBanner")}</p>
        </div>
      )}

      <main className="min-h-0 flex-1 bg-white">
        {view === "chat" ? (
          <ChatPanel
            lang={lang}
            messages={messages}
            tasks={tasks}
            sending={sending}
            aiKey={ai.key}
            aiModel={ai.model}
            onSend={sendMessage}
            onApproveDraft={approveDraft}
            onSaveDraft={saveDraft}
          />
        ) : (
          <div className="h-full overflow-y-auto bg-white pt-4">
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
