/**
 * Cloud sync with the website (same /api/sync as zamil-two.vercel.app):
 * pull what changed since last time, push changed chats as patches (only new
 * or changed messages), memories/projects as state, deletions as tombstones.
 */
import type { ChatConversation } from "@/lib/agents";
import type { MemoryItem } from "@/lib/agent/types";
import { storableChats } from "@/lib/client/chatState";
import { chatIsDead, emptyTombs, mergeTombs, normalizeTombs, withoutDead, type Tombstones } from "@/lib/client/tombstones";
import type { Project } from "@/lib/client/projects";
import { api } from "./api";
import { kv } from "./kv";

const MAX_CHAT_BYTES = 1_900_000;

/* What the server holds, per chat: message id → fingerprint. */
const known = new Map<string, Map<string, number>>();

function fingerprint(value: unknown): number {
  const s = JSON.stringify(value);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function remember(chat: ChatConversation) {
  known.set(chat.id, new Map(chat.messages.map((m) => [m.id, fingerprint(m)])));
}
export function forgetSynced(ids?: string[]) {
  if (!ids) known.clear();
  else for (const id of ids) known.delete(id);
}

/* ---------------- device bookkeeping ---------------- */

const sinceKey = (uid: string) => `zamil-sync-since:${uid}`;
const marksKey = (uid: string) => `zamil-synced:${uid}`;
const tombsKey = (uid: string) => `zamil-deleted:${uid}`;

export function loadMarks(uid: string): Map<string, number> {
  return new Map(Object.entries(kv.getJSON<Record<string, number>>(marksKey(uid), {})));
}
export function saveMarks(uid: string, marks: Map<string, number>) {
  kv.setJSON(marksKey(uid), Object.fromEntries(marks));
}
export function loadTombs(uid: string): Tombstones {
  return normalizeTombs(kv.getJSON(tombsKey(uid), emptyTombs()));
}
export function saveTombs(uid: string, t: Tombstones) {
  kv.setJSON(tombsKey(uid), t);
}
export function addTombs(uid: string, kind: "chat" | "memory" | "project", ids: string[], at = Date.now()) {
  const t = loadTombs(uid);
  for (const id of ids) t[kind][id] = at;
  saveTombs(uid, t);
}
export function addChatAll(uid: string, at = Date.now()) {
  const t = loadTombs(uid);
  t.chatAll = Math.max(t.chatAll, at);
  saveTombs(uid, t);
}

/* ---------------- operations ---------------- */

export interface PullResult {
  chats: ChatConversation[];
  memories: MemoryItem[] | null;
  projects: Project[] | null;
  tombs: Tombstones;
}

export async function pull(uid: string): Promise<PullResult> {
  const since = Number(kv.get(sinceKey(uid))) || 0;
  const d = await api<{ chats?: ChatConversation[] | null; state?: { memories?: MemoryItem[]; projects?: Project[]; deleted?: unknown } | null }>(
    "/api/sync",
    { op: "pull", since: since > 0 ? since - 86_400_000 : 0 },
    { timeoutMs: 45_000 },
  );
  const tombs = mergeTombs(loadTombs(uid), normalizeTombs(d.state?.deleted));
  saveTombs(uid, tombs);
  const chats = (d.chats ?? []).filter((c) => c && typeof c.id === "string" && !chatIsDead(tombs, c));
  for (const c of chats) remember(c);
  const newest = chats.reduce((m, c) => Math.max(m, c.updatedAt ?? 0), since);
  kv.set(sinceKey(uid), String(newest));
  return {
    chats,
    memories: d.state ? withoutDead(d.state.memories ?? [], tombs.memory) : null,
    projects: d.state ? withoutDead(d.state.projects ?? [], tombs.project) : null,
    tombs,
  };
}

/** Save chats (patches for chats the server has, whole chats otherwise). */
export async function pushChats(chats: ChatConversation[]): Promise<void> {
  const fit = storableChats(chats).filter((c) => JSON.stringify(c).length <= MAX_CHAT_BYTES);
  const patches: { id: string; meta: Omit<ChatConversation, "messages">; order: string[]; messages: ChatConversation["messages"] }[] = [];
  const full: ChatConversation[] = [];
  for (const c of fit) {
    const prev = known.get(c.id);
    if (!prev) {
      full.push(c);
      continue;
    }
    const { messages, ...meta } = c;
    patches.push({ id: c.id, meta, order: messages.map((m) => m.id), messages: messages.filter((m) => prev.get(m.id) !== fingerprint(m)) });
  }
  for (let i = 0; i < patches.length; i += 10) {
    const batch = patches.slice(i, i + 10);
    const r = await api<{ need_full?: string[] }>("/api/sync", { op: "patch", chats: batch });
    const need = new Set(r.need_full ?? []);
    for (const p of batch) {
      const chat = fit.find((c) => c.id === p.id)!;
      if (need.has(p.id)) full.push(chat);
      else remember(chat);
    }
  }
  for (let i = 0; i < full.length; i += 10) {
    await api("/api/sync", { op: "push", chats: full.slice(i, i + 10) });
  }
  for (const c of full) remember(c);
}

export async function deleteRemote(ids?: string[], at = Date.now()) {
  forgetSynced(ids);
  await api("/api/sync", ids ? { op: "delete", ids, at } : { op: "delete", at }).catch(() => {});
}

export async function pushState(uid: string, memories: MemoryItem[], projects: Project[]) {
  const r = await api<{ deleted?: unknown }>("/api/sync", { op: "state", memories, projects, deleted: loadTombs(uid) });
  if (r.deleted) saveTombs(uid, mergeTombs(loadTombs(uid), normalizeTombs(r.deleted)));
}

/** Newest wins per chat; chats only on one side are kept. */
export function mergeChats(local: ChatConversation[], remote: ChatConversation[]): ChatConversation[] {
  const byId = new Map<string, ChatConversation>();
  for (const c of remote) byId.set(c.id, c);
  for (const c of local) {
    const r = byId.get(c.id);
    if (!r || (c.updatedAt ?? 0) >= (r.updatedAt ?? 0)) byId.set(c.id, c);
  }
  return [...byId.values()].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export function unionById<T extends { id: string }>(local: T[], remote: T[]): T[] {
  const ids = new Set(local.map((x) => x.id));
  return [...local, ...remote.filter((x) => !ids.has(x.id))];
}

export function signOutSync(uid: string) {
  kv.remove(sinceKey(uid));
  kv.remove(marksKey(uid));
  forgetSynced();
}
