import { create } from "zustand";
import type { ChatConversation, ChatMessage } from "@/lib/agents";
import type { MemoryItem } from "@/lib/agent/types";
import { newConversation } from "@/lib/client/chatState";
import { deleteChats, loadChats, saveChats } from "~/lib/db";
import { kv } from "~/lib/kv";
import { persistDataUrl } from "~/lib/media";
import type { Project } from "@/lib/client/projects";

type Patch = Partial<ChatMessage> | ((m: ChatMessage) => Partial<ChatMessage>);

interface ChatsState {
  chats: ChatConversation[];
  activeId: string | null;
  /** Chat whose reply is streaming right now (one at a time, like the website). */
  sendingId: string | null;
  memories: MemoryItem[];
  memoryOn: boolean;
  projects: Project[];
  setChats: (fn: (prev: ChatConversation[]) => ChatConversation[]) => void;
  setActive: (id: string | null) => void;
  newChat: (opts?: { projectId?: string; temporary?: boolean; assistant?: ChatConversation["assistant"] }) => string;
  updateChat: (id: string, fn: (c: ChatConversation) => ChatConversation) => void;
  updateMessage: (chatId: string, msgId: string, patch: Patch) => void;
  removeChat: (id: string) => void;
  clearChats: () => void;
  setSending: (id: string | null) => void;
  setMemories: (fn: (prev: MemoryItem[]) => MemoryItem[]) => void;
  setMemoryOn: (on: boolean) => void;
  setProjects: (fn: (prev: Project[]) => Project[]) => void;
}

const dirty = new Set<string>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** What is kept on the phone: everything except live/transient parts and temporary chats. */
function localCopy(c: ChatConversation): ChatConversation {
  return {
    ...c,
    messages: c.messages.map((m) => {
      const { streaming: _s, activeTool: _t, pendingImages: _p, pendingVideos: _pv, ...rest } = m;
      void _s;
      void _t;
      void _p;
      void _pv;
      return {
        ...rest,
        // Inline bytes of generated files stay only if small; stored copies keep their link.
        ...(rest.files ? { files: rest.files.map((f) => (f.url || f.base64.length < 1_500_000 ? f : { ...f, base64: "" })) } : {}),
        // Attached photos are kept as files on the phone (converted back when sent again).
        ...(rest.attachments
          ? { attachments: rest.attachments.map((a) => (a.dataUrl?.startsWith("data:") ? { ...a, dataUrl: persistDataUrl(`att_${a.id}`, a.dataUrl) } : a)) }
          : {}),
        // Generated images that came inline are kept as files too.
        ...(rest.images ? { images: rest.images.map((i) => (i.url.startsWith("data:") ? { ...i, url: persistDataUrl(i.id, i.url) } : i)) } : {}),
      };
    }),
  };
}

function scheduleSave(get: () => ChatsState) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flushSaves(get), 700);
}

/** Save changed chats now (also called when the app goes to the background). */
export function flushSaves(get: () => ChatsState = useChats.getState) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const s = get();
  const ready = s.chats.filter((c) => dirty.has(c.id) && !c.temporary && !c.messages.some((m) => m.streaming));
  for (const c of ready) dirty.delete(c.id);
  try {
    saveChats(ready.map(localCopy));
  } catch {
    // Storage full: the chats stay in memory and in the cloud.
  }
}

export const useChats = create<ChatsState>((set, get) => {
  const mark = (ids: string[]) => {
    for (const id of ids) dirty.add(id);
    scheduleSave(get);
  };
  return {
    chats: loadChats(),
    activeId: null,
    sendingId: null,
    memories: kv.getJSON<MemoryItem[]>("zamil-memories", []),
    memoryOn: kv.get("zamil-memory-on") !== "0",
    projects: kv.getJSON<Project[]>("zamil-projects", []),
    setChats: (fn) => {
      const prev = get().chats;
      const next = fn(prev);
      const before = new Map(prev.map((c) => [c.id, c]));
      mark(next.filter((c) => before.get(c.id) !== c).map((c) => c.id));
      set({ chats: next });
    },
    setActive: (id) => set({ activeId: id }),
    newChat: (opts) => {
      const chat = { ...newConversation(), ...(opts?.projectId ? { projectId: opts.projectId } : {}), ...(opts?.temporary ? { temporary: true } : {}), ...(opts?.assistant ? { assistant: opts.assistant } : {}) };
      set((s) => ({ chats: [chat, ...s.chats], activeId: chat.id }));
      return chat.id;
    },
    updateChat: (id, fn) => {
      set((s) => ({ chats: s.chats.map((c) => (c.id === id ? fn(c) : c)) }));
      mark([id]);
    },
    updateMessage: (chatId, msgId, patch) => {
      set((s) => ({
        chats: s.chats.map((c) =>
          c.id === chatId
            ? {
                ...c,
                updatedAt: Date.now(),
                messages: c.messages.map((m) => (m.id === msgId ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m)),
              }
            : c,
        ),
      }));
      mark([chatId]);
    },
    removeChat: (id) => {
      set((s) => ({ chats: s.chats.filter((c) => c.id !== id), activeId: s.activeId === id ? null : s.activeId }));
      dirty.delete(id);
      deleteChats([id]);
    },
    clearChats: () => {
      dirty.clear();
      deleteChats();
      set({ chats: [], activeId: null });
    },
    setSending: (id) => set({ sendingId: id }),
    setMemories: (fn) => {
      const memories = fn(get().memories);
      kv.setJSON("zamil-memories", memories);
      set({ memories });
    },
    setMemoryOn: (on) => {
      kv.set("zamil-memory-on", on ? "1" : "0");
      set({ memoryOn: on });
    },
    setProjects: (fn) => {
      const projects = fn(get().projects);
      kv.setJSON("zamil-projects", projects);
      set({ projects });
    },
  };
});

export function useActiveChat(): ChatConversation | null {
  return useChats((s) => s.chats.find((c) => c.id === s.activeId) ?? null);
}
