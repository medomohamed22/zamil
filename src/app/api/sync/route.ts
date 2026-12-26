import { NextResponse, type NextRequest } from "next/server";
import { sharedLimit } from "@/lib/server/rateLimit";
import { noteSecurity } from "@/lib/server/security";
import { chatCaps, piDb, authSession } from "@/lib/server/pi";

const MAX_BODY = 4_000_000;

/**
 * POST /api/sync { op, ... } — the signed-in user's chats, memories and projects.
 *   pull   { since? }   → { chats changed after `since` (ms), state }
 *   push   { chats }    → stores newer copies (whole chats)
 *   patch  { chats: [{id, meta, order, messages}] } → only changed messages;
 *                         → { need_full: ids } for chats the server can't rebuild
 *   delete { ids?, at } → deletes some or all chats (and keeps a tombstone)
 *   state  { memories, projects, deleted } → also merges tombstones; returns the merged set
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!(await sharedLimit("sync", session.uid, 1500, 3_600_000, 10)).ok) {
    noteSecurity("rate_limited", req.headers, "sync");
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  if (Number(req.headers.get("content-length")) > MAX_BODY) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const body = (await req.json().catch(() => ({}))) as {
    op?: string;
    chats?: unknown;
    ids?: unknown;
    since?: unknown;
    memories?: unknown;
    projects?: unknown;
    deleted?: unknown;
    at?: unknown;
  };
  const uid = session.uid;
  try {
    if (body.op === "pull") {
      const [chats, state] = await Promise.all([piDb("chats_pull", { uid, since: Number.isFinite(Number(body.since)) ? Number(body.since) : 0 }, req.signal), piDb("state_get", { uid }, req.signal)]);
      return NextResponse.json({ chats, state });
    }
    if (body.op === "push" && Array.isArray(body.chats)) {
      await piDb("chats_push", { uid, chats: body.chats.slice(0, 50), caps: chatCaps() }, req.signal);
      return NextResponse.json({ ok: true });
    }
    if (body.op === "patch" && Array.isArray(body.chats)) {
      const r = await piDb<{ need_full?: string[] }>("chats_patch", { uid, chats: body.chats.slice(0, 50), caps: chatCaps() }, req.signal);
      return NextResponse.json({ ok: true, need_full: Array.isArray(r?.need_full) ? r.need_full : [] });
    }
    if (body.op === "delete") {
      const at = deletedAt(body.at);
      await piDb("chats_delete", Array.isArray(body.ids) ? { uid, ids: body.ids.filter((x) => typeof x === "string").slice(0, 500), at } : { uid, at }, req.signal);
      return NextResponse.json({ ok: true });
    }
    if (body.op === "state") {
      const r = await piDb<{ deleted?: unknown }>(
        "state_put",
        {
          uid,
          memories: Array.isArray(body.memories) ? body.memories.slice(0, 200) : [],
          projects: Array.isArray(body.projects) ? body.projects.slice(0, 50) : [],
          deleted: tombstones(body.deleted),
        },
        req.signal,
      );
      return NextResponse.json({ ok: true, deleted: r?.deleted ?? null });
    }
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}

/** A client deletion time (ms); never in the future (a future "delete all" would hide new chats). */
function deletedAt(v: unknown): number {
  const now = Date.now();
  const n = typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : now;
  return Math.min(n, now);
}

/** Tombstones from the client: id → ms per kind, size-capped. */
function tombstones(v: unknown): Record<string, unknown> {
  const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const pick = (m: unknown) => {
    const out: Record<string, number> = {};
    if (!m || typeof m !== "object") return out;
    for (const [id, at] of Object.entries(m as Record<string, unknown>).slice(0, 2000)) {
      if (id.length <= 100 && typeof at === "number" && Number.isFinite(at)) out[id] = deletedAt(at);
    }
    return out;
  };
  return {
    chat: pick(r.chat),
    memory: pick(r.memory),
    project: pick(r.project),
    chatAll: typeof r.chatAll === "number" && r.chatAll > 0 ? deletedAt(r.chatAll) : 0,
  };
}
