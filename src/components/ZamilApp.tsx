"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  Attachment,
  ChatConversation,
  ChatMessage,
  ThinkingLevel,
} from "@/lib/agents";
import { ChatPanel } from "@/components/ChatPanel";
import { Sidebar } from "@/components/Sidebar";
import type { ToolHint } from "@/components/ToolMenu";
import type { ReplyVersion } from "@/lib/agents";
import { ShareButton } from "@/components/ShareButton";
import type { Rewrite } from "@/lib/agent/request";
import { SettingsView } from "@/components/SettingsView";
import { LibraryView } from "@/components/LibraryView";
import { ProjectsView } from "@/components/ProjectsView";
import { UsageCard } from "@/components/UsageCard";
import { PrivateBeta, SignInGate } from "@/components/SignInGate";
import { projectForApi, readProjects, saveProjects, type Project } from "@/lib/client/projects";
import {
  accessToken,
  accountOf,
  deleteRemoteChats,
  mergeChats,
  pullChats,
  pullState,
  pushChats,
  pushState,
  signInWithGoogle,
  signOut,
  supabaseBrowser,
  unionById,
  type Account,
} from "@/lib/client/sync";
import { Icon } from "@/components/icons";
import {
  detectInitialLang,
  LANG_STORAGE_KEY,
  t,
  type UILang,
} from "@/lib/i18n";
import type { AgentErrorCode, AgentEvent, MemoryItem } from "@/lib/agent/types";
import { clearBlobs, deleteBlobs, getBlobs, putBlobs } from "@/lib/client/blobStore";
import {
  AI_KEY_STORAGE,
  AI_MODEL_STORAGE,
  AI_THINKING_STORAGE,
  AI_WEBSEARCH_STORAGE,
  CHATS_KEY,
  downloadVideo,
  errorKey,
  imageIdsOf,
  imageRefsForApi,
  MEMORY_ON_STORAGE,
  MEMORY_STORAGE,
  messagesForApi,
  storableChats,
  displayed,
  versionOf,
  nameFromMemories,
  newConversation,
  afterSummary,
  visibleText,
  readChats,
  readMemories,
  readMemoryOn,
  readTheme,
  readThinking,
  readWebSearch,
  replyPatch,
  THEME_STORAGE,
  titleFrom,
  uid,
  upsertStep,
  type ApiOutMessage,
  type ApiReply,
  type Theme,
  type View,
} from "@/lib/client/chatState";



const SIDEBAR_STORAGE = "zamil.sidebarCollapsed";

export default function ZamilApp() {
  const [lang, setLang] = useState<UILang>(() => detectInitialLang());
  const [theme, setTheme] = useState<Theme>(() => readTheme());
  const [chats, setChats] = useState<ChatConversation[]>(() => readChats());
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [view, setView] = useState<View>("chat");
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Desktop sidebar collapsed state (persisted).
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(SIDEBAR_STORAGE) === "1";
    } catch {
      return false;
    }
  });
  // Whether the server has a shared key (null until known).
  const [serverKey, setServerKey] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [, setMode] = useState<"live" | "demo" | null>(null);
  // The AI key and model are server-side only (Vercel env); nothing is sent from here.
  const ai = { key: "", model: "" };
  const [thinking, setThinking] = useState<ThinkingLevel>(() => readThinking());
  const [webSearch, setWebSearch] = useState<boolean>(() => readWebSearch());
  const [memories, setMemories] = useState<MemoryItem[]>(() => readMemories());
  const [memoryOn, setMemoryOn] = useState<boolean>(() => readMemoryOn());
  const [projects, setProjects] = useState<Project[]>(() => readProjects());
  useEffect(() => saveProjects(projects), [projects]);

  /* ---------------- Account (Google via Supabase) + cloud sync ---------------- */
  const authAvailable = supabaseBrowser() !== null;
  const [account, setAccount] = useState<Account | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [syncReady, setSyncReady] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const syncedRef = useRef(new Map<string, number>());
  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) return;
    void sb.auth.getSession().then(({ data }) => {
      setAccount(accountOf(data.session?.user));
      setAuthChecked(true);
      // Drop the OAuth code/error from the address bar after the redirect.
      const url = new URL(window.location.href);
      if (url.searchParams.has("code") || url.searchParams.has("error")) {
        window.history.replaceState(null, "", url.pathname);
      }
    });
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => setAccount(accountOf(session?.user)));
    return () => sub.subscription.unsubscribe();
  }, []);
  // After sign-in: pull the cloud copy once and merge it with this device.
  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    void (async () => {
      try {
        const [remote, state] = await Promise.all([pullChats(), pullState()]);
        if (cancelled) return;
        for (const c of remote) syncedRef.current.set(c.id, c.updatedAt ?? 0);
        setChats((prev) => mergeChats(prev, remote));
        if (state) {
          setMemories((prev) => unionById(prev, state.memories));
          setProjects((prev) => unionById(prev, state.projects));
        }
        setSyncError(false);
        setSyncReady(true);
      } catch {
        if (!cancelled) setSyncError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [account?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Push changed chats (debounced; skips chats that are still streaming).
  useEffect(() => {
    if (!account || !syncReady) return;
    const timer = setTimeout(() => {
      const busy = new Set(chats.filter((c) => c.messages.some((m) => m.streaming)).map((c) => c.id));
      const changed = storableChats(chats).filter(
        (c) => c.messages.length > 0 && !busy.has(c.id) && (syncedRef.current.get(c.id) ?? -1) < (c.updatedAt ?? 0),
      );
      if (changed.length === 0) return;
      void pushChats(account.id, changed)
        .then((ids) => {
          for (const c of changed) if (ids.includes(c.id)) syncedRef.current.set(c.id, c.updatedAt ?? 0);
          setSyncError(false);
        })
        .catch(() => setSyncError(true));
    }, 2000);
    return () => clearTimeout(timer);
  }, [chats, account, syncReady]);
  // Push memories and projects (debounced).
  useEffect(() => {
    if (!account || !syncReady) return;
    const timer = setTimeout(() => {
      void pushState(account.id, memories, projects).catch(() => setSyncError(true));
    }, 2000);
    return () => clearTimeout(timer);
  }, [memories, projects, account, syncReady]);

  const signedIn = account !== null;
  // Private beta: is this account invited to use the AI? (null = not known yet)
  const [invited, setInvited] = useState<boolean | null>(null);
  const authHeader = useCallback(async (): Promise<Record<string, string>> => {
    const token = signedIn ? await accessToken() : null;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, [signedIn]);

  useEffect(() => {
    if (!account) return;
    let alive = true;
    void (async () => {
      try {
        const res = await fetch("/api/ai/usage", { method: "POST", headers: await authHeader() });
        const d = (await res.json()) as { allowed?: boolean };
        if (alive && res.ok) setInvited(d.allowed !== false);
      } catch {
        // Unknown: let the server decide per request.
      }
    })();
    return () => {
      alive = false;
    };
  }, [account, authHeader]);

  async function handleSignOut() {
    await signOut();
    setAccount(null);
    setInvited(null);
    setSyncReady(false);
    syncedRef.current.clear();
    // This device no longer keeps the account's data.
    void clearBlobs();
    savedImagesRef.current.clear();
    setChats([]);
    setActiveChatId(null);
    setMemories([]);
    setProjects([]);
  }
  const abortRef = useRef<AbortController | null>(null);
  const memoriesRef = useRef(memories);
  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);
  // Offline: show a banner and send the queued message once back online.
  const [online, setOnline] = useState(true);
  const [queued, setQueued] = useState(false);
  const queuedRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine && queuedRef.current) {
        const run = queuedRef.current;
        queuedRef.current = null;
        run();
      }
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const demoStopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE, collapsed ? "1" : "0");
    } catch {
      // Ignore storage errors.
    }
  }, [collapsed]);

  useEffect(() => {
    let alive = true;
    fetch("/api/ai/status", { method: "POST" })
      .then((r) => (r.ok ? (r.json() as Promise<{ serverKey?: boolean }>) : null))
      .then((d) => {
        if (alive && d) setServerKey(d.serverKey === true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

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
  const pendingSaveRef = useRef<Set<string>>(new Set());
  // Latest chats for async callbacks (a video can finish after its chat was deleted).
  const chatsRef = useRef<ChatConversation[]>(chats);
  useEffect(() => {
    chatsRef.current = chats;
  }, [chats]);
  useEffect(() => {
    const toSave: { id: string; url: string }[] = [];
    for (const c of chats) {
      for (const m of c.messages) {
        for (const i of m.images ?? []) {
          if (i.url.startsWith("data:") && !savedImagesRef.current.has(i.id) && !pendingSaveRef.current.has(i.id)) {
            toSave.push({ id: i.id, url: i.url });
          }
        }
        for (const a of m.attachments ?? []) {
          if (a.dataUrl && !savedImagesRef.current.has(a.id) && !pendingSaveRef.current.has(a.id)) {
            toSave.push({ id: a.id, url: a.dataUrl });
          }
          const textKey = `text:${a.id}`;
          if (a.text && !savedImagesRef.current.has(textKey) && !pendingSaveRef.current.has(textKey)) {
            toSave.push({ id: textKey, url: a.text });
          }
        }
      }
    }
    if (toSave.length > 0) {
      // Mark as saved only once the write succeeds, so a failed write
      // (storage full) is retried on the next change instead of lost.
      for (const e of toSave) pendingSaveRef.current.add(e.id);
      void putBlobs(toSave).then((ok) => {
        for (const e of toSave) {
          pendingSaveRef.current.delete(e.id);
          if (ok) savedImagesRef.current.add(e.id);
        }
      });
    }
    try {
      // Temporary chats are never written to storage.
      const stripped = storableChats(chats);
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

  // The AI key and model live on the server only: forget any key an older version stored here.
  useEffect(() => {
    try {
      localStorage.removeItem(AI_KEY_STORAGE);
      localStorage.removeItem(AI_MODEL_STORAGE);
    } catch {
      // Ignore storage errors.
    }
  }, []);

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

  /** Delete stored blobs of dropped messages, except ones still in use. */
  function dropBlobsOf(dropped: ChatMessage[], keptMsgs: ChatMessage[]) {
    const wrap = (messages: ChatMessage[]): ChatConversation[] => [{ id: "", title: "", messages, createdAt: 0, updatedAt: 0 }];
    const keep = new Set(imageIdsOf(wrap(keptMsgs)));
    const ids = imageIdsOf(wrap(dropped)).filter((k) => !keep.has(k));
    for (const k of ids) savedImagesRef.current.delete(k);
    void deleteBlobs(ids);
  }

  function deleteChat(id: string) {
    if (account) {
      syncedRef.current.delete(id);
      void deleteRemoteChats(account.id, [id]);
    }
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
        const snapshot = visibleText(text);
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
      } else if (event.type === "video" && event.video.url?.startsWith("https://")) {
        // Stored in Supabase: play it straight from storage.
        const video = event.video;
        updateAgentMessage(chatId, agentId, (m) => ({
          videos: [...(m.videos ?? []).filter((v) => v.id !== video.id), video],
          pendingVideos: (m.pendingVideos ?? []).filter((p) => p.id !== video.id),
        }));
      } else if (event.type === "video") {
        const video = event.video;
        void downloadVideo(video.id, apiKeyForTurn).then((blob) => {
          const chatAlive = chatsRef.current.some((c) => c.id === chatId && c.messages.some((m) => m.id === agentId));
          if (blob && chatAlive) void putBlobs([{ id: `video:${video.id}`, url: blob }]);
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
        const forgotten = change.action === "forgot" ? memoriesRef.current.find((x) => x.id === change.id)?.text : undefined;
        updateAgentMessage(chatId, agentId, (m) => ({
          memoryNotes: [
            ...(m.memoryNotes ?? []),
            change.action === "saved"
              ? { action: "saved" as const, text: change.item.text }
              : { action: "forgot" as const, text: forgotten ?? "" },
          ],
        }));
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
        const summary = event.reply.summary;
        if (summary) {
          setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, summary } : c)));
        }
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
    opts: { regenerate?: boolean; toolHint?: ToolHint; rewrite?: Rewrite; previous?: string; versions?: ReplyVersion[] } = {},
  ) {
    const agentId = uid();
    const apiKey = aiOverride?.apiKey ?? ai.key;
    const model = aiOverride?.model ?? ai.model;
    updateChatMessages(chatId, (msgs) => [
      ...msgs,
      {
        id: agentId,
        role: "agent",
        text: "",
        streaming: true,
        createdAt: Date.now(),
        ...(opts.versions?.length ? { versions: opts.versions.slice(-9) } : {}),
      },
    ]);
    const controller = new AbortController();
    abortRef.current = controller;
    setSending(true);
    const chatSummary = chats.find((c) => c.id === chatId)?.summary;
    const isTemp = chats.find((c) => c.id === chatId)?.temporary === true;
    const projectId = chats.find((c) => c.id === chatId)?.projectId;
    const project = projectForApi(projects.find((p) => p.id === projectId));
    const fail = (code?: AgentErrorCode) =>
      updateAgentMessage(chatId, agentId, (m) => ({
        text: m.text && m.text.trim() !== "" ? `${m.text}\n\n⚠️ ${t(lang, errorKey(code))}` : t(lang, errorKey(code)),
        error: true,
        pendingVideos: undefined,
      }));
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({
          messages: afterSummary(historyForApi, chatSummary),
          ...(chatSummary ? { summary: chatSummary.text } : {}),
          chatId,
          ...(opts.regenerate ? { regenerate: true } : {}),
          ...(opts.toolHint ? { toolHint: opts.toolHint } : {}),
          ...(project ? { project } : {}),
          ...(opts.rewrite ? { rewrite: opts.rewrite, previous: opts.previous } : {}),
          imageRefs: imageRefsForApi(chats.find((c) => c.id === chatId)?.messages ?? []),
          ...(apiKey ? { apiKey } : {}),
          ...(model ? { model } : {}),
          thinking,
          webSearch,
          memory: memoryOn && !isTemp,
          ...(memoryOn && !isTemp ? { memories } : {}),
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
        const data = (await res.json().catch(() => ({}))) as { error?: string; tier?: string; limit?: number };
        if (data.error === "not_invited") {
          setInvited(false);
          updateAgentMessage(chatId, agentId, { text: t(lang, "betaBody"), error: true, quota: "user" });
          return;
        }
        if (data.error === "auth_required") {
          updateAgentMessage(chatId, agentId, { text: t(lang, "authExpired"), error: true, quota: "guest" });
          return;
        }
        if (data.error === "quota_exceeded") {
          const key = data.tier === "pro" ? "quotaPro" : data.tier === "user" ? "quotaUser" : "quotaGuest";
          updateAgentMessage(chatId, agentId, {
            text: t(lang, key).replace("{n}", String(data.limit ?? "")),
            error: true,
            quota: data.tier === "pro" ? "pro" : data.tier === "user" ? "user" : "guest",
          });
          return;
        }
        fail(
          res.status === 429
            ? "rate_limited"
            : res.status === 413
              ? "too_large"
              : (data.error as AgentErrorCode | undefined),
        );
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
    toolHint?: ToolHint,
  ) {
    if (sending) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      queuedRef.current = () => void sendMessage(text, aiOverride, attachments, toolHint);
      setQueued(true);
      return;
    }
    setQueued(false);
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
    await executeTurn(targetId, historyForApi, aiOverride, { toolHint });
  }

  /** Toggle "temporary" on the current empty chat (not saved, no memory). */
  function toggleTemporary() {
    if (activeChat && activeChat.messages.length === 0) {
      setChats((prev) => prev.map((c) => (c.id === activeChat.id ? { ...c, temporary: !c.temporary } : c)));
      return;
    }
    const chat = { ...newConversation(), temporary: true };
    setChats((prev) => [chat, ...prev]);
    setActiveChatId(chat.id);
    setView("chat");
  }

  /** Show another version of a reply (index into versions; the last index = latest). */
  function selectVersion(messageId: string, index: number) {
    if (!activeChatId) return;
    updateChatMessages(activeChatId, (msgs) =>
      msgs.map((m) =>
        m.id === messageId && m.versions ? { ...m, versionView: index >= m.versions.length ? undefined : index } : m,
      ),
    );
  }

  /** Create a read-only share link for the current chat (text + stored media). */
  async function shareChat(): Promise<string | null> {
    if (!activeChat) return null;
    const messages = activeChat.messages.map(displayed).map((m) => ({
      role: m.role,
      text: m.role === "agent" ? visibleText(m.text ?? "") : (m.text ?? ""),
      images: (m.images ?? []).filter((i) => i.url.startsWith("https://")).map((i) => ({ url: i.url, prompt: i.prompt })),
      files: (m.files ?? []).filter((f) => f.url).map((f) => ({ name: f.name, url: f.url })),
    }));
    try {
      const res = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: activeChat.title, messages }),
      });
      const data = (await res.json()) as { url?: string };
      return res.ok && data.url ? data.url : null;
    } catch {
      return null;
    }
  }

  function upsertProject(p: Project) {
    setProjects((prev) => (prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? p : x)) : [p, ...prev]));
  }

  function deleteProject(id: string) {
    setProjects((prev) => prev.filter((p) => p.id !== id));
    setChats((prev) => prev.map((c) => (c.projectId === id ? { ...c, projectId: undefined } : c)));
  }

  function newChatInProject(projectId: string) {
    const chat = { ...newConversation(), projectId };
    setChats((prev) => [chat, ...prev]);
    setActiveChatId(chat.id);
    setView("chat");
    setDrawerOpen(false);
  }

  function renameChat(id: string, title: string) {
    const clean = title.trim().slice(0, 80);
    if (!clean) return;
    setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title: clean, updatedAt: Date.now() } : c)));
  }

  function togglePin(id: string) {
    setChats((prev) => prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned, updatedAt: Date.now() } : c)));
  }

  function go(next: View) {
    setView(next);
    setDrawerOpen(false);
  }

  /** Stop the current reply: aborts the stream (or the demo reveal) and
   * keeps the partial text already shown. */
  function stopSending() {
    if (demoStopRef.current) demoStopRef.current();
    abortRef.current?.abort();
  }

  /** Regenerate an agent reply: drop it and re-run the same user turn. */
  async function regenerateMessage(agentId: string, rewrite?: Rewrite) {
    if (sending || !activeChatId) return;
    const chat = chats.find((c) => c.id === activeChatId);
    if (!chat) return;
    const idx = chat.messages.findIndex((m) => m.id === agentId);
    if (idx <= 0) return;
    let userIdx = idx - 1;
    while (userIdx >= 0 && chat.messages[userIdx].role !== "user") userIdx -= 1;
    if (userIdx < 0) return;
    const kept = chat.messages.slice(0, userIdx + 1);
    const old = chat.messages[idx];
    const previous = displayed(old).text;
    // Keep the old answer (and its older versions) so the user can switch back.
    const { versions: oldVersions, versionView: _vv, ...oldLatest } = old;
    void _vv;
    const versions = old.text || old.images?.length || old.files?.length ? [...(oldVersions ?? []), versionOf(oldLatest as ChatMessage)] : oldVersions;
    dropBlobsOf(chat.messages.slice(userIdx + 1), kept);
    setChats((prev) =>
      prev.map((c) =>
        c.id === activeChatId ? { ...c, messages: kept, updatedAt: Date.now() } : c,
      ),
    );
    await executeTurn(
      activeChatId,
      messagesForApi(kept),
      undefined,
      rewrite ? { rewrite, previous, regenerate: rewrite === "smarter", versions } : { regenerate: true, versions },
    );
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
    // The edited message keeps its attachments (photos, documents).
    const original = chat.messages[idx];
    const userMsg: ChatMessage = {
      id: uid(),
      role: "user",
      text,
      createdAt: Date.now(),
      ...(original.attachments?.length ? { attachments: original.attachments } : {}),
    };
    dropBlobsOf(chat.messages.slice(idx), [...kept, userMsg]);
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
    if (account) {
      syncedRef.current.clear();
      void deleteRemoteChats(account.id);
    }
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

  const needsKey = !ai.key && serverKey === false;
  const userName = memoryOn ? nameFromMemories(memories) : undefined;
  const headerTitle =
    view === "settings" ? t(lang, "settings") : view === "library" ? t(lang, "library") : view === "projects" ? t(lang, "projects") : activeChat && activeChat.messages.length > 0 ? activeChat.title : "";

  return (
    <div className="flex h-dvh bg-white dark:bg-black">
      <Sidebar
        lang={lang}
        open={drawerOpen}
        collapsed={collapsed}
        view={view}
        chats={chats}
        activeChatId={activeChatId}
        onClose={() => setDrawerOpen(false)}
        onToggleCollapsed={() => setCollapsed((v) => !v)}
        onNewChat={newChat}
        onSelectChat={selectChat}
        onDeleteChat={deleteChat}
        onRenameChat={renameChat}
        onTogglePin={togglePin}
        onGo={go}
        sections={{ library: true, projects: true }}
        account={account}
        authAvailable={authAvailable}
        syncError={syncError}
        onSignIn={() => void signInWithGoogle()}
        onSignOut={() => void handleSignOut()}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-1 bg-white px-2 dark:bg-black sm:px-3">
          {/* Menu: always on mobile; on desktop only while the sidebar is collapsed. */}
          <button
            type="button"
            onClick={() => (window.matchMedia("(min-width: 1024px)").matches ? setCollapsed(false) : setDrawerOpen(true))}
            aria-label={t(lang, collapsed ? "showSidebar" : "menu")}
            className={`flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-neutral-100 dark:hover:bg-neutral-900 ${collapsed ? "" : "lg:hidden"}`}
          >
            <Icon name={collapsed ? "sidebar" : "menu"} className="h-5 w-5" />
          </button>
          {view === "chat" && activeChat?.projectId && (
            <button
              type="button"
              onClick={() => go("projects")}
              className="flex h-8 max-w-[40%] shrink-0 items-center gap-1 rounded-full bg-neutral-100 px-2.5 text-xs font-semibold dark:bg-neutral-900"
            >
              <Icon name="folder" className="h-3.5 w-3.5 shrink-0" />
              <span dir="auto" className="truncate">{projects.find((p) => p.id === activeChat.projectId)?.name}</span>
            </button>
          )}
          {headerTitle ? (
            <h1 dir="auto" className="min-w-0 flex-1 truncate px-1 text-[15px] font-semibold">
              {headerTitle}
            </h1>
          ) : (
            <span className={`flex-1 px-1 font-display text-[24px] font-semibold leading-none tracking-tight ${collapsed ? "" : "lg:invisible"}`}>
              Zamil
            </span>
          )}
          {view === "chat" && (!activeChat || activeChat.messages.length === 0) && (
            <button
              type="button"
              onClick={toggleTemporary}
              aria-pressed={activeChat?.temporary === true}
              title={`${t(lang, "tempChat")} — ${t(lang, "tempChatHint")}`}
              className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${
                activeChat?.temporary
                  ? "bg-black text-white dark:bg-white dark:text-black"
                  : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-900"
              }`}
            >
              <Icon name="clock" className="h-4 w-4" />
              <span className="hidden sm:inline">{t(lang, "tempChat")}</span>
            </button>
          )}
          {view === "chat" && activeChat && activeChat.messages.length > 0 && !activeChat.temporary && !sending && (
            <ShareButton lang={lang} onShare={shareChat} />
          )}
          <button
            type="button"
            onClick={newChat}
            aria-label={t(lang, "newChat")}
            title={t(lang, "newChat")}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:bg-neutral-100 dark:hover:bg-neutral-900"
          >
            <Icon name="pen" className="h-5 w-5" />
          </button>
        </header>

        {(!online || queued) && (
          <div role="status" className="flex shrink-0 items-center justify-center gap-2 bg-neutral-100 px-4 py-2 text-[13px] font-medium dark:bg-neutral-900">
            <Icon name="wifi-off" className="h-4 w-4" />
            {queued ? t(lang, "queued") : t(lang, "offlineBanner")}
          </div>
        )}
        {activeChat?.temporary && view === "chat" && (
          <p className="shrink-0 text-center text-xs text-neutral-500 dark:text-neutral-400">{t(lang, "tempChatHint")}</p>
        )}
        <main className="min-h-0 flex-1 bg-white dark:bg-black">
          {authAvailable && !account && view !== "settings" ? (
            authChecked ? <SignInGate lang={lang} onSignIn={() => void signInWithGoogle()} /> : null
          ) : account && invited === false && view !== "settings" ? (
            <PrivateBeta lang={lang} email={account.email} onSignOut={() => void handleSignOut()} />
          ) : view === "chat" ? (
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
              onRegenerate={(id) => void regenerateMessage(id)}
              onRewrite={(id, kind) => void regenerateMessage(id, kind)}
              onSelectVersion={selectVersion}
              onEditMessage={editMessage}
              onFeedback={setFeedback}
              needsKey={needsKey}
              userName={userName}
              onOpenSettings={() => go("settings")}
              onSignIn={authAvailable && !account ? () => void signInWithGoogle() : undefined}
            />
          ) : view === "projects" ? (
            <div className="h-full overflow-y-auto bg-white pt-4 dark:bg-black">
              <ProjectsView
                lang={lang}
                projects={projects}
                chats={chats}
                onChange={upsertProject}
                onDelete={deleteProject}
                onNewChat={newChatInProject}
                onOpenChat={selectChat}
              />
            </div>
          ) : view === "library" ? (
            <div className="h-full overflow-y-auto bg-white pt-4 dark:bg-black">
              <LibraryView lang={lang} chats={chats} onOpenChat={selectChat} />
            </div>
          ) : (
            <div className="h-full overflow-y-auto bg-white pt-4 dark:bg-black">
              <SettingsView
                lang={lang}
                thinking={thinking}
                onSetThinking={setThinkingAndPersist}
                webSearch={webSearch}
                onToggleWebSearch={toggleWebSearch}
                onClearHistory={clearHistory}
                onSetLang={setLangAndClose}
                theme={theme}
                onSetTheme={setTheme}
                memoryOn={memoryOn}
                onToggleMemory={() => setMemoryOn((v) => !v)}
                memories={memories}
                onDeleteMemory={(id) => setMemories((prev) => prev.filter((m) => m.id !== id))}
                extra={<UsageCard lang={lang} authHeader={authHeader} ownKey={false} />}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
