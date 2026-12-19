"use client";

import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import type { ChatConversation } from "@/lib/agents";
import type { MemoryItem } from "@/lib/agent/types";
import type { Project } from "./projects";

/** Signed-in user (Google) as shown in the UI. */
export interface Account {
  id: string;
  email: string;
  name: string;
  avatar?: string;
}

let client: SupabaseClient | null | undefined;

/** Browser Supabase client (null when not configured). Auth uses PKCE; the session lives in localStorage. */
export function supabaseBrowser(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  client =
    url && key && typeof window !== "undefined"
      ? createClient(url, key, { auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
      : null;
  return client;
}

export function accountOf(user: User | null | undefined): Account | null {
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    id: user.id,
    email: user.email ?? "",
    name: str(meta.full_name) || str(meta.name) || (user.email ?? "").split("@")[0],
    avatar: str(meta.avatar_url) || str(meta.picture) || undefined,
  };
}

export async function signInWithGoogle(): Promise<string | null> {
  const sb = supabaseBrowser();
  if (!sb) return "not_configured";
  const { error } = await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/chat`, queryParams: { prompt: "select_account" } },
  });
  return error ? error.message : null;
}

export async function signOut() {
  await supabaseBrowser()?.auth.signOut();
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

export async function pullChats(): Promise<ChatConversation[]> {
  const sb = supabaseBrowser();
  if (!sb) return [];
  const { data, error } = await sb.from("zamil_chats").select("data").order("updated_at", { ascending: false }).limit(500);
  if (error) throw error;
  return (data ?? []).map((r) => r.data as ChatConversation).filter((c) => c && typeof c.id === "string");
}

const MAX_CHAT_BYTES = 1_900_000;

/** Upsert chats (already stripped for storage). Oversized chats are skipped. */
export async function pushChats(userId: string, chats: ChatConversation[]): Promise<string[]> {
  const sb = supabaseBrowser();
  if (!sb || chats.length === 0) return [];
  const rows = chats
    .map((c) => {
      const json = JSON.stringify(c);
      return { user_id: userId, chat_id: c.id, data: c, bytes: json.length, updated_at: Math.round(c.updatedAt ?? Date.now()) };
    })
    .filter((r) => r.bytes <= MAX_CHAT_BYTES);
  if (rows.length === 0) return [];
  const { error } = await sb.from("zamil_chats").upsert(rows, { onConflict: "user_id,chat_id" });
  if (error) throw error;
  return rows.map((r) => r.chat_id);
}

export async function deleteRemoteChats(userId: string, chatIds?: string[]) {
  const sb = supabaseBrowser();
  if (!sb) return;
  let q = sb.from("zamil_chats").delete().eq("user_id", userId);
  if (chatIds) q = q.in("chat_id", chatIds);
  await q;
}

/* --------------------------- Memories / projects --------------------------- */

export async function pullState(): Promise<{ memories: MemoryItem[]; projects: Project[] } | null> {
  const sb = supabaseBrowser();
  if (!sb) return null;
  const { data, error } = await sb.from("zamil_user_state").select("memories,projects").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    memories: Array.isArray(data.memories) ? (data.memories as MemoryItem[]) : [],
    projects: Array.isArray(data.projects) ? (data.projects as Project[]) : [],
  };
}

export async function pushState(userId: string, memories: MemoryItem[], projects: Project[]) {
  const sb = supabaseBrowser();
  if (!sb) return;
  const { error } = await sb
    .from("zamil_user_state")
    .upsert({ user_id: userId, memories, projects, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw error;
}

/** Union by id (local wins on conflicts). */
export function unionById<T extends { id: string }>(local: T[], remote: T[]): T[] {
  const ids = new Set(local.map((x) => x.id));
  return [...local, ...remote.filter((x) => !ids.has(x.id))];
}

/** Finish "Sign in with Google" done on our own page (Google Identity Services). */
export async function signInWithGoogleIdToken(token: string, nonce: string): Promise<string | null> {
  const sb = supabaseBrowser();
  if (!sb) return "not_configured";
  const { error } = await sb.auth.signInWithIdToken({ provider: "google", token, nonce });
  return error ? error.message : null;
}

/** Current access token (refreshed by supabase-js) for calls to our API. */
export async function accessToken(): Promise<string | null> {
  const sb = supabaseBrowser();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}
