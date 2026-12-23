import { mergeMemories } from "@/lib/agent/memoryItem";
import { AppState } from "react-native";
import { chatIsDead } from "@/lib/client/tombstones";
import { addChatAll, addTombs, deleteRemote, loadMarks, loadTombs, mergeChats, pull, pushChats, pushState, saveMarks, unionById } from "~/lib/sync";
import { withoutDead } from "@/lib/client/tombstones";
import { flushSaves, useChats } from "./chats";

/**
 * Keeps this phone and the cloud in step (the same account on the website
 * sees the same chats). Started once after sign-in.
 */
let uid: string | null = null;
let ready = false;
const synced = new Map<string, number>(); // chat id → updatedAt the server has
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let stateTimer: ReturnType<typeof setTimeout> | null = null;
let unsub: (() => void) | null = null;
let seen: { memory: Set<string>; project: Set<string> } | null = null;

export async function startSync(userId: string): Promise<boolean> {
  stopSync();
  uid = userId;
  for (const [id, at] of loadMarks(userId)) synced.set(id, at);
  try {
    const r = await pull(userId);
    for (const c of r.chats) synced.set(c.id, c.updatedAt ?? 0);
    saveMarks(userId, synced);
    const st = useChats.getState();
    st.setChats((prev) => mergeChats(prev.filter((c) => !chatIsDead(r.tombs, c)), r.chats));
    // Chats deleted elsewhere: remove from this phone too.
    for (const c of useChats.getState().chats) if (chatIsDead(r.tombs, c)) useChats.getState().removeChat(c.id);
    st.setMemories((prev) => withoutDead(mergeMemories(prev, r.memories ?? []), r.tombs.memory));
    st.setProjects((prev) => withoutDead(unionById(prev, r.projects ?? []), r.tombs.project));
    ready = true;
  } catch {
    ready = false;
  }
  const s0 = useChats.getState();
  seen = { memory: new Set(s0.memories.map((m) => m.id)), project: new Set(s0.projects.map((p) => p.id)) };
  unsub = useChats.subscribe((s, prev) => {
    if (s.chats !== prev.chats) schedulePush();
    if (s.memories !== prev.memories || s.projects !== prev.projects) {
      // Memories/projects that disappear are remembered as deleted (tombstones).
      if (uid && seen) {
        const memIds = new Set(s.memories.map((m) => m.id));
        const projIds = new Set(s.projects.map((p) => p.id));
        const goneMem = [...seen.memory].filter((id) => !memIds.has(id));
        const goneProj = [...seen.project].filter((id) => !projIds.has(id));
        if (goneMem.length) addTombs(uid, "memory", goneMem);
        if (goneProj.length) addTombs(uid, "project", goneProj);
        seen = { memory: memIds, project: projIds };
      }
      scheduleState();
    }
  });
  const sub = AppState.addEventListener("change", (state) => {
    if (state === "background" || state === "inactive") {
      flushSaves();
      void pushNow();
    }
    // Back in the app: pick up what changed elsewhere (another device, or a reply the server finished).
    if (state === "active") void refreshFromCloud();
  });
  const prevUnsub = unsub;
  unsub = () => {
    prevUnsub();
    sub.remove();
  };
  return ready;
}

export function stopSync() {
  unsub?.();
  unsub = null;
  if (pushTimer) clearTimeout(pushTimer);
  if (stateTimer) clearTimeout(stateTimer);
  synced.clear();
  ready = false;
  uid = null;
}

function schedulePush() {
  if (!ready) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void pushNow(), 5000);
}

export async function pushNow() {
  if (!ready || !uid) return;
  const s = useChats.getState();
  const changed = s.chats.filter(
    (c) => !c.temporary && c.messages.length > 0 && !c.messages.some((m) => m.streaming) && (synced.get(c.id) ?? -1) < (c.updatedAt ?? 0),
  );
  if (!changed.length) return;
  for (const c of changed) synced.set(c.id, c.updatedAt ?? 0);
  try {
    await pushChats(changed);
    if (uid) saveMarks(uid, synced);
  } catch {
    for (const c of changed) synced.delete(c.id);
  }
}

function scheduleState() {
  if (!ready) return;
  if (stateTimer) clearTimeout(stateTimer);
  stateTimer = setTimeout(() => {
    const s = useChats.getState();
    if (uid) void pushState(uid, s.memories, s.projects).catch(() => {});
  }, 2000);
}

/** Delete a chat here and everywhere. */
export function deleteChatEverywhere(id: string) {
  useChats.getState().removeChat(id);
  synced.delete(id);
  if (uid) {
    const at = Date.now();
    addTombs(uid, "chat", [id], at);
    void deleteRemote([id], at);
    scheduleState();
  }
}

export function clearAllChatsEverywhere() {
  useChats.getState().clearChats();
  synced.clear();
  if (uid) {
    const at = Date.now();
    addChatAll(uid, at);
    void deleteRemote(undefined, at);
    scheduleState();
  }
}

export function tombsNow() {
  return uid ? loadTombs(uid) : null;
}

/** Pull what changed since last time and merge it in (cheap: only changed chats come back). */
export async function refreshFromCloud() {
  if (!ready || !uid) return;
  try {
    const r = await pull(uid);
    for (const c of r.chats) synced.set(c.id, c.updatedAt ?? 0);
    saveMarks(uid, synced);
    if (r.chats.length) useChats.getState().setChats((prev) => mergeChats(prev, r.chats));
  } catch {
    // Offline: try again next time.
  }
}
