"use client";

import { isStale, revise } from "@/lib/agent/memoryItem";
import type { MemoryItem, MemoryKind } from "@/lib/agent/types";

export const MAX_USER_MEMORIES = 50;
export const MAX_PROJECT_MEMORIES = 30;

export interface MemoryOps {
  add: { text: string; kind: MemoryKind; scope: "user" | "project"; until?: number }[];
  update: { id: string; text: string; kind?: MemoryKind; until?: number; how?: "changed" | "corrected" }[];
  remove: string[];
}

/** Memories a chat sees: everything about the user, plus its own project's. */
export function memoriesFor(all: MemoryItem[], projectId?: string): MemoryItem[] {
  return all.filter((m) => !m.projectId || (projectId && m.projectId === projectId));
}

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `m_${Array.from(bytes, (b) => (b % 36).toString(36)).join("")}${Date.now().toString(36).slice(-2)}`;
}

/**
 * Apply automatic changes. A full scope makes room by dropping its oldest
 * automatic memory; memories the user asked for are never dropped.
 * Returns the new list and short notes for the chat.
 */
export function applyMemoryOps(
  all: MemoryItem[],
  ops: MemoryOps,
  projectId?: string,
): { memories: MemoryItem[]; notes: { action: "saved" | "forgot"; text: string }[] } {
  let list = [...all];
  const notes: { action: "saved" | "forgot"; text: string }[] = [];
  const now = Date.now();
  for (const id of ops.remove) {
    const m = list.find((x) => x.id === id);
    if (m) {
      list = list.filter((x) => x.id !== id);
      notes.push({ action: "forgot", text: m.text });
    }
  }
  for (const u of ops.update) {
    const i = list.findIndex((x) => x.id === u.id);
    if (i === -1 || list[i].text === u.text) continue;
    list[i] = revise(list[i], u, u.how ?? "corrected", now);
    notes.push({ action: "saved", text: u.text });
  }
  for (const a of ops.add) {
    const pid = a.scope === "project" && projectId ? projectId : undefined;
    if (list.some((x) => x.text.toLowerCase() === a.text.toLowerCase() && x.projectId === pid)) continue;
    const scope = list.filter((x) => (pid ? x.projectId === pid : !x.projectId));
    const cap = pid ? MAX_PROJECT_MEMORIES : MAX_USER_MEMORIES;
    if (scope.length >= cap) {
      const oldest = scope.filter((x) => x.source === "auto").sort((p, q) => (p.updatedAt ?? 0) - (q.updatedAt ?? 0))[0];
      if (!oldest) continue;
      list = list.filter((x) => x.id !== oldest.id);
    }
    list.push({ id: newId(), text: a.text, kind: a.kind, ...(pid ? { projectId: pid } : {}), source: "auto", updatedAt: now, at: now, ...(a.until ? { until: a.until } : {}) });
    notes.push({ action: "saved", text: a.text });
  }
  return { memories: list, notes };
}

/** Ask the server whether the latest exchange holds something worth remembering. */
export async function fetchMemoryOps(
  headers: Record<string, string>,
  body: { user: string; assistant: string; memories: MemoryItem[]; project?: { name: string }; force?: boolean },
): Promise<MemoryOps | null> {
  try {
    const res = await fetch("/api/ai/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    const d = (await res.json()) as Partial<MemoryOps>;
    return { add: d.add ?? [], update: d.update ?? [], remove: d.remove ?? [] };
  } catch {
    return null;
  }
}

/* ------------------------------ Weekly tidy-up ------------------------------ */

export interface TidyPlan {
  merge: { ids: string[]; text: string; kind: MemoryKind }[];
  remove: string[];
  summary: string;
}

/** What the last tidy-up did, kept on this device only. */
export interface TidyReport {
  at: number;
  summary: string;
  merged: number;
  removed: number;
  /** The list before it, for Undo. */
  before?: MemoryItem[];
}

const REPORT_KEY = "zamil-memory-tidy";
const WEEK = 7 * 86_400_000;
/** Fewer memories than this need no tidying. */
export const TIDY_MIN = 6;

export function readTidy(): TidyReport | null {
  try {
    return JSON.parse(localStorage.getItem(REPORT_KEY) ?? "null") as TidyReport | null;
  } catch {
    return null;
  }
}
export function saveTidy(r: TidyReport | null) {
  try {
    if (r) localStorage.setItem(REPORT_KEY, JSON.stringify(r));
    else localStorage.removeItem(REPORT_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/** Is it time? Project memories are left alone; they belong to the project. */
export function tidyDue(all: MemoryItem[], last: TidyReport | null, now = Date.now()): boolean {
  return all.filter((m) => !m.projectId).length >= TIDY_MIN && now - (last?.at ?? 0) > WEEK;
}

/** Apply a checked plan. Anything edited since the plan was made is left as it is. */
export function applyTidy(all: MemoryItem[], plan: TidyPlan, sentAt: number, now = Date.now()): { memories: MemoryItem[]; merged: number; removed: number } {
  const byId = new Map(all.map((m) => [m.id, m]));
  const untouched = (id: string) => byId.has(id) && !byId.get(id)?.projectId && (byId.get(id)?.updatedAt ?? 0) <= sentAt;
  const drop = new Set(plan.remove.filter(untouched));
  let removed = drop.size;
  // Things that ended weeks ago go without asking the model.
  for (const m of all) {
    if (!m.projectId && isStale(m, now) && !drop.has(m.id)) {
      drop.add(m.id);
      removed += 1;
    }
  }
  const replace = new Map<string, MemoryItem>();
  let merged = 0;
  for (const g of plan.merge) {
    if (g.ids.length < 2 || !g.ids.every((id) => untouched(id) && !drop.has(id) && !replace.has(id))) continue;
    const items = g.ids.map((id) => byId.get(id)!);
    const keep = items.find((m) => m.source === "user") ?? items[0];
    const since = items.map((m) => m.at).filter((x): x is number => x !== undefined);
    const was = items.flatMap((m) => m.was ?? []).sort((a, b) => b.until - a.until).slice(0, 3);
    replace.set(keep.id, { ...keep, text: g.text, kind: g.kind, updatedAt: now, ...(since.length ? { at: Math.min(...since) } : {}), ...(was.length ? { was } : {}) });
    for (const m of items) if (m.id !== keep.id) drop.add(m.id);
    merged += items.length;
  }
  return { memories: all.filter((m) => !drop.has(m.id)).map((m) => replace.get(m.id) ?? m), merged, removed };
}

/** Put the earlier list back. Removed ones get new ids, because their old ids are marked as deleted. */
export function undoTidy(current: MemoryItem[], before: MemoryItem[], now = Date.now()): MemoryItem[] {
  const have = new Map(current.map((m) => [m.id, m]));
  const known = new Set(before.map((m) => m.id));
  return [
    ...before.map((m) => (have.has(m.id) ? { ...m, updatedAt: now } : { ...m, id: newId(), updatedAt: now })),
    // Learned after the tidy-up: keep.
    ...current.filter((m) => !known.has(m.id)),
  ];
}

export async function requestTidy(headers: Record<string, string>, memories: MemoryItem[], force = false): Promise<TidyPlan | null> {
  try {
    const res = await fetch("/api/ai/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ action: "tidy", memories: memories.filter((m) => !m.projectId), ...(force ? { force: true } : {}) }),
    });
    const d = res.ok ? ((await res.json()) as { plan?: TidyPlan | null }) : null;
    return d?.plan ?? null;
  } catch {
    return null;
  }
}
