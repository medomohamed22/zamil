"use client";

/**
 * Tombstones: what this account deleted (chat, memory, project id → when, ms),
 * plus `chatAll` (every chat up to that time). Kept on the device and on the
 * server, so a deleted item never comes back from another device or from a
 * save that was still on its way. Entries older than 60 days are dropped.
 */

export interface Tombstones {
  chat: Record<string, number>;
  memory: Record<string, number>;
  project: Record<string, number>;
  chatAll: number;
}

const KEEP_MS = 60 * 86_400_000;
const key = (uid: string) => `zamil-deleted:${uid}`;

export function emptyTombs(): Tombstones {
  return { chat: {}, memory: {}, project: {}, chatAll: 0 };
}

function clean(map: unknown, now: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (!map || typeof map !== "object") return out;
  for (const [id, at] of Object.entries(map as Record<string, unknown>)) {
    if (typeof at === "number" && now - at < KEEP_MS) out[id] = at;
  }
  return out;
}

/** Tidy a tombstone set from storage or the server (bad entries and old ones dropped). */
export function normalizeTombs(raw: unknown, now = Date.now()): Tombstones {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof Tombstones, unknown>>;
  return {
    chat: clean(r.chat, now),
    memory: clean(r.memory, now),
    project: clean(r.project, now),
    chatAll: typeof r.chatAll === "number" ? r.chatAll : 0,
  };
}

/** Both sets together; the later time wins per id. */
export function mergeTombs(a: Tombstones, b: Tombstones): Tombstones {
  const m = (x: Record<string, number>, y: Record<string, number>) => {
    const out = { ...x };
    for (const [id, at] of Object.entries(y)) out[id] = Math.max(out[id] ?? 0, at);
    return out;
  };
  return { chat: m(a.chat, b.chat), memory: m(a.memory, b.memory), project: m(a.project, b.project), chatAll: Math.max(a.chatAll, b.chatAll) };
}

export function loadTombs(uid: string): Tombstones {
  try {
    return normalizeTombs(JSON.parse(localStorage.getItem(key(uid)) ?? "{}"));
  } catch {
    return emptyTombs();
  }
}

export function saveTombs(uid: string, t: Tombstones) {
  try {
    localStorage.setItem(key(uid), JSON.stringify(t));
  } catch {
    // Storage full: the server copy still protects deletions made online.
  }
}

/** Record deletions on this device. */
export function addTombs(uid: string, kind: "chat" | "memory" | "project", ids: string[], at = Date.now()): Tombstones {
  const t = loadTombs(uid);
  for (const id of ids) t[kind][id] = at;
  saveTombs(uid, t);
  return t;
}

/** Record "every chat deleted" (chats made later are kept). */
export function addChatAll(uid: string, at = Date.now()): Tombstones {
  const t = loadTombs(uid);
  t.chatAll = Math.max(t.chatAll, at);
  saveTombs(uid, t);
  return t;
}

export function chatIsDead(t: Tombstones, c: { id: string; updatedAt?: number }): boolean {
  return c.id in t.chat || (t.chatAll > 0 && (c.updatedAt ?? 0) <= t.chatAll);
}

export function withoutDead<T extends { id: string }>(items: T[], dead: Record<string, number>): T[] {
  return items.filter((x) => !(x.id in dead));
}
