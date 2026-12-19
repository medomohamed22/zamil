"use client";

import type { MemoryItem, MemoryKind } from "@/lib/agent/types";

export const MAX_USER_MEMORIES = 50;
export const MAX_PROJECT_MEMORIES = 30;

export interface MemoryOps {
  add: { text: string; kind: MemoryKind; scope: "user" | "project" }[];
  update: { id: string; text: string; kind?: MemoryKind }[];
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
    list[i] = { ...list[i], text: u.text, ...(u.kind ? { kind: u.kind } : {}), updatedAt: now };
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
    list.push({ id: newId(), text: a.text, kind: a.kind, ...(pid ? { projectId: pid } : {}), source: "auto", updatedAt: now });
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
