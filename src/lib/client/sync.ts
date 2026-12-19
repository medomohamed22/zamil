"use client";

import type { ChatConversation } from "@/lib/agents";
import type { MemoryItem } from "@/lib/agent/types";
import type { Project } from "./projects";
import { clearSession, readSession, sessionToken } from "./pi";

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
  clearSession();
}

/** Our session token (Authorization: Bearer ...) for calls to our API. */
export async function accessToken(): Promise<string | null> {
  return sessionToken();
}

async function sync<T>(body: Record<string, unknown>): Promise<T> {
  const token = sessionToken();
  if (!token) throw new Error("signed_out");
  const res = await fetch("/api/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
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

export async function pullAll(): Promise<{ chats: ChatConversation[]; state: { memories: MemoryItem[]; projects: Project[] } | null }> {
  const d = await sync<{ chats?: ChatConversation[] | null; state?: { memories?: MemoryItem[]; projects?: Project[] } | null }>({ op: "pull" });
  const chats = (d.chats ?? []).filter((c) => c && typeof c.id === "string");
  const state = d.state ? { memories: d.state.memories ?? [], projects: d.state.projects ?? [] } : null;
  return { chats, state };
}

const MAX_CHAT_BYTES = 1_900_000;

/** Upsert chats (already stripped for storage). Oversized chats are skipped. Returns the ids sent. */
export async function pushChats(_userId: string, chats: ChatConversation[]): Promise<string[]> {
  const fit = chats.filter((c) => JSON.stringify(c).length <= MAX_CHAT_BYTES);
  // Small batches keep each request under Vercel's 4.5 MB body limit.
  for (let i = 0; i < fit.length; i += 10) await sync({ op: "push", chats: fit.slice(i, i + 10) });
  return fit.map((c) => c.id);
}

export async function deleteRemoteChats(_userId: string, chatIds?: string[]) {
  await sync(chatIds ? { op: "delete", ids: chatIds } : { op: "delete" }).catch(() => {});
}

export async function pushState(_userId: string, memories: MemoryItem[], projects: Project[]) {
  await sync({ op: "state", memories, projects });
}

/** Union by id (local wins on conflicts). */
export function unionById<T extends { id: string }>(local: T[], remote: T[]): T[] {
  const ids = new Set(local.map((x) => x.id));
  return [...local, ...remote.filter((x) => !ids.has(x.id))];
}
