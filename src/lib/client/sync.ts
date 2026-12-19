"use client";

import type { ChatConversation } from "@/lib/agents";
import type { MemoryItem } from "@/lib/agent/types";
import type { Project } from "./projects";
import { clearSession, readSession, sessionToken } from "./pi";
import { normalizeTombs, type Tombstones } from "./tombstones";

const sinceKey = (uid: string) => `zamil-sync-since:${uid}`;

/** Signed-in Pi user as shown in the UI. */
export interface Account {
  id: string;
  name: string;
}

export function currentAccount(): Account | null {
  const s = readSession();
  return s ? { id: s.user.uid, name: s.user.username } : null;
}

export function signOut() {
  const uid = readSession()?.user.uid;
  // Revoke this sign-in on the server too (keepalive: finishes even if the page changes).
  const token = sessionToken();
  if (token) {
    void fetch("/api/pi/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {});
  }
  try {
    // This device drops the account's chats, so the next sign-in pulls everything.
    if (uid) localStorage.removeItem(sinceKey(uid));
  } catch {
    // ignore
  }
  forgetSynced();
  clearSession();
}

/** Our session token (Authorization: Bearer ...) for calls to our API. */
export async function accessToken(): Promise<string | null> {
  return sessionToken();
}

async function sync<T>(body: Record<string, unknown>, keepalive = false): Promise<T> {
  const token = sessionToken();
  if (!token) throw new Error("signed_out");
  const json = JSON.stringify(body);
  const res = await fetch("/api/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: json,
    // keepalive lets a save finish while the page closes (browsers cap it at 64 KB).
    keepalive: keepalive && json.length < 60_000,
  });
  if (!res.ok) throw new Error(`sync ${res.status}`);
  return (await res.json()) as T;
}

/* ------------------------------ Chats ------------------------------ */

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

/**
 * The account's chats changed since this device last pulled (all of them the
 * first time), plus memories and projects. Chats this device already has stay
 * local; the server sends only what's newer, which keeps each app open cheap.
 */
export async function pullAll(): Promise<{
  chats: ChatConversation[];
  state: { memories: MemoryItem[]; projects: Project[]; deleted: Tombstones } | null;
}> {
  const uid = readSession()?.user.uid ?? "";
  let since = 0;
  try {
    since = Number(localStorage.getItem(sinceKey(uid))) || 0;
  } catch {
    since = 0;
  }
  // A day of slack covers devices whose clocks run behind.
  const d = await sync<{ chats?: ChatConversation[] | null; state?: { memories?: MemoryItem[]; projects?: Project[]; deleted?: unknown } | null }>({
    op: "pull",
    since: since > 0 ? since - 86_400_000 : 0,
  });
  const chats = (d.chats ?? []).filter((c) => c && typeof c.id === "string");
  const state = d.state
    ? { memories: d.state.memories ?? [], projects: d.state.projects ?? [], deleted: normalizeTombs(d.state.deleted) }
    : null;
  const newest = chats.reduce((m, c) => Math.max(m, c.updatedAt ?? 0), since);
  try {
    if (uid) localStorage.setItem(sinceKey(uid), String(newest));
  } catch {
    // Private mode: pull everything next time.
  }
  return { chats, state };
}

const MAX_CHAT_BYTES = 1_900_000;

/* What the server holds, per chat: message id → fingerprint. Lets a save send
 * only new or changed messages instead of the whole conversation. */
const known = new Map<string, Map<string, number>>();

function fingerprint(value: unknown): number {
  // FNV-1a over the JSON text: cheap, and enough to notice a change.
  const text = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function remember(chat: ChatConversation) {
  known.set(chat.id, new Map(chat.messages.map((m) => [m.id, fingerprint(m)])));
}

/** Record chats as stored on the server (after a pull). */
export function rememberSynced(chats: ChatConversation[]) {
  for (const c of chats) remember(c);
}

export function forgetSynced(chatIds?: string[]) {
  if (!chatIds) known.clear();
  else for (const id of chatIds) known.delete(id);
}

interface ChatPatch {
  id: string;
  meta: Omit<ChatConversation, "messages">;
  order: string[];
  messages: ChatConversation["messages"];
}

function patchOf(chat: ChatConversation, prev: Map<string, number>): ChatPatch {
  const { messages, ...meta } = chat;
  return {
    id: chat.id,
    meta,
    order: messages.map((m) => m.id),
    messages: messages.filter((m) => prev.get(m.id) !== fingerprint(m)),
  };
}

async function pushFull(chats: ChatConversation[], keepalive: boolean) {
  // Small batches keep each request under Vercel's 4.5 MB body limit.
  for (let i = 0; i < chats.length; i += 10) await sync({ op: "push", chats: chats.slice(i, i + 10) }, keepalive);
  for (const c of chats) remember(c);
}

/**
 * Save chats (already stripped for storage). Chats the server already has are
 * sent as patches (changed messages only); others in full. Oversized chats are
 * skipped. Returns the ids saved.
 */
export async function pushChats(_userId: string, chats: ChatConversation[], opts: { keepalive?: boolean } = {}): Promise<string[]> {
  const keepalive = opts.keepalive === true;
  const fit = chats.filter((c) => JSON.stringify(c).length <= MAX_CHAT_BYTES);
  const patches: ChatPatch[] = [];
  const full: ChatConversation[] = [];
  for (const c of fit) {
    const prev = known.get(c.id);
    if (prev) patches.push(patchOf(c, prev));
    else full.push(c);
  }
  for (let i = 0; i < patches.length; i += 10) {
    const batch = patches.slice(i, i + 10);
    const r = await sync<{ need_full?: string[] }>({ op: "patch", chats: batch }, keepalive);
    const need = new Set(r.need_full ?? []);
    for (const p of batch) {
      const chat = fit.find((c) => c.id === p.id)!;
      if (need.has(p.id)) full.push(chat);
      else remember(chat);
    }
  }
  if (full.length) await pushFull(full, keepalive);
  return fit.map((c) => c.id);
}

/** Delete chats in the cloud (the server also keeps a tombstone). If this fails
 *  offline, the device's tombstones go up with the next state save instead. */
export async function deleteRemoteChats(_userId: string, chatIds?: string[], at = Date.now()) {
  forgetSynced(chatIds);
  await sync(chatIds ? { op: "delete", ids: chatIds, at } : { op: "delete", at }).catch(() => {});
}

/** Save memories, projects and this device's tombstones; returns the server's merged tombstones. */
export async function pushState(_userId: string, memories: MemoryItem[], projects: Project[], deleted?: Tombstones): Promise<Tombstones | null> {
  const r = await sync<{ deleted?: unknown }>({ op: "state", memories, projects, ...(deleted ? { deleted } : {}) });
  return r.deleted ? normalizeTombs(r.deleted) : null;
}

/** Union by id (local wins on conflicts). */
export function unionById<T extends { id: string }>(local: T[], remote: T[]): T[] {
  const ids = new Set(local.map((x) => x.id));
  return [...local, ...remote.filter((x) => !ids.has(x.id))];
}

/* Which version of each chat the server already has (chat id → updatedAt), kept
 * on the device so opening the app doesn't upload every chat again. */
const marksKey = (uid: string) => `zamil-synced:${uid}`;

export function loadSyncedMarks(uid: string): Map<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(marksKey(uid)) ?? "{}") as Record<string, number>;
    return new Map(Object.entries(raw).filter(([, v]) => typeof v === "number"));
  } catch {
    return new Map();
  }
}

export function saveSyncedMarks(uid: string, marks: Map<string, number>) {
  try {
    localStorage.setItem(marksKey(uid), JSON.stringify(Object.fromEntries(marks)));
  } catch {
    // Storage full or private mode: chats are re-checked next time.
  }
}
