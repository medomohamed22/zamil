"use client";

import { toast } from "@/lib/client/toast";
import { addChatAll, addTombs, chatIsDead, loadTombs, mergeTombs, saveTombs, withoutDead } from "@/lib/client/tombstones";
import { fetchMe } from "@/lib/client/me";
import { OwnerNote, type Note } from "./OwnerNote";
import { Toaster } from "@/components/Toaster";
import { ApprovalSheet } from "@/components/ApprovalSheet";
import { ConnectorsCard } from "@/components/ConnectorsCard";
import { mergeMemories } from "@/lib/agent/memoryItem";
import { applyMemoryOps, applyTidy, fetchMemoryOps, memoriesFor, readTidy, requestTidy, saveTidy, tidyDue, undoTidy, type TidyReport } from "@/lib/client/memory";
import Link from "next/link";
import { isAdminUsername } from "@/lib/admin";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  Attachment,
  ChatConversation,
  ChatMessage,
} from "@/lib/agents";
import { ChatPanel } from "@/components/ChatPanel";
import { Sidebar } from "@/components/Sidebar";
import type { ToolHint } from "@/components/ToolMenu";
import { TasksView } from "@/components/TasksView";
import { AssistantsView } from "@/components/AssistantsView";
import { piAuthHeader } from "@/lib/client/pi";
import { track } from "@/lib/client/track";
import type { AssistantRow } from "@/lib/assistants";
import type { SpaceCard } from "@/lib/agent/types";
import { SpaceView } from "@/components/SpaceView";
import { spaceTarget } from "@/components/SpaceCards";
import { Welcome } from "@/components/Welcome";
import { welcomeKey } from "@/lib/welcome";
import { SkillSheet } from "@/components/SkillForm";
import { desktop, openFolders } from "@/lib/client/desktop";
import { canUseStudio, setMediaIds } from "@/lib/client/studio";
import { isMedia } from "@/lib/studioFile";
import { answerClientTool, canRunPython } from "@/lib/client/python";
import { deviceTz, hasNewResults, learningRests, restLearning, markTasksSeen, taskApi, TaskError, taskErrorText, taskPatch, type SkillRow, type TaskFull, type TaskOverview } from "@/lib/client/tasks";
import type { ReplyVersion } from "@/lib/agents";
import { ShareButton } from "@/components/ShareButton";
import type { Rewrite } from "@/lib/agent/request";
import dynamic from "next/dynamic";
// Screens opened on demand load as separate chunks (smaller first load on phones).
const SettingsView = dynamic(() => import("@/components/SettingsView").then((m) => m.SettingsView));
const LibraryView = dynamic(() => import("@/components/LibraryView").then((m) => m.LibraryView));
const ProjectsView = dynamic(() => import("@/components/ProjectsView").then((m) => m.ProjectsView));
import { PlansCard } from "@/components/PlansCard";
import { UsageRing } from "@/components/UsageRing";
import type { ProducedImage } from "@/lib/agent/types";
import type { TouchJob } from "@/components/TouchEdit";
import type { Version } from "@/lib/versions";
import { ChatMemory } from "@/components/ChatMemory";
import { BetaBar, BetaCard, BETA_STOP, chosenModel } from "@/components/BetaBar";
import { SitesCard } from "@/components/SiteCards";
import { siteCall } from "@/lib/client/sites";
import { BetaSignIn } from "@/components/BetaSignIn";
import { isBeta } from "@/lib/edition";
import { SignInGate } from "@/components/SignInGate";
import { projectForApi, readProjects, saveProjects, type Project } from "@/lib/client/projects";
import {
  accessToken,
  currentAccount,
  deleteRemoteChats,
  mergeChats,
  pullAll,
  pushChats,
  rememberSynced,
  loadSyncedMarks,
  saveSyncedMarks,
  forgetSynced,
  pushState,
  signOut,
  unionById,
  type Account,
} from "@/lib/client/sync";
import { saveLang } from "@/lib/client/saveLang";
import { clearSession, inPiBrowser, signInInPiBrowser, signInWithPiRedirect } from "@/lib/client/pi";
import { Icon } from "@/components/icons";
import { LANG_STORAGE_KEY,
  detectInitialLang,
  t,
  type UILang,
} from "@/lib/i18n";
import type { AgentErrorCode, AgentEvent, MemoryItem, PendingApproval } from "@/lib/agent/types";
import { clearBlobs, deleteBlobs, getBlobs, putBlobs } from "@/lib/client/blobStore";
import {
  AI_KEY_STORAGE,
  AI_MODEL_STORAGE,
  CHATS_KEY,
  downloadVideo,
  errorKey,
  imageIdsOf,
  fileRefsForApi,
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
  const [memories, setMemories] = useState<MemoryItem[]>(() => readMemories());
  const [memoryOn, setMemoryOn] = useState<boolean>(() => readMemoryOn());
  const [projects, setProjects] = useState<Project[]>(() => readProjects());
  useEffect(() => saveProjects(projects), [projects]);

  /* ---------------- Account (Pi Network) + cloud sync ---------------- */
  const authAvailable = true;
  const [account, setAccount] = useState<Account | null>(() => currentAccount());
  const [authChecked, setAuthChecked] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState("");
  const [syncReady, setSyncReady] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const syncedRef = useRef(new Map<string, number>());
  // Bumped when chats are deleted, so tombstones go up with the next state save (see tombstones.ts).
  const [tombTick, setTombTick] = useState(0);
  const isPi = inPiBrowser();

  async function startSignIn() {
    // The sign-in form is what the chat shows when signed out.
    if (isBeta()) return setView("chat");
    setSignInError("");
    setSigningIn(true);
    try {
      if (inPiBrowser()) {
        const user = await signInInPiBrowser();
        setAccount({ id: user.uid, name: user.username });
      } else {
        const err = await signInWithPiRedirect();
        if (err) setSignInError(err);
      }
    } catch (e) {
      setSignInError(e instanceof Error ? e.message : "failed");
    } finally {
      setSigningIn(false);
    }
  }

  // In Pi Browser, refresh the Pi session on every visit (Pi's recommended flow:
  // it also surfaces unfinished payments). Elsewhere, the stored session is used.
  useEffect(() => {
    let alive = true;
    void (async () => {
      if (inPiBrowser()) {
        try {
          const user = await signInInPiBrowser();
          if (alive) setAccount({ id: user.uid, name: user.username });
        } catch {
          // The user can tap "Sign in with Pi" again.
        }
      }
      if (alive) setAuthChecked(true);
    })();
    return () => {
      alive = false;
    };
  }, []);
  // After sign-in: pull the cloud copy once and merge it with this device.
  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    void (async () => {
      try {
        const { chats: remote, state } = await pullAll();
        if (cancelled) return;
        // Deletions from this device and from the cloud: deleted things stay deleted everywhere.
        const tombs = state ? mergeTombs(loadTombs(account.id), state.deleted) : loadTombs(account.id);
        saveTombs(account.id, tombs);
        // What earlier sessions already uploaded, then what the cloud just sent.
        for (const [id, at] of loadSyncedMarks(account.id)) if (!syncedRef.current.has(id)) syncedRef.current.set(id, at);
        for (const c of remote) syncedRef.current.set(c.id, c.updatedAt ?? 0);
        saveSyncedMarks(account.id, syncedRef.current);
        rememberSynced(remote);
        const alive = (c: ChatConversation) => !chatIsDead(tombs, c);
        setChats((prev) => mergeChats(prev.filter(alive), remote.filter(alive)));
        setMemories((prev) => withoutDead(mergeMemories(prev, state?.memories ?? []), tombs.memory));
        setProjects((prev) => withoutDead(unionById(prev, state?.projects ?? []), tombs.project));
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
  // Push changed chats: debounced (6 s, only changed messages are sent), and
  // right away when the page is hidden or closed. Skips chats still streaming.
  const flushChatsRef = useRef<(keepalive: boolean) => void>(() => {});
  flushChatsRef.current = (keepalive: boolean) => {
    if (!account || !syncReady) return;
    const busy = new Set(chats.filter((c) => c.messages.some((m) => m.streaming)).map((c) => c.id));
    const changed = storableChats(chats).filter(
      (c) => c.messages.length > 0 && !busy.has(c.id) && (syncedRef.current.get(c.id) ?? -1) < (c.updatedAt ?? 0),
    );
    if (changed.length === 0) return;
    for (const c of changed) syncedRef.current.set(c.id, c.updatedAt ?? 0);
    void pushChats(account.id, changed, { keepalive })
      .then(() => {
        setSyncError(false);
        saveSyncedMarks(account.id, syncedRef.current);
      })
      .catch(() => {
        // Try these again on the next change.
        for (const c of changed) syncedRef.current.delete(c.id);
        setSyncError(true);
      });
  };
  useEffect(() => {
    if (!account || !syncReady) return;
    const timer = setTimeout(() => flushChatsRef.current(false), 6000);
    return () => clearTimeout(timer);
  }, [chats, account, syncReady]);
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flushChatsRef.current(true);
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, []);
  // Push memories and projects (debounced).
  useEffect(() => {
    if (!account || !syncReady) return;
    const timer = setTimeout(() => {
      void pushState(account.id, memories, projects, loadTombs(account.id))
        .then((merged) => {
          if (merged) saveTombs(account.id, mergeTombs(loadTombs(account.id), merged));
        })
        .catch(() => setSyncError(true));
    }, 2000);
    return () => clearTimeout(timer);
  }, [memories, projects, account, syncReady, tombTick]);
  // Memories and projects that disappear (deleted by the user, by auto-memory or
  // with their project) are remembered as deleted, so the cloud copy can't bring them back.
  const seenIdsRef = useRef<{ memory: Set<string>; project: Set<string> } | null>(null);
  useEffect(() => {
    if (!account || !syncReady) {
      seenIdsRef.current = null;
      return;
    }
    const now = { memory: new Set(memories.map((m) => m.id)), project: new Set(projects.map((p) => p.id)) };
    const before = seenIdsRef.current;
    seenIdsRef.current = now;
    if (!before) return;
    const gone = (kind: "memory" | "project") => [...before[kind]].filter((id) => !now[kind].has(id));
    const goneMem = gone("memory");
    const goneProj = gone("project");
    if (goneMem.length) addTombs(account.id, "memory", goneMem);
    if (goneProj.length) addTombs(account.id, "project", goneProj);
  }, [memories, projects, account, syncReady]);

  // First visit: ask what Zamil is for. Waits for the cloud copy, so someone who
  // only changed phones isn't treated as new.
  const accountId = account?.id;
  const isEmpty = !chats.some((c) => c.messages.length > 0) && memories.length === 0;
  const [welcomed, setWelcomed] = useState(true);
  useEffect(() => {
    // Read from this device after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWelcomed(!accountId || localStorage.getItem(welcomeKey(accountId)) !== null);
  }, [accountId]);
  const endWelcome = useCallback(() => {
    setWelcomed(true);
    try {
      if (accountId) localStorage.setItem(welcomeKey(accountId), "1");
    } catch {
      // Private mode: it is asked again next time.
    }
  }, [accountId]);
  useEffect(() => {
    // Someone with chats (or who just wrote their own message) doesn't need it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!welcomed && !isEmpty) endWelcome();
  }, [welcomed, isEmpty, endWelcome]);
  const showWelcome = Boolean(accountId) && !welcomed && isEmpty && !syncError;

  const signedIn = account !== null;
  // Bumped when a reply finishes, so the usage ring refreshes.
  const [usageTick, setUsageTick] = useState(0);
  // Free trial: the message box has a length limit (the server enforces it too).
  const [trialChars, setTrialChars] = useState<number | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  useEffect(() => {
    // Refresh usage after each finished reply.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!sending) setUsageTick((n) => n + 1);
  }, [sending]);
  const authHeader = useCallback(async (): Promise<Record<string, string>> => {
    const token = signedIn ? await accessToken() : null;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, [signedIn]);

  async function handleSignOut() {
    signOut();
    setAccount(null);
    setSyncReady(false);
    syncedRef.current.clear();
    forgetSynced();
    // This device no longer keeps the account's data.
    void clearBlobs();
    savedImagesRef.current.clear();
    setChats([]);
    setActiveChatId(null);
    setMemories([]);
    noteTidy(null);
    setProjects([]);
  }
  /** After the account is deleted: nothing of it stays in this browser (only the language and theme). */
  async function emptyDevice() {
    abortRef.current?.abort();
    await clearBlobs();
    await handleSignOut();
    try {
      for (const k of Object.keys(localStorage)) if (/^zamil/.test(k) && k !== LANG_STORAGE_KEY && k !== THEME_STORAGE) localStorage.removeItem(k);
    } catch {
      // Storage unavailable: nothing was kept.
    }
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
    saveLang(lang);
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
    // Which attached video or sound a file name means (Zamil Studio).
    setMediaIds(() => new Map(chatsRef.current.flatMap((c) => c.messages.flatMap((m) => (m.attachments ?? []).filter(isMedia).map((a) => [a.name, a.id] as const)))));
  }, []);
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
    // While a reply streams, chats change many times a second: save once it ends
    // (or when the page is hidden), not on every frame.
    if (chats.some((c) => c.messages.some((m) => m.streaming))) return;
    saveChatsNow(chats);
  }, [chats]);
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") saveChatsNow(chatsRef.current);
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, []);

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
                    if (a.mime.startsWith("image/") || isMedia(a)) {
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
  // The oldest approval card still waiting in the open chat (shown as a bottom sheet).
  const pendingApproval = (() => {
    if (view !== "chat" || !activeChat) return null;
    for (const m of activeChat.messages) {
      // An old card (the server has already expired it) no longer blocks the screen.
      const card = m.approvals?.find((a) => a.status === "pending" && (!a.at || Date.now() - a.at < 30 * 60_000));
      if (card) return { chatId: activeChat.id, msgId: m.id, card };
    }
    return null;
  })();
  const messages: ChatMessage[] = activeChat?.messages ?? [];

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
      const at = Date.now();
      addTombs(account.id, "chat", [id], at);
      setTombTick((n) => n + 1);
      void deleteRemoteChats(account.id, [id], at);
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
    // Smooth typing: text arrives in bursts; reveal it a few characters per
    // frame (faster when far behind) instead of jumping a chunk at a time.
    let shown = 0;
    let raf = 0;
    const pump = () => {
      raf = 0;
      const target = visibleText(text);
      if (shown >= target.length) {
        if (shown > target.length) shown = target.length;
        return;
      }
      let next = Math.min(target.length, shown + Math.max(2, Math.ceil((target.length - shown) / 10)));
      // Don't split a surrogate pair (emoji).
      const code = target.charCodeAt(next - 1);
      if (code >= 0xd800 && code <= 0xdbff && next < target.length) next += 1;
      shown = next;
      updateAgentMessage(chatId, agentId, { text: target.slice(0, shown) });
      if (shown < target.length) raf = requestAnimationFrame(pump);
    };
    const flush = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      shown = visibleText(text).length;
    };
    const handle = (event: AgentEvent) => {
      if (event.type === "delta") {
        text += event.text;
        if (!raf) raf = requestAnimationFrame(pump);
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
      } else if (event.type === "steered") {
        const left = [...event.texts];
        updateAgentMessage(chatId, agentId, (m) => ({
          added: m.added?.map((a) => {
            const i = a.ok ? -1 : left.indexOf(a.text);
            if (i < 0) return a;
            left.splice(i, 1);
            return { ...a, ok: true };
          }),
        }));
      } else if (event.type === "client_tool") {
        const attached = chatsRef.current.find((c) => c.id === chatId)?.messages.flatMap((m) => m.attachments ?? []) ?? [];
        void answerClientTool(event, attached);
      } else if (event.type === "approval") {
        const card = { ...event.approval, at: Date.now() };
        updateAgentMessage(chatId, agentId, (m) => ({ approvals: [...(m.approvals ?? []).filter((a) => a.id !== card.id), card] }));
      } else if (event.type === "trail") {
        updateAgentMessage(chatId, agentId, (m) => ({ trail: [...(m.trail ?? []), event.text].slice(-6) }));
      } else if (event.type === "site") {
        const card = event.site;
        updateAgentMessage(chatId, agentId, (m) => ({ sites: [...(m.sites ?? []).filter((x) => x.id !== card.id), card] }));
      } else if (event.type === "memory") {
        const change = event.change;
        if (change.action === "forgot") dropPortrait();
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
        flush();
        setMode("live");
        updateAgentMessage(chatId, agentId, (m) => {
          const patch = replyPatch(event.reply);
          if (patch.learn?.type === "new" && learningRests()) patch.learn = undefined;
          // Videos arrive by their own event and download separately: keep those.
          return { ...patch, videos: m.videos ?? patch.videos };
        });
        const summary = event.reply.summary;
        const groups = event.reply.toolGroups;
        const context = event.reply.context;
        if (summary || groups?.length || context) {
          setChats((prev) =>
            prev.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    ...(summary ? { summary, compactNext: undefined } : {}),
                    ...(context ? { context } : {}),
                    // Newest last, at most 4: the groups this chat keeps loaded.
                    ...(groups?.length ? { toolGroups: [...(c.toolGroups ?? []).filter((g) => !groups.includes(g)), ...groups].slice(-4) } : {}),
                  }
                : c,
            ),
          );
        }
        done = true;
      } else if (event.type === "error") {
        throw Object.assign(new Error(event.message), { code: event.code });
      }
    };
    try {
      for (;;) {
        // Nothing for 2 minutes (even long tools report progress sooner): the connection is gone.
        let idle = 0;
        const { done: readerDone, value } = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => {
            idle = window.setTimeout(() => reject(Object.assign(new Error("stalled"), { code: "upstream_error" })), 120_000);
          }),
        ]).finally(() => window.clearTimeout(idle));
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
    } catch (err) {
      void reader.cancel().catch(() => {});
      throw err;
    } finally {
      // Stream ended (or was cut/stopped): show everything that arrived.
      if (!done) {
        flush();
        if (text) updateAgentMessage(chatId, agentId, { text: visibleText(text) });
      }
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

  useEffect(() => {
    if (!account) return;
    let alive = true;
    void (async () => {
      const me = await fetchMe<{ user?: { tier?: string; extra_messages?: number }; trialInputChars?: number; note?: Note | null }>(await authHeader());
      if (alive) setNote(me?.note ?? null);
      if (alive) setTrialChars(me?.user?.tier === "free" && !me.user.extra_messages ? (me.trialInputChars ?? 500) : null);
    })();
    return () => {
      alive = false;
    };
  }, [account, usageTick, authHeader]);

  /** The user's answer on an approval card: the server runs the action only on Approve. */
  async function decideApproval(chatId: string, msgId: string, id: string, approve: boolean, always = false) {
    const set = (patch: Partial<PendingApproval>) =>
      updateAgentMessage(chatId, msgId, (m) => ({ approvals: (m.approvals ?? []).map((a) => (a.id === id ? { ...a, ...patch } : a)) }));
    if (chats.find((c) => c.id === chatId)?.messages.find((m) => m.id === msgId)?.approvals?.find((a) => a.id === id)?.site) {
      try {
        const d = await siteCall<{ status: PendingApproval["status"]; result?: string; images?: ChatMessage["images"]; go?: boolean }>({ op: "decide", id, approve, always });
        set({ status: d.status, ...(d.result ? { result: d.result } : {}) });
        if (d.images?.length) updateAgentMessage(chatId, msgId, (m) => ({ images: [...(m.images ?? []), ...d.images!] }));
        // The model goes on with what the site answered.
        if (d.go) setGoOn({ chatId, id });
      } catch {
        set({ status: "failed" });
      }
      return;
    }
    try {
      const res = await fetch("/api/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ op: "approval", id, decision: approve ? "approve" : "deny" }),
        signal: AbortSignal.timeout(90_000),
      });
      const d = (await res.json().catch(() => ({}))) as { status?: PendingApproval["status"]; result?: string };
      set({ status: d.status ?? "failed", ...(d.result ? { result: d.result } : {}) });
    } catch {
      set({ status: "failed" });
    }
  }

  /** Automatic memory: after a reply, let Zamil note lasting facts about the
   *  user (or the project). Silent; a small note shows under the reply. */
  async function autoMemory(chatId: string, agentId: string) {
    const chat = chatsRef.current.find((c) => c.id === chatId);
    if (!chat) return;
    const i = chat.messages.findIndex((m) => m.id === agentId);
    const reply = chat.messages[i];
    const user = chat.messages.slice(0, i).reverse().find((m) => m.role === "user");
    if (!reply?.text || reply.error || !user?.text) return;
    const project = projects.find((p) => p.id === chat.projectId);
    const userTurns = chat.messages.filter((m) => m.role === "user").length;
    const ops = await fetchMemoryOps(await authHeader(), {
      user: user.text,
      assistant: reply.text,
      memories: memoriesFor(memoriesRef.current, chat.projectId),
      ...(project ? { project: { name: project.name } } : {}),
      // Now and then, look even without an obvious cue.
      force: userTurns % 6 === 0,
    });
    if (ops?.remove.length) dropPortrait();
    if (!ops || ops.add.length + ops.update.length + ops.remove.length === 0) return;
    const { memories: next, notes } = applyMemoryOps(memoriesRef.current, ops, chat.projectId);
    memoriesRef.current = next;
    setMemories(next);
    if (notes.length) updateAgentMessage(chatId, agentId, (m) => ({ memoryNotes: [...(m.memoryNotes ?? []), ...notes] }));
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
    const runId = crypto.randomUUID();
    runRef.current = { runId, chatId, agentId };
    setSending(true);
    const chatSummary = chats.find((c) => c.id === chatId)?.summary;
    const isTemp = chats.find((c) => c.id === chatId)?.temporary === true;
    const projectId = chats.find((c) => c.id === chatId)?.projectId;
    const assistantId = chats.find((c) => c.id === chatId)?.assistant?.id;
    const recentSkill = chats.find((c) => c.id === chatId)?.messages.filter((m) => m.role === "agent").slice(-3).reverse().find((m) => m.skill)?.skill;
    const lastApi = historyForApi[historyForApi.length - 1];
    const question =
      typeof lastApi?.content === "string"
        ? lastApi.content
        : (lastApi?.content ?? []).map((part) => (part.type === "text" ? part.text : "")).join(" ");
    const project = projectForApi(
      projects.find((p) => p.id === projectId),
      question.replace(/<document[\s\S]*?<\/document>/g, " ").slice(0, 2000),
    );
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
          ...(chats.find((c) => c.id === chatId)?.compactNext ? { compact: true } : {}),
          chatId,
          ...(chats.find((c) => c.id === chatId)?.toolGroups?.length ? { toolGroups: chats.find((c) => c.id === chatId)!.toolGroups } : {}),
          ...(opts.regenerate ? { regenerate: true } : {}),
          ...(opts.toolHint ? { toolHint: opts.toolHint } : {}),
          ...(project ? { project } : {}),
          ...(opts.rewrite ? { rewrite: opts.rewrite, previous: opts.previous } : {}),
          imageRefs: imageRefsForApi(chats.find((c) => c.id === chatId)?.messages ?? []),
          ...(apiKey ? { apiKey } : {}),
          ...(model ? { model } : {}),
          memory: memoryOn && !isTemp,
          // A follow-up in a chat that just used connected apps ("send it", "delete that").
          ...(chats
            .find((c) => c.id === chatId)
            ?.messages.slice(-6)
            .some((m) => m.approvals?.length || m.steps?.some((st) => st.name.startsWith("COMPOSIO_")))
            ? { appsContext: true }
            : {}),
          ...(memoryOn && !isTemp ? { memories: memoriesFor(memories, projectId) } : {}),
          stream: true,
          ...(isBeta() ? { model: chosenModel(), ...takeApproved(approvedRef), fileRefs: fileRefsForApi(chats.find((c) => c.id === chatId)?.messages ?? []) } : {}),
          runId,
          steer: true,
          ...(assistantId ? { assistantId } : {}),
          tz: deviceTz(),
          // The skill the last few replies followed: a correction now may be worth keeping in it.
          ...(recentSkill ? { activeSkill: recentSkill } : {}),
          ...(desktop() ? { computer: openFolders() } : {}),
          caps: [...(canRunPython() ? ["python"] : []), ...(canUseStudio() ? ["studio"] : [])],
        }),
        signal: controller.signal,
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (res.ok && contentType.includes("text/event-stream") && res.body) {
        await consumeStream(res.body, chatId, agentId, apiKey ?? "");
        if (memoryOn && !isTemp) window.setTimeout(() => void autoMemory(chatId, agentId), 300);
      } else if (res.ok) {
        // Demo mode (no key yet) answers with plain JSON.
        const data = (await res.json()) as { mode?: string; reply?: ApiReply };
        await applyJsonReply(chatId, agentId, data);
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string; tier?: string; limit?: number; why?: string };
        if (data.error === "auth_required") {
          if (isBeta()) {
            // Stopped, or the password changed: back to the sign-in form.
            clearSession();
            setAccount(null);
          }
          updateAgentMessage(chatId, agentId, { text: t(lang, "authExpired"), error: true, quota: "guest" });
          return;
        }
        if (data.error === "trial_over" || data.error === "trial_too_long") {
          updateAgentMessage(chatId, agentId, {
            text: t(lang, data.error === "trial_over" ? "trialOver" : "trialTooLong").replace("{n}", String(data.limit ?? "")),
            error: true,
            quota: "user",
          });
          setUsageTick((v) => v + 1);
          return;
        }
        if (data.error === "paused") {
          updateAgentMessage(chatId, agentId, { text: t(lang, "paused"), error: true });
          return;
        }
        if (data.error === "beta_stop" || data.error === "model_unavailable") {
          updateAgentMessage(chatId, agentId, { text: BETA_STOP[lang][data.error === "beta_stop" ? (data.why ?? "limit") : "model"], error: true });
          setUsageTick((v) => v + 1);
          return;
        }
        if (data.error === "budget_reached") {
          updateAgentMessage(chatId, agentId, { text: t(lang, "budgetReached"), error: true, quota: data.tier === "pro" ? "pro" : "user" });
          return;
        }
        if (data.error === "quota_exceeded") {
          const key = data.tier === "pro" ? "quotaPro" : "quotaUser";
          updateAgentMessage(chatId, agentId, {
            text: t(lang, key).replace("{n}", String(data.limit ?? "")),
            error: true,
            quota: data.tier === "pro" ? "pro" : "user",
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
      runRef.current = null;
      // Added too late for this reply (or it was stopped): goes out as the next message.
      const late = (chatsRef.current.find((c) => c.id === chatId)?.messages.find((m) => m.id === agentId)?.added ?? []).filter((a) => !a.ok).map((a) => a.text);
      if (late.length) {
        updateAgentMessage(chatId, agentId, (m) => ({ added: m.added?.filter((a) => a.ok) }));
        window.setTimeout(() => void sendRef.current?.(late.join("\n"), undefined, undefined, undefined, chatId), 150);
      }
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
    /** The chat it belongs to, when that may not be the open one. */
    intoChat?: string,
  ) {
    if (sending) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      queuedRef.current = () => void sendMessage(text, aiOverride, attachments, toolHint, intoChat);
      setQueued(true);
      return;
    }
    setQueued(false);
    // Ensure there is a conversation to send in.
    let chatId = intoChat ?? activeChatId;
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
    if (toolHint === "agent") await planTask(targetId, text, historyForApi);
    else await executeTurn(targetId, historyForApi, aiOverride, { toolHint });
  }

  const sendRef = useRef<typeof sendMessage | null>(null);
  useEffect(() => {
    sendRef.current = sendMessage;
  });
  /** An approved action on a connected site has run: once the reply has ended, the chat goes on with its result. */
  const [goOn, setGoOn] = useState<{ chatId: string; id: string } | null>(null);
  const approvedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!goOn || sending) return;
    approvedRef.current = goOn.id;
    setGoOn(null);
    void sendRef.current?.(lang === "ar" ? "وافقت، أكمل." : "Approved. Go on.", undefined, undefined, undefined, goOn.chatId);
  }, [goOn, sending, lang]);

  /** Which list, deck or page "My space" opens at (from a card in the chat). */
  const [spaceAt, setSpaceAt] = useState<ReturnType<typeof spaceTarget>>();
  const openSpace = useCallback((c: SpaceCard) => {
    setSpaceAt(spaceTarget(c));
    setView("space");
    track("view_space");
  }, []);

  /** The text of a file whose message was sent before it was read. */
  function fileText(attachmentId: string, text: string, info?: string) {
    setChats((prev) =>
      prev.map((c) =>
        c.messages.some((m) => m.attachments?.some((a) => a.id === attachmentId && !a.text))
          ? { ...c, messages: c.messages.map((m) => (m.attachments ? { ...m, attachments: m.attachments.map((a) => (a.id === attachmentId ? { ...a, text, textInfo: info } : a)) } : m)) }
          : c,
      ),
    );
  }

  /** Add to, or correct, the reply that is running now. */
  const runRef = useRef<{ runId: string; chatId: string; agentId: string } | null>(null);
  function steer(text: string) {
    const run = runRef.current;
    if (!run) return;
    updateAgentMessage(run.chatId, run.agentId, (m) => ({ added: [...(m.added ?? []), { text, ok: false }] }));
    // If this fails, the text is still sent when the reply ends.
    void fetch("/api/ai/steer", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ runId: run.runId, text }) }).catch(() => undefined);
  }

  function chatWith(a: AssistantRow) {
    const { id, name, icon, description, starters } = a;
    const chat: ChatConversation = { ...newConversation(), assistant: { id, name, icon, description, starters } };
    setChats((prev) => [chat, ...prev.filter((c) => c.messages.length > 0)]);
    setActiveChatId(chat.id);
    setView("chat");
    setDrawerOpen(false);
  }

  /** Agent mode: ask for a plan and show it for approval. */
  async function planTask(chatId: string, prompt: string, history: ApiOutMessage[]) {
    const agentId = uid();
    updateChatMessages(chatId, (msgs) => [...msgs, { id: agentId, role: "agent", text: "", streaming: true, createdAt: Date.now() }]);
    setSending(true);
    try {
      const plan = await taskApi<{ title: string; steps: string[] }>({ action: "plan", prompt, messages: textOnly(history) });
      updateAgentMessage(chatId, agentId, { task: { id: "", title: plan.title, status: "draft", plan: plan.steps, prompt } });
    } catch (e) {
      updateAgentMessage(chatId, agentId, {
        text: taskErrorText(e, lang === "ar"),
        error: true,
        ...(e instanceof TaskError && ["paid_only", "quota_exceeded"].includes(e.code) ? { quota: "user" as const } : {}),
      });
    } finally {
      setSending(false);
      updateAgentMessage(chatId, agentId, { streaming: false });
      setUsageTick((v) => v + 1);
    }
  }

  async function taskAction(messageId: string, action: "start" | "stop" | "cancel", plan?: string[]) {
    const chat = activeChat;
    const i = chat?.messages.findIndex((m) => m.id === messageId) ?? -1;
    const task = chat?.messages[i]?.task;
    if (!chat || !task) return;
    if (action === "cancel") {
      updateAgentMessage(chat.id, messageId, { task: undefined, text: lang === "ar" ? "أُلغيت الخطة." : "Plan cancelled." });
      return;
    }
    try {
      if (action === "stop") {
        await taskApi({ action: "stop", id: task.id });
        updateAgentMessage(chat.id, messageId, { task: { ...task, status: "stopped" } });
        return;
      }
      const asked = [...chat.messages.slice(0, i)].reverse().find((m) => m.role === "user");
      const r = await taskApi<{ id: string }>({
        action: "start",
        title: task.title,
        prompt: task.prompt || asked?.text || task.title,
        plan,
        messages: textOnly(messagesForApi(chat.messages.slice(0, i))),
        ...(memoryOn && !chat.temporary ? { memories: memoriesFor(memories, chat.projectId) } : {}),
        lang,
        tz: deviceTz(),
        ...(chat.assistant ? { assistantId: chat.assistant.id } : {}),
      });
      updateAgentMessage(chat.id, messageId, { steps: undefined, task: { ...task, id: r.id, plan, status: "queued", error: undefined } });
      setUsageTick((v) => v + 1);
    } catch (e) {
      updateAgentMessage(chat.id, messageId, { task: { ...task, error: taskErrorText(e, lang === "ar") } });
    }
  }

  /** Finished work → a skill draft the user reads and approves. */
  const [skillDraft, setSkillDraft] = useState<{ draft: SkillRow & { change?: string }; improve: boolean; chatId: string; messageId: string } | null>(null);
  async function learnAction(messageId: string, accept: boolean) {
    const chat = activeChat;
    const i = chat?.messages.findIndex((m) => m.id === messageId) ?? -1;
    const m = chat?.messages[i];
    if (!chat || !m?.learn) return;
    if (!accept) {
      updateAgentMessage(chat.id, messageId, { learn: undefined });
      restLearning();
      return;
    }
    try {
      const draft = await taskApi<SkillRow & { change?: string }>({
        action: "draft_skill",
        ...(m.learn.type === "improve" ? { skill: m.learn.skill } : {}),
        steps: (m.steps ?? []).filter((x) => x.status === "done").map((x) => `${x.name}${x.detail ? `: ${x.detail}` : ""}`.slice(0, 150)),
        messages: textOnly(messagesForApi(chat.messages.slice(Math.max(0, i - 5), i + 1))),
      });
      setSkillDraft({ draft, improve: m.learn.type === "improve", chatId: chat.id, messageId });
    } catch (e) {
      toast(taskErrorText(e, lang === "ar"));
    }
  }
  async function saveSkillDraft(v: SkillRow) {
    if (!skillDraft) return;
    try {
      const r = await taskApi<{ ok: boolean }>({ action: "put_skill", name: v.name, description: v.description, body: v.body });
      if (!r.ok) throw new Error("limit");
      updateAgentMessage(skillDraft.chatId, skillDraft.messageId, { learn: undefined });
      setSkillDraft(null);
      toast(t(lang, "learnSaved"));
    } catch (e) {
      toast(taskErrorText(e, lang === "ar"));
    }
  }

  // The weekly tidy-up of what Zamil remembers (also from Settings, on request).
  const [tidyReport, setTidyReport] = useState<TidyReport | null>(null);
  const noteTidy = (r: TidyReport | null) => {
    setTidyReport(r);
    saveTidy(r);
  };
  async function tidyMemory(force: boolean): Promise<boolean> {
    const sentAt = Date.now();
    const plan = await requestTidy(await authHeader(), memoriesRef.current, force);
    if (!plan) return false;
    const before = memoriesRef.current.filter((m) => !m.projectId);
    const r = applyTidy(memoriesRef.current, plan, sentAt);
    memoriesRef.current = r.memories;
    setMemories(r.memories);
    const changed = r.merged + r.removed > 0;
    noteTidy({ at: Date.now(), summary: plan.summary, merged: r.merged, removed: r.removed, ...(changed ? { before } : {}) });
    if (!force && changed) toast(t(lang, "tidyDone"), 7000, { label: t(lang, "view"), run: () => go("settings") });
    return true;
  }
  useEffect(() => {
    // What the last tidy-up on this device did.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTidyReport(readTidy());
  }, []);
  useEffect(() => {
    if (!account || !syncReady || !memoryOn) return;
    // A little after opening, so it never competes with the first message.
    const id = window.setTimeout(() => {
      if (tidyDue(memoriesRef.current, readTidy())) void tidyMemory(false);
    }, 20_000);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  }, [account, syncReady, memoryOn]);
  /** Deleting a memory also drops the portrait and the undo copy, which may still mention it. */
  function deleteMemory(id: string) {
    setMemories((prev) => prev.filter((m) => m.id !== id));
    dropPortrait();
  }
  function dropPortrait() {
    const last = readTidy();
    if (last) noteTidy({ at: last.at, summary: "", merged: last.merged, removed: last.removed });
  }

  /** Background result → a chat, so the user can go on from it. */
  function openTask(task: TaskFull) {
    const open = chats.find((c) => c.messages.some((m) => m.task?.id === task.id));
    if (open) return selectChat(open.id);
    const now = Date.now();
    const base: ChatMessage = { id: uid(), role: "agent", createdAt: now };
    const chat: ChatConversation = {
      ...newConversation(),
      title: task.title.slice(0, 60),
      messages: [{ id: uid(), role: "user", text: task.title, createdAt: now - 1 }, { ...base, ...taskPatch(base, task) }],
    };
    setChats((prev) => [chat, ...prev]);
    selectChat(chat.id);
  }

  // Background tasks shown in the open chat: follow them until they finish.
  const liveTasks = (activeChat?.messages ?? []).filter((m) => m.task?.id && (m.task.status === "queued" || m.task.status === "running")).map((m) => `${m.id}|${m.task!.id}`).join(",");
  const liveChatId = activeChat?.id;
  useEffect(() => {
    if (!liveTasks || !liveChatId) return;
    let alive = true;
    const poll = async () => {
      if (document.visibilityState !== "visible") return;
      for (const pair of liveTasks.split(",")) {
        const [messageId, taskId] = pair.split("|");
        const state = await taskApi<TaskFull | null>({ action: "get", id: taskId }).catch(() => undefined);
        if (!alive || state === undefined) return;
        updateAgentMessage(liveChatId, messageId, (m) =>
          state ? taskPatch(m, state) : { task: { ...m.task!, status: "failed", error: lang === "ar" ? "انتهت صلاحية هذه المهمة." : "This task has expired." } },
        );
        if (state && ["done", "failed"].includes(state.status)) {
          markTasksSeen();
          setUsageTick((v) => v + 1);
        }
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 3_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restarted when the set of running tasks changes
  }, [liveTasks, liveChatId]);

  // A dot on "Tasks" when a schedule or background job finished since the last look.
  const [tasksDot, setTasksDot] = useState(false);
  useEffect(() => {
    if (!account) return;
    let alive = true;
    const look = () => {
      if (document.visibilityState !== "visible") return;
      void taskApi<TaskOverview>({ action: "overview" }).then((o) => alive && setTasksDot(hasNewResults(o)), () => undefined);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", look);
    };
  }, [account]);
  // Opened from a notification: go straight to the results.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") !== "tasks") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setView("tasks");
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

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
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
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
    // The project's own memories go with it.
    setMemories((prev) => prev.filter((m) => m.projectId !== id));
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

  // Counted once per visit, when signed in (see lib/events).
  useEffect(() => {
    if (account) track("open");
  }, [account]);

  function go(next: View) {
    setView(next);
    if (next === "space") setSpaceAt(undefined);
    if (next === "assistants" || next === "library" || next === "projects" || next === "tasks" || next === "space") track(`view_${next}`);
    if (next === "tasks") setTasksDot(false);
    setDrawerOpen(false);
  }

  /** Stop the current reply: aborts the stream (or the demo reveal) and
   * keeps the partial text already shown. */
  function stopSending() {
    if (demoStopRef.current) demoStopRef.current();
    if (abortRef.current) track("stopped");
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
  function rateReply(messageId: string, feedback: "like" | "dislike" | undefined) {
    if (activeChatId) updateChatMessages(activeChatId, (msgs) => msgs.map((m) => (m.id === messageId ? { ...m, feedback } : m)));
  }


  /** A change made by touching a picture: done on the server without any model, and written into the chat so it is remembered. */
  async function touchPicture(img: ProducedImage, job: TouchJob): Promise<string | null> {
    const chatId = activeChatId;
    if (!chatId) return "failed";
    const own = (chats.find((c) => c.id === chatId)?.messages ?? []).flatMap((m) => m.attachments ?? []).find((a) => `upload_${a.id}` === img.id);
    const res = await fetch("/api/photo", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeader()) },
      body: JSON.stringify({ chatId, source: { id: img.id, url: img.url, ...(own?.file ? { original: own.file } : {}) }, objects: job.objects, changes: job.changes }),
    }).catch(() => null);
    const d = (await res?.json().catch(() => null)) as { image?: ProducedImage; error?: string } | null;
    if (!d?.image) return d?.error ?? "failed";
    const image = d.image;
    const at = Date.now();
    updateChatMessages(chatId, (msgs) => [
      ...msgs,
      { id: uid(), role: "user", text: `${lang === "ar" ? "تعديل باللمس" : "Edited by touch"}: ${job.said}`, createdAt: at },
      { id: uid(), role: "agent", text: lang === "ar" ? "تم على الصورة نفسها، وباقي الصورة كما هو." : "Done on the photo itself; the rest of it is unchanged.", images: [image], createdAt: at + 1 },
    ]);
    return null;
  }

  function backToVersion(v: Version, n: number) {
    if (!activeChatId) return;
    const at = Date.now();
    updateChatMessages(activeChatId, (msgs) => [
      ...msgs,
      { id: uid(), role: "user", text: v.original ? (lang === "ar" ? "ارجع للصورة الأصلية، ونكمل منها." : "Back to the original photo; we go on from it.") : lang === "ar" ? `ارجع للنسخة ${n}، ونكمل منها.` : `Back to version ${n}; we go on from it.`, createdAt: at },
      { id: uid(), role: "agent", text: lang === "ar" ? "رجعنا إليها. قل لي ما التعديل التالي." : "We are back on it. Tell me the next change.", ...(v.original ? {} : { images: [v.img] }), createdAt: at + 1 },
    ]);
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
      const at = Date.now();
      addChatAll(account.id, at);
      setTombTick((n) => n + 1);
      void deleteRemoteChats(account.id, undefined, at);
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
    view === "settings" ? t(lang, "settings") : view === "library" ? t(lang, "library") : view === "projects" ? t(lang, "projects") : view === "tasks" ? t(lang, "tasksNav") : view === "assistants" ? t(lang, "assistantsNav") : view === "space" ? t(lang, "spaceNav") : activeChat && activeChat.messages.length > 0 ? activeChat.title : "";

  return (
    <div className="flex h-dvh bg-white dark:bg-black">
      {account && !showWelcome && <OwnerNote note={note} lang={lang} />}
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
        sections={{ library: true, projects: true, tasks: Boolean(account) }}
        tasksDot={tasksDot}
        account={account}
        authAvailable={authAvailable}
        syncError={syncError}
        onSignIn={() => void startSignIn()}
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
          {headerTitle ? (
            <div className="min-w-0 flex-1 px-1 leading-tight">
              <h1 dir="auto" className="truncate text-start text-[15px] font-semibold">
                {headerTitle}
              </h1>
              {/* Who or what this chat belongs to, under its title so the title keeps its room. */}
              {view === "chat" && (activeChat?.assistant || activeChat?.projectId) && (
                <button
                  type="button"
                  onClick={() => go(activeChat.assistant ? "assistants" : "projects")}
                  className="relative mt-0.5 flex max-w-full items-center gap-1 text-xs font-medium text-neutral-500 after:absolute after:-inset-x-2 after:-inset-y-2.5 dark:text-neutral-400"
                >
                  <Icon name={activeChat.assistant ? "agents" : "folder"} className="h-3 w-3 shrink-0" />
                  <span dir="auto" className="truncate">{activeChat.assistant?.name ?? projects.find((p) => p.id === activeChat.projectId)?.name}</span>
                </button>
              )}
            </div>
          ) : (
            <span className={`flex-1 px-1 font-display text-[24px] font-semibold leading-none tracking-tight ${collapsed ? "" : "lg:invisible"}`}>
              Zamil
            </span>
          )}
          {account && view === "chat" && (
            isBeta() ? <BetaBar lang={lang} authHeader={authHeader} refreshKey={usageTick} onOpen={() => go("settings")} memory={activeChat && activeChat.messages.length > 0 ? <ChatMemory key={activeChat.id} lang={lang} chat={activeChat} onTidy={(on) => setChats((prev) => prev.map((c) => (c.id === activeChat.id ? { ...c, compactNext: on || undefined } : c)))} /> : null} /> : <UsageRing lang={lang} authHeader={authHeader} refreshKey={usageTick} onOpenPlans={() => go("settings")} />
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
            <Icon name="compose" className="h-[22px] w-[22px]" />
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
          {isBeta() && !account ? (
            <div className="h-full overflow-y-auto"><BetaSignIn lang={lang} onDone={() => setAccount(currentAccount())} /></div>
          ) : authAvailable && !account && view !== "settings" ? (
            authChecked || !isPi ? (
              <SignInGate lang={lang} onSignIn={() => void startSignIn()} busy={signingIn} error={signInError} inPi={isPi} />
            ) : null
          ) : view === "chat" ? (
            <ChatPanel
              lang={lang}
              messages={messages}
              sending={sending}
              aiKey={ai.key}
              aiModel={ai.model}
              onSend={sendMessage}
              onStop={stopSending}
              onTask={taskAction}
              onLearn={learnAction}
              onFileText={fileText}
              onOpenSpace={openSpace}
              onSteer={sending && trialChars === null ? steer : undefined}
              assistant={activeChat?.assistant}
              welcome={
                !showWelcome ? undefined : !syncReady ? (
                  <span aria-hidden="true" />
                ) : (
                  <Welcome lang={lang} name={nameFromMemories(memories)} onAsk={(q) => void sendMessage(q)} onAssistant={chatWith} onPlans={() => go("settings")} onDone={endWelcome} />
                )
              }
              onApproveDraft={approveDraft}
              onSaveDraft={saveDraft}
              onFeedback={rateReply}
              onRegenerate={(id) => void regenerateMessage(id)}
              onEditMessage={editMessage}
              onTouch={isBeta() ? touchPicture : undefined}
              onVersion={isBeta() ? backToVersion : undefined}
              needsKey={needsKey}
              userName={userName}
              onOpenSettings={() => go("settings")}
              onSignIn={!account ? () => void startSignIn() : undefined}
              onOpenPlans={() => go("settings")}
              maxChars={trialChars ?? undefined}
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
                memories={memories}
                onDeleteMemory={(id) => setMemories((prev) => prev.filter((m) => m.id !== id))}
              />
            </div>
          ) : view === "space" ? (
            <div className="h-full overflow-y-auto bg-white pt-4 dark:bg-black">
              <SpaceView key={`${spaceAt?.tab}:${spaceAt?.id}`} lang={lang} target={spaceAt} />
            </div>
          ) : view === "assistants" ? (
            <div className="h-full overflow-y-auto bg-white pt-4 dark:bg-black">
              <AssistantsView
                lang={lang}
                onChat={chatWith}
                onPlans={() => go("settings")}
                onDeleted={(id) => setChats((prev) => prev.map((c) => (c.assistant?.id === id ? { ...c, assistant: undefined } : c)))}
              />
            </div>
          ) : view === "tasks" ? (
            <div className="h-full overflow-y-auto bg-white pt-4 dark:bg-black">
              <TasksView
                lang={lang}
                onOpenTask={openTask}
                onUseSkill={(name) => {
                  newChat();
                  // Sent once the new chat is the open one.
                  const text = lang === "ar" ? `استخدم مهارة «${name}»` : `Use my "${name}" skill`;
                  window.setTimeout(() => void sendRef.current?.(text), 60);
                }}
                onPlans={() => go("settings")}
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
                onClearHistory={clearHistory}
                onDeleted={account && !isBeta() ? emptyDevice : undefined}
                onSetLang={setLangAndClose}
                theme={theme}
                onSetTheme={setTheme}
                memoryOn={memoryOn}
                onToggleMemory={() => setMemoryOn((v) => !v)}
                memories={memories}
                onDeleteMemory={deleteMemory}
                tidy={tidyReport}
                onTidy={account ? () => tidyMemory(true) : undefined}
                onUndoTidy={() => {
                  if (!tidyReport?.before) return;
                  setMemories((prev) => undoTidy(prev, tidyReport.before!));
                  noteTidy({ at: tidyReport.at, summary: "", merged: 0, removed: 0 });
                }}
                extra={
                  account ? (
                    <>
                      {isAdminUsername(account.name, "") && (
                        <Link
                          href="/admin"
                          className="mt-5 flex min-h-12 items-center justify-between rounded-2xl border border-black/10 bg-white px-4 text-sm font-semibold dark:border-white/10 dark:bg-black"
                        >
                          {lang === "ar" ? "لوحة تحكم الأدمن" : "Admin dashboard"}
                          <span aria-hidden="true">{lang === "ar" ? "←" : "→"}</span>
                        </Link>
                      )}
                      {isBeta() ? <BetaCard lang={lang} login={account.name} authHeader={authHeader} /> : <PlansCard lang={lang} authHeader={authHeader} />}
                      <ConnectorsCard lang={lang} />
                      {isBeta() && <SitesCard lang={lang} />}
                    </>
                  ) : null
                }
              />
            </div>
          )}
        </main>
      </div>
      <Toaster />
      {skillDraft && <SkillSheet key={skillDraft.messageId} draft={skillDraft.draft} improve={skillDraft.improve} lang={lang} onSave={saveSkillDraft} onClose={() => setSkillDraft(null)} />}
      {pendingApproval && (
        <ApprovalSheet
          key={pendingApproval.card.id}
          lang={lang}
          approval={pendingApproval.card}
          onDecide={(approve, always) => decideApproval(pendingApproval.chatId, pendingApproval.msgId, pendingApproval.card.id, approve, always)}
        />
      )}
    </div>
  );
}

/** History without pictures: enough for a plan or a background job, and small to send. */
function textOnly(history: ApiOutMessage[]): { role: string; content: string }[] {
  return history.map((m) => ({
    role: m.role,
    content: typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : "[image]")).join("\n"),
  }));
}

/** The approved action whose result this message carries (used once). */
function takeApproved(ref: { current: string | null }): { approved?: string } {
  const approved = ref.current;
  ref.current = null;
  return approved ? { approved } : {};
}

let storageWarned = false;

/** Write chats to this device (temporary chats are never stored). */
function saveChatsNow(chats: ChatConversation[]) {
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(storableChats(chats)));
  } catch {
    // Storage full or unavailable — the app keeps working in memory. Say so once.
    if (!storageWarned) {
      storageWarned = true;
      const ar = document.documentElement.lang === "ar";
      toast(ar ? "مساحة الجهاز ممتلئة: المحادثات الجديدة قد لا تُحفظ على هذا الجهاز." : "Device storage is full: new chats may not be saved on this device.", 6000);
    }
  }
}
